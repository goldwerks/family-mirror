# Read-only etnaviv counter capability enumeration

This is discovery only. It opens one DRM render node with O_RDONLY, verifies its character-device major/minor and driver name, then uses only DRM_IOCTL_VERSION, GET_PARAM, PM_QUERY_DOM, and PM_QUERY_SIG. It does not submit commands, allocate/map GPU buffers, attach PMRs, sample counters, access MMIO, wait on fences, or change services. Normal DRM file bookkeeping still occurs when opening/closing a node.

## Build and mock checks on the mirror

```sh
sh build-and-test.sh
```

Uses existing gcc and Python3. The build first checks pkg-config for libdrm headers; when unavailable, it uses the existing private headers at ../etnaviv-submit-trace-v2/headers. That sibling directory must retain drm.h and its referenced headers. If neither source is available, the build stops with an explicit error. No package installation. The synthetic test replaces open/fstat/ioctl/close and never touches a device. Its cases cover read-only flags, ioctl allowlist, sentinel termination, non-progressing iterators, query failures, bounded EINTR retry, escaped and unterminated names, wrong driver, and rejection of primary rather than render nodes. Compilation and execution are delegated to the parent; this package was initially staged on Windows.

## Run once, with the normal kiosk left running

```sh
./counter-caps /dev/dri/renderD128 > counter-caps.json
```

Exit0 means at least one GPU pipe and complete domain/signal enumeration. Exit1 preserves fatal/partial failures in JSON. Unsupported optional identity parameters are individually reported and do not invalidate otherwise complete counter enumeration. Missing pipes return ENXIO and are expected. A first PM_QUERY_DOM EINVAL may mean the driver reports no domains; it is retained as an explicit error, not silently treated as proof of support. No privilege escalation or fallback to write access occurs.

Limits:4pipe indices,32domains per pipe,256signals per domain,4096total ioctl attempts, and at most3attempts for an interrupted query. Domain0xff and signal0xffff are normal end sentinels. Non-progressing iterators, inconsistent advertised signal counts, and limits are reported. Every name is length-bounded64bytes and JSON-escaped; missing NUL termination is explicit.

The JSON lists model/revision/feature and other identity fields, domain IDs, signal IDs/names and advertised counts. The summary's CYCLE/IDLE/STALL matches classify names only; no counter values are read. Available names do not establish correct sampling, units, wraparound behavior, or any busy/wait result.

## Exact source references

- Linuxv6.18 UAPI: https://raw.githubusercontent.com/torvalds/linux/v6.18/include/uapi/drm/etnaviv_drm.h
- Query entry points and render permission: https://raw.githubusercontent.com/torvalds/linux/v6.18/drivers/gpu/drm/etnaviv/etnaviv_drv.c (PM_QUERY_DOM/SIG and ioctl table)
- Static domain/signal tables and iterator handling: https://raw.githubusercontent.com/torvalds/linux/v6.18/drivers/gpu/drm/etnaviv/etnaviv_perfmon.c (num_pm_domains, etnaviv_pm_query_dom, etnaviv_pm_query_sig)

The copied etnaviv_drm.h comes unchanged from the existing etnaviv-submit-trace-v2/headers directory; provenance is retained in manifest.json. Compiled UAPI layout checks require16-byte parameter,72-byte domain and76-byte signal structs, including signal-name offset10. The query handlers select static tables from cached GPU identity; the separate hardware-sampling functions in perfmon.c are not called by these query ioctls.

For GPUs exposing the3D domains, the upstream HI table includes TOTAL_CYCLES, IDLE_CYCLES and AXI read-request/write-request/write-data stall signals, plus other domains for pipeline and texture/cache activity. The tool reports what this actual kernel/node exposes; it does not assume the GC600 has functioning counters merely because these names exist upstream.
