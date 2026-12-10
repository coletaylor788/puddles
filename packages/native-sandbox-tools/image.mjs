import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { main as image } from './image-common.mjs';
import { createRastermill, encodePngRgba } from '../runtime/node_modules/rastermill/dist/index.js';
import { execFfmpeg } from '../runtime/node_modules/@steipete/ffmpeg-wasm-local/lib/src/index.js';

const args = process.argv.slice(2);
async function run() {
  if (args[0] !== 'encode' || !args[1]) return image(args);
  const bytes = await readFile(args[1]);
  const metadata = await createRastermill().probe(bytes);
  if (!['heif', 'heic', 'avif'].includes(metadata?.format)) return image(args);
  if (metadata.width * metadata.height > 50_000_000) throw new Error('Input pixel limit exceeded');
  const scratch = await mkdtemp(join(tmpdir(), 'native-image-'));
  const png = join(scratch, 'decoded.png');
  try {
    if (metadata.format === 'avif') {
      const {default: decode, init} = await import('../codecs/node_modules/@jsquash/avif/decode.js');
      const wasm = await readFile(new URL('../codecs/node_modules/@jsquash/avif/codec/dec/avif_dec.wasm', import.meta.url));
      await init(await WebAssembly.compile(wasm));
      const decoded = await decode(bytes);
      if (!decoded || decoded.width * decoded.height > 50_000_000) throw new Error('Invalid AVIF dimensions');
      await writeFile(png, encodePngRgba(decoded.data, decoded.width, decoded.height), {flag:'wx'});
    } else {
      const source = join(scratch,'input.heic');
      await writeFile(source,bytes,{flag:'wx'});
      const status = await execFfmpeg(['-v','error','-i',source,'-frames:v','1',png]);
      if (status !== 0) throw new Error('HEIF decode failed');
    }
    await image(['encode', png, ...args.slice(2)]);
  } finally { await rm(scratch, {recursive:true,force:true}); }
}
run().catch(error => { console.error(error.message); process.exitCode = 1; });
