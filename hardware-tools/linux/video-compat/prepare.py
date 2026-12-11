"""Prepare pinned sources/headers in a private Linux ARM64 build directory."""
import argparse
import hashlib
import json
import platform
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import urllib.request


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def verify(path, expected):
    if digest(path) != expected:
        raise RuntimeError(f"SHA256 mismatch: {path}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("component", choices=("meta-probe-v1", "h264-flush-v1"))
    args = parser.parse_args()
    if platform.system() != "Linux" or platform.machine() not in ("aarch64", "arm64"):
        parser.error("Preparation is for Linux ARM64 only; do not run it on the Windows desktop.")
    if sys.version_info < (3, 12):
        parser.error("Python 3.12+ is required for safe tar extraction.")
    if not shutil.which("dpkg-deb"):
        parser.error("The existing dpkg-deb tool is required; no packages are installed by this script.")

    root = Path(__file__).resolve().parent
    manifest = json.loads((root / "manifest.json").read_text())
    target = root / args.component
    if args.component == "h264-flush-v1" and (target / "source").exists():
        parser.error("The H264 source directory already exists. Use a fresh private build copy.")
    for relative, expected in manifest["source_files"].items():
        verify(root / relative, expected)

    downloads = target / "downloads"
    headers = target / "headers"
    downloads.mkdir(exist_ok=True)
    headers.mkdir(exist_ok=True)
    names = manifest["components"][args.component]["downloads"]
    for name in names:
        record = manifest["downloads"][name]
        destination = downloads / name
        if not destination.exists():
            print(f"Downloading {name}", flush=True)
            with urllib.request.urlopen(record["url"], timeout=30) as response:
                data = response.read()
            if hashlib.sha256(data).hexdigest() != record["sha256"]:
                raise RuntimeError(f"Download SHA256 mismatch: {name}")
            destination.write_bytes(data)
        verify(destination, record["sha256"])
        if name.endswith(".deb"):
            subprocess.run(["dpkg-deb", "-x", str(destination), str(headers)], check=True)

    if args.component == "h264-flush-v1":
        source = target / "source"
        source.mkdir()
        for name in names:
            if name.endswith(".tar.xz"):
                with tarfile.open(downloads / name) as archive:
                    archive.extractall(source, filter="data")
        tree = source / "gst-plugins-bad-1.26.2"
        with (target / "h264-flushing.patch").open("rb") as patch:
            subprocess.run([
                str(headers / "usr/bin/patch"), "--batch", "--forward", "--fuzz=0",
                "-p3", "-d", str(tree),
            ], stdin=patch, check=True)
        verify(tree / "sys/v4l2codecs/gstv4l2codech264dec.c",
               manifest["source_files"]["h264-flush-v1/gstv4l2codech264dec.c"])
    print(f"Prepared {target}; no packages installed or services changed.")


if __name__ == "__main__":
    main()
