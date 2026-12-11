# WebKit EGL/GLES2 metadata capture

This temporary diagnostic records the original application's GL operations and
requested state. It adds **no GL queries, draws, fences, flushes, waits, counter
queries, framebuffer reads, or modified drawing arguments**. Production logging
is restricted to an executable named `WebKitWebProcess`. It targets the mirror's
confirmed native EGL/GLES2 stack; it is not a general GLX/desktop-GL interposer.

## Build and coverage check

Use the mirror's existing compiler; no desktop installation is required.

```sh
gcc -std=c11 -O2 -fPIC -shared -Wall -Wextra -Werror -o libmirror-webkit-gl-metadata-v1.so gl-metadata.c -ldl -pthread
gcc -std=c11 -O2 -fPIC -shared -Wall -Wextra -Werror -DWM_TEST_ENABLE -o libmirror-webkit-gl-metadata-test.so gl-metadata.c -ldl -pthread
sh tests/run-epoxy-probe.sh /absolute/path/to/libmirror-webkit-gl-metadata-test.so
```

`WM_TEST_ENABLE` bypasses only the executable-name filter and must never be used
for a live capture. The probe links the installed real libepoxy to private fake
EGL/GLES providers, without opening the GPU. It verifies ordinary symbols,
libepoxy function-pointer data aliases, supported/unknown/NULL proc lookup,
unchanged arguments and errno, repeated calls, context switching, and a failed
context bind. Its log checker verifies five draws in context order A,A,B,A,A.
Both variants were built with warnings treated as errors and the probe passed.

Libepoxy can resolve core GL functions using explicit library handles, bypassing
ordinary preload functions. This helper therefore exports both normal entry
points and the corresponding `epoxy_gl*`/`epoxy_egl*` data symbols, and wraps
supported `eglGetProcAddress` results. Real implementations are resolved from
explicit EGL/GLES provider handles. It never invokes libepoxy's lazy resolver,
which could overwrite an interposed data alias. Unsupported proc names remain
NULL; unknown supported names are returned unchanged. Captures must still prove
coverage on the live browser by comparing GL records and original GPU submits.

## Bounded capture interface

The capture runner manages deployment, matched controls, and automatic restoration. Preload the
production library before the existing completion/submit helpers so the original
`drmCommandWriteRead` chain remains observable. Other preloaded EGL/GLES processes
use forwarding wrappers but produce no metadata log; compare perturbation rather
than assuming zero overhead.

| Environment variable | Default | Maximum |
| --- | ---: | ---: |
| `MIRROR_WEBKIT_GL_META_DIR` | `/tmp` | Existing writable directory |
| `MIRROR_WEBKIT_GL_META_SECONDS` | 90 | 120 |
| `MIRROR_WEBKIT_GL_META_MAX_RECORDS` | 12000 | 32000 |

The log is `mirror-webkit-gl-metadata-v1-<PID>.jsonl`, created exclusively with
mode 0600. An asynchronous writer drains bounded records and emits coverage/error
summaries. At the deadline it closes admission, drains already accepted records,
writes a final summary and exits. Context/object tables are bounded; exhaustion,
record drops, formatting failures, read failures and I/O errors invalidate
claims of complete coverage. Collect a drained log when possible;
a copied partial tail must be identified explicitly.

## What is recorded

- Draw call entry/exit times, PID/TID, synthetic context/share-group IDs, program,
  framebuffer, viewport/scissor, blend functions/equations, color mask, bound
  texture-unit masks, and observed attachment dimensions/formats/sample counts.
- Clear, texture-copy and framebuffer-blit calls with masks and rectangle metadata.
- Original successful etnaviv submits with returned GPU pipe/fence IDs, flags,
  stream size and BO count. Join them to existing traces by PID + pipe + fence.
- Shader-source fingerprints and coarse lexical flags. Source is safely read
  with a 64 KiB cap, hashed, and discarded. No source text, binary shader payload,
  raw vertex/uniform data, GPU addresses, pixel data or calendar text is logged.

GPU submission can occur inside a GL call. Use `entry_ns`/`exit_ns` to identify
these straddling calls; do not blindly assign post-call records to the next job.
The metadata snapshot represents the application's requested state after the
call. No `glGetError` or other state query is issued, so invalid application calls
could make shadow state inaccurate. The probe tests forwarding, not every driver
error path.

`known` bits are: viewport=1, scissor rectangle=2, blend enable=4, scissor
enable=8, program=16, framebuffer=32, blend function=64, blend equation=128,
color mask=256, active texture unit=512. Newly observed existing contexts can
have unknown state; `context_created` distinguishes an intercepted creation.
Texture binding knowledge is separate in `texture2d_known_units` and
`external_known_units`. A bound external-OES texture does not prove the current
shader samples it.

Attachment `target_known` bits are width=1, height=2, format=4, samples=8.
`target_format_kind` is 1 for a GL enum and 2 for an imported DRM fourcc. Unknown
fields must not be interpreted as zero/default. Nonzero mip attachment levels
clear width/height knowledge. EXT/IMG multisample attachment samples are separate
from storage samples; check `attachment_samples_known`. Object deletion and new
context IDs prevent straightforward reuse of stale metadata; cross-context
deferred deletion can conservatively leave metadata unknown.
An EGL context destroyed while still current on another thread is conservatively
marked retired: later draws there become context 0/unknown until another observed
bind. A submit can retain that retired synthetic ID; it is an attribution label,
not evidence of known draw state.

Shader flags are external-OES declaration=1, sampler2D declaration=2, `sk_`
identifier=4, discard=8, derivatives=16, pow=32, incomplete source=0x80000000.
These are lexical hints, not shader cost estimates. A zero source hash means
unknown, including program-binary/cache paths; it does not mean a simple shader.
Program-binary installation invalidates previous source metadata.

## Interpretation limits

A full viewport/scissor and six vertices **do not prove a full-screen draw**:
geometry and uniforms are deliberately not recorded. Treat their intersection
with a known target as a coverage upper bound. CPU call duration is not GPU draw
time. Command count, shader fingerprint and sample count can identify candidate
passes for a targeted experiment, but cannot assign the remaining GPU latency to
one shader without further evidence. Keep the original resolution throughout.
