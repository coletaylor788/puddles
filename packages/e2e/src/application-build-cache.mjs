import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, readdirSync, readlinkSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { fileDigest, treeDigest } from './native-state.mjs';
import { applicationSourceFiles, prepareApplicationSource, sourcePreparationVersion } from './application-source.mjs';

// Git's ignored output is excluded. Every authored input, including uncommitted
// edits and new files, participates so an incremental reuse cannot hide changes.
export function applicationSourceInputs(source) {
  const files = applicationSourceFiles(source);
  const hash = createHash('sha256').update(process.version).update(`\0source-preparation:${sourcePreparationVersion}\0`);
  for (const file of [...new Set(files)].sort()) {
    hash.update(file).update('\0');
    const path = join(source, file);
    if (!existsSync(path)) { hash.update('missing\0'); continue; }
    const stat = lstatSync(path);
    hash.update(String(stat.mode)).update('\0');
    hash.update(stat.isSymbolicLink() ? readlinkSync(path) : readFileSync(path)).update('\0');
  }
  return hash.digest('hex');
}
export async function buildApplicationCore(source, owner, save, build) {
  prepareApplicationSource(source, owner);
  const inputs = applicationSourceInputs(source), dist = join(source, 'dist');
  // Compiler output may link to the shared dependency store. Portability is
  // checked after materializing the complete application, not in this cache.
  if (owner.coreInputs === inputs && existsSync(dist) && owner.coreOutput === treeDigest(dist, { excludeNames: ["control-ui"] })) return 'reused';
  await build();
  if (applicationSourceInputs(source) !== inputs) throw new Error("Application source changed during build");
  save({ coreInputs: inputs, coreOutput: treeDigest(dist, { excludeNames: ["control-ui"] }) });
  return 'built';
}


async function inspectApplicationUi(source, expectedBuildId) {
  const dist = join(source, 'dist');
  const files = readdirSync(dist).filter(file => file.startsWith('control-ui-assets-') && file.endsWith('.mjs') &&
    readFileSync(join(dist, file), 'utf8').includes('function resolveControlUiAssetHealth('));
  if (files.length !== 1) throw new Error('Missing unique native Control UI health adapter');
  const module = await import(pathToFileURL(join(dist, files[0])).href);
  const functions = [...new Set(Object.values(module))].filter(value =>
    typeof value === 'function' && value.name === 'resolveControlUiAssetHealth');
  if (functions.length !== 1) throw new Error('Missing native Control UI health export');
  return functions[0]({ root: source, expectedBuildId });
}

export async function buildApplicationUi(source, owner, save, build, inspect = inspectApplicationUi) {
  const metadata = join(source, 'dist/build-info.json');
  const { buildId } = JSON.parse(readFileSync(metadata, 'utf8'));
  if (typeof buildId !== 'string' || !buildId.trim()) throw new Error('Gateway build ID is required for Control UI');
  const inputs = () => JSON.stringify([
    treeDigest(join(source, 'ui'), { excludeNames: ['node_modules', 'dist', '.vite'] }),
    fileDigest(join(source, 'pnpm-lock.yaml')), process.version, fileDigest(metadata),
  ]);
  const before = inputs(), output = join(source, 'dist/control-ui');
  const reused = owner.uiInputs === before && existsSync(join(output, 'index.html')) && owner.uiOutput === treeDigest(output);
  if (!reused) await build();
  if (inputs() !== before) throw new Error('Control UI inputs changed during build');
  const health = await inspect(source, buildId);
  if (health.kind !== 'ready') throw new Error(`Control UI does not match the Gateway build: ${health.kind}`);
  if (!reused) save({ uiInputs: before, uiOutput: treeDigest(output) });
  return reused ? 'reused' : 'built';
}
