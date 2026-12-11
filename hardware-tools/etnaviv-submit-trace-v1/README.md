# Bounded etnaviv submission trace, v1

Staged diagnostic only. This package does not install software, edit services, restart a browser, or activate tracing in the mirror dashboard or Cage.

The exact Mesa 26.1.6 `src/etnaviv/drm/etnaviv_cmd_stream.c` submit path calls `drmCommandWriteRead(fd, DRM_ETNAVIV_GEM_SUBMIT, &req, sizeof req)`. Both installed Gallium libraries (private 26.1.6 and system 25.0.7) dynamically import that symbol. The helper interposes this boundary, not the raw ioctl, so libdrm's existing retries and argument handling remain intact. The real tagged UAPI header describes a **72-byte** submit struct; compile-time checks also verify the sync-file ABI. Live matching still needs confirmation from actual trace records.

All selected submit calls are retained up to the cap: successes without output fence FDs, successes with output FDs, and failures. The original arguments, return value, and errno are preserved. Input/output metadata contains fence ID, flags, fence_fd, pipe, execution state, stream byte count, and BO/relocation/PMR counts. No pointed-to command, BO, relocation, PMR, shader, or pixel data is read or logged. No PMRs are attached and no output fence FD is requested or forced.

For every successful selected submission that already returns an output FD, the helper immediately queries `SYNC_IOC_FILE_INFO`: first the file header, then up to eight components. Both snapshots are retained because a fence can signal between these calls. A larger component count is reported without allocating an unbounded array. Exact 32-byte names, statuses and signal timestamps are recorded. Names can truncate or become generic after signaling; they are not universally unique. The returned `req.fence` is a userspace fence ID, **not necessarily the dma_fence sequence number**. A final short submission can depend on earlier costly submissions, so fence ownership alone does not attribute all delay to that final job.

The trace uses `CLOCK_MONOTONIC` for submit entry/exit and query timestamps. Entry/exit wrap only the original libdrm function. The trace's safe request snapshots use `process_vm_readv` on the current process: invalid pointers remain normal kernel failures rather than tracer crashes. If WebKit seccomp denies this operation, valid_flags and copy errno fields explicitly report unavailable metadata; the tracer does not relax sandbox policy or fall back to unsafe dereferences. Live capture must check these fields. Query overhead is recorded; no GPU waits or flushes are added.

Output contract:

- `/tmp/mirror-etnaviv-submit-v1-PID.bin` by default. `MIRROR_ETNAVIV_TRACE_DIR` selects an existing directory. Files use exclusive creation and do not overwrite older evidence.
- `MIRROR_ETNAVIV_TRACE_FLUSH_MS`: default 5000, range 50–60000. A separate writer batches records; submission threads perform no log file I/O.
- `MIRROR_ETNAVIV_TRACE_MAX_RECORDS`: default 8192, range 16–32768. Memory is capped and later selected calls pass through without additional queries. Header counters report selected calls and dropped records.
- One 64-byte little-endian header (`ETNASV1\0`), then fixed 944-byte records. No trailer. Names retain all 32 ABI bytes. A normal process exit flushes buffered records; forced termination can lose the last batch. Collect the live file after the writer interval, including through the process's mount namespace when necessary.
- A child that uses the hook after fork creates its own process-local state and writer. Reservation order is separate from concurrent entry/exit time order; PID/TID/DRM FD are retained.

`decode-submit.py trace.bin` emits JSONL. `build-and-test.sh` compiles with existing gcc/system libc headers plus the privately staged exact Mesa UAPI headers, runs synthetic passthrough/scope/query/concurrency tests, and loads the library into a disposable test process with **fd=-1**. This test cannot submit GPU work. It does not activate tracing in the browser or compositor.

Command-class counts are deliberately unavailable in this first version. Correct Vivante packet parsing must handle variable packet lengths, alignment and nested control flow; raw LOAD_STATE payloads can resemble opcodes. Coarse submit counts and byte sizes are safe metadata and should guide whether further parsing is needed.

Vendored header source: `https://raw.githubusercontent.com/chaotic-cx/mesa-mirror/mesa-26.1.6/include/drm-uapi/`. Original licenses are retained. SHA256:

```text
63226644e8c128a5738b53629a7d33382423c9a759018acfe04c0828c411e860  etnaviv_drm.h
1617ef3ed0c0ceb7c1d37f828d529306478313c4363c0d6d597e11503e025f07  drm.h
6f1e99012854f40c59e62ba9ab031aa6e0f7354f41f25d0a9d23e6dfc6bd370b  drm_mode.h
```
