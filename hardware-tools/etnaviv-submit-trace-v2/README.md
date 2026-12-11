# Bounded etnaviv packet metadata trace, v2

This is the final optional metadata classification pass. V1 is preserved. Building and testing this package does not activate tracing in WebKit, the dashboard, or Cage; root owns controlled captures.

V2 retains V1 submission and fence metadata and adds a bounded command-structure summary after successful submissions. It cannot measure GPU time per operation or prove that a copy is unnecessary. Comparing Ocean and Cyan at the same native resolution can identify shared draw/resolve patterns without changing display resolution or UI complexity.

## Scope and limits

- Interposes the verified dynamic `drmCommandWriteRead` boundary in Mesa 26.1.6 and system Mesa 25.0.7. Preserves original arguments, result, errno, and libdrm retries. Actual submit ABI is72 bytes.
- Every selected submit is recorded up to the cap, including failed calls and successes without output fences. All already-requested successful output FDs receive the existing bounded sync-file queries. No output FD is forced.
- Packet capture runs only after a successful submit with readable, unchanged stream pointer and length, after the existing fence queries. It reads at most64KiB with `process_vm_readv` on the current process. Read and parse costs are recorded separately. Failure, oversized length, malformed packet, unknown opcode, and changed request stream are explicit states.
- Packet lengths match Linux v6.18's etnaviv command validator. LOAD_STATE skips its complete payload and alignment; DRAW_2D uses its own count field, with zero meaning256. Only LOAD_STATE, DRAW_2D, DRAW_PRIMITIVES, DRAW_INDEXED_PRIMITIVES, DRAW_INSTANCED, NOP, and STALL are classified. Unknown opcodes, including LINK/CALL, stop parsing; the parser never guesses or scans ahead. Counts from interrupted parsing describe the valid prefix only.
- Only RS_CONFIG, source/destination stride, WINDOW_SIZE, and CLEAR_CONTROL are decoded. Both regular RS_KICKER and RS_KICKER_INPLACE writes are counted. Up to16 snapshots retain dimensions, format IDs, normalized tiling/layout flags, strides and clear modes; excess details are counted as dropped.
- State starts unknown for every submitted stream. Only registers written earlier in that stream become known. Missing/inherited state is decoded as null, never assumed zero. Known zero stays zero. FIXP writes to tracked configuration invalidate the affected known group rather than inventing converted values.
- A kicker count is a register-write count, not proof of a completed operation or its cost. The recorded region is the configured RS window, not automatically the display size or bytes copied. Inplace kicker semantics are distinct: previously written config/window values can be stale or unused for that operation, so its count is separate and its dimensions must not be treated as a copy rectangle without checking the emission path.
- No addresses, raw commands, shader data, pixels, colors, or pointed-to BO/relocation/PMR arrays are logged. No PMRs are attached, and no GPU waits or flushes are added. Safe-copy denial remains explicit; sandbox policy is unchanged.

## Output

Default file: `/tmp/mirror-etnaviv-submit-v2-PID.bin`. `MIRROR_ETNAVIV_TRACE_DIR` selects an existing directory. Exclusive creation preserves old evidence.

`MIRROR_ETNAVIV_TRACE_FLUSH_MS` defaults to5000 (range50–60000). A separate writer batches records; submit threads perform no log file I/O. `MIRROR_ETNAVIV_TRACE_MAX_RECORDS` defaults to8192 (range16–32768). Once full, later selected submissions pass through without added reads or queries. Normal exit flushes; forced termination may lose the last batch. Allow a writer interval before collecting, including through the sandbox process's mount namespace if needed.

The binary is little-endian: one64-byte `ETNASV2\0` header and2088-byte records. The original944-byte V1 field prefix is followed by1144 bytes of packet metadata. Components remain80 bytes and RS details64 bytes. Header counters distinguish selected calls from capacity drops; in-flight reservations can also temporarily exceed serialized rows.

`python3 decode-submit.py trace.bin` emits JSONL. Packet fields are under `packet_metadata`, including `counts_scope`, separate read/parse durations, known/null groups, complete/prefix counts, and detail drops. Fence names retain all32 ABI bytes, with explicit truncation information. Names are not universally unique; `req.fence` is not necessarily a dma_fence sequence number.

## Build and validation

Run `sh build-and-test.sh` using the mirror's existing gcc. It performs12 isolated submit/integration cases, packet parser tests, a real-loader test with fd=-1, and13 decoder tests. The invalid-fd loader cannot submit GPU work. Production loading is not part of the build script.

Sources are privately staged with original licenses in `reference/` and `headers/`:

- Mesa26.1.6: `https://raw.githubusercontent.com/chaotic-cx/mesa-mirror/mesa-26.1.6/src/etnaviv/hw/cmdstream.xml.h`
- Mesa26.1.6: `https://raw.githubusercontent.com/chaotic-cx/mesa-mirror/mesa-26.1.6/src/etnaviv/hw/state_3d.xml.h`
- Linuxv6.18: `https://raw.githubusercontent.com/torvalds/linux/v6.18/drivers/gpu/drm/etnaviv/etnaviv_cmd_parser.c`
- The72-byte submit UAPI headers are the same exact Mesa26.1.6 headers retained in V1.
