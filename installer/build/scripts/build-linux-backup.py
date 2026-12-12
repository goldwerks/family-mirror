#!/usr/bin/env python3
"""Offline Linux builder for a dedicated read-only-UMS backup candidate.

Never opens USB or block devices; never invokes UUU. Requires pre-provisioned
pinned source checkouts and the xPack Linux x64 compiler. Produces experimental
binaries for review, not an automatic deployment or proof of hardware safety.
"""
import argparse
import hashlib
import importlib.util
import json
import os
import platform
import re
import shutil
import subprocess
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
UBOOT_REV = "d26632454196662187c2562e404655fa88eea4cb"
MKIMAGE_REV = "1b577853ae1afe1f26cdef27548da52fb424af48"
REGION_COMMANDS = {
    "UserArea": "ums 0 mmc 2",
    "Boot0": "ums 0 mmc 2.1:0",
    "Boot1": "ums 0 mmc 2.2:0",
}
PATCH_NAMES = (
    "uboot-evk-bootcommand-guard.patch",
    "uboot-direct-ums-usb-boot.patch",
    "uboot-backup-ums-readonly.patch",
)


def sha256(path):
    digest = hashlib.sha256()
    with Path(path).open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def capture(args, **kwargs):
    env = dict(kwargs.pop("env", os.environ))
    env["LC_ALL"] = "C"
    return subprocess.check_output([str(arg) for arg in args], text=True, env=env, **kwargs).strip()


def pinned_checkout(name, revision):
    path = ROOT / "vendor" / name
    if capture(["git", "-C", path, "rev-parse", "HEAD"]) != revision:
        raise RuntimeError(f"Wrong {name} revision; expected {revision}")
    if capture(["git", "-C", path, "status", "--porcelain", "--untracked-files=all"]):
        raise RuntimeError(f"Dirty source checkout: {path}")
    return path


