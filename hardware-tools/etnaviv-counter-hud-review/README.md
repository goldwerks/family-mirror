# Existing etnaviv GPU-counter route

Read-only review, 2026-12-10. Target: Mesa 26.1.6, GTK 3.24.49, WebKitGTK 2.54.3, GC600 rev 4653, Linux 6.18. No activation, installation, service edit, or capture was performed for this review. The lower-impact HI_IDLE_STATE experiment takes priority; stop if it answers the question.

## Recommendation

Hidden Gallium HUD is the lowest-effort existing collector, **if it demonstrably records the context of interest**. The installed private `libgallium-26.1.6-1~bpo13+1.so` contains the HUD options and etnaviv counter names. No `perf`, `glxinfo`, `eglinfo`, `es2_info`, `apitrace`, `etnaviv_gpu_top`, or `gpu_top` executable was found on the mirror's PATH. Those checks did not create a graphics context.

First try software-only counters in the existing bounded harness. This establishes collection coverage without requesting hardware PMR sampling. Only proceed to hardware counters if the Web compositor is covered and the idle-state experiment leaves an actionable uncertainty.

## Exact hidden-HUD configuration

These are launch prefixes for the existing harness, **not commands to run alongside the active kiosk**. Use a fresh writable capture directory in the selected process's mount namespace. For example, the UI process can use a private directory under `/tmp`:

```sh
capture_dir=$(mktemp -d /tmp/mirror-hud-XXXXXX)
env GALLIUM_HUD='draw-calls,rs-operations,ctx-flushes' \
    GALLIUM_HUD_VISIBLE=false \
    GALLIUM_HUD_PERIOD=1 \
    GALLIUM_HUD_DUMP_DIR="$capture_dir" \
    /usr/local/lib/family-mirror/with-mesa-26.1.6.sh \
    /usr/bin/python3 -B /usr/local/lib/family-mirror/kiosk.py
```

The harness must provide the normal Cage/Wayland environment and automatic restoration. Do not change system-wide environment variables. Do not relax the WebKit sandbox to expose the output directory.

If coverage succeeds, the first hardware set is:

```sh
GALLIUM_HUD='hi-total-cycles,hi-idle-cycles'
GALLIUM_HUD_VISIBLE=false
GALLIUM_HUD_PERIOD=1
```

Keep the same launch prefix and dump directory setup. If useful, a separate second set can use:

```sh
GALLIUM_HUD='hi-total-read-bytes,hi-total-write-bytes,hi-axi-cycles-read-request-stalled,hi-axi-cycles-write-request-stalled,hi-axi-cycles-write-data-stalled'
```

