# Bounded etnaviv submission completion observation

This diagnostic supplements the existing submit and GTK timeline traces. It
observes the returned etnaviv fence ID for **every successful selected submit**,
including GTK and Cage jobs that did not request an output sync-file FD. It
does not alter the submitted commands, flags, original arguments, return value,
or errno. It does not issue GL calls, PMRs, blocking GPU waits, fence exports,
pixel reads, or command-stream reads.

The helper duplicates the submitting DRM file descriptor using
`F_DUPFD_CLOEXEC`, stores the returned fence ID and GPU pipe, and asynchronously
queries `DRM_IOCTL_ETNAVIV_WAIT_FENCE` with `ETNA_WAIT_NONBLOCK`. A fixed-size
pending pool and record/time limits bound its lifetime and memory/FD use.
The admission mutex only protects acceptance and shutdown; no submission,
query, FD duplication, or file write occurs under that mutex.

## Build and focused tests

Use the mirror's existing Linux compiler. Do not install host tools or rebuild
the kernel/Mesa for this diagnostic.

```sh
gcc -std=c11 -O2 -fPIC -shared -Wall -Wextra -Werror -o libmirror-etnaviv-completion-v1.so completion-trace.c -ldl -pthread
gcc -std=c11 -O2 -Wall -Wextra -Werror -o test-completion test-completion.c -ldl -pthread
./test-completion
python3 test-decoder.py
```

The 11 C cases cover busy-to-ready, ready-first, query/dup/metadata/submit
failures, pending/record limits, deadline cleanup, forwarding and errno, and a
producer in the original ioctl while the worker attempts to close admission.
The decoder tests validate framing and conservative completion bounds.

## Capture interface

Root owns deployment and the temporary, automatically restored capture service.
Place this helper first in the `LD_PRELOAD` chain, followed by the existing
submit helper. The latter's original timestamps are the preferred submit-call
timing; the outer completion wrapper includes the inner helper's metadata work.

| Variable | Default | Allowed range |
| --- | ---: | ---: |
| `MIRROR_ETNA_COMPLETION_DIR` | `/tmp` | Existing writable directory |
| `MIRROR_ETNA_COMPLETION_POLL_US` | 2000 | 1000–20000 |
| `MIRROR_ETNA_COMPLETION_SECONDS` | 60 | 1–120 |
| `MIRROR_ETNA_COMPLETION_MAX_RECORDS` | 4096 | 1–16384 |
| `MIRROR_ETNA_COMPLETION_MAX_PENDING` | 64 | 1–256 |

The binary file is `mirror-etnaviv-completion-v1-<PID>.bin`, created with mode
0600 and exclusive/no-follow flags. Each completed or censored record is written
as it becomes available; aggregate header counters refresh every 250 ms. A live
copy can have a slightly older header than its final records. A partial record
or a header claiming more records than copied is rejected. Metadata include only
process/fence identifiers, submit sizes/counts, and timing/status; no pointers,
GPU addresses, raw commands, shaders, pixels, calendar data, or credentials.

```sh
python3 decode.py /path/to/mirror-etnaviv-completion-v1-*.bin --output completion-decoded.json
```

Join each record to the existing submit trace using **PID + GPU pipe + returned
fence ID**. Check uniqueness and matching submit metadata, not timestamp
proximity alone. Sampling all three participating processes is necessary to
interpret completion order; report missing roles and unmatched records.

## Kernel semantics and interpretation

Verified against upstream Linux v6.18:

- [UAPI](https://github.com/torvalds/linux/blob/v6.18/include/uapi/drm/etnaviv_drm.h): every successful `GEM_SUBMIT` returns a fence ID; `ETNA_WAIT_NONBLOCK` is bit 0.
- [WAIT_FENCE ioctl](https://github.com/torvalds/linux/blob/v6.18/drivers/gpu/drm/etnaviv/etnaviv_drv.c#L358): NONBLOCK replaces the timeout pointer with NULL.
- [Query implementation](https://github.com/torvalds/linux/blob/v6.18/drivers/gpu/drm/etnaviv/etnaviv_gpu.c#L1265): the NULL-timeout branch only tests `dma_fence_is_signaled`, returning zero or `-EBUSY`. No blocking wait or PM wake occurs on this path. A missing/retired ID also returns zero.
- [Scheduler](https://github.com/torvalds/linux/blob/v6.18/drivers/gpu/drm/etnaviv/etnaviv_sched.c): the GPU-global cyclic 32-bit ID names the scheduler's finished fence, not a GPU-start marker.

For a known successful submit observed busy then ready, the conservative
completion/retirement interval is **last busy ioctl ENTRY through first ready
ioctl EXIT**. Do not use busy EXIT as a lower bound: the fence may signal after
the internal check but before that syscall returns. A ready-first result gives
only an upper bound; it does not establish that an ID was still present when
sampled. FD duplication preserves the DRM file lifetime, **not** the fence's
xarray entry. Stop/reject interpretation across GPU reset/rebind, errors, or
ambiguous cyclic-ID reuse. The ioctl does not expose `dma_fence.error`, so a
zero result is not proof that the rendered job succeeded.

These are per-job completion bounds, **not execution durations**. Submit-to-ready
includes queueing and dependencies. Do not sum overlapping jobs' latencies.
Compare strict completion order and whether the WebProcess job remains pending
after preceding GTK/Cage jobs have completed. Inter-completion gaps can contain
idle scheduling time, delayed interrupt processing or other unobserved work.

Run a matched capture without this helper to quantify perturbation. Report
per-role query count and total/max query duration, actual max polling gap,
duplication and pre/post-wrapper costs, bracket widths, drops, errors, and
ready-first/censored counts. The nominal 2 ms interval is not a guarantee.
Compare bracket endpoints to existing exact WebProcess sync-file timestamps
where available. Aggregate global idle-state samples cannot replace this
per-role completion information.