def configure_region(config_path, region):
    """Replace only the known direct-UMS command emitted by the upstream helper."""
    bootcmd = REGION_COMMANDS[region]
    lines = config_path.read_text().splitlines()
    selected = [index for index, line in enumerate(lines) if line.startswith("CONFIG_BOOTCOMMAND=")]
    if len(selected) != 1 or lines[selected[0]] != 'CONFIG_BOOTCOMMAND="ums 0 mmc 2"':
        raise RuntimeError("Upstream helper did not emit the expected unique direct-UMS boot command")
    lines[selected[0]] = f'CONFIG_BOOTCOMMAND="{bootcmd}"'
    config_path.write_text("\n".join(lines) + "\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--toolchain-bin", type=Path, required=True)
    parser.add_argument("--jobs", type=int, default=4)
    parser.add_argument("--region", choices=tuple(REGION_COMMANDS), default="UserArea",
                        help="Expose exactly one eMMC region; default: UserArea")
    args = parser.parse_args()
    bootcmd = REGION_COMMANDS[args.region]
    if platform.system() != "Linux" or platform.machine() not in ("x86_64", "amd64"):
        parser.error("Run inside Linux x64 (for example Ubuntu 24.04 on WSL 2)")
    if not 1 <= args.jobs <= 32:
        parser.error("--jobs must be between 1 and 32")
    for executable in ("git", "make", "cc", "patch", "tar", "bison", "flex", "bc", "sed", "strings"):
        if shutil.which(executable) is None:
            parser.error(f"Missing host dependency: {executable}")
    toolbin = args.toolchain_bin.resolve(strict=True)
    tool = {name: toolbin / f"aarch64-none-elf-{name}" for name in ("gcc", "ld", "objcopy", "nm", "objdump", "readelf")}
    for binary in tool.values():
        if not binary.is_file() or not os.access(binary, os.X_OK):
            parser.error(f"Missing compiler tool: {binary}")
    compiler_version = capture([tool["gcc"], "--version"])
    if "15.2.1" not in compiler_version or "xpack" not in compiler_version.lower():
        parser.error("Expected xPack AArch64 GCC 15.2.1; inspect compiler provenance")
    uboot = pinned_checkout("uboot-imx-android-10", UBOOT_REV)
    mkimage = pinned_checkout("nxp-imx-mkimage", MKIMAGE_REV)
    (ROOT / "build").mkdir(exist_ok=True)
    out = Path(tempfile.mkdtemp(prefix=f"linux-backup-{args.region.lower()}-", dir=ROOT / "build"))
    print(f"Build directory: {out}", flush=True)
    env = os.environ.copy()
    env.update(PATH=str(toolbin) + os.pathsep + env["PATH"], SOURCE_DATE_EPOCH="1606473267", LC_ALL="C")
    inputs = [ROOT / "patches" / name for name in PATCH_NAMES]
    inputs += [ROOT / "shim" / name for name in ("shim.c", "atf_common.h")]
    inputs += [ROOT / "scripts" / name for name in (
        "configure-uboot-research.py", "build-linux-backup.py", "verify-linux-shim.py")]
    manifest = {
        "status": "building", "started_utc": datetime.now(timezone.utc).isoformat(),
        "reference_commit": capture(["git", "-C", ROOT, "rev-parse", "HEAD"]),
        "uboot_commit": UBOOT_REV, "imx_mkimage_commit": MKIMAGE_REV,
        "region": args.region, "boot_command": bootcmd,
        "host": platform.platform(), "python": sys.version,
        "compiler_version": compiler_version,
        "compiler_tools": {name: {"path": str(path), "sha256": sha256(path)} for name, path in tool.items()},
        "inputs": {str(path.relative_to(ROOT)): sha256(path) for path in inputs},
        "notes": ["Dedicated UMS read-only candidate; not all U-Boot command paths are read-only.",
                  "No device access or transfer performed. Hardware compatibility remains unverified.",
                  "MMC device 2 and the selected hardware partition require runtime identity validation.",
                  "Exactly one UMS region is exposed; simultaneous multi-LUN hardware partitions are not supported."],
        "commands": [],
    }
    manifest_path = out / "manifest.json"

    def save_manifest():
        manifest_path.write_text(json.dumps(manifest, indent=2) + "\n")

    def run(command, cwd=None):
        command = [str(arg) for arg in command]
        manifest["commands"].append({"argv": command, "cwd": str(cwd or ROOT)})
        save_manifest()
        with (out / "build.log").open("a") as log:
            log.write("\n" + json.dumps(command) + "\n")
            log.flush()
            subprocess.run(command, cwd=cwd or ROOT, env=env, stdout=log, stderr=subprocess.STDOUT, check=True)

    def archive_checkout(checkout, revision, name):
        archive = out / f"{name}.tar"
        target = out / name
        target.mkdir()
        run(["git", "-C", checkout, "archive", "--format=tar", f"--output={archive}", revision])
        run(["tar", "-xf", archive, "-C", target])
        manifest.setdefault("source_archives", {})[name] = sha256(archive)
        return target

    save_manifest()
    try:
        src = archive_checkout(uboot, UBOOT_REV, "uboot-source")
        packer_src = archive_checkout(mkimage, MKIMAGE_REV, "mkimage-source")
        applied_patches = out / "applied-patches"
        applied_patches.mkdir()
        for name in PATCH_NAMES:
            # A Windows checkout may have CRLF patches; source archives use
            # repository bytes. Preserve upstream files and record exact LF input.
            patch = applied_patches / name
            patch.write_bytes((ROOT / "patches" / name).read_bytes().replace(b"\r\n", b"\n"))
            manifest.setdefault("applied_patches", {})[name] = sha256(patch)
            run(["patch", "--dry-run", "--batch", "--fuzz=0", "-p1", "-i", patch], cwd=src)
            run(["patch", "--batch", "--fuzz=0", "-p1", "-i", patch], cwd=src)
        ums_text = (src / "cmd/usb_mass_storage.c").read_text()
        if "blk_dwrite" in ums_text or not re.search(r"ums_write_sector\([^}]+return 0;\s*}", ums_text):
            raise RuntimeError("UMS callback source still permits block writes")
        gadget = (src / "drivers/usb/gadget/f_mass_storage.c").read_text()
        if not re.search(r"initially_ro = 1;\s+rc = fsg_lun_open", gadget):
            raise RuntimeError("Read-only flag is not set before opening each UMS LUN")
        manifest["patched_sources"] = {str(path.relative_to(src)): sha256(path) for path in (
            src / "cmd/usb_mass_storage.c", src / "drivers/usb/gadget/f_mass_storage.c",
            src / "common/autoboot.c", src / "include/configs/imx8mm_evk.h")}
        uboot_out = out / "uboot"
        uboot_out.mkdir()
        make = ["make", "-C", src, f"O={uboot_out}", f"CROSS_COMPILE={toolbin}/aarch64-none-elf-",
                f"PYTHON={sys.executable}", f"PYTHON3={sys.executable}"]
        run(make + ["imx8mm_evk_defconfig"])
        run([sys.executable, ROOT / "scripts/configure-uboot-research.py", uboot_out / ".config", "backup-ums-direct"])
        configure_region(uboot_out / ".config", args.region)
        run(make + ["olddefconfig"])
        config = (uboot_out / ".config").read_text().splitlines()
        for expected in ("CONFIG_ENV_IS_NOWHERE=y", "# CONFIG_ENV_IS_IN_MMC is not set",
                         "# CONFIG_CMD_SAVEENV is not set", "CONFIG_USE_BOOTCOMMAND=y",
                         f'CONFIG_BOOTCOMMAND="{bootcmd}"', "CONFIG_BOOTDELAY=0",
                         "CONFIG_FASTBOOT_UUU_SUPPORT=y", "CONFIG_SYS_TEXT_BASE=0x40200000",
                         "CONFIG_FASTBOOT_BUF_ADDR=0x42800000", "CONFIG_FASTBOOT_BUF_SIZE=0x800000"):
            if expected not in config:
                raise RuntimeError(f"Required final config setting missing: {expected}")
        run(make + [f"-j{args.jobs}", "u-boot.bin"])
        strings = capture(["strings", "-a", uboot_out / "u-boot.bin"])
        if f"bootcmd={bootcmd}" not in strings.splitlines():
            raise RuntimeError("Linked default environment has an unexpected boot command")
        if re.search(r"Boot from USB for (uuu|mfgtools)|Run bootcmd_mfg:", strings):
            raise RuntimeError("USB manufacturing boot override remains in linked image")
        symbols = capture([tool["nm"], uboot_out / "u-boot"])
        if not re.search(r"\bdo_usb_mass_storage$", symbols, re.M):
            raise RuntimeError("Linked UMS command is missing")
        object_path = uboot_out / "cmd/usb_mass_storage.o"
        if "blk_dwrite" in capture([tool["nm"], "-u", object_path]):
            raise RuntimeError("UMS object still references block write")
        disassembly = capture([tool["objdump"], "-d", "--disassemble=ums_write_sector", uboot_out / "u-boot"])
        (out / "ums-write-callback.txt").write_text(disassembly + "\n")
        opcodes = re.findall(r"^\s*[0-9a-f]+:\s+([0-9a-f]{8})\s", disassembly, re.M)
        if opcodes != ["52800000", "d65f03c0"]:
            raise RuntimeError("UMS callback is not the expected AArch64 return-zero stub; inspect disassembly")
        shim_out = out / "shim"
        shim_out.mkdir()
        run([tool["gcc"], "-c", "-static", "-nostdinc", "-nostartfiles", "-ffreestanding",
             ROOT / "shim/shim.c", "-o", shim_out / "shim.o"])
        run([tool["ld"], shim_out / "shim.o", "-o", shim_out / "shim.elf",
             "-Ttext=0x40000040", "--entry=_start", "--build-id=none"])
        shim_symbols = capture([tool["nm"], shim_out / "shim.elf"])
        if not re.search(r"^0*40000040\s+[Tt]\s+_start$", shim_symbols, re.M):
            raise RuntimeError("Shim _start is not at the packaged entry address")
        shim_header = capture([tool["readelf"], "-h", shim_out / "shim.elf"])
        if not re.search(r"Machine:\s+AArch64", shim_header) or not re.search(r"Entry point address:\s+0x40000040", shim_header):
            raise RuntimeError("Unexpected shim ELF architecture or entry address")
        run([tool["objcopy"], "-O", "binary", shim_out / "shim.elf", shim_out / "shim.bin"])
        run(["cc", "-O2", packer_src / "iMX8M/mkimage_imx8.c", "-o", shim_out / "mkimage_imx8", "-lz"])
        run([shim_out / "mkimage_imx8", "-loader", shim_out / "shim.bin", "0x40000040", "-out", shim_out / "shim.imx"])
        spec = importlib.util.spec_from_file_location("linux_shim_verifier", ROOT / "scripts/verify-linux-shim.py")
        verifier = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(verifier)
        manifest["shim_layout"] = verifier.verify(shim_out / "shim.imx", shim_out / "shim.bin")
        outputs = [uboot_out / name for name in (".config", "u-boot", "u-boot.bin")]
        outputs += [shim_out / name for name in ("shim.o", "shim.elf", "shim.bin", "shim.imx", "mkimage_imx8")]
        manifest["outputs"] = {str(path.relative_to(out)): {"sha256": sha256(path), "bytes": path.stat().st_size} for path in outputs}
        manifest["status"] = "built-and-statically-checked-not-device-tested"
        print(f"Offline build and static checks completed: {manifest_path}", flush=True)
        print("No device image was sent. Candidate firmware requires target review.", flush=True)
    except Exception as exc:
        manifest.update(status="failed", error=str(exc))
        raise
    finally:
        manifest["finished_utc"] = datetime.now(timezone.utc).isoformat()
        save_manifest()


if __name__ == "__main__":
    main()
