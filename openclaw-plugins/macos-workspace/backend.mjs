import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { prepareBrokerExec, verifyBrokerState } from './broker-client.mjs';
import { retireBrokerGeneration } from './broker-lifecycle.mjs';
import { createFsBridge } from './fs-bridge.mjs';
import { createWorkspacePolicy } from './policy.mjs';

const execute = promisify(execFile);
const pythonRoot = '/Library/Developer/CommandLineTools/Library/Frameworks/Python3.framework';
const python = pythonRoot + '/Versions/Current/bin/python3';

export function createMacBackend(params, { protectedSkills, captureAuthority, sanitizeEnv, toolchain, brokerStateDir, helpersDir = import.meta.dirname } = {}) {
  if (process.platform !== 'darwin') throw new Error('macos-workspace requires macOS');
  if (params.workspaceSource === 'managed-worktree') throw new Error('Managed project checkpoints require a runtime with writer fencing');
  const interpreter = realpathSync(python);
  const policy = createWorkspacePolicy(params, protectedSkills, [pythonRoot, ...(toolchain ? [toolchain] : [])]);
  verifyBrokerState(brokerStateDir, [...policy.mounts,
    ...[pythonRoot, ...(toolchain ? [toolchain] : [])].map(path => ({ path, readOnly: true })),
  ], helpersDir);
  const cleanups = new Map();
  const expired = new FinalizationRegistry(key => cleanups.delete(key));
  const handle = {
    id: 'macos-workspace',
    runtimeId: 'macos-' + createHash('sha256').update(params.scopeKey).update('\0').update(policy.workspace).digest('hex'),
    runtimeLabel: 'macOS workspace shell',
    workdir: policy.workspace,
    workdirValidation: 'backend',
    workdirRoots: policy.mounts.flatMap(m => [m.path, m.alias]),
    validateWorkdir: async path => policy.resolveWorkdir(path),
    capabilities: { readOnlyResourceMounts: true, ...(captureAuthority ? { cliDispatchAuthority: true } : {}) },
    prepareProcessCleanup(env) {
      const current = captureAuthority?.(handle);
      const assertCurrent = () => {
        params.assertRuntimeCurrent?.();
        policy.assertCurrent();
        current?.assertCurrent();
      };
      assertCurrent();
      const key = randomUUID();
      const cleanup = { terminated: false };
      cleanups.set(key, new WeakRef(cleanup));
      expired.register(cleanup, key);
      return {
        env: { ...env, PUDDLES_NATIVE_CLEANUP: key },
        async interrupt(timeoutMs) {
          assertCurrent();
          if (!cleanup.spec || cleanup.terminated) return false;
          const { finalizeToken } = await cleanup.spec;
          return finalizeToken.signal('interrupt', timeoutMs, assertCurrent);
        },
        async terminate() {
          cleanup.terminated = true;
          if (!cleanup.spec) return;
          const { finalizeToken } = await cleanup.spec;
          try {
            await finalizeToken.signal('terminate', 5000);
          } catch {
            // Loss of retained per-command custody requires proof for its old generation.
            const interrupted = await retireBrokerGeneration(brokerStateDir, finalizeToken.generation, undefined, helpersDir);
            if (interrupted) throw new Error('Per-command cleanup failed. The affected native broker generation was retired');
          }
        },
      };
    },
    async buildExecSpec({ command, workdir, usePty, stdin, env = {} }) {
      const key = env.PUDDLES_NATIVE_CLEANUP;
      const cleanup = key === undefined ? undefined : cleanups.get(key)?.deref();
      if (key !== undefined && !cleanup) throw new Error('Unknown or consumed native command cleanup receipt');
      if (cleanup) cleanups.delete(key);
      const authority = captureAuthority?.(handle);
      const spec = policy.shellSpec(command, workdir, [], stdin || usePty);
      if (toolchain) spec.env.PATH = toolchain + '/bin:' + spec.env.PATH;
      // Keep the transport executable's environment fixed. Pass approved values
      // to the shell only after sandbox-exec installs its profile.
      const requested = { ...params.cfg.docker.env, ...env };
      const blocked = /^(?:PUDDLES_NATIVE_.*|OPENCLAW_MOUNTS_JSON|PATH|HOME|TMPDIR|TMP|TEMP|IFS|ENV|BASH_ENV|SHELL|SHELLOPTS|BASHOPTS|GLOBIGNORE|CDPATH|PS4|LD_.*|DYLD_.*|NODE_OPTIONS|NODE_PATH|PYTHON.*|PERL5.*|RUBYOPT|BASH_FUNC_.*)$/i;
      const guestEnv = Object.entries(sanitizeEnv?.(requested).allowed ?? {}).filter(
        ([key]) => /^[A-Za-z_][A-Za-z_0-9]*$/.test(key) && !blocked.test(key),
      );
      if (guestEnv.length) {
        const shellIndex = spec.argv.indexOf('/bin/sh');
        spec.argv.splice(shellIndex, 0, '/usr/bin/env', ...guestEnv.map(([key, value]) => key + '=' + value));
      }
      if (usePty) {
        const helper = join(helpersDir, 'pty.py');
        spec.argv.unshift(interpreter, '-I', '-B', '-S', helper);
      }
      const assertJobCurrent = () => {
        if (cleanup?.terminated) throw new Error('Native command was cancelled before launch');
        policy.assertCurrent();
      };
      const assertCurrent = () => {
        assertJobCurrent();
        params.assertRuntimeCurrent?.();
        authority?.assertCurrent();
      };
      assertCurrent();
      // The supervisor can check the spec several times during construction.
      // Only its check after prepareCurrent admits this exact relay for launch.
      let preparingLaunch = false;
      let admitted = false;
      const assertBrokerLaunch = () => {
        if (admitted) assertJobCurrent();
        else assertCurrent();
      };
      const prepared = prepareBrokerExec(brokerStateDir, spec, assertBrokerLaunch, helpersDir, () => cleanup?.terminated === true);
      if (!cleanup) return prepared;
      cleanup.spec = prepared;
      return {
        ...await prepared,
        prepareCurrent: async () => {
          admitted = false;
          assertCurrent();
          preparingLaunch = true;
        },
        assertCurrent: () => {
          admitted = false;
          assertCurrent();
          admitted = preparingLaunch;
        },
      };
    },
    async finalizeExec({ token }) {
      if (token) await finish(token);
    },
    runShellCommand(input) {
      return run(input, handle);
    },
    createFsBridge() {
      return createFsBridge(policy, interpreter, input => run(input, handle));
    },
  };
  return handle;

  async function finish(token, receipt) {
    let safeToRelease = true;
    try {
      await token?.close();
    } catch (error) {
      if (!token.confirmed) {
        // A broken control channel can leave native writers in the coalition.
        safeToRelease = false;
        await retireBrokerGeneration(brokerStateDir, token.generation, undefined, helpersDir);
        safeToRelease = true;
      }
      throw error;
    } finally {
      if (safeToRelease) await receipt?.release?.();
    }
  }

  async function run({ script, args = [], stdin, signal, filesystemMutation, allowFailure }, owner) {
    const authority = captureAuthority?.(owner);
    authority?.assertCurrent();
    const receipt = authority && filesystemMutation ? await authority.prepareMutation?.() : undefined;
    if (authority && filesystemMutation && !receipt) throw new Error('Missing current session storage authority');
    let token;
    try {
      const sandbox = policy.shellSpec(script, policy.workspace, args);
      const assertCurrent = () => {
        policy.assertCurrent();
        signal?.throwIfAborted();
        params.assertRuntimeCurrent?.();
        authority?.assertCurrent();
        receipt?.assertCurrent();
      };
      assertCurrent();
      const spec = await prepareBrokerExec(brokerStateDir, sandbox, assertCurrent, helpersDir);
      token = spec.finalizeToken;
      const completion = execute(spec.argv[0], spec.argv.slice(1), {
        cwd: spec.cwd, env: spec.env, signal, timeout: 30_000, encoding: 'buffer', maxBuffer: 100 * 1024 * 1024,
      });
      // A refused child may close its input before the parent finishes writing.
      completion.child.stdin.on('error', () => {});
      completion.child.stdin.end(stdin);
      try {
        const { stdout, stderr } = await completion;
        return { stdout, stderr, code: 0 };
      } catch (error) {
        if (typeof error.code !== 'number' || !allowFailure) throw error;
        return { stdout: error.stdout, stderr: error.stderr, code: error.code };
      }
    } finally {
      await finish(token, receipt);
    }
  }
}
