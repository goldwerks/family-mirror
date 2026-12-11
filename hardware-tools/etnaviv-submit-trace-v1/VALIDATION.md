# Staged validation

Compiled on the mirror with its existing gcc and libc headers. No packages were installed. No library was loaded into the dashboard, WebKit, or Cage by this work.

- Ten isolated C test cases passed: exact passthrough and errno, failure, invalid pointer, unrelated command/size/null exclusions, no-OUT submissions, all OUT submissions beyond the first eight, eight-component bounds, signal-between-query snapshots, cap and concurrent first-state creation/reservations.
- Production shared-library loader test passed with fd=-1, so no GPU work was possible. The real libdrm call and traced call both returned -9 with errno 9. Decoded record had valid_flags=3, both copy errno fields zero, and query_skipped=2. This also exercised writer startup and normal-exit flushing.
- Seven Python decoder tests passed on both Windows and the mirror.
- `readelf -Ws` verified the installed private `libgallium-26.1.6-1~bpo13+1.so` and system `libgallium-25.0.7-2+deb13u1.so` both dynamically import `drmCommandWriteRead`.
- Exact UAPI compile-time assertions passed: submit struct72, sync_file_info56, sync_fence_info80. Trace format is header64 and record944.

```text
90786f662aa6c004479e8821de60688d85020fe30ad0dde7eca09fb485903d4d  etnaviv-submit-trace.c
a523e6258eb5124e1facf9efa5bef37bf7a7465e39d8e1657b78efa474f5fa0d  libmirror-etnaviv-submit-v1.so
```

CPU-only production loader trace: `/tmp/mirror-etnaviv-submit-tests-0eeFbI/mirror-etnaviv-submit-v1-7981.bin` on the mirror.

Live sandbox copying, actual submit coverage, active fence-name usefulness, and measured tracing overhead remain for root's controlled capture. Symbol import verification and synthetic tests do not establish those live results.
