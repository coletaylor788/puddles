"""Pack the pinned upstream FFmpeg WASM build as an independent runtime input."""
import argparse
import gzip
import tarfile
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument("build", type=Path)
parser.add_argument("output", type=Path)
args = parser.parse_args()
with args.output.open("xb") as file, gzip.GzipFile(filename="", fileobj=file, mode="wb", mtime=0) as compressed:
    with tarfile.open(fileobj=compressed, mode="w|", format=tarfile.USTAR_FORMAT) as archive:
        for name in ["LICENSE", "dist", "lib", "package.json"]:
            component = args.build / name
            if component.is_symlink():
                raise ValueError(f"Unexpected codec link {component}")
            if not component.exists():
                raise FileNotFoundError(component)
            for path in sorted(component.rglob("*")) if component.is_dir() else [component]:
                if path.is_symlink() or not (path.is_dir() or path.is_file()):
                    raise ValueError(f"Unexpected codec entry {path}")
                if path.is_file():
                    entry = tarfile.TarInfo(path.relative_to(args.build).as_posix())
                    entry.size = path.stat().st_size
                    entry.mode = 0o644
                    with path.open("rb") as source:
                        archive.addfile(entry, source)
