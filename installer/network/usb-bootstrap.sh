#!/bin/sh
# Source for an optional clean FAT boot image, personalized offline by the preparer.
# Run on the Mirror only. Runtime state is removed by reboot or `control.sh stop`.
set -eu
PATH=/usr/sbin:/usr/bin:/sbin:/bin
export PATH
LC_ALL=C
export LC_ALL
umask 077
ROOT_PARTUUID='@ROOT_PARTUUID@'
BOOT_PARTUUID='@BOOT_PARTUUID@'
IFACE=mirrorusb0
DEVICE_MAC=02:77:00:00:00:01
HOST_MAC=02:77:00:00:00:02
GADGET=/sys/kernel/config/usb_gadget/family_mirror_bootstrap
RUNTIME=/run/family-mirror-bootstrap
NM_CONF=/run/NetworkManager/conf.d/99-family-mirror-bootstrap.conf
UDEV_RULE=/run/udev/rules.d/99-family-mirror-bootstrap.rules
OWN_RUNTIME=0
OWN_GADGET=0
OWN_NM=0
OWN_UDEV=0
SUCCESS=0

fail() { printf '%s\n' 'Family Mirror USB bootstrap refused or failed; see journal.' >&2; exit 1; }
[ "$(id -u)" = 0 ] || fail
[ "$(uname -m)" = aarch64 ] || fail
[ "$(tr -d '\000' </proc/device-tree/model)" = 'lululemon Mirror V1.1' ] || fail
tr '\000' '\n' </proc/device-tree/compatible | grep -qx 'lululemon,mirror-v1.1' || fail
root_device=$(findmnt -n -o SOURCE --target /)
[ "$(blkid -s PARTUUID -o value "$root_device")" = "$ROOT_PARTUUID" ] || fail
[ "$(blkid -s PARTUUID -o value /dev/mmcblk2p4)" = "$BOOT_PARTUUID" ] || fail
[ "$(findmnt -n -o FSTYPE --target /run)" = tmpfs ] || fail
case "${1:-start}" in start|stop) ;; *) exit 2 ;; esac

cleanup() {
    # Only state created by this invocation (or validated owner on stop).
    if [ "$OWN_GADGET" = 1 ] && [ -d "$GADGET" ]; then
        [ ! -f "$GADGET/UDC" ] || printf '\n' >"$GADGET/UDC"
        if [ -d "/sys/class/net/$IFACE" ]; then
            ip -4 address del 192.168.77.1/30 dev "$IFACE" 2>/dev/null || :
            ip link set dev "$IFACE" down 2>/dev/null || :
        fi
        [ ! -L "$GADGET/configs/c.1/ncm.usb0" ] || rm -- "$GADGET/configs/c.1/ncm.usb0"
        rmdir "$GADGET/functions/ncm.usb0" 2>/dev/null || :
        rmdir "$GADGET/configs/c.1/strings/0x409" "$GADGET/configs/c.1" 2>/dev/null || :
        rmdir "$GADGET/strings/0x409" "$GADGET" 2>/dev/null || :
    fi
    [ "$OWN_NM" != 1 ] || rm -f -- "$NM_CONF"
    if [ "$OWN_UDEV" = 1 ]; then
        rm -f -- "$UDEV_RULE"
        udevadm control --reload 2>/dev/null || :
    fi
    [ "$OWN_RUNTIME" != 1 ] || rm -f -- "$RUNTIME/owner" "$RUNTIME/control.sh"
    [ "$OWN_RUNTIME" != 1 ] || rmdir "$RUNTIME" 2>/dev/null || :
}
on_exit() {
    code=$?
    trap - 0 HUP INT TERM
    if [ "$SUCCESS" != 1 ]; then cleanup; exit 1; fi
    exit "$code"
}

if [ "${1:-start}" = stop ]; then
    [ -f "$RUNTIME/owner" ] && [ ! -L "$RUNTIME/owner" ] || fail
    [ "$(cat "$RUNTIME/owner")" = family-mirror-bootstrap-v1 ] || fail
    [ -d "$GADGET/functions/ncm.usb0" ] || fail
    [ "$(cat "$GADGET/functions/ncm.usb0/dev_addr")" = "$DEVICE_MAC" ] || fail
    [ "$(cat "$GADGET/functions/ncm.usb0/host_addr")" = "$HOST_MAC" ] || fail
    OWN_RUNTIME=1; OWN_GADGET=1; OWN_NM=1; OWN_UDEV=1
    cleanup
    exit 0
fi

for path in "$RUNTIME" "$GADGET" "$NM_CONF" "$UDEV_RULE" "/sys/class/net/$IFACE"; do
    [ ! -e "$path" ] && [ ! -L "$path" ] || fail
done
for command in ip modprobe mount findmnt blkid udevadm install nmcli; do command -v "$command" >/dev/null || fail; done
mkdir "$RUNTIME"; OWN_RUNTIME=1
trap on_exit 0
trap 'exit 1' HUP INT TERM
printf '%s\n' family-mirror-bootstrap-v1 >"$RUNTIME/owner"
cp -- "$0" "$RUNTIME/control.sh"
chmod 700 "$RUNTIME/control.sh"
modprobe libcomposite
modprobe usb_f_ncm
if [ "$(findmnt -n -o TARGET --target /sys/kernel/config)" != /sys/kernel/config ]; then
    mount -t configfs configfs /sys/kernel/config
