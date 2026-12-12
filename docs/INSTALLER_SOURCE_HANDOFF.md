# Recovering the original installation helpers

This is a contributor handoff, not an installation command. The [stock-to-Linux guide](STOCK_TO_LINUX.md) records a successful conversion, but the original Windows/WSL helpers must be recovered and reviewed before that route can be offered as a reproducible installer. The [historical reconstruction](INSTALLATION_RECONSTRUCTION.md) is evidence of the sequence; it is not a substitute for executable source.

## Export from the original installation workspace

Give the following request to the person or assistant with access to the original installation workspace. It requires no attached mirror and no elevated shell.

```text
Prepare a source-only export of the stock-Mirror-to-Linux installation
workflow described in mirror-linux-installation-reconstruction.md.

Inspect existing files only. Do not attach to a device, run installation or
flashing helpers, install host software, rebuild firmware, or change an OS.

Find the actual source files listed below, including their local imported,
dot-sourced and invoked dependencies. Preserve their safety checks. Include
offline tests and synthetic fixtures. Do not silently replace missing source
with a new implementation or inferred commands.

Groups to recover:
- Host provisioning: install-wsl.ps1, provision-mirror-build.sh.
- Linux builders: build-linux-backup.py, build-linux-install-userarea.py,
  verify-linux-shim.py, uboot-backup-ums-readonly.patch, and local changes
  to the pinned upstream checkout.
- Each distinct invoke-ram-boot.ps1 used for read-only user area, boot0,
  boot1, and writable user area, with its variant identified.
- Backup/identity: Backup-MirrorReadOnly.ps1, copy-mirror-userarea.ps1,
  run-boot-region-backup.ps1, and the actual boot-region reader dependency.
- Preparation: prepare_install.py and mirror-firstboot.pinned.py.
- Environment/write: run-env-test-normalized.ps1,
  Write-MirrorEnvTestNormalizedGpt.ps1, run-linux-install-v2.ps1,
  Write-MirrorLinuxNormalizedGptV2.ps1, Test-RootfsLargePathOffline.ps1.
- Diagnostics: Read-MirrorFirstBootDiagnosticsV2.ps1,
  Test-DiagnosticTailReadsOffline.ps1, mirror-usb-diagnostic-v2.sh,
  boot-diagnostic-v2.cmd, run-bootdiag-retry-write.ps1, and their image
  preparation/writer dependencies.
- Temporary host networking: Set-MirrorUsbNcmV3.ps1 and cleanup wrapper.
- SSH/network diagnosis: Invoke-MirrorPython.ps1,
  Send-MirrorWifiFromLaptop.ps1, live_wifi_auth_readonly.py,
  repair_wifi_from_stdin.py, try-cached-24ghz.py, verify-online.py,
  sync-clock-and-inspect-apt.py, inspect-dns-permissions.py,
  fix-runtime-dns-and-simulate.py.
- Normal boot restoration: restore_ordinary_boot.py,
  restore_ordinary_boot_apply.py, boot-ordinary.cmd,
  stop-usb-diagnostic.py and the referenced gadget-control source.

Read source before exporting: source files and command lines may contain
embedded secrets. Remove credentials and private identity values from export
copies only; preserve originals untouched. Mark replacements explicitly.
Use schema/example documents with synthetic values for private manifests,
never copies of the real manifest. A sanitized copy is not automatically
executable or approved for another unit.

Cover the manifest interfaces explicitly: bundle-info.json and each RAM
manifest.json, install-manifest.json, payload-manifest.json,
env-test-manifest.json, install-references.json, identity/readback receipts,
and ordinary-boot-manifest.json. Include their generators and validators.

Exclude disk/partition images, personalized boot images, extracted vendor
firmware, compiled binaries, build trees, camera captures, raw logs,
credentials, Wi-Fi settings, SSH keys/host-key inventories, account stores,
device serials/MACs and private network or filesystem identities.

Include an inventory with relative source paths, original source SHA-256,
exported SHA-256, purpose, dependencies, upstream revision/license where
known, redactions, and whether the historical version was actually used.
Report any missing dependency or earlier source revision explicitly.

Include the exact publicable build/preparation invocation for each helper,
with required arguments, working directory, tool versions and expected
outputs. Distinguish recovered historical commands from new proposals.
Document device-specific checks that still require redesign for a new unit.

Review the export for secrets before creating a source-only archive. Put
that archive and a short list of unresolved items in a new output directory.
Do not publish or push it to GitHub; it needs a separate source review.
```

The more precise historical locations are in the [helper inventory](STOCK_TO_LINUX.md#missing-helper-inventory). In particular, Linux builder source may live inside the original WSL filesystem rather than the Windows workspace. Export the small source files; do not export the WSL virtual disk.

## Review before promoting source into the installer

| Review | Required result |
| --- | --- |
| Completeness | Every import, subprocess, shell source and wrapper dependency resolves from included source or an explicitly pinned external project. |
| Provenance | Original and exported hashes distinguish historical files from redacted or generalized copies; upstream notices remain intact. |
| New-owner identity | Device location, capacity, partition GUIDs and original-byte checks come from that owner's verified inspection and backups. No default disk number or copied identity is accepted. |
| Build variants | Read-only user area, boot0 and boot1 are separately identifiable; writable user area cannot be selected accidentally by a backup operation. |
| Write boundaries | Only reviewed environment/boot/rootfs ranges can be written; full source and reopened target readback are checked. Unexpected GPT differences stop the operation. |
| Offline behavior | Wrong identity, corrupt/truncated images, integer overflow, out-of-range requests and missing prerequisite receipts are rejected before a write. Tests use synthetic files, not physical disks. |
| Privacy | Settings are supplied privately at use time; sanitized examples contain no functioning account or network values. |
| Recovery | Failure at each stage has a documented recovery state, required files and next identification check. |
| Qualification | A clean build and an installation on another matching stock board are recorded separately from offline tests. |

The historical eight-byte GPT normalization exception is not a general permission to accept changed GPT headers. Its cause is still unknown. A public installer must identify and explain discrepancies rather than applying a blanket bypass.

Until this review and hardware qualification are complete, follow the existing guide's availability gates. Do not convert the reconstruction's raw offsets into generic disk-writing commands.
