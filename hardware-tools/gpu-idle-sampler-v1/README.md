# Bounded GPU idle-status sampling

This temporary collector reads the existing `/sys/kernel/debug/dri/0/gpu` status file. It does not submit GPU commands, attach performance-monitor requests, write registers, change resolution or change boot configuration. It is not installed in normal startup.

The kernel's debugfs read is not free: it resumes each GPU, reads status, polls DMA state up to 500 iterations per GPU, and postpones autosuspend. This can affect the workload. Native-resolution captures therefore use identical tracing with an unsampled control, and measure read duration plus frame/fence timing.

`sample-idle.py` samples nominally every 40 ms (25 Hz), with deterministic 20% jitter to reduce phase locking. It stores monotonic read-entry/read-exit timestamps and parsed model, raw idle mask and printed non-idle block names. It discards addresses, command words and the misleading-at-idle DMA diagnostic sentence. The kernel's printed block names already account for absent hardware blocks. FE/MC-only activity is kept separate, matching the kernel's rendering-idle distinction.

All read/parse errors are explicit. Three consecutive failures, 4,000 samples or 120 seconds end collection. Samples remain in memory until stop; a bounded join reports any incomplete thread shutdown. No read with an error or uncertain shutdown should be treated as evidence of idle activity.

For correlation, retain only samples whose entire read bracket falls inside an exactly matched submission-return to kernel-fence-completion interval. Report coverage per interval and across early/middle/late phases. The result is sampled **global GPU occupancy**, not a per-job execution timer, proof of useful shader work or a separation of computation from memory stalls. GPU work from other contexts may occupy the interval.

CPU-only parser validation:

```sh
python3 test-parser.py
```

The controlled capture uses `.verification/run-gpu-idle-capture-v1.py`, a variant of the established automatic-recovery harness. It restores the previous style and normal kiosk service after control or sampled runs.

Source references: [Linux 6.18 GPU debugfs and runtime-idle logic](https://github.com/torvalds/linux/blob/v6.18/drivers/gpu/drm/etnaviv/etnaviv_gpu.c#L892), [debugfs enumeration of each GPU](https://github.com/torvalds/linux/blob/v6.18/drivers/gpu/drm/etnaviv/etnaviv_drv.c#L210).
