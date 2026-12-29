import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runCommand, isHandlingSignal } from './process-runner.mjs';
import { prepareApplicationPython } from './application-python.mjs';
import { withMappedTestArtifacts } from './mapped-test-artifacts.mjs';

export const repository = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
export function safeNode(version = process.versions.node) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) return false;
  const [major, minor] = version.split('.').map(Number);
  return major === 24 && minor >= 16 || major === 26 && minor >= 1 || major > 26;
}
export function nativeRegressionTargets(suite) {
  return {
    tests: [...new Set([...(suite.patches ?? []).flatMap(patch => patch.tests), ...(suite.tests ?? [])])],
    candidateTests: [...new Set([...(suite.patches ?? []).flatMap(patch => patch.candidateTests ?? []), ...(suite.candidateTests ?? [])])],
  };
}
function relativeFile(path) {
  if (typeof path !== 'string' || isAbsolute(path) || path.split('/').includes('..')) throw new Error('Test paths must be relative to their source');
  return path;
}
const collected = (output, target) => output.split('\n').some(line => {
  const path = line.replace(/\x1b\[[0-9;]*m/g, '').trim().replace(/^\[[^\]]+\]\s+/, '');
  return path === target || path.endsWith('/' + target);
});

// Scoped Vitest list filters match substrings of paths below the project root.
// Exclude known suffix collisions without dropping an explicitly mapped file.
function projectFilters(project, targets) {
  const collisions = {
    commands: ['doctor-platform-notes.disabled-launchagent.test.ts', 'doctor-sandbox.test.ts',
      'doctor-session-sqlite.explicit-agent.test.ts', 'onboard-agent.test.ts', 'onboard-non-interactive/local.default-agent.test.ts'],
    'agents-core': ['progress-card-system-prompt.test.ts'],
  };
  return (collisions[project] ?? []).filter(file => !targets.some(target => target.endsWith('/' + file)))
    .flatMap(file => ['--exclude', file]);
}

/** Resolve alternatives in batches; run a target only once per selected project. */
export async function runMappedTests(source, manifests, run, workers = 4) {
  if (!Number.isSafeInteger(workers) || workers < 1) throw new Error('Test workers must be a positive integer');
  const requests = new Map();
  for (const manifest of manifests) for (const target of nativeRegressionTargets(manifest).tests) {
    relativeFile(target);
    if (!existsSync(join(source, target))) throw new Error(`Mapped regression is missing: ${target}`);
    const value = manifest.testProjects[target];
    const projects = Array.isArray(value) ? value : [value];
    if (!projects.length || projects.some(project => !/^[a-z][a-z0-9-]*$/.test(project ?? ''))) throw new Error(`Mapped regression has no test project: ${target}`);
    requests.set(JSON.stringify([target, projects]), { target, projects, index: 0 });
  }
  const selected = new Map();
  let pending = [...requests.values()];
  const flags = ['--maxWorkers', String(workers)];
  while (pending.length) {
    const batches = new Map();
    for (const item of pending) {
      const project = item.projects[item.index];
      if (!project) throw new Error(`Mapped regression was not collected: ${item.target}`);
      if (!batches.has(project)) batches.set(project, []);
      batches.get(project).push(item);
    }
    pending = [];
    for (const [project, items] of batches) {
      const targets = [...new Set(items.map(item => item.target))];
      const config = `test/vitest/vitest.${project}.config.ts`;
      const output = await run(process.execPath, ['scripts/run-vitest.mjs', 'list', '--filesOnly', '--passWithNoTests', '--config', config, ...projectFilters(project, targets), ...flags, ...targets], { cwd: source, capture: true });
      const listing = output.split('\n').flatMap(line => {
        const match = line.replace(/\x1b\[[0-9;]*m/g, '').trim().match(/^\[([^\]]+)\]\s+(.+)$/);
        return match ? [{ project: match[1], path: match[2].replace(source + '/', '') }] : [];
      });
      if (listing.some(row => row.project.startsWith(project + ' ('))) {
        // Native containers own child pools, serial phases and shared fixtures.
        if (listing.some(row => !targets.includes(row.path) ||
          !(row.project === project || row.project.startsWith(project + ' (') && row.project.endsWith(')')))) {
          throw new Error('Native container discovery differs from mapped regressions');
        }
      }
      if (listing.some(row => !targets.includes(row.path) ||
        !(row.project === project || row.project.startsWith(project + ' (') && row.project.endsWith(')')))) {
        throw new Error('Native project discovery differs from mapped regressions');
      }
      for (const item of items) {
        if (!collected(output, item.target)) { pending.push({ ...item, index: item.index + 1 }); continue; }
        if (!selected.has(project)) selected.set(project, new Set());
        selected.get(project).add(item.target);
      }
    }
  }
  // Keep each native project's coordinator, module graph and output buffers
  // inside its own process lifetime. Await teardown before starting the next
  // project so native serial and exclusive fixtures cannot overlap.
  for (const [project, files] of selected) if (project !== 'e2e') {
    await withMappedTestArtifacts(source, [...files], () => run(process.execPath, ['scripts/run-vitest.mjs', 'run', '--config', `test/vitest/vitest.${project}.config.ts`, ...projectFilters(project, [...files]), ...files], { cwd: source }));
  }
  // The upstream e2e entrypoint deliberately runs distinct transport modes.
  if (selected.has('e2e')) await run(process.execPath, ['scripts/run-vitest.mjs', 'run', '--config', 'test/vitest/vitest.e2e.config.ts', ...selected.get('e2e')], { cwd: source });
  return { projects: selected.size, tests: [...selected.values()].reduce((count, files) => count + files.size, 0) };
}