Enumerate supported names first with `GALLIUM_HUD=help` on an existing short-lived EGL probe using the same Mesa wrapper. `help` prints support when a context is created; it does not terminate the application. Kernel-advertised domains/signals determine which Mesa queries exist. Other available source-defined groups include PE pixel counts, SH shader/pixel instructions, PA/SE/RA geometry activity, TX texture/cache activity, and MC requests. Do not assume every source-defined counter is useful or valid on this board without enumeration and a plausibility check. [Mesa counter definitions and discovery](https://github.com/chaotic-cx/mesa-mirror/blob/mesa-26.1.6/src/gallium/drivers/etnaviv/etnaviv_perfmon.c).

## HUD limitations

- `VISIBLE=false` skips drawing; collection continues. The HUD still allocates initialization resources and performs CPU bookkeeping. `PERIOD=1` controls output averaging, **not** query frequency. Queries still begin/end at each HUD recording boundary.
- Normal DRI HUD execution requires a flushed drawable with a back-left texture. It does not run at every `glFlush` or DRM submission. The GDK window context naturally reaches this path; WebKit's offscreen GBM/EGLImage compositor may not. A UI-only dump cannot answer Web compositor costs. [DRI flush hook](https://github.com/chaotic-cx/mesa-mirror/blob/mesa-26.1.6/src/gallium/frontends/dri/dri_drawable.c).
- `GALLIUM_HUD_SHARE=record_index,draw_index` supports recording a different context in the same share group. Recording-only contexts are sampled when unbound. This needs verified context indices and actual unbind activity; it cannot attach across processes. Do not guess indices. [HUD sharing](https://github.com/chaotic-cx/mesa-mirror/blob/mesa-26.1.6/src/gallium/auxiliary/hud/hud_context.c), [DRI unbind hook](https://github.com/chaotic-cx/mesa-mirror/blob/mesa-26.1.6/src/gallium/frontends/dri/dri_context.c).
- Dump files append values only: no PID, context ID, or timestamps. Names become `hi_total_cycles`, `draw_calls`, etc. Multiple processes or unshared contexts using one directory mix samples. Isolate attribution before interpreting. The directory must already exist and be writable inside each relevant namespace.
- Etnaviv leaves driver-query result mode at its default: HUD reports averages per completed recording interval, not bytes/second or GPU utilization percentages. The eight-query ring can drop data when results stay busy; inspect stderr. [HUD collection and averaging](https://github.com/chaotic-cx/mesa-mirror/blob/mesa-26.1.6/src/gallium/auxiliary/hud/hud_driver_query.c).

## Hardware support, attribution, and perturbation

Linux exposes domains according to GPU feature bits, not a GC600 revision whitelist. GC600 uses the normal HI total/idle-cycle registers; special alternate mappings apply to other models. These are global hardware registers, but PMR sampling brackets a submitting job. [Kernel counter definitions](https://github.com/torvalds/linux/blob/v6.18/drivers/gpu/drm/etnaviv/etnaviv_perfmon.c).

Mesa suspends each active query before flushing and resumes it afterward. Results sum paired POST minus PRE values, excluding inter-job gaps rather than sampling all GPU activity continuously. Counter reads are therefore associated with the queried context's submitted jobs, not the entire system, and cannot isolate individual draws within a job. Arithmetic is modulo 32 bits, including the final accumulated result and the multiply-by-eight byte counters. Keep query intervals short. [Mesa flush boundaries](https://github.com/chaotic-cx/mesa-mirror/blob/mesa-26.1.6/src/gallium/drivers/etnaviv/etnaviv_context.c), [PMR result implementation](https://github.com/chaotic-cx/mesa-mirror/blob/mesa-26.1.6/src/gallium/drivers/etnaviv/etnaviv_query_acc_perfmon.c).

Hardware queries are intrusive: kernel PRE/POST syncpoints stop the command frontend, perform worker-side reads, and restart execution. PRE disables module clock gating; POST restores it. The interval can include sampling/restart idle time and is not equivalent to the previous uninstrumented fence duration. Mesa's nominally nonblocking result query may flush pending work, and beginning a query allocates/zeros a result BO. Compare matched no-PMR controls and record cadence; avoid interpreting a counter-enabled run as baseline performance. [Kernel submission/syncpoints](https://github.com/torvalds/linux/blob/v6.18/drivers/gpu/drm/etnaviv/etnaviv_gpu.c), [Mesa query allocation/results](https://github.com/chaotic-cx/mesa-mirror/blob/mesa-26.1.6/src/gallium/drivers/etnaviv/etnaviv_query_acc.c).

## GL_AMD_performance_monitor alternative

Mesa exposes this API to GLES2 when the driver's capability is enabled; its symbol string is present in the installed binary, but runtime extension availability has not been queried here. With the target context current, existing `eglGetProcAddress` can resolve `glGetPerfMonitorGroupsAMD`, counter/group enumeration, `glGenPerfMonitorsAMD`, `glSelectPerfMonitorCountersAMD`, `glBeginPerfMonitorAMD`, `glEndPerfMonitorAMD`, `glGetPerfMonitorCounterDataAMD`, and deletion. [GLES extension table](https://github.com/chaotic-cx/mesa-mirror/blob/mesa-26.1.6/src/mesa/main/extensions_table.h), [Mesa API implementation](https://github.com/chaotic-cx/mesa-mirror/blob/mesa-26.1.6/src/mesa/main/performance_monitor.c).

This would require a new in-process, context-aware hook or a WebKit source change to bracket the desired frame; a separate utility cannot measure another process's context. Resolve the extension functions through the active EGL implementation, verify the runtime extension, enumerate IDs instead of hardcoding them, and identify the Web compositor context before use. Poll `GL_PERFMON_RESULT_AVAILABLE_AMD` with a bounded asynchronous ring; direct result retrieval uses waiting driver queries. Even availability checks retain the driver's possible flush side effect. This uses the same PMR machinery and perturbation as HUD, so it is not an intrinsically lighter sampler. No such hook was implemented.
