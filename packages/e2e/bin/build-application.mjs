#!/usr/bin/env node
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { runCommand } from '../src/process-runner.mjs';
import { ownApplicationOutput } from '../src/application-output.mjs';
import { buildApplicationCore, buildApplicationUi } from '../src/application-build-cache.mjs';
import { materializeRuntimeForDev } from '../src/native-package.mjs';

// SOURCE is the feature-owned checkout with its public and optional companion patches applied.
// OUTPUT is disposable application output, never a deployment or writable service state.
const [sourceArg, outputArg, pluginFile] = process.argv.slice(2);
if (!sourceArg || !outputArg) throw new Error('Usage: build-application.mjs SOURCE WORKSPACE_OUTPUT [PLUGINS_JSON]');
const { source, output, owner, save } = ownApplicationOutput(sourceArg, outputArg);
const run = (command, args, cwd = source) => runCommand(command, args, { cwd, timeoutMs: 30 * 60_000 });
console.log('Application core: ' + await buildApplicationCore(source, owner, save, () =>
  run('corepack', ['pnpm', 'exec', 'node', '--import', './scripts/tsx.mjs', 'scripts/build-all.mts', 'qaRuntime'])));
console.log('Application UI: ' + await buildApplicationUi(source, owner, save, () =>
  run('corepack', ['pnpm', 'ui:build'])));
rmSync(output, { recursive: true, force: true });
await materializeRuntimeForDev(source, output);
for (const plugin of pluginFile ? JSON.parse(readFileSync(pluginFile, 'utf8')) : []) {
  if (!/^[a-z][a-z0-9-]*$/.test(plugin.id)) throw new Error('Invalid application plugin id');
  const destination = join(output, 'dist/extensions', plugin.id);
  if (existsSync(destination)) throw new Error('Application plugin duplicates a bundled plugin');
  await materializeRuntimeForDev(resolve(plugin.source), destination);
}
console.log(`Complete application output: ${output}`);
