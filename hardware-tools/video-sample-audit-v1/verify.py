#!/usr/bin/env python3
"""Run only on Linux with existing GStreamer runtime libraries; installs nothing."""
import json
import os
from pathlib import Path
import stat
import subprocess
import sys
import tempfile

build = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).parent / "build").resolve()
helper = build / "libmirror-video-sample-audit-v1.so"
root = Path(tempfile.mkdtemp(prefix="sample-audit-tests-", dir=build))
os.chmod(root, 0o700)
base = os.environ.copy()
base.pop("LD_PRELOAD", None)
for key in tuple(base):
    if key.startswith("MIRROR_VIDEO_SAMPLE_AUDIT"):
        base.pop(key)


def run(name, *, preload=True, enabled="1", mode=0o700,
        executable="WebKitWebProcess", args=(), seconds="180", link=False):
    directory = root / name
    directory.mkdir(mode=mode)
    os.chmod(directory, mode)
    output_path = directory
    if link:
        output_path = root / (name + "-link")
        output_path.symlink_to(directory, target_is_directory=True)
    env = base | {
        "MIRROR_VIDEO_SAMPLE_AUDIT": enabled,
        "MIRROR_VIDEO_SAMPLE_AUDIT_DIR": str(output_path),
        "MIRROR_VIDEO_SAMPLE_AUDIT_INTERVAL_MS": "1",
        "MIRROR_VIDEO_SAMPLE_AUDIT_SECONDS": seconds,
    }
    if preload:
        env["LD_PRELOAD"] = str(helper)
    result = subprocess.run([str(build / executable), *args], env=env,
                            capture_output=True, text=True, timeout=15)
    assert result.returncode == 0, (name, result.stdout, result.stderr)
    files = list(directory.glob("*.jsonl"))
    records = []
    for file in files:
        assert stat.S_IMODE(file.stat().st_mode) == 0o600, file
        assert file.stat().st_size <= 32768, file
        records.extend(json.loads(line) for line in file.read_text().splitlines())
    return files, records


assert not run("unpreloaded-control", preload=False)[0]
files, records = run("enabled")
assert len(files) == 1
assert records[0]["record"] == "header"
assert records[0]["max_samples"] == 14
assert records[0]["max_seconds"] == 180
assert records[0]["interval_ms"] == 1
assert records[0]["allocator_name"] == "unavailable-opaque-api"
samples = [r for r in records if r["record"] == "sample"]
assert len(samples) == 14, len(samples)
assert [r["sequence"] for r in samples] == list(range(1, 15))
assert sum(r["kind"] == "preroll" for r in samples) == 1
assert all(r["sink"] == "webkit-gl-video-appsink-0" for r in samples)
assert records[-1] == {"record": "stop", "reason": "sample-limit"}

# A caps feature alone must not turn SystemMemory into a positive DMA-BUF result.
system = samples[0]
assert "memory:DMABuf" in system["caps"]
assert system["memories"][0]["is_dmabuf"] is False
assert system["memories"][0]["known_types"]["SystemMemory"] is True
dma = next(r for r in samples if any(m["is_dmabuf"] is True for m in r["memories"]))
assert dma["kind"] == "sample"
assert dma["memories"][0]["known_types"]["DMABuf"] is True
assert dma["memories"][0]["size"] == 4096
assert any(r["caps"] is None and not r["buffer_present"] for r in samples)
large = next(r for r in samples if r["caps_truncated"])
assert len(large["caps"]) <= 1024
assert large["memory_count"] == 12 and large["memory_list_truncated"]
assert len(large["memories"]) == 8
assert all(r["allocator_name"] is None and r["video_meta"] is None for r in samples)

files, records = run("deadline", seconds="1", args=("deadline",))
assert len(files) == 1
deadline_samples = [r for r in records if r["record"] == "sample"]
assert len(deadline_samples) == 2, deadline_samples
assert all(r["elapsed_ns"] < 1_000_000_000 for r in deadline_samples)
assert not any(any(m["is_dmabuf"] is True for m in r["memories"]) for r in deadline_samples)

assert not run("disabled", enabled="0")[0]
assert not run("wrong-process", executable="NotWebKitWebProcess")[0]
assert not run("unsafe-directory", mode=0o755)[0]
assert not run("symlink-directory", link=True)[0]
print(json.dumps({"status": "PASS", "receipts": str(root), "checks": [
    "unpreloaded control", "real GstSample pointer/errno/reference lifecycle",
    "system-memory vs caps-only DMA-BUF", "actual DMA-BUF allocator classification",
    "NULL sample and empty caps/buffer fallback", "caps/memory-list/file bounds",
    "concurrent sample limit", "deadline", "opt-in", "exact process role",
    "owned 0700 directory", "symlink rejection", "0600 exclusive log"
]}, indent=2))
