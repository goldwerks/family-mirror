# GTK fence registration timeline v4

Staged diagnostic only. No service, display, boot or system-library changes. Version 3 remains unchanged. The existing native resolution is retained.

This process-local LD_PRELOAD helper extends the v3 GDK/GTK/named-WebKit-source timeline. The five public wrappers and their signatures are unchanged. Only GSource named exactly "[WebKit] Fence monitor" is queried. After successful g_source_add_unix_fd, the existing ADD exit event is emitted first; a bounded read-only SYNC_IOC_FILE_INFO snapshot follows outside the original add interval. Original arguments, result and incoming/returned errno are preserved. Null tags and other sources do not trigger the new query. V3 removal-query code is byte-for-byte unchanged.

The first ioctl obtains the component count and records every byte of the fixed 32-byte sync_file_info.name, its status/count, and a monotonic snapshot event. At most eight component records are requested by a second ioctl. Oversized counts, count growth, mapping errors and ioctl failures are reported; no result is forced successful. Component object/driver names preserve all 32 bytes. There are no polls, fence waits, GL operations, fd ownership changes, ioctls that modify fences, or added background threads.

## Build and focused validation

Run: sh build.sh

Requires existing gcc, glib development headers, cairo headers and installed Linux UAPI headers. No package installation is performed. The mock test executable preloads only this helper and a synthetic forwarding stub; it creates no graphics work. Tests cover named-source filtering, original args/results/errno, null tag, count-first bounded8, first/second ioctl failures, zero/oversized/growing counts, active component records, exact non-NUL32-byte names, a fence signaling between the two ioctls, ADD-exit-before-query chronology, unchanged removal timing, and tag reuse.

The runtime helper links libc/loader only; GTK/GLib entry points resolve to the already loaded originals. The original public signatures are retained in timeline_abi.h. Installed Linux sync_file_info/sync_fence_info layouts are compile-time asserted as56/80bytes.

## Capture interface and decoder

Activation belongs to the parent runner. Use only a process-local preload and restore the normal service after the bounded test.

MIRROR_GTK_TIMELINE_DIR is unchanged. Without it, logs use /tmp/mirror-gtk-timeline-UID/timeline-PID.bin; the sandbox may give each process a private /tmp. Directory0700 and file0600 checks remain. Read sandbox-private output through /proc/PID/root/tmp before stopping that process.

Run: python3 decode.py /path/timeline-PID.bin

The binary header is MMGTK4 with the same40-byte header and96-byte event layout. V4 decoder also accepts MMGTK2/MMGTK3. Existing kinds1..9 retain their meaning. New kinds:
-10 registration_sync_file_query: fd, query_result, query_errno, query_ns, final file_status/fence_count, initial_file_info.
-11 registration_fence_component: fd, fence_index, fence_status, signal_ns, final file_status, obj_name32 and driver_name32.
-12 registration_fence_name: component index/name kind and the exact32-byte payload.
-13 registration_sync_file_name: the FIRST count-ioctl file name/status/count, before the optional detail ioctl.

The first snapshot initial_file_info includes text, hex, nul_terminated, length, potentially_truncated, snapshot_ns, file_status and fence_count. Its exact bytes are retained even if the second ioctl reports a newly signaled fence and different/generic name. Component32 structures likewise contain exact hex plus UTF-8 replacement text. Call/source/tag/fd and CLOCK_MONOTONIC timestamps permit bounded correlation.

## Interpretation limits

A query after registration may already see a signaled fence; this does not force an active snapshot. Name truncation occurs in the kernel before capture, so preserving32bytes does not restore a full identifier. A NUL at byte31 or no NUL is marked potentially_truncated. Even shorter text is not globally unique: use PID, fd lifetime, source/tag, time and component identity. Reject generic, truncated or mixed snapshot names as strong identity evidence.

SYNC_IOC_FILE_INFO does not wait for GPU completion, but it can allocate kernel memory and lazily publish an already-completed fence signal; it is not guaranteed strictly nonblocking. Record and assess query cost. Kernel signal time is not necessarily exact GPU retirement. Registration query_ns includes its first-name event recording and both ioctls, while detailed component event serialization follows that interval. Existing add-call timings exclude the registration snapshot. Ring logging remains bounded4096events with explicit drop counters,5-second on-call flushing and no timer thread. More events may fill a batch; inspect dropped counts before interpreting a capture.

The etnaviv submit result's userspace fence ID is not the dma_fence sequence number. A sync_file output fence commonly refers to a scheduler finished fence. This helper alone does not expose start-of-GPU execution.

The local hardware-tools copy intentionally contains source/docs/tests/manifests only, no ELF binaries or captured user data.
