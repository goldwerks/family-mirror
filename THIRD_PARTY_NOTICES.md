# Third-party notices

Original FamilyMirror code is licensed under the [MIT License](LICENSE), copyright 2026 goldwerks. That license does not replace notices or licenses in vendored upstream files and does not license third-party stock footage.

| Component | Included material and license |
| --- | --- |
| Cage 0.2.0 | Modified source under `hardware-tools/linux/live-dashboard-v1/cage-source/`; retain its [MIT license and copyright](hardware-tools/linux/live-dashboard-v1/cage-source/LICENSE). The parent README identifies the exact upstream revision and FamilyMirror changes. |
| WebKitGTK 2.54.3 | Two exact upstream source files used to document the repaint correction. Their full BSD-style copyright, conditions and disclaimers remain in each file; [source provenance](hardware-tools/linux/live-dashboard-v1/webkit-software-fix/upstream/source-download.json) records URLs and hashes. No WebKit binary is bundled. |
| GStreamer 1.26.2 | The H.264 decoder source and scoped backport retain the original LGPL notice. The upstream [LGPL 2.1 text](licenses/GStreamer-LGPL-2.1.txt) is included, together with the existing [source/download manifest](hardware-tools/linux/video-compat/manifest.json). No plugin binary is bundled. |
| DRM and etnaviv reference headers | Diagnostic helpers retain public upstream header copyright and permissive license text in the files. Do not remove contributor notices when reusing them. |
| Mesa and Debian packages | Download/manifests and process wrappers only. Extracted package binaries, debug symbols and full driver trees are not bundled. Official package URLs, hashes and authentication records are preserved with the preparation notes. |
| Google authentication library | `google-auth-library` 11.3.4 and its transitive npm dependencies are installed separately by `npm ci`. The lockfile preserves versions, integrity and declared licenses; no `node_modules` is distributed. |
| Background footage | Ocean, Deep Sea and Aquarium source links/licenses are documented in [media preparation](docs/MEDIA.md). Stock source clips, derivatives and posters are not included and are not relicensed under MIT. |

Public upstream contributor email addresses that occur inside retained license/source notices are attribution, not household account information. The release audit distinguishes them from private credentials and personal contact data.

Names such as lululemon, BOE, NXP and Google identify compatibility or integration; this project does not claim endorsement. Consult the original component licenses before distributing rebuilt binaries or modified stock media.
