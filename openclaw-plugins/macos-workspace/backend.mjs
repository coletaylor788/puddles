import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createFsBridge } from './fs-bridge.mjs';
import { createWorkspacePolicy } from './policy.mjs';

const execute = promisify(execFile);
const pythonRoot = '/Library/Developer/CommandLineTools/Library/Frameworks/Python3.framework';
const python = pythonRoot + '/Versions/Current/bin/python3';

export function createMacBackend(params, { protectedSkills, captureAuthority, sanitizeEnv, toolchain } = {}) {
  if (process.platform !== 'darwin') throw new Error('macos-workspace requires macOS');
  if (params.workspaceSource === 'managed-worktree') throw new Error('Managed project checkpoints require a runtime with writer fencing');
  const interpreter = realpathSync(python);
  const policy = createWorkspacePolicy(params, protectedSkills, [pythonRoot, ...(toolchain ? [toolchain] : [])]);
  const handle = {
    id: 'macos-workspace',
    runtimeId: 'macos-' + createHash('sha256').update(params.scopeKey).update('\0').update(policy.workspace).digest('hex'),
    runtimeLabel: 'macOS workspace shell',
    workdir: policy.workspace,
    workdirValidation: 'backend',
    workdirRoots: policy.mounts.flatMap(m => [m.path, m.alias]),
    validateWorkdir: async path => policy.resolveWorkdir(path),
    capabilities: { readOnlyResourceMounts: true, ...(captureAuthority ? { cliDispatchAuthority: true } : {}) },
    async buildExecSpec({ command, workdir, usePty, stdin, env = {} }) {
      const authority = captureAuthority?.(handle);
      const spec = policy.shellSpec(command, workdir, [], stdin || usePty);
      if (toolchain) spec.env.PATH = toolchain + '/bin:' + spec.env.PATH;
      // Keep the transport executable's environment fixed. Pass approved values
      // to the shell only after sandbox-exec installs its profile.
      const requested = { ...params.cfg.docker.env, ...env };
      const blocked = /^(?:OPENCLAW_MOUNTS_JSON|PATH|HOME|TMPDIR|TMP|TEMP|IFS|ENV|BASH_ENV|SHELL|SHELLOPTS|BASHOPTS|GLOBIGNORE|CDPATH|PS4|LD_.*|DYLD_.*|NODE_OPTIONS|NODE_PATH|PYTHON.*|PERL5.*|RUBYOPT|BASH_FUNC_.*)$/i;
      const guestEnv = Object.entries(sanitizeEnv?.(requested).allowed ?? {}).filter(
        ([key]) => /^[A-Za-z_][A-Za-z_0-9]*$/.test(key) && !blocked.test(key),
      );
      if (guestEnv.length) {
        const shellIndex = spec.argv.indexOf('/bin/sh');
        spec.argv.splice(shellIndex, 0, '/usr/bin/env', ...guestEnv.map(([key, value]) => key + '=' + value));
      }
      if (usePty) {
        const helper = fileURLToPath(new URL('./pty.py', import.meta.url));
        spec.argv.unshift(interpreter, '-I', '-B', '-S', helper);
      }
      const assertCurrent = () => {
        params.assertRuntimeCurrent?.();
        policy.assertCurrent();
        authority?.assertCurrent();
      };
      assertCurrent();
      return { ...spec, assertCurrent };
    },
    runShellCommand(input) {
      return run(input, handle);
    },
    createFsBridge() {
      return createFsBridge(policy, interpreter, input => run(input, handle));
    },
  };
  return handle;

  async function run({ script, args = [], stdin, signal, filesystemMutation, allowFailure }, owner) {
    const authority = captureAuthority?.(owner);
    authority?.assertCurrent();
    const receipt = authority && filesystemMutation ? await authority.prepareMutation?.() : undefined;
    if (authority && filesystemMutation && !receipt) throw new Error('Missing current session storage authority');
    try {
      const spec = policy.shellSpec(script, policy.workspace, args);
      signal?.throwIfAborted();
      params.assertRuntimeCurrent?.();
      authority?.assertCurrent();
      receipt?.assertCurrent();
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
      await receipt?.release?.();
    }
  }
}
