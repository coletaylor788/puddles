"""Copy the portable codec package from the CI-built sandbox image."""
import json
import shutil
import sys
import tarfile
from pathlib import Path, PurePosixPath

archive_path, destination = sys.argv[1:]
base = Path(destination)
prefix = PurePosixPath("opt/sandbox-tools/runtime/node_modules/@steipete/ffmpeg-wasm-local")
with tarfile.open(archive_path) as archive:
    manifest, = json.load(archive.extractfile("manifest.json"))
    for layer_name in manifest["Layers"]:
        with tarfile.open(fileobj=archive.extractfile(layer_name), mode="r|*") as layer:
            for entry in layer:
                path = PurePosixPath(entry.name)
                if prefix not in path.parents:
                    continue
                part = path.relative_to(prefix)
                if ".." in part.parts or part.name.startswith(".wh."):
                    raise ValueError("Unexpected codec layer path")
                if entry.isdir():
                    continue
                if not entry.isfile():
                    raise ValueError("Expected ordinary codec file")
                output = base / part
                output.parent.mkdir(parents=True, exist_ok=True)
                with output.open("xb") as target:
                    shutil.copyfileobj(layer.extractfile(entry), target)
if not all((base / name).is_file() for name in
           ["package.json", "lib/src/cli.js", "lib/src/ffprobe-cli.js", "LICENSE"]):
    raise ValueError("Sandbox image is missing the portable codec runtime")