fi
[ "$(findmnt -n -o FSTYPE --target /sys/kernel/config)" = configfs ] || fail

count=0
until [ -e /sys/class/udc/ci_hdrc.0 ]; do count=$((count+1)); [ "$count" -lt 30 ] || fail; sleep 1; done
set -- /sys/class/udc/*
[ "$#" = 1 ] && [ "$1" = /sys/class/udc/ci_hdrc.0 ] || fail
case "$(readlink -f /sys/class/udc/ci_hdrc.0)" in */32e40000.usb/*) ;; *) fail ;; esac
for binding in /sys/kernel/config/usb_gadget/*/UDC; do
    [ ! -f "$binding" ] || [ -z "$(cat "$binding")" ] || fail
done
if [ -r /sys/class/udc/ci_hdrc.0/function ]; then [ -z "$(cat /sys/class/udc/ci_hdrc.0/function)" ] || fail; fi

# Explicit shared-directory modes are important: the historical umask 077 +
# mkdir -p left NetworkManager runtime parents inaccessible to its helpers.
# Private state remains 0700, but these standard shared parents must be 0755.
for path in /run/NetworkManager /run/NetworkManager/conf.d /run/udev /run/udev/rules.d; do
    [ ! -L "$path" ] || fail
    install -d -m 0755 "$path"
done
OWN_NM=1
cat >"$NM_CONF" <<EOF
[device-family-mirror-bootstrap]
match-device=interface-name:$IFACE;mac:$DEVICE_MAC
managed=false
EOF
OWN_UDEV=1
cat >"$UDEV_RULE" <<EOF
SUBSYSTEM=="net", ACTION=="add|change", ATTR{address}=="$DEVICE_MAC", ENV{NM_UNMANAGED}="1"
SUBSYSTEM=="net", ACTION=="add|change", KERNEL=="$IFACE", ENV{NM_UNMANAGED}="1"
EOF
chmod 644 "$UDEV_RULE"
udevadm control --reload
mkdir "$GADGET"; OWN_GADGET=1
printf '0x1d6b\n' >"$GADGET/idVendor"
printf '0x0104\n' >"$GADGET/idProduct"
printf '0x0200\n' >"$GADGET/bcdUSB"
printf '0x0100\n' >"$GADGET/bcdDevice"
printf '0xef\n' >"$GADGET/bDeviceClass"
printf '0x02\n' >"$GADGET/bDeviceSubClass"
printf '0x01\n' >"$GADGET/bDeviceProtocol"
mkdir "$GADGET/strings/0x409"
printf '%s\n' "family-mirror-$ROOT_PARTUUID" >"$GADGET/strings/0x409/serialnumber"
printf '%s\n' 'Family Mirror' >"$GADGET/strings/0x409/manufacturer"
printf '%s\n' 'Family Mirror first-boot USB' >"$GADGET/strings/0x409/product"
mkdir "$GADGET/configs/c.1" "$GADGET/configs/c.1/strings/0x409"
printf '%s\n' 'NCM recovery' >"$GADGET/configs/c.1/strings/0x409/configuration"
printf '0xc0\n' >"$GADGET/configs/c.1/bmAttributes"
printf '2\n' >"$GADGET/configs/c.1/MaxPower"
mkdir "$GADGET/functions/ncm.usb0"
printf '%s\n' "$DEVICE_MAC" >"$GADGET/functions/ncm.usb0/dev_addr"
printf '%s\n' "$HOST_MAC" >"$GADGET/functions/ncm.usb0/host_addr"
printf '%s\n' 'mirrorusb%d' >"$GADGET/functions/ncm.usb0/ifname"
ln -s "$GADGET/functions/ncm.usb0" "$GADGET/configs/c.1/ncm.usb0"
printf '%s\n' ci_hdrc.0 >"$GADGET/UDC"
count=0
until [ -e "/sys/class/net/$IFACE/address" ]; do count=$((count+1)); [ "$count" -lt 15 ] || fail; sleep 1; done
[ "$(cat "/sys/class/net/$IFACE/address")" = "$DEVICE_MAC" ] || fail
udevadm trigger --action=change "/sys/class/net/$IFACE"
udevadm settle --timeout=10
if systemctl is-active --quiet NetworkManager.service; then nmcli --wait 10 device set "$IFACE" managed no; fi
udevadm info --query=property --path="/sys/class/net/$IFACE" | grep -qx NM_UNMANAGED=1 || fail
[ -z "$(ip -4 -o address show dev "$IFACE")" ] || fail
ip address add 192.168.77.1/30 dev "$IFACE"
ip link set dev "$IFACE" up
SUCCESS=1
printf '%s\n' 'Family Mirror USB ready at 192.168.77.1/30 (host 192.168.77.2; no gateway or DNS).'
# The first-boot service still creates the mirror login, extracts own-unit
# firmware and reboots once. USB becomes available again on the following boot.
exit 0