/** Join both lanes, including each command's descendant cleanup, before returning. */
export async function runApplicationLanes(source, installed) {
  const started = Date.now();
  const timings = {};
  const results = await Promise.allSettled(Object.entries({ source, installed }).map(async ([lane, run]) => {
    const start = Date.now();
    let status = 'failed';
    try { const result = await run(); status = 'passed'; return result; }
    finally { timings[lane] = { status, durationMs: Date.now() - start }; }
  }));
  console.log(JSON.stringify({ check: 'application-lanes', durationMs: Date.now() - started, lanes: timings }));
  const errors = results.flatMap((result, index) => result.status === 'rejected'
    ? [new Error(`${index === 0 ? 'source' : 'installed'} lane: ${result.reason?.message ?? result.reason}`, { cause: result.reason })] : []);
  if (errors.length) throw new AggregateError(errors, errors.map(error => error.message).join('; '));
  return results[0].value;
}

export async function applicationSuite({ source, artifact, extensionPath, focus, workers = 4, env = process.env, scratch = env.OPENCLAW_APPLICATION_TEST_SCRATCH }, execute = runCommand, preparePython = prepareApplicationPython) {
  if (!safeNode()) throw new Error('Application checks require SQLite-safe Node 24.16+ or 26.1+');
  if (!isAbsolute(source ?? '') || !existsSync(join(source, 'dist'))) throw new Error('OPENCLAW_SRC must name the prepared, incrementally built feature source');
  if (!isAbsolute(artifact ?? '') || !existsSync(join(artifact, 'openclaw.mjs'))) throw new Error('OPENCLAW_CANDIDATE_DIR must name the complete built feature output');
  const suite = JSON.parse(readFileSync(join(repository, 'packages/e2e/openclaw-patch-suite.json'), 'utf8'));
  // Optional application-owned companion. No release-tool imports or auto-discovery.
  const extension = extensionPath ? (await import(pathToFileURL(realpathSync(extensionPath)).href)).default : {};
  const manifests = [suite, ...(extension.suites ?? [])];
  const checks = extension.checks ?? [];
  // Validate the entire declaration before launching either lane. Unclassified
  // companion checks retain their original ordering after synthetic scenarios.
  for (const check of checks) {
    if (!Array.isArray(check.args) || !isAbsolute(check.cwd ?? '')) throw new Error('Application companion checks require explicit commands and working directories');
    if (!['preflight', 'source', 'installed'].includes(check.lane ?? 'installed')) throw new Error('Unknown application companion lane');
    if (check.timeoutMs !== undefined && (!Number.isSafeInteger(check.timeoutMs) || check.timeoutMs < 1 || check.timeoutMs > 6 * 60 * 60_000)) throw new Error('Application companion check timeout must be positive and at most six hours');
  }
  // The host may also run upstream's opt-in live tests outside this suite.
  const fixtureEnv = Object.fromEntries(Object.entries(env).filter(([name]) =>
    name !== 'LIVE' && name !== 'COPILOT_LIVE' && !name.endsWith('_LIVE_TEST') && !name.startsWith('OPENCLAW_LIVE_')));
  let testEnv = { ...fixtureEnv, OPENCLAW_SRC: source, OPENCLAW_CANDIDATE_DIR: artifact,
    OPENCLAW_COMBINED_CANDIDATE: source, OPENCLAW_CANDIDATE: source, OPENCLAW_VITEST_WORKER_CACHE: '1',
    OPENCLAW_VITEST_MAX_WORKERS: String(workers), OPENCLAW_E2E_USE_PREBUILT_DIST: '1' };
  const run = async (command, args, options = {}) => {
    if (isHandlingSignal()) throw new Error('Application suite interrupted');
    const start = Date.now();
    try {
      const selectedEnv = options.env ?? testEnv;
      const nativeVitest = args[0] === 'scripts/run-vitest.mjs';
      let nativeTemporary = {};
      if (nativeVitest && process.platform === 'darwin') {
        const roots = [...new Set([selectedEnv.TMPDIR || selectedEnv.TMP || selectedEnv.TEMP,
          fixtureEnv.TMPDIR || fixtureEnv.TMP || fixtureEnv.TEMP].filter(root => typeof root === 'string' && root))];
        for (const candidate of roots) {
          const root = realpathSync(candidate);
          // Upstream otherwise falls back to /tmp to reserve Unix socket space.
          if (Buffer.byteLength(join(root, 'oc-vt-XXXXXX')) <= 58) {
            nativeTemporary = { TMPDIR: root, TMP: root, TEMP: root };
            break;
          }
        }
        if (roots.length && !nativeTemporary.TMPDIR) {
          throw new Error('Native Vitest requires a short temporary directory');
        }
      }
      const commandEnv = nativeVitest
        ? { ...selectedEnv, ...nativeTemporary, OPENCLAW_VITEST_FS_MODULE_CACHE_PATH: args[1] === 'list' ? join(scratch, 'vitest-discovery-cache') : '' }
        : selectedEnv;
      return await execute(command, args, { cwd: repository, timeoutMs: 30 * 60_000,
        capture: true, captureErrorOutput: true, ...options, env: commandEnv });
    } catch (error) {
      if (!error?.capturedOutput) throw error;
      // Both lanes may fail minutes apart. Retain each command's useful output
      // in its own cause instead of losing the earlier lane to the outer tail.
      const clip = (value, limit, head = false) => {
        const bytes = Buffer.from(String(value ?? '').replace(/\x1b\[[0-9;]*m/g, ''));
        if (head) {
          let end = Math.min(bytes.length, limit);
          while (end > 0 && (bytes[end] & 0xc0) === 0x80) end--;
          return bytes.subarray(0, end).toString();
        }
        let start = Math.max(0, bytes.length - limit);
        while (start < bytes.length && (bytes[start] & 0xc0) === 0x80) start++;
        return bytes.subarray(start).toString();
      };
      const { stdout, stderr, exitCode, signal } = error.capturedOutput;
      const prefix = clip(`${command} ${args[0] ?? ''} failed (${signal ?? exitCode ?? 'unknown'}): ${error.message}`, 300, true);
      // Each complete lane stays below 3.2 KiB, leaving room for both lanes
      // and the outer command wrapper in the CI receipt's 8 KiB tail.
      throw new Error(`${prefix}\nstdout tail:\n${clip(stdout, 1400)}\nstderr tail:\n${clip(stderr, 1400)}`, { cause: error });
    }
    finally { console.log(JSON.stringify({ check: [command, ...args].join(' '), durationMs: Date.now() - start })); }
  };
  const pythonSetup = await preparePython({ repository, artifact, scratch, env: testEnv, run });
  testEnv = { ...pythonSetup.env,
    // Native transform slots include config paths in their identity and do not
    // evict old content. Keep them in the joined operation's disposable tree.
    OPENCLAW_VITEST_FS_MODULE_CACHE_ROOT: join(scratch, 'vitest-cache'),
    OPENCLAW_VITEST_FS_MODULE_CACHE_PATH: join(scratch, 'vitest-direct-cache') };
  const companionChecks = async (lane, env = testEnv) => {
    for (const check of checks.filter(check => (check.lane ?? 'installed') === lane)) {
      await run(check.command, check.args, { cwd: check.cwd, env: { ...env, ...check.env },
        ...(check.timeoutMs === undefined ? {} : { timeoutMs: check.timeoutMs }) });
    }
  };
  const installedEnv = { ...testEnv,
    OPENCLAW_VITEST_FS_MODULE_CACHE_ROOT: join(scratch, 'installed-vitest-cache'),
    OPENCLAW_VITEST_FS_MODULE_CACHE_PATH: join(scratch, 'installed-vitest-direct-cache') };
  if (focus !== undefined) {
    if (!focus || !['source', 'installed', 'mapped'].includes(focus.kind) || !Array.isArray(focus.files) || !focus.files.length) throw Error('Explicit focused test selection required');
    focus.files.forEach(relativeFile);
    if (focus.kind === 'mapped') {
      const available = new Set(manifests.flatMap(manifest => nativeRegressionTargets(manifest).tests));
      if (focus.files.some(file => !available.has(file))) throw Error('Unknown mapped regression');
      const selected = manifests.map(manifest => ({ ...manifest, patches: [], tests: nativeRegressionTargets(manifest).tests.filter(file => focus.files.includes(file)) }));
      await runMappedTests(source, selected, run, workers);
    } else {
      if (typeof extension.focusedChecks !== 'function') throw Error('Application companion does not support focused checks');
      const focused = extension.focusedChecks(focus);
      if (!Array.isArray(focused) || !focused.length) throw Error('Focused selection has no checks');
      for (const check of focused) {
        if (!Array.isArray(check.args) || !isAbsolute(check.cwd ?? '')) throw Error('Focused check requires explicit command and working directory');
        await run(check.command, check.args, { cwd: check.cwd, env: { ...(focus.kind === 'installed' ? installedEnv : testEnv), ...check.env }, ...(check.timeoutMs === undefined ? {} : { timeoutMs: check.timeoutMs }) });
      }
    }
    return { status: 'passed', suite: 'application-focused', selection: focus };
  }
  await companionChecks('preflight');
  const mapped = await runApplicationLanes(async () => {
    // Build belongs to the feature's incremental loop. This command only tests its output.
    await run('corepack', ['pnpm', 'lint']);
    await run('corepack', ['pnpm', 'test']);
    for (const service of ['gmail-mcp', 'rocket-money-mcp']) {
      const cwd = join(repository, 'servers', service);
      const python = pythonSetup.interpreters[service];
      await run(python, ['-m', 'pytest', 'tests/', '--ignore=tests/integration', '-q'], { cwd, env: pythonSetup.pythonEnv });
      await run(python, ['-m', 'ruff', 'check', 'src/', 'tests/', ...(service === 'rocket-money-mcp' ? ['../../packages/browser-auth/src'] : [])], { cwd, env: pythonSetup.pythonEnv });
    }
    await run('corepack', ['pnpm', 'prompt:snapshots:check'], { cwd: source });
    for (const project of new Set(manifests.flatMap(manifest => (manifest.patches ?? []).flatMap(patch => patch.typechecks ?? [])))) {
      relativeFile(project);
      await run(process.execPath, ['scripts/run-tsgo.mjs', '-p', project, '--incremental'], { cwd: source });
    }
    const mapped = await runMappedTests(source, manifests, run, workers);
    const candidateTests = nativeRegressionTargets(suite).candidateTests;
    if (candidateTests.length) {
      for (const file of candidateTests) relativeFile(file);
      await run('corepack', ['pnpm', 'exec', 'vitest', 'run', '--config', 'vitest.candidate.config.ts', '--maxWorkers', String(workers), ...candidateTests], { cwd: join(repository, 'packages/e2e') });
    }
    await companionChecks('source');
    return mapped;
  }, async () => {
    await run(process.execPath, [join(repository, 'packages/e2e/bin/test-application.mjs')], {
      env: { ...installedEnv, ...(extensionPath ? { E2E_APPLICATION_EXTENSION: extensionPath } : {}) },
    });
    await companionChecks('installed', installedEnv);
  });
  return { status: 'passed', ...mapped };
}
