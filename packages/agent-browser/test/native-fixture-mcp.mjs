// The fixture serves synthetic website content directly on the HTTP proxy port.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const [runtime, specPath, proxyUrl] = process.argv.slice(2);
const spec = JSON.parse(readFileSync(specPath, 'utf8'));
const { launchNative } = await import(pathToFileURL(join(runtime, 'native.mjs')));
await launchNative(spec, { connectionProxy: async () => ({ url: proxyUrl, close: async () => {} }) });
