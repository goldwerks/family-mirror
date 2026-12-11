This probe checks **real libepoxy dispatch**, with fake EGL/GLES2 providers. It does
not open a render node, create a real graphics context, submit work, or change any
service. The client remains linked against the installed `libepoxy.so.0`.

Build the helper separately with its compile-only `WM_TEST_ENABLE` flag, then run:

```sh
sh tests/run-epoxy-probe.sh /absolute/path/to/test-enabled-helper.so
```

The client uses typed `epoxy_*` public function-pointer data symbols (the exact
targets of libepoxy's `glFoo` header macros), avoiding a requirement to install
development headers. It verifies:

- The preload's data aliases point to its wrappers, distinct from real epoxy's
  original data slots; repeated calls do not overwrite the hook.
- Direct function and `eglGetProcAddress` routes forward to fake providers;
  repeated supported lookups remain wrapped, unknown functions pass through, and
  an unsupported function remains `NULL`.
- Counts, scalar arguments, untouched element-index pointer, return values and
  `errno` match the fake providers.
- Two context identities, failed make-current, switching back, unbinding and
  destruction are exercised for inspection in helper metadata.

Expected provider totals: six viewport calls, four draw-arrays calls, one
draw-elements call, two contexts created and destroyed. The script independently
checks metadata contains all five draws with context IDs A, A after failed binding,
B, A, and A. It checks viewport/FBO/program/texture/scissor state follows those
contexts, new context B starts with defaults instead of A's state, and unobserved
attachment dimensions remain unknown. No actual framebuffer or context is created.

This proves dispatch on the installed loader/epoxy combination. It does not prove
all live WebKit call paths are covered, or that live calls are error-free. Compare
live intercepted draw totals with independent submit metadata before interpreting
a real capture. The test-enabled helper is not for kiosk activation.

Source references: [libepoxy's generated public data pointers](https://github.com/anholt/libepoxy/blob/1.5.10/src/gen_dispatch.py#L641-L643),
[explicit GLES2-provider resolution](https://github.com/anholt/libepoxy/blob/1.5.10/src/dispatch_common.c#L716-L724).
