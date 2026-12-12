# Jellyfish source provenance

The current Deep Sea sequence uses 16 reviewed shots from 12 native 4K Pexels originals. The final duration is 284.5 seconds (4:44.5), with two-second crossfades, including the closing-to-opening transition. No footage is redistributed by this source package. Obtain the originals from the listed pages under the [Pexels License](https://www.pexels.com/license/). The MIT license applies to original project code, not the footage.

The exact crops, trim ranges, grades, rates and source metadata are in [jellyfish-plan.json](jellyfish-plan.json). Hashes below refer to downloaded originals; source 26592990 requires the separately described genuine HLG-to-SDR conversion.

| Original filename | Creator | Source page | Original SHA-256 |
| --- | --- | --- | --- |
| `pexels-29700435.mp4` | ZanoXonaZ | [Pexels](https://www.pexels.com/video/mesmerizing-blue-jellyfish-gliding-underwater-29700435/) | `e25d7fbc119be104279239292fcfe7ba7fcb862e37f7bdd32d224d8422778d68` |
| `pexels-2731905.mp4` | Vova Kras | [Pexels](https://www.pexels.com/video/a-medusa-jellyfish-swimming-gracefully-underwater-2731905/) | `e648771595c9d6ffb32c31cdcf0ce6b6358bd4d1f9f6a59f880c8d8d483a1f16` |
| `pexels-13320123.mp4` | See provider page | [Pexels](https://www.pexels.com/video/medusa-in-water-13320123/) | `6f46c4187db09db658b2f2bc535dd3b4422700379a53d036cd35dc5501271ef3` |
| `pexels-17005173.mp4` | Huu Huynh | [Pexels](https://www.pexels.com/video/jellyfish-swimming-in-a-blue-ocean-17005173/) | `bb0bfc91b977b59bcab790dc69059ae69e9adb887396078cf0b3205bfd3a8021` |
| `pexels-30868941.mp4` | CESAR CASANOVA | [Pexels](https://www.pexels.com/video/mesmerizing-pink-jellyfish-in-underwater-ocean-scene-30868941/) | `a0086995c3943ed84170595b065dada7714d0cf0d9184130e87248cb4ba04612` |
| `pexels-36543993.mp4` | Alex Moliski | [Pexels](https://www.pexels.com/video/mesmerizing-jellyfish-gliding-underwater-36543993/) | `f66212183d517df9e1d9c4c6f6b7708af16f324cdd9b68de47a55c421e25cd73` |
| `pexels-26592990.mp4` | Sherlene Q | [Pexels](https://www.pexels.com/video/orange-jellyfish-swimming-26592990/) | `77b98b90b20288a7d7415ad73daccd1f7ccd32354e2773eb1ccbfecec36a1303` |
| `pexels-27303012.mp4` | Joao Pavese | [Pexels](https://www.pexels.com/video/27303012/) | `ca61377ce374141872665d844e0d2efded6affeecd5e7f37391115d956e8483b` |
| `pexels-12709622.mp4` | Fernando Sanchez Aranguren | [Pexels](https://www.pexels.com/video/close-up-of-jellyfish-12709622/) | `4a224fc89934cd2793dfa79b9d06a9939b5bb44ac4fd11fbeea7a1f56efc4bee` |
| `pexels-36543991.mp4` | Alex Moliski | [Pexels](https://www.pexels.com/video/mesmerizing-blue-jellyfish-in-underwater-ocean-36543991/) | `7936134593cc683b93dbb37965bcb367b8c27e1cb5161c8d9dfc52a93a340c05` |
| `pexels-11043106.mp4` | Diana | [Pexels](https://www.pexels.com/video/group-of-jellyfish-underwater-11043106/) | `c64224df49e57c59048e7af657a484ff0a8b64bacdd87f7787bc695170767a86` |
| `pexels-35149561.mp4` | Steven May | [Pexels](https://www.pexels.com/video/captivating-blue-jellyfish-underwater-35149561/) | `8e9b57f97e0ceb161f4716ea7362854e652f863e7dfd137996cdf55129c2db18` |

Official video-file endpoints are recorded in the plan. If a provider replaces a file or its bytes change, the hash check must stop the build; review the replacement instead of silently accepting it.

The original HDR conversion used Hable tone mapping from explicitly decoded BT.2020/HLG into BT.709 SDR, assuming a 1000-nit reference display and 100-nit SDR (`peak=10`). Its 3840 × 2160, 60000/1001 FPS FFV1 intermediate stores converted pixels losslessly; HDR-to-SDR conversion itself is not reversible. The published converter preserves that graph. It emits a local plan pinned to its own derived file hash because different FFmpeg builds can produce different FFV1 container bytes.

The retained production output hash was `6450164d5f33d27a6abd8a0fd475e5dead2edd0dd6b52607e22750f0cf3fb454`. That is historical output evidence, not a universal byte-identical output requirement. Source originals are unchanged and are verified before and after assembly.
