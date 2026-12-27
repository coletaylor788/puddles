import { cpSync, mkdirSync, readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { materializeRuntimeForDev } from '../e2e/src/native-package.mjs';

export const version = '0.43.0';

// Package the upstream CLI and its platform binary without changing either.
// The application builder owns destination and its reusable component cache.
export async function prepareAgentBrowser(destination) {
  const source = realpathSync(dirname(createRequire(import.meta.url).resolve('agent-browser/package.json')));
  if (JSON.parse(readFileSync(join(source, 'package.json'), 'utf8')).version !== version) {
    throw new Error('agent-browser version differs from the reviewed pin');
  }
  destination = resolve(destination);
  mkdirSync(destination, { recursive: false, mode: 0o700 });
  const upstream = join(destination, 'upstream');
  await materializeRuntimeForDev(source, upstream);
  // The stock launcher normally installs this executable on its first run.
  // Finish that step before CI hashes the runtime for transfer.
  const { nativeTarget, findNativeBinary } = await import(pathToFileURL(join(upstream, 'scripts/native.js')));
  const { materializeBinary } = await import(pathToFileURL(join(upstream, 'scripts/link-native.js')));
  const target = nativeTarget();
  const binary = target && findNativeBinary(upstream, target);
  if (!binary) throw new Error('Packaged agent-browser platform executable is missing');
  materializeBinary(upstream, binary, target);
  for (const file of ['launch.mjs', 'native.mjs', 'egress.mjs', 'host-chrome.mjs'])
    cpSync(fileURLToPath(new URL('./' + file, import.meta.url)), join(destination, file));
  return resolve(destination);
}
