# Staged v2 validation

Compiled and tested on the mirror with existing gcc and private source headers. V1 remains unchanged. No activation in WebKit, the dashboard, or Cage was performed by this work.

- Twelve isolated submit/integration cases passed. These retain V1 passthrough, errno, failure, invalid-pointer, exclusion, output-fence, cap, and concurrency coverage. Added cases verify successful packet capture after fence queries and no packet capture on failed submits.
- Packet tests passed for exact permitted packet lengths, DRAW_2D's zero/256 convention, LOAD_STATE zero count and payload isolation, independent draw counts, unknown/LINK stop behavior, truncation, fresh unknown RS state, regular and inplace kicker writes, format/stride/window/clear extraction, known zero, FIXP invalidation, sixteen-detail bounds, invalid pointers, and the full64KiB limit.
- Actual shared-library loader test passed with fd=-1: result -9 and errno9 match the untraced call. This cannot submit GPU work. Writer output decoded correctly with a64-byte header and2088-byte record.
- Thirteen decoder tests passed locally and on the mirror, covering complete/partial/unavailable counts, independent known/null groups, unknown format IDs, detail drops, and read/parse timing.
- Two independent read-only reviews found no blocker. Both verified packet lengths against the staged Linux v6.18 validator, including DRAW_2D ignoring DATA_COUNT. Inplace kicker details require the separate interpretation caveat in README; a stored window is not automatically an inplace copy rectangle.

```text
6dec5299684ce49f9bc9eb4831b31c08a6b3035175c42ae6e3bde45b9448d876  etnaviv-submit-trace.c
0825eadc0a58c800b68832e04fd41e4e937c5f06779782000d3eba89735a92f1  packet-metadata.h
4d1ef6be9f2647b2a7726ee6b595f666096d0ded3f4df79fe88928a07fb7b59a  libmirror-etnaviv-submit-v2.so
9b3cd099089a99c48fbcc6f6449d7fa53a17e0b8c59b6b7cf1313f6e5c3009c0  reference/cmdstream.xml.h
299f4a6d5953ca708e5f9884c80af887d58386f6fd2ae51692c4455be32c05d0  reference/state_3d.xml.h
4cc0936916e9c4e100c9cdd2a0e6937ace36c355c17e15442840e079ed824d90  reference/etnaviv_cmd_parser.c
```

CPU-only loader trace: `/tmp/mirror-etnaviv-submit-tests-tJD7BO/mirror-etnaviv-submit-v2-9001.bin` on the mirror. Actual live stream coverage, completeness, overhead, and Ocean/Cyan comparison remain for root's controlled capture. Structural metadata alone does not measure GPU time per operation or establish that a copy is unnecessary.

Follow-up live validation completed on December 10, 2026: native Ocean and Cyan captures parsed all steady command streams without copy errors or lost records. Independent analysis matched 118/118 Ocean and 116/116 Cyan page fences, with summed metadata read/parse costs of approximately 0.125 and 0.153 ms per GTK update respectively. See `../../.verification/gpu-submit-capture-v2/independent-review.txt` and the GPU submission section of `../../MIRROR_DEVICE.md` for results and limits. The helper was removed from running processes after the bounded captures; it is not part of normal startup.
