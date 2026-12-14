import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const linuxTools = fileURLToPath(new URL('../sandbox-tools/', import.meta.url));
const checksum = file => createHash('sha256').update(readFileSync(file)).digest('hex');

export const codecSha256 = '9bc5b4fd150c46fab38ef4827248ceecf06b0299aab610b2763d4bbfd69e1115';

export function buildNativeSandboxTools({ output, node, ripgrep, codecArchive, sandboxArchive, archiveSha256 }) {
  assert.equal(process.platform + '-' + process.arch, 'darwin-arm64');
  assert.equal(checksum(node), '6bd6a7170425df3bd684be028f04294503abbc40f5508e34e87b2606f1405534', 'Expected the pinned Darwin arm64 Node 26.1.0');
  if (codecArchive) {
    assert.ok(!sandboxArchive && !archiveSha256, 'Expected one portable codec source');
    assert.equal(checksum(codecArchive), codecSha256, 'Portable FFmpeg WASM archive changed');
  } else {
    assert.equal(checksum(sandboxArchive), archiveSha256, 'Sandbox image archive identity changed');
  }
  mkdirSync(output);
  const bin = join(output, 'bin'), runtime = join(output, 'runtime');
  mkdirSync(bin); mkdirSync(runtime);
  cpSync(node, join(bin, 'node'));
  assert.equal(checksum(ripgrep), '427bb7fe94b1042f31b2838d5f600644fec13eb6b5f0a562d22ed4b42a1f069f', 'Unexpected Darwin arm64 ripgrep binary');
  cpSync(ripgrep, join(bin, 'rg'));
  const git = '/Library/Developer/CommandLineTools/usr/bin/git';
  const gitBin = join(output, 'libexec');
  mkdirSync(gitBin);
  cpSync(git, join(gitBin, 'git'));
  mkdirSync(join(output,'git-templates'));
  writeFileSync(join(bin, 'git'), [
    '#!/bin/sh', 'root="$(dirname "$0")/.."', 'export GIT_CONFIG_NOSYSTEM=1 GIT_ATTR_NOSYSTEM=1',
    'export GIT_TEMPLATE_DIR="$root/git-templates"', 'exec "$root/libexec/git" "$@"', '',
  ].join('\n'), {mode:0o755});
  const python = '/Library/Developer/CommandLineTools/Library/Frameworks/Python3.framework/Versions/Current/bin/python3';
  writeFileSync(join(bin,'python3'), '#!/bin/sh\nexec "' + python + '" "$@"\n', {mode:0o755});
  for (const file of ['package-lock.json','package.json','register.mjs']) cpSync(join(linuxTools, 'runtime', file), join(runtime, file));
  const npm = resolve(dirname(node), '../lib/node_modules/npm/bin/npm-cli.js');
  execFileSync(node, [npm, 'ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: runtime, timeout: 180000, stdio: 'inherit' });
  const codec = join(runtime, 'node_modules/@steipete/ffmpeg-wasm-local');
  if (codecArchive) {
    mkdirSync(codec, { recursive: true });
    execFileSync('/usr/bin/tar', ['-xzf', codecArchive, '-C', codec], { timeout: 120000 });
  } else {
    execFileSync('python3', [fileURLToPath(new URL('./wasm.py', import.meta.url)), sandboxArchive, codec], { timeout: 120000 });
  }
  const codecs = join(output, 'codecs');
  cpSync(fileURLToPath(new URL('./codecs', import.meta.url)), codecs, {recursive:true});
  execFileSync(node, [npm, 'ci', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: codecs, timeout: 180000, stdio: 'inherit' });
  cpSync(join(linuxTools,'bin/image.mjs'), join(bin,'image-common.mjs'));
  cpSync(fileURLToPath(new URL('./image.mjs', import.meta.url)), join(bin,'image.mjs'));
  const wrappers = {
    clawpdf: '"$root/timeout.mjs" "$root/runtime/node_modules/clawpdf/dist/cli.js"',
    'sandbox-image': '"$root/timeout.mjs" "$root/bin/image.mjs"',
    'ffmpeg-wasm': '"$root/timeout.mjs" "$root/runtime/node_modules/@steipete/ffmpeg-wasm-local/lib/src/cli.js"',
    'ffprobe-wasm': '"$root/timeout.mjs" "$root/runtime/node_modules/@steipete/ffmpeg-wasm-local/lib/src/ffprobe-cli.js"',
    'sandbox-node': '--import "$root/runtime/register.mjs"',
    'sandbox-tsx': '--import "$root/runtime/node_modules/tsx/dist/loader.mjs" --import "$root/runtime/register.mjs"',
  };
  for (const [name,args] of Object.entries(wrappers)) {
    writeFileSync(join(bin,name), '#!/bin/sh\nroot="$(dirname "$0")/.."\nexec "$root/bin/node" ' + args + ' "$@"\n', {mode:0o755});
  }
  cpSync(fileURLToPath(new URL('./timeout.mjs', import.meta.url)), join(output,'timeout.mjs'));
  let manifest = { version: 1, nodeSha256: checksum(node), archiveSha256 };
  if (codecArchive) {
    const files = ['bin/node', 'bin/rg', 'bin/git', 'libexec/git', 'bin/python3', 'bin/image.mjs', 'bin/image-common.mjs',
      'runtime/register.mjs', 'timeout.mjs', 'runtime/package-lock.json', 'codecs/package-lock.json',
      ...Object.keys(wrappers).map(name => 'bin/' + name),
      'runtime/node_modules/@steipete/ffmpeg-wasm-local/dist/ffmpeg_g.wasm',
      'runtime/node_modules/@steipete/ffmpeg-wasm-local/dist/ffprobe_g.wasm'];
    const versions = directory => JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8')).dependencies;
    manifest = {
      version: 2, codecSha256, nodeVersion: '26.1.0', codecRevision: '6242c7c0e4414fb352ac810237ce0594ffc8ec16',
      gitVersion: execFileSync(git, ['--version'], {encoding:'utf8'}).trim(),
      ripgrepVersion: execFileSync(ripgrep, ['--version'], {encoding:'utf8'}).split('\n')[0],
      packageVersions: {...versions(runtime), ...versions(codecs)},
      files: Object.fromEntries(files.map(path => [path, checksum(join(output, path))])),
    };
  }
  writeFileSync(join(output,'manifest.json'), JSON.stringify(manifest,null,2)+'\n');
}
