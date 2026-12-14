# Darwin workspace tools

The native builder installs the pinned npm dependencies and copies the Darwin arm64 executables directly. FFmpeg and FFprobe run from an independent, content-addressed WebAssembly dependency. Its archive includes the original upstream licenses. The archive is a build input separate from the application and both engine stores.

## Rebuild the codec

Use the [upstream build](https://github.com/openclaw/ffmpeg-wasm/tree/6242c7c0e4414fb352ac810237ce0594ffc8ec16) on macOS with Emscripten 6.0.11, GNU autoconf, automake, libtool, pkg-config, nasm and yasm available. Run from a fresh checkout of that exact revision. Set the build refs explicitly.

```sh
corepack pnpm install --frozen-lockfile --ignore-scripts
FFMPEG_VERSION=946fcce07b6dcd0331c8cc609192aeff5e1924f8 \
LAME_REF=2badea1974ae36cb8312afe99cff1e6b3b5decee \
LIBVPX_REF=6df3ec34557879fff673706f4a1d9fbd0f3a6f0e \
corepack pnpm build
corepack pnpm verify
python3 /path/to/puddles/packages/native-sandbox-tools/pack-codec.py "$PWD" /path/to/new/ffmpeg-wasm.tar.gz
shasum -a 256 /path/to/new/ffmpeg-wasm.tar.gz
```

The first standalone distribution was compiled on macOS and passed upstream verification. Its SHA-256 is `9bc5b4fd150c46fab38ef4827248ceecf06b0299aab610b2763d4bbfd69e1115`. Compiler or toolchain differences can change the bytes. Review a replacement dependency, run the installed media proofs and update its pin before using a new digest.
