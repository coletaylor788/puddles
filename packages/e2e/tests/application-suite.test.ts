import { afterEach, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, realpathSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// @ts-expect-error executable module
import { applicationSuite as rawApplicationSuite, repository, runMappedTests as rawRunMappedTests, runApplicationLanes } from '../src/application-suite.mjs';
const roots: string[] = [];
const scratchRoot = () => { const path = realpathSync(mkdtempSync(join(tmpdir(), 'application-suite-scratch-'))); roots.push(path); return path; };
const runMappedTests = (...args: unknown[]) => rawRunMappedTests(...args, 4);
const applicationSuite = (options: object, ...args: unknown[]) => rawApplicationSuite({scratch:scratchRoot(), ...options}, ...args);
const preparedPython = async ({env}: {env: Record<string,string>}) => ({env, pythonEnv: {...env,XDG_CACHE_HOME:'/owned/python-cache'}, interpreters: {'gmail-mcp':'fixture-gmail-python', 'rocket-money-mcp':'fixture-rocket-python'}});
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
function source(files: string[]) {
  const root = mkdtempSync(join(tmpdir(), 'application-suite-')); roots.push(root);
  for (const file of files) { mkdirSync(join(root, file, '..'), { recursive: true }); writeFileSync(join(root, file), ''); }
  return root;
}
it('deduplicates public and companion regressions within each native project', async () => {
  const root = source(['old.test.ts', 'shared.test.ts', 'new.test.ts']);
  const calls: string[][] = [];
  const run = async (_: string, args: string[]) => { calls.push(args); return args.filter(x => x.endsWith('.test.ts')).join('\n'); };
  const result = await runMappedTests(root, [
    { patches: [{ tests: ['old.test.ts', 'shared.test.ts'] }], testProjects: { 'old.test.ts': 'unit', 'shared.test.ts': 'unit' } },
    { tests: ['shared.test.ts', 'new.test.ts'], testProjects: { 'shared.test.ts': ['unit'], 'new.test.ts': ['unit'] } },
  ], run);
  expect(result).toEqual({ projects: 1, tests: 3 });
  expect(calls).toHaveLength(2);
  expect(calls[1].filter(x => x.endsWith('.test.ts'))).toEqual(['old.test.ts', 'shared.test.ts', 'new.test.ts']);
});
it('retains separate modes and resolves project alternatives without per-file subprocesses', async () => {
  const root = source(['shared.test.ts', 'fallback.test.ts']);
  const calls: string[][] = [];
  const run = async (_: string, args: string[]) => {
    calls.push(args);
    return args.filter(x => x.endsWith('.test.ts') && (x !== 'fallback.test.ts' || args.includes('test/vitest/vitest.fallback.config.ts'))).join('\n');
  };
  expect(await runMappedTests(root, [
    { tests: ['shared.test.ts'], testProjects: { 'shared.test.ts': 'normal' } },
    { tests: ['shared.test.ts', 'fallback.test.ts'], testProjects: { 'shared.test.ts': ['isolated'], 'fallback.test.ts': ['normal', 'fallback'] } },
  ], run)).toEqual({ projects: 3, tests: 3 });
  expect(calls.filter(args => args[1] === 'run')).toHaveLength(3);
});
it('refuses an uncollected historical regression before running any project', async () => {
  const root = source(['old.test.ts']); const calls: string[][] = [];
  await expect(runMappedTests(root, [{ tests: ['old.test.ts'], testProjects: { 'old.test.ts': 'unit' } }], async (_: string, args: string[]) => { calls.push(args); return ''; })).rejects.toThrow('was not collected');
  expect(calls.every(args => args[1] === 'list')).toBe(true);
});
it('keeps suffix collisions out of discovery and execution unless explicitly mapped', async () => {
  const target = 'src/commands/agent.test.ts';
  const explicit = 'src/commands/onboard-agent.test.ts';
  const root = source([target, explicit]);
  const phases: string[] = [];
  await runMappedTests(root, [{ tests: [target, explicit], testProjects: { [target]: 'commands', [explicit]: 'commands' } }],
    async (_: string, args: string[]) => {
      phases.push(args[1]);
      expect(args).toContain('--exclude');
      expect(args).toContain('doctor-session-sqlite.explicit-agent.test.ts');
      expect(args).not.toContain('onboard-agent.test.ts');
      expect(args).toContain(explicit);
      expect(args).toContain(target);
      return '[commands] ' + target + '\n[commands] ' + explicit;
    });
  expect(phases).toEqual(['list', 'run']);
});

it('preserves native child projects while limiting execution to mapped regressions', async () => {
  const root = source(['serial.test.ts', 'parallel.test.ts', 'ordinary.test.ts']);
  const calls: string[][] = [];
  const result = await runMappedTests(root, [{ tests: ['serial.test.ts', 'parallel.test.ts', 'ordinary.test.ts'],
    testProjects: { 'serial.test.ts': 'gateway-server', 'parallel.test.ts': 'gateway-server', 'ordinary.test.ts': 'unit' } }],
  async (_: string, args: string[]) => {
    calls.push(args);
    return (args.includes('test/vitest/vitest.gateway-server.config.ts')
      ? `[gateway-server (gateway-server-native)] ${root}/serial.test.ts\n[gateway-server (gateway-server-parallel)] parallel.test.ts`
      : '[unit] ordinary.test.ts');
  });
  expect(result).toEqual({ projects: 2, tests: 3 });
  const runs = calls.filter(args => args[1] === 'run');
  expect(runs).toHaveLength(2);
  expect(runs[1].filter(arg => arg.endsWith('.test.ts'))).toEqual(['ordinary.test.ts']);
  expect(runs[0]).toEqual(['scripts/run-vitest.mjs', 'run', '--config', 'test/vitest/vitest.gateway-server.config.ts',
    'serial.test.ts', 'parallel.test.ts']);
});
it('refuses extra or reassigned files in native container discovery', async () => {
  const root = source(['owned.test.ts']);
  for (const unexpected of ['[gateway-server (parallel)] extra.test.ts', '[other] owned.test.ts']) {
    const calls: string[][] = [];
    await expect(runMappedTests(root, [{ tests: ['owned.test.ts'], testProjects: { 'owned.test.ts': 'gateway-server' } }],
      async (_: string, args: string[]) => {
        calls.push(args);
        return `[gateway-server (parallel)] owned.test.ts\n${unexpected}`;
      })).rejects.toThrow('Native container discovery differs');
    expect(calls.every(args => args[1] === 'list')).toBe(true);
  }
});
it('collects Vitest project-prefixed filenames with optional terminal color', async () => {
  const root = source(['old.test.ts', 'new.test.ts']);
  expect(await runMappedTests(root, [{ tests: ['old.test.ts', 'new.test.ts'], testProjects: { 'old.test.ts': 'unit', 'new.test.ts': 'unit' } }], async () =>
    `\u001b[32m[unit]\u001b[0m old.test.ts\n[unit] ${root}/new.test.ts\n`)).toEqual({ projects: 1, tests: 2 });
});
it('fails when a project fails and never converts failure into an empty pass', async () => {
  const root = source(['old.test.ts']);
  await expect(runMappedTests(root, [{ tests: ['old.test.ts'], testProjects: { 'old.test.ts': 'unit' } }], async (_: string, args: string[]) => {
    if (args[1] === 'run') throw new Error('behavior regression'); return 'old.test.ts';
  })).rejects.toThrow('behavior regression');
});

it('the full application gate tests prepared output without invoking a build or release package', async () => {
  const manifest = JSON.parse(readFileSync(join(repository, 'packages/e2e/openclaw-patch-suite.json'), 'utf8'));
  const root = source(['dist/ready', 'openclaw.mjs', ...new Set<string>([...manifest.tests, ...manifest.patches.flatMap((patch: { tests: string[] }) => patch.tests)])]);
  const calls: Array<{command: string; args: string[]; options: {env: Record<string, string>}}> = [];
  const result = await applicationSuite({source: root, artifact: root, workers: 4, env:{XDG_CACHE_HOME:'/maintained/cache', OPENCLAW_LIVE_TEST:'1', GITHUB_COPILOT_LIVE_TEST:'1', LIVE:'1'}}, async (command: string, args: string[], options: {env: Record<string, string>}) => {
    calls.push({command, args, options});
    return args.filter(arg => /\.test\.tsx?$/.test(arg)).join('\n');
  }, preparedPython);
  expect(result.status).toBe('passed');
  expect(calls.every(({options}) => !options.env.OPENCLAW_LIVE_TEST && !options.env.GITHUB_COPILOT_LIVE_TEST && !options.env.LIVE)).toBe(true);
  expect(calls.some(({args}) => args.includes('build') || args.some(arg => arg.includes('packages/release')))).toBe(false);
  expect(calls.some(({args}) => args.join(' ') === 'pnpm test')).toBe(true);
  expect(calls.some(({args}) => args.includes('pytest'))).toBe(true);
  expect(calls.filter(({args}) => args.includes('pytest') || args.includes('ruff')).every(({options}) => options.env.XDG_CACHE_HOME === '/owned/python-cache')).toBe(true);
  expect(calls.filter(({command}) => command === 'corepack').every(({options}) => options.env.XDG_CACHE_HOME === '/maintained/cache')).toBe(true);
  expect(calls.some(({args}) => args.some(arg => arg.endsWith('/bin/test-application.mjs')))).toBe(true);
  expect(calls.every(({options}) => options.env.OPENCLAW_CANDIDATE_DIR === root)).toBe(true);
  expect(calls.every(({options}) => options.env.OPENCLAW_VITEST_MAX_WORKERS === '4')).toBe(true);
  const sourceCache = calls.find(({args}) => args.join(' ') === 'pnpm test')!.options.env.OPENCLAW_VITEST_FS_MODULE_CACHE_ROOT;
  const installedCache = calls.find(({args}) => args.some(arg => arg.endsWith('/bin/test-application.mjs')))!.options.env.OPENCLAW_VITEST_FS_MODULE_CACHE_ROOT;
  expect(sourceCache.endsWith('/vitest-cache')).toBe(true);
  expect(installedCache.endsWith('/installed-vitest-cache')).toBe(true);
  expect(sourceCache).not.toBe(installedCache);
  const native = calls.filter(({args}) => args[0] === 'scripts/run-vitest.mjs');
  expect(native.filter(({args}) => args[1] === 'list').every(({options}) => options.env.OPENCLAW_VITEST_FS_MODULE_CACHE_PATH.endsWith('/vitest-discovery-cache'))).toBe(true);
  expect(native.filter(({args}) => args[1] === 'run').every(({options}) => options.env.OPENCLAW_VITEST_FS_MODULE_CACHE_PATH === '')).toBe(true);
});

it('rejects added or reassigned regressions in native project discovery', async () => {
  const root = source(['a.test.ts']);
  for (const collected of ['[unit] extra.test.ts', '[other] a.test.ts']) {
    const calls: string[][] = [];
    await expect(runMappedTests(root, [{tests: ['a.test.ts'], testProjects: {'a.test.ts': 'unit'}}], async (_: string, args: string[]) => {
      calls.push(args); return collected;
    })).rejects.toThrow('Native project discovery differs');
    expect(calls.every(args => args[1] === 'list')).toBe(true);
  }
});

it('joins each native project before starting another and stops admission on failure', async () => {
  const root = source(['a.test.ts', 'b.test.ts', 'c.test.ts']);
  const manifests = [{tests: ['a.test.ts', 'b.test.ts', 'c.test.ts'], testProjects: {
    'a.test.ts': 'unit', 'b.test.ts': 'infra', 'c.test.ts': 'e2e',
  }}];
  for (const failure of [false, true]) {
    let finishFirst!: () => void;
    const first = new Promise<void>(resolve => { finishFirst = resolve; });
    let startedFirst!: () => void;
    const started = new Promise<void>(resolve => { startedFirst = resolve; });
    const runs: string[][] = [];
    let active = 0;
    const operation = runMappedTests(root, manifests, async (_: string, args: string[]) => {
      if (args[1] === 'list') return args.filter(a => a.endsWith('.test.ts')).join('\n');
      expect(active++).toBe(0);
      runs.push(args);
      try {
        if (runs.length === 1) { startedFirst(); await first; }
        if (failure) throw new Error('native project failed after teardown');
        return '';
      } finally { active--; }
    });
    const outcome = operation.then((value: unknown) => ({value}), (error: unknown) => ({error}));
    await started;
    expect(runs).toHaveLength(1);
    finishFirst();
    const result = await outcome;
    expect(active).toBe(0);
    if (failure) {
      expect(result).toHaveProperty('error.message', 'native project failed after teardown');
      expect(runs).toHaveLength(1);
    } else {
      expect(result).toHaveProperty('value', {projects: 3, tests: 3});
      expect(runs.map(args => args[args.indexOf('--config') + 1])).toEqual([
        'test/vitest/vitest.unit.config.ts', 'test/vitest/vitest.infra.config.ts', 'test/vitest/vitest.e2e.config.ts',
      ]);
      expect(runs.every(args => !args.includes('--maxWorkers'))).toBe(true);
    }
  }
});

it('honors bounded companion check deadlines without changing other checks', async () => {
  const manifest = JSON.parse(readFileSync(join(repository, 'packages/e2e/openclaw-patch-suite.json'), 'utf8'));
  const root = source(['dist/ready', 'openclaw.mjs', ...new Set<string>([...manifest.tests, ...manifest.patches.flatMap((patch: { tests: string[] }) => patch.tests)])]);
  for (const timeoutMs of [4_500_000, 0, -1, 1.5, 6 * 60 * 60_000 + 1]) {
    const extensionPath = join(root, `extension-${timeoutMs}.mjs`);
    writeFileSync(extensionPath, `export default ${JSON.stringify({ checks: [
      { command: 'synthetic-default', args: [], cwd: root },
      { command: 'synthetic-sequential', args: [], cwd: root, timeoutMs },
    ] })}`);
    const calls: Array<{ command: string; timeoutMs: number }> = [];
    const result = applicationSuite({ source: root, artifact: root, extensionPath }, async (command: string, args: string[], options: { timeoutMs: number }) => {
      calls.push({ command, timeoutMs: options.timeoutMs });
      return args.filter(arg => /\.test\.tsx?$/.test(arg)).join('\n');
    }, preparedPython);
    if (timeoutMs === 4_500_000) {
      await result;
      expect(calls.find(call => call.command === 'synthetic-sequential')?.timeoutMs).toBe(timeoutMs);
    } else {
      await expect(result).rejects.toThrow('timeout');
      expect(calls.some(call => call.command === 'synthetic-sequential')).toBe(false);
    }
    expect(calls.filter(call => call.command !== 'synthetic-sequential').every(call => call.timeoutMs === 30 * 60_000)).toBe(true);
  }
});

it.each(['source', 'installed'])('joins the other lane before reporting a %s failure', async failed => {
  const started = deferred(), release = deferred(), failedDone = deferred();
  let joined = false, returned = false;
  const fail = async () => { await started.promise; failedDone.resolve(); throw new Error('test regression'); };
  const other = async () => { started.resolve(); await release.promise; joined = true; return { tests: 7 }; };
  const operation = runApplicationLanes(failed === 'source' ? fail : other, failed === 'installed' ? fail : other)
    .catch((error: Error) => { returned = true; return error; });
  await failedDone.promise;
  await Promise.resolve();
  expect(returned).toBe(false);
  release.resolve();
  const result = await operation;
  expect(joined).toBe(true);
  expect(result.message).toContain(`${failed} lane: test regression`);
});

it('retains both failures after both lanes settle', async () => {
  await expect(runApplicationLanes(async () => { throw new Error('source regression'); },
    async () => { throw new Error('installed cleanup failed'); })).rejects.toMatchObject({
    message: 'source lane: source regression; installed lane: installed cleanup failed',
    errors: [expect.any(Error), expect.any(Error)],
  });
});

it('runs both lanes after common prerequisites and preserves every companion check exactly once', async () => {
  const manifest = JSON.parse(readFileSync(join(repository, 'packages/e2e/openclaw-patch-suite.json'), 'utf8'));
  const root = source(['dist/ready', 'openclaw.mjs', ...new Set<string>([...manifest.tests, ...manifest.patches.flatMap((patch: { tests: string[] }) => patch.tests)])]);
  const extensionPath = join(root, 'lanes.mjs');
  writeFileSync(extensionPath, `export default ${JSON.stringify({ checks: [
    { lane: 'preflight', command: 'verify', args: [], cwd: root },
    { lane: 'source', command: 'source-extra', args: [], cwd: root },
    { lane: 'installed', command: 'installed-extra', args: [], cwd: root },
    { command: 'legacy-extra', args: [], cwd: root },
  ] })}`);
  const installedStarted = deferred(), sourceStarted = deferred();
  const calls: string[] = [];
  const result = await applicationSuite({ source: root, artifact: root, extensionPath }, async (command: string, args: string[]) => {
    const name = args.some(arg => arg.endsWith('/bin/test-application.mjs')) ? 'scenarios' : command;
    calls.push(name);
    if (command === 'corepack' && args[1] === 'lint') { sourceStarted.resolve(); await installedStarted.promise; }
    if (name === 'scenarios') { installedStarted.resolve(); await sourceStarted.promise; }
    return args.filter(arg => /\.test\.tsx?$/.test(arg)).join('\n');
  }, async (options: {env: Record<string, string>}) => { calls.push('python'); return preparedPython(options); });
  expect(result.status).toBe('passed');
  expect(calls.slice(0, 2)).toEqual(['python', 'verify']);
  for (const name of ['verify', 'source-extra', 'scenarios', 'installed-extra', 'legacy-extra']) {
    expect(calls.filter(call => call === name)).toHaveLength(1);
  }
  expect(calls.indexOf('scenarios')).toBeLessThan(calls.indexOf('installed-extra'));
  expect(calls.indexOf('installed-extra')).toBeLessThan(calls.indexOf('legacy-extra'));
});

it('rejects invalid companion lanes before executing any preparation or tests', async () => {
  const root = source(['dist/ready', 'openclaw.mjs']);
  const extensionPath = join(root, 'invalid-lane.mjs');
  writeFileSync(extensionPath, `export default ${JSON.stringify({ checks: [{lane: 'typo', command: 'test', args: [], cwd: root}] })}`);
  const unexpected = async () => { throw new Error('unexpected command'); };
  await expect(applicationSuite({ source: root, artifact: root, extensionPath }, unexpected, unexpected)).rejects.toThrow('Unknown application companion lane');
});


it('a failed preflight joins before either concurrent lane can start', async () => {
  const root = source(['dist/ready', 'openclaw.mjs']);
  const extensionPath = join(root, 'failed-preflight.mjs');
  writeFileSync(extensionPath, `export default ${JSON.stringify({ checks: [
    { lane: 'preflight', command: 'fixture-preflight', args: [], cwd: root },
    { lane: 'source', command: 'source-extra', args: [], cwd: root },
    { lane: 'installed', command: 'installed-extra', args: [], cwd: root },
  ] })}`);
  const calls: string[] = [];
  await expect(applicationSuite({ source: root, artifact: root, extensionPath }, async (command: string) => {
    calls.push(command);
    throw new Error('preflight failed after cleanup');
  }, preparedPython)).rejects.toThrow('preflight failed after cleanup');
  expect(calls).toEqual(['fixture-preflight']);
});

for (const kind of ['source', 'installed']) it(`focused ${kind} selection uses maintained environment without full qualification`, async () => {
  const root = source(['dist/ready', 'openclaw.mjs']);
  const extension = join(root, 'extension.mjs');
  writeFileSync(extension, `export default { focusedChecks(focus) { return [{command: process.execPath, args: ['selected', ...focus.files], cwd: ${JSON.stringify(root)}, env: { FIXTURE: 'same' }, timeoutMs: 12345}]; } };`);
  const calls: any[] = [];
  const result = await applicationSuite({source: root, artifact: root, extensionPath: extension, workers: 2,
    focus: {kind, files: ['selected-test']}, env: { HOST_FIXTURE: 'kept' }}, async (command: string, args: string[], options: any) => {
      calls.push({command, args, options}); return '';
    }, preparedPython);
  expect(result.suite).toBe('application-focused');
  expect(calls).toHaveLength(1);
  expect(calls[0].args).toEqual(['selected', 'selected-test']);
  expect(calls[0].options.timeoutMs).toBe(12345);
  expect(calls[0].options.env).toMatchObject({ HOST_FIXTURE: 'kept', FIXTURE: 'same', OPENCLAW_SRC: root,
    OPENCLAW_CANDIDATE_DIR: root, OPENCLAW_VITEST_MAX_WORKERS: '2', OPENCLAW_E2E_USE_PREBUILT_DIST: '1' });
  expect(calls[0].options.env.OPENCLAW_VITEST_FS_MODULE_CACHE_ROOT.endsWith(kind === 'installed' ? '/installed-vitest-cache' : '/vitest-cache')).toBe(true);
});
it('focused selection rejects empty, unknown or escaping tests and propagates failures', async () => {
  const root = source(['dist/ready', 'openclaw.mjs']);
  for (const focus of [{kind:'mapped', files:[]}, {kind:'mapped', files:['unknown.test.ts']}, {kind:'source', files:['../outside']}]) {
    await expect(applicationSuite({source:root, artifact:root, focus}, async () => { throw Error('unexpected command'); }, preparedPython)).rejects.toThrow();
  }
  const extension = join(root, 'extension.mjs');
  writeFileSync(extension, `export default { focusedChecks() { return [{command: process.execPath, args: ['selected'], cwd: ${JSON.stringify(root)}}]; } };`);
  await expect(applicationSuite({source:root, artifact:root, extensionPath:extension, focus:{kind:'source', files:['selected']}}, async () => { throw Error('selected failed'); }, preparedPython)).rejects.toThrow('selected failed');
});


it.runIf(process.platform === 'darwin')('native Vitest keeps the inherited short temp root while other commands keep owned Python scratch', async () => {
  const root = source(['dist/ready', 'openclaw.mjs']);
  const inherited = realpathSync('/tmp');
  const pythonTemporary = join(root, 'python-owned-temporary');
  mkdirSync(pythonTemporary);
  const extensionPath = join(root, 'focused-native-temp.mjs');
  writeFileSync(extensionPath, `export default { focusedChecks() { return [
    {command: process.execPath, args: ['scripts/run-vitest.mjs', 'run'], cwd: ${JSON.stringify(root)}},
    {command: process.execPath, args: ['other-command'], cwd: ${JSON.stringify(root)}}
  ]; } };`);
  const calls: any[] = [];
  await applicationSuite({source:root, artifact:root, extensionPath, focus:{kind:'source', files:['selected']},
    env:{TMPDIR: inherited, HOST_FIXTURE:'kept'}}, async (_command: string, args: string[], options: any) => {
      calls.push({args, env:options.env}); return '';
    }, async ({env}: {env:Record<string,string>}) => ({env:{...env, TMPDIR:pythonTemporary,
      TMP:pythonTemporary, TEMP:pythonTemporary, XDG_CACHE_HOME:join(root,'python-cache')}}));
  expect(calls).toHaveLength(2);
  expect(calls[0].env).toMatchObject({TMPDIR:inherited, TMP:inherited, TEMP:inherited, HOST_FIXTURE:'kept',
    XDG_CACHE_HOME:join(root,'python-cache')});
  expect(calls[1].env).toMatchObject({TMPDIR:pythonTemporary, TMP:pythonTemporary, TEMP:pythonTemporary});
});

it.runIf(process.platform === 'darwin')('native Vitest rejects a long inherited root before upstream can escape to system tmp', async () => {
  const root = source(['dist/ready', 'openclaw.mjs']);
  const inherited = join(root, 'long-temporary-directory-name-'.repeat(4));
  mkdirSync(inherited);
  const extensionPath = join(root, 'focused-long-temp.mjs');
  writeFileSync(extensionPath, `export default { focusedChecks() { return [
    {command: process.execPath, args: ['scripts/run-vitest.mjs', 'run'], cwd: ${JSON.stringify(root)}}
  ]; } };`);
  const calls: string[][] = [];
  await expect(applicationSuite({source:root, artifact:root, extensionPath,
    focus:{kind:'source', files:['selected']}, env:{TMPDIR:inherited}},
    async (_command: string, args: string[]) => {calls.push(args); return '';}, preparedPython))
    .rejects.toThrow('short temporary directory');
  expect(calls).toEqual([]);
});


it.runIf(process.platform === 'darwin')('native Vitest preserves an already short selected temp root', async () => {
  const root = source(['dist/ready', 'openclaw.mjs']);
  const inherited = join(root, 'long-inherited-temporary-'.repeat(4));
  mkdirSync(inherited);
  const selected = realpathSync('/tmp');
  const extensionPath = join(root, 'selected-native-temp.mjs');
  writeFileSync(extensionPath, `export default { focusedChecks() { return [
    {command: process.execPath, args: ['scripts/run-vitest.mjs', 'run'], cwd: ${JSON.stringify(root)}}
  ]; } };`);
  const calls: any[] = [];
  await applicationSuite({source:root, artifact:root, extensionPath,
    focus:{kind:'source', files:['selected']}, env:{TMPDIR:inherited}},
    async (_command: string, _args: string[], options: any) => {calls.push(options.env); return '';},
    async ({env}: {env:Record<string,string>}) => ({env:{...env,TMPDIR:selected,TMP:selected,TEMP:selected}}));
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({TMPDIR:selected,TMP:selected,TEMP:selected});
});


for (const key of ['TMP', 'TEMP']) it.runIf(process.platform === 'darwin')(`native Vitest respects a selected ${key} root when TMPDIR is empty`, async () => {
  const root = source(['dist/ready', 'openclaw.mjs']);
  const inherited = join(root, 'long-inherited-temporary-'.repeat(4));
  mkdirSync(inherited);
  const selected = realpathSync('/tmp');
  const extensionPath = join(root, 'selected-native-alias-temp.mjs');
  writeFileSync(extensionPath, `export default { focusedChecks() { return [
    {command: process.execPath, args: ['scripts/run-vitest.mjs', 'run'], cwd: ${JSON.stringify(root)}}
  ]; } };`);
  const calls: any[] = [];
  await applicationSuite({source:root, artifact:root, extensionPath,
    focus:{kind:'source', files:['selected']}, env:{TMPDIR:inherited}},
    async (_command: string, _args: string[], options: any) => {calls.push(options.env); return '';},
    async ({env}: {env:Record<string,string>}) => ({env:{...env,TMPDIR:'',[key]:selected}}));
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({TMPDIR:selected,TMP:selected,TEMP:selected});
});

it('retains actionable output from both failed lanes after their independent cleanup', async () => {
  const manifest = JSON.parse(readFileSync(join(repository, 'packages/e2e/openclaw-patch-suite.json'), 'utf8'));
  const root = source(['dist/ready', 'openclaw.mjs', ...new Set<string>([...manifest.tests, ...manifest.patches.flatMap((patch: { tests: string[] }) => patch.tests)])]);
  const joined: string[] = [];
  const operation = applicationSuite({ source: root, artifact: root }, async (command: string, args: string[], options: { capture: boolean; captureErrorOutput: boolean }) => {
    expect(options.capture).toBe(true);
    expect(options.captureErrorOutput).toBe(true);
    const lane = command === 'corepack' && args.join(' ') === 'pnpm lint' ? 'source'
      : args.some(arg => arg.endsWith('/bin/test-application.mjs')) ? 'installed' : undefined;
    if (!lane) return args.filter(arg => /\.test\.tsx?$/.test(arg)).join('\n');
    const error = new Error('process exited with status 1');
    Object.defineProperty(error, 'capturedOutput', { value: {
      stdout: '🧪noise'.repeat(1000) + `\n${lane} failed case: exact-regression`,
      stderr: '🧪stderr'.repeat(1000) + `\nAssertionError: ${lane} failure details`, exitCode: 1, signal: null,
    } });
    await Promise.resolve(); joined.push(lane); throw error;
  }, preparedPython);
  const error = await operation.catch((error: AggregateError) => error);
  expect(joined.sort()).toEqual(['installed', 'source']);
  expect(error.message).toContain('source failed case: exact-regression');
  expect(error.message).toContain('installed failed case: exact-regression');
  expect(error.message).toContain('AssertionError: source failure details');
  expect(error.message).toContain('AssertionError: installed failure details');
  expect(Buffer.byteLength(error.message)).toBeLessThan(8192);
  expect(error.message).not.toContain('�');
  expect(error.errors[0].cause.cause).toHaveProperty('capturedOutput');
});
