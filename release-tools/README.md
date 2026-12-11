# Public package preparation

This directory records an explicit source admission list and reproducible staging checks. It contains no source-root absolute path, credentials or GitHub token.

`admission.json` is the exact list of canonical text files admitted into this package. `stage.py --source /path/to/working-project` copies only those names and records source/release hashes in `source-copy-receipt.json`. It never discovers and admits new files automatically, changes the working project, installs dependencies, creates a repository or uploads anything. It refuses to overwrite unknown or manually edited destination files.

Release-only transformations replace the household default weather location with a neutral example, align its cache fixture, use household-neutral setup wording, and require explicit procedural-generator tool paths. They are recorded per file. Upstream copyright/license headers and the WebKit correction's exact-source artifacts remain unchanged.

The top-level README, setup/security/media notes, release notes, notices and this tooling are authored for the public package. A separately approved synthetic screenshot is the sole image exception; its provenance is recorded independently. Background videos/posters and all private captures remain excluded.

Before publication, refresh admitted application files after the final source freeze, run the app tests and exact-source verifier, then run `python -B release-tools/verify-package.py`. Inspect its report and generated `RELEASE_MANIFEST.json` rather than assuming ignore rules are a privacy boundary. New source names require explicit admission review.

The manifest identifies package bytes; historical device manifests identify the previously tested device builds. A release-side text change does not rewrite those historical results or prove a new hardware run.
