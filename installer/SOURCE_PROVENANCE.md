# Installation source provenance

The owner supplied `mirror-linux-source-bundle.zip` from the installation laptop on December 11, 2026. The archive SHA-256 is `99d79c2e0ee941a450c45ca19b99ea42933f0c719b9e4e51b13e1aa51207fd36`. All 107 manifest entries were checked for size and SHA-256; the archive contains 108 files including its manifest. No private disk images or credentials were included in this import.

The source bundle's README described a contributor handoff, not a finished installer. Many Windows/preparation files were sanitized templates with deliberately unresolved values. They were reviewed as source evidence and were not blindly run against hardware.

| Public component | Relationship to supplied source |
| --- | --- |
| `build/scripts/build-linux-backup.py`, `build-linux-install-userarea.py`, `verify-linux-shim.py` | Unchanged recovered Linux helpers; individual hashes in [build provenance](build/source-provenance.json) |
| `build/patches/uboot-backup-ums-readonly.patch` | Unchanged recovered read-only UMS patch |
| Build workspace and bundle wrappers | New portable orchestration around pinned upstream sources and recovered builders |
| `usb/` | Consolidated native Windows RAM transport with fixed addresses and reviewed bundle/session binding |
| `windows/` | Adapted backup, exact-range write, readback and stock-boot checks from the recovered Windows templates; unique device values become local evidence |
| `prepare/` | Adapted offline fixed-profile GPT/FAT/environment/image preparation with private owner settings and synthetic parser tests |
| `network/` | Clean temporary NCM bootstrap derived from the successful diagnostic approach; removes private captured-image dependency and corrects shared runtime-directory permissions |
| `verify_runtime.py` | New read-only installed-system checks, including recent native video progress |

The first historical UserArea builder revision and an earlier probe-reader revision were not recovered. The later region-aware builder supports UserArea/Boot0/Boot1 and is what this release validates. Missing history is not presented as recovered source.

Source review, synthetic tests, external-image checks, compilation and physical device acceptance are separate forms of evidence. Current publication checks are recorded in [the validation report](../release-tools/validation-report.json); the original hardware sequence remains in [the reconstruction](../docs/INSTALLATION_RECONSTRUCTION.md).

The project does not redistribute extracted proprietary firmware, the Linux disk images, compiler archives, rebuilt boot binaries or owner backups. Upstream licenses remain applicable; see [third-party notices](../THIRD_PARTY_NOTICES.md).
