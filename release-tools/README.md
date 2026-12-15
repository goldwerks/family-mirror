# Public package preparation

This directory records an explicit source admission list and reproducible staging checks. It contains no source-root absolute path, credentials or GitHub token.

`admission.json` is the exact list of canonical text files admitted into this package. `stage.py --source /path/to/working-project` copies only those names and records source/release hashes in `source-copy-receipt.json`. It never discovers and admits new files automatically, changes the working project, installs dependencies, creates a repository or uploads anything. It refuses to overwrite unknown or manually edited destination files.

Release-only transformations replace the household default weather location with a neutral example, align its cache fixture, use household-neutral setup wording, and require explicit procedural-generator tool paths. They are recorded per file. Upstream copyright/license headers and the WebKit correction's exact-source artifacts remain unchanged.

The top-level README, setup/security/media notes, release notes, notices and this tooling are authored for the public package. Image exceptions are a separately approved synthetic screenshot and two hash-pinned owner-confirmed board photographs; their provenance is recorded independently. Background videos/posters and private account/camera captures remain excluded.

Before publication, refresh admitted application files after the final source freeze, run the app tests and exact-source verifier, then run `python -B release-tools/verify-package.py`. Inspect its report and generated `RELEASE_MANIFEST.json` rather than assuming ignore rules are a privacy boundary. New source names require explicit admission review.

The manifest identifies package bytes; historical device manifests identify the previously tested device builds. A release-side text change does not rewrite those historical results or prove a new hardware run.

`source-freeze.json` retains the original v0.1.0 feature boundary. Later selective corrections are recorded in `post-release-updates.json`; they do not admit newer application features automatically. Preserve the original tag and its release notes when applying a follow-up.

The current numbered source release is v0.3.0. [Publication metadata](v0.3.0-publication.json) records its release metadata. `stage.py` reproduces the public version metadata, and the verifier derives the release-manifest version from the matching package/lockfile roots. The [v0.1.0 notes](../docs/releases/v0.1.0.md) and [v0.2.0 notes](../docs/releases/v0.2.0.md) remain historical; [current notes](../RELEASE_NOTES.md) describe the new release.

The overlay-address and final mask update is recorded in `display-wrap-update.json`, including exact source hashes, bounded device measurements and browser-check summaries. Historical source/build manifests describe their original tested builds; `RELEASE_MANIFEST.json` describes the current package bytes.

The [installation reconstruction update](installation-reconstruction-update.json) records the owner-supplied evidence document's source hash, public redactions, corrections and then-remaining gaps. Its [public appendix](../docs/INSTALLATION_RECONSTRUCTION.md) is historical documentation, not raw device evidence. The laptop source has since been reviewed and adapted into the [installer](../installer/README.md), with [separate source provenance](../installer/SOURCE_PROVENANCE.md). Do not publish the referenced `work/` or `outputs/` directories wholesale.

The native connection-warning check uses synthetic content at the physical 1920 × 1080 buffer size. Supply an existing Playwright module explicitly:

```sh
node release-tools/verify-native-alert.mjs --playwright /path/to/playwright/index.mjs
```

It checks the old edge failure, the visible inset warning and the hidden-warning state, without opening a server or saving images. Its `native-alert-check.json` receipt is browser evidence only; physical display-buffer checks are separately qualified in the runtime deployment record.

The [reload recovery update](reload-recovery-update.json) records the explicitly admitted compositor, supervisor, tests and sanitized device evidence. It also includes the tested full-resolution NV12 geometry contract. Public application features, media paths and the original v0.1.0 tag remain unchanged. The [remaining gaps](../docs/RELEASE_GAPS.md) distinguish missing conversion helpers and newer private features from intentional media/credential exclusions.

The later mirror-parity update deliberately expands the original v0.1.0 application boundary: Oura, current UI/data refresh behavior, camera wake, USB networking and full-resolution media preparation are included. `mirror-parity-update.json` records reviewed source admission and deployment comparisons; `source-freeze.json` and original release notes remain historical. Account credentials/configuration, runtime records and video bytes remain excluded.

The [installation preparation update](installation-preparation-update.json) records the subsequent input-preparation guide, owner-confirmed PROG1 photographs, dependency/acceptance instructions and recovered Ocean recipe. It does not claim receipt or publication of the installation-laptop helpers, a new flash or a second-unit installation. Hardware-image exceptions are exact paths and byte hashes in the verifier, with separate provenance.
