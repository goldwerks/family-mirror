# Requires PowerShell 7.2+. Loading this module does not open a device.
# Reference-profile storage primitives adapted from the owner's guarded laptop tools.
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$script:DiskBytes = 15758000128L
$script:ReferenceLayout = @(
    @(1,'dtbo_a',8388608L,4194304L), @(2,'dtbo_b',12582912L,4194304L),
    @(3,'boot_a',16777216L,67108864L), @(4,'boot_b',83886080L,67108864L),
    @(5,'misc',150994944L,4194304L), @(6,'metadata',155189248L,2097152L),
    @(7,'presistdata',157286400L,1048576L), @(8,'super',159383552L,7516192768L),
    @(9,'userdata',7675576320L,6274678784L), @(10,'fbmisc',13950255104L,1048576L),
    @(11,'vbmeta_a',13952352256L,1048576L), @(12,'vbmeta_b',13954449408L,1048576L)
)

function Assert-ReferenceLayout($Partitions) {
    $parts = @($Partitions | Sort-Object number)
    if ($parts.Count -ne 12) { throw 'Reference profile requires exactly 12 GPT entries.' }
    for ($i=0; $i -lt 12; $i++) {
        $p=$parts[$i]; $r=$script:ReferenceLayout[$i]
        if ([int]$p.number -ne $r[0] -or [long]$p.offset -ne $r[2] -or [long]$p.bytes -ne $r[3]) {
            throw 'Partition extents differ from the BOE M1.1/A08 reference profile.'
        }
        if ($p.PSObject.Properties['name'] -and [string]$p.name -cne $r[1]) { throw 'GPT name differs from reference profile.' }
    }
}

function Get-BytesHash([byte[]]$Bytes) { [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($Bytes)).ToLowerInvariant() }
function Assert-SHA([string]$Value) { if ($Value -cnotmatch '^[a-f0-9]{64}$') { throw 'An explicit lowercase SHA-256 is required.' } }
function Get-AgeMinutes($Timestamp) {
    # PowerShell 7.5+ can deserialize ISO JSON timestamps as DateTime. Converting
    # that value to a culture string drops its UTC kind and shifts freshness.
    if($Timestamp -is [DateTimeOffset]){$instant=$Timestamp}
    elseif($Timestamp -is [DateTime]){
        if($Timestamp.Kind -eq [DateTimeKind]::Unspecified){throw 'Timestamp has no timezone.'}
        $instant=[DateTimeOffset]::new($Timestamp)
    } else {
        $s=[string]$Timestamp
        if($s -notmatch '^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$'){throw 'Timestamp must include an explicit timezone.'}
        $instant=[DateTimeOffset]::Parse($s,[Globalization.CultureInfo]::InvariantCulture)
    }
    return ([DateTimeOffset]::UtcNow-$instant).TotalMinutes
}
function Assert-LocalFile([string]$Path) {
    if (-not [IO.Path]::IsPathFullyQualified($Path) -or $Path.StartsWith('\\') -or $Path -match '^[A-Za-z]:.*:') { throw 'Use an absolute ordinary local file path.' }
    $p=Get-Item -LiteralPath $Path -Force -ErrorAction Stop
    if ($p -isnot [IO.FileInfo]) { throw 'Expected an ordinary file.' }
    $current=$p
    while ($null -ne $current) {
        if ($current.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Symlinks and junctions are refused.' }
        $current=if ($current -is [IO.FileInfo]) { $current.Directory } else { $current.Parent }
    }
    return $p.FullName
}
function Read-PinnedJson([string]$Path,[string]$SHA256) {
    Assert-SHA $SHA256
    $bytes=[IO.File]::ReadAllBytes((Assert-LocalFile $Path))
    if ((Get-BytesHash $bytes) -cne $SHA256) { throw 'JSON hash differs from the explicitly selected file.' }
    [Text.Encoding]::UTF8.GetString($bytes).TrimStart([char]0xfeff) | ConvertFrom-Json -Depth 50
}
function Write-NewJson([string]$Path,$Value) {
    $bytes=[Text.UTF8Encoding]::new($false).GetBytes(($Value | ConvertTo-Json -Depth 50)+"`n")
    $f=[IO.FileStream]::new($Path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
    try { $f.Write($bytes,0,$bytes.Length); $f.Flush($true) } finally { $f.Dispose() }
    return (Get-BytesHash $bytes)
}
function Assert-NewLocalOutput([string]$Path,[int]$DiskNumber,[long]$RequiredBytes=0) {
    if ($Path -notmatch '^[A-Za-z]:\\' -or $Path.Substring(2).Contains(':')) { throw 'Output requires an absolute local drive-letter path.' }
    $full=[IO.Path]::GetFullPath($Path)
    if (Test-Path -LiteralPath $full) { throw 'Output already exists; no overwrite is allowed.' }
    if ([IO.Path]::GetFileName($full) -match '^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)') { throw 'Reserved device filename refused.' }
    $dir=Get-Item -LiteralPath ([IO.Path]::GetDirectoryName($full)) -Force
    if ($dir -isnot [IO.DirectoryInfo]) { throw 'Output parent must already exist.' }
    for ($p=$dir;$null -ne $p;$p=$p.Parent) {
        if ($p.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Output path contains a junction or symlink.' }
    }
    $parts=@(Get-Partition -DriveLetter $full.Substring(0,1) -ErrorAction Stop)
    if ($parts.Count -ne 1 -or $parts[0].DiskNumber -eq $DiskNumber) { throw 'Output storage is ambiguous or on the selected device.' }
    $v=Get-Volume -DriveLetter $full.Substring(0,1) -ErrorAction Stop
    if ($v.DriveType -ne 'Fixed' -or [long]$v.SizeRemaining -lt ($RequiredBytes+16777216L)) { throw 'Output needs a fixed local disk with sufficient space.' }
    return $full
}
function Assert-FileOffTarget([string]$Path,[int]$DiskNumber) {
    $full=Assert-LocalFile $Path
    if($full -notmatch '^[A-Za-z]:\\'){throw 'Input must reside on a local fixed drive.'}
    $parts=@(Get-Partition -DriveLetter $full.Substring(0,1) -ErrorAction Stop)
    $v=Get-Volume -DriveLetter $full.Substring(0,1) -ErrorAction Stop
    if($parts.Count -ne 1 -or $parts[0].DiskNumber -eq $DiskNumber -or $v.DriveType -ne 'Fixed'){throw 'Input file is on the selected mirror, ambiguous storage or a non-fixed disk.'}
}
function Read-ExactRange([IO.Stream]$Stream,[long]$Offset,[int]$Count) {
    if ($Offset -lt 0 -or $Count -lt 0) { throw 'Negative stream range.' }
    [void]$Stream.Seek($Offset,[IO.SeekOrigin]::Begin)
    $b=[byte[]]::new($Count); $done=0
    while ($done -lt $Count) { $got=$Stream.Read($b,$done,$Count-$done); if ($got -le 0) { throw 'Short source read.' }; $done+=$got }
    return ,$b
}
function Get-StreamHash([IO.Stream]$Stream,[long]$Offset,[long]$Bytes,[IO.Stream]$CopyTo=$null) {
    if ($Offset -lt 0 -or $Bytes -le 0) { throw 'Invalid hash/copy range.' }
    [void]$Stream.Seek($Offset,[IO.SeekOrigin]::Begin)
    $h=[Security.Cryptography.IncrementalHash]::CreateHash([Security.Cryptography.HashAlgorithmName]::SHA256)
    $b=[byte[]]::new(4194304); $left=$Bytes
    try {
        while ($left -gt 0) {
            $want=[int][Math]::Min([long]$b.Length,[long]$left)
            $got=$Stream.Read($b,0,$want); if ($got -le 0) { throw 'Short source read during full hash.' }
            if ($null -ne $CopyTo) { $CopyTo.Write($b,0,$got) }
            $h.AppendData($b,0,$got); $left-=$got
        }
        return [Convert]::ToHexString($h.GetHashAndReset()).ToLowerInvariant()
    } finally { $h.Dispose() }
}
function Get-PnpChain([string]$InstanceId) {
    $list=[Collections.Generic.List[object]]::new(); $seen=[Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
    $current=$InstanceId
    for ($i=0;$current -and $i -lt 24;$i++) {
        if (-not $seen.Add($current)) { throw 'PnP ancestry cycle.' }
        $d=Get-PnpDevice -InstanceId $current -PresentOnly -ErrorAction Stop
        $paths=@(Get-PnpDeviceProperty -InstanceId $current -KeyName DEVPKEY_Device_LocationPaths -ErrorAction SilentlyContinue | ForEach-Object { if ($_.PSObject.Properties['Data']) { $_.Data } } | Sort-Object -Unique)
        $list.Add([pscustomobject]@{instance_id=$current;status=[string]$d.Status;location_paths=$paths})
        if ($current -match '^USB\\VID_[0-9A-F]{4}&PID_[0-9A-F]{4}\\' -and $paths.Count) { return $list.ToArray() }
        $parent=Get-PnpDeviceProperty -InstanceId $current -KeyName DEVPKEY_Device_Parent -ErrorAction Stop
        $current=[string]$parent.Data
    }
    throw 'Incomplete physical USB ancestry.'
}
function Get-MirrorIdentity([int]$DiskNumber,[string]$Region,[bool]$ReadOnly) {
    if (-not $IsWindows) { throw 'Physical storage access requires Windows.' }
    if ($DiskNumber -lt 1 -or $DiskNumber -gt 1024) { throw 'Explicit nonzero disk number required.' }
    if ($Region -cnotin @('UserArea','Boot0','Boot1')) { throw 'Invalid region.' }
    $disks=@(Get-Disk -Number $DiskNumber -ErrorAction Stop); $cims=@(Get-CimInstance Win32_DiskDrive -Filter "Index=$DiskNumber" -ErrorAction Stop)
    if ($disks.Count -ne 1 -or $cims.Count -ne 1) { throw 'Ambiguous device identity.' }
    $d=$disks[0]; $c=$cims[0]; $physical="\\.\PhysicalDrive$DiskNumber"
    $size=if ($Region -ceq 'UserArea') { $script:DiskBytes } else { 4194304L }
    if ([string]$c.DeviceID -ine $physical -or [string]$d.BusType -cne 'USB' -or $d.IsBoot -or $d.IsSystem -or $d.IsOffline) { throw 'Refusing a system, offline or non-USB device.' }
    if ([bool]$d.IsReadOnly -ne $ReadOnly -or [long]$d.Size -ne $size -or [int]$d.LogicalSectorSize -ne 512 -or [int]$d.PhysicalSectorSize -ne 512) { throw 'Device length, sectors or write protection differs from selected profile/region.' }
    $serial=([string]$d.SerialNumber).Trim()
    if (-not $serial -or ([string]$c.SerialNumber).Trim() -cne $serial) { throw 'Disk serials are missing or disagree.' }
    $chain=@(Get-PnpChain ([string]$c.PNPDeviceID)); $usb=$chain[-1]
    if ($chain[0].status -cne 'OK' -or $usb.status -cne 'OK' -or $usb.instance_id -ine "USB\VID_0525&PID_A4A5\$serial") { throw 'Not the expected U-Boot UMS physical USB ancestor.' }
    $parts=@(Get-SelectedPartitions $DiskNumber ([string]$d.PartitionStyle))
    foreach ($p in $parts) { if ($p.IsBoot -or $p.IsSystem) { throw 'A target partition is marked boot/system.' } }
    $layout=@($parts | ForEach-Object { [pscustomobject]@{number=[int]$_.PartitionNumber;offset=[long]$_.Offset;bytes=[long]$_.Size;type=[string]$_.GptType} })
    if ($Region -ceq 'UserArea') {
        if ([string]$d.PartitionStyle -cne 'GPT') { throw 'Reference user area must expose GPT.' }
        Assert-ReferenceLayout $layout
    } else {
        if ([string]$d.PartitionStyle -cnotin @('RAW','MBR') -or $parts.Count -gt 1) { throw 'Unexpected boot-region partition interpretation.' }
        foreach ($p in $parts) { if ([long]$p.Offset -ne 0 -or [long]$p.Size -ne $size) { throw 'Boot-region pseudo-partition does not cover only the region.' } }
    }
    return [pscustomobject][ordered]@{schema='family-mirror-storage-identity-v1';profile='boe-m1.1-a08';computer_name=$env:COMPUTERNAME;disk_number=$DiskNumber;physical_drive=$physical;region=$Region;size=$size;sector_bytes=512;serial=$serial;unique_id=[string]$d.UniqueId;pnp_instance_id=[string]$c.PNPDeviceID;usb_instance_id=[string]$usb.instance_id;usb_location_paths=@($usb.location_paths);read_only=$ReadOnly;partition_style=[string]$d.PartitionStyle;partitions=$layout}
}
function Get-SelectedPartitions([int]$DiskNumber,[string]$PartitionStyle) {
    try {Get-Partition -DiskNumber $DiskNumber -ErrorAction Stop | Sort-Object PartitionNumber}
    catch {
        # The Storage CIM cmdlet reports an empty RAW disk as a terminating
        # object-not-found query on DiskNumber. No other enumeration error is
        # converted into an empty partition list, including on GPT/MBR disks.
        if($PartitionStyle -ceq 'RAW' -and $_.CategoryInfo.Category -eq [Management.Automation.ErrorCategory]::ObjectNotFound -and $_.FullyQualifiedErrorId -match '^CmdletizationQuery_NotFound_DiskNumber(?:,|$)'){return}
        throw
    }
}
function Assert-SameIdentity($Expected,$Actual) {
    if (($Expected | ConvertTo-Json -Depth 30 -Compress) -cne ($Actual | ConvertTo-Json -Depth 30 -Compress)) { throw 'Selected device identity changed.' }
}
function Assert-SameUnit($Expected,$Actual) {
    foreach ($key in @('computer_name','serial','usb_instance_id')) {
        if ([string]$Expected.$key -cne [string]$Actual.$key -or -not [string]$Actual.$key) { throw "Unit identity differs: $key" }
    }
    if ((@($Expected.usb_location_paths) | ConvertTo-Json -Compress -AsArray) -cne (@($Actual.usb_location_paths) | ConvertTo-Json -Compress -AsArray)) { throw 'Physical USB port differs from backup.' }
}
function Initialize-StorageNative {
    if ('FamilyMirror.StorageNative' -as [type]) { return }
    Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.ComponentModel;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
namespace FamilyMirror {
 public static class StorageNative {
  [DllImport("kernel32.dll",SetLastError=true)] static extern bool DeviceIoControl(SafeFileHandle h,uint code,IntPtr input,uint insize,byte[] output,uint outsize,out uint returned,IntPtr ov);
  public static void AssertDisk(FileStream f,int disk,long length,bool readOnly) {
   uint n;byte[] b=new byte[12];
   if(!DeviceIoControl(f.SafeFileHandle,0x2d1080,IntPtr.Zero,0,b,12,out n,IntPtr.Zero))throw new Win32Exception(Marshal.GetLastWin32Error(),"Device number query failed");
   if(n<12||BitConverter.ToUInt32(b,0)!=7||BitConverter.ToUInt32(b,4)!=(uint)disk)throw new IOException("Wrong opened physical disk");
   b=new byte[8];
   if(!DeviceIoControl(f.SafeFileHandle,0x7405c,IntPtr.Zero,0,b,8,out n,IntPtr.Zero))throw new Win32Exception(Marshal.GetLastWin32Error(),"Disk length query failed");
   if(n<8||BitConverter.ToInt64(b,0)!=length)throw new IOException("Opened device length differs");
   bool writable=DeviceIoControl(f.SafeFileHandle,0x70024,IntPtr.Zero,0,null,0,out n,IntPtr.Zero);int error=Marshal.GetLastWin32Error();
   if(readOnly){if(writable||error!=19||f.CanWrite)throw new IOException("Expected read-only handle and ERROR_WRITE_PROTECT");}
   else if(!writable)throw new Win32Exception(error,"Expected writable UMS media");
  }
  public static uint Crc32(byte[] b,int offset,int count) {uint crc=0xffffffff;for(int i=offset;i<offset+count;i++){crc^=b[i];for(int j=0;j<8;j++)crc=(crc>>1)^((crc&1)!=0?0xedb88320u:0);}return ~crc;}
  public static void LockVolume(FileStream f,int disk,long offset,long length) {
   uint n;byte[] b=new byte[65536];
   if(!DeviceIoControl(f.SafeFileHandle,0x560000,IntPtr.Zero,0,b,(uint)b.Length,out n,IntPtr.Zero))throw new Win32Exception(Marshal.GetLastWin32Error(),"Volume extent query failed");
   if(n<32||BitConverter.ToUInt32(b,0)!=1||BitConverter.ToUInt32(b,8)!=(uint)disk||BitConverter.ToInt64(b,16)!=offset||BitConverter.ToInt64(b,24)!=length)throw new IOException("Unexpected volume extent");
   if(!DeviceIoControl(f.SafeFileHandle,0x90018,IntPtr.Zero,0,null,0,out n,IntPtr.Zero))throw new Win32Exception(Marshal.GetLastWin32Error(),"Volume lock failed; close applications using the Mirror");
   if(!DeviceIoControl(f.SafeFileHandle,0x90020,IntPtr.Zero,0,null,0,out n,IntPtr.Zero))throw new Win32Exception(Marshal.GetLastWin32Error(),"Locked volume dismount failed");
  }
 }
}
'@
}
function Open-MirrorDisk($Identity,[bool]$Write=$false) {
    Initialize-StorageNative
    if ($Write -and $Identity.read_only) { throw 'Cannot open read-only backup source for writing.' }
    $access=if ($Write) { [IO.FileAccess]::ReadWrite } else { [IO.FileAccess]::Read }
    $options=if ($Write) { [IO.FileOptions]::WriteThrough -bor [IO.FileOptions]::RandomAccess } else { [IO.FileOptions]::RandomAccess }
    # Buffer size 1 prevents read-ahead beyond the exact end of a boot region/GPT.
    $f=[IO.FileStream]::new($Identity.physical_drive,[IO.FileMode]::Open,$access,[IO.FileShare]::ReadWrite,1,$options)
    try {
        [FamilyMirror.StorageNative]::AssertDisk($f,$Identity.disk_number,$Identity.size,$Identity.read_only)
        if ($Identity.region -cne 'UserArea' -and $Identity.partition_style -ceq 'MBR') {
            if ((Get-BytesHash (Read-ExactRange $f 0 512)) -cne (Get-BytesHash ([byte[]]::new(512)))) { throw 'Boot-region MBR interpretation is allowed only for an all-zero first sector.' }
        }
        return $f
    } catch { $f.Dispose(); throw }
}
function Assert-RamBinding($Manifest,$Receipt,$Identity,[string]$ManifestSHA,[string]$Region,[bool]$Writable) {
    $prefix=if ($Writable) {'writable-'} else {'readonly-'}
    $variant=$prefix+$Region
    if ($Manifest.schema -cne 'family-mirror-ram-bundle-v1' -or $Receipt.schema -cne 'family-mirror-ram-transfer-v1' -or $Receipt.status -cne 'ram-jump-acknowledged-not-ums-verified') { throw 'Wrong RAM bundle or transfer receipt schema/status.' }
    if ($Manifest.writable -isnot [bool] -or $Receipt.writable -isnot [bool]) {throw 'RAM writable flags must be JSON booleans.'}
    if ($Manifest.variant -cne $variant -or $Receipt.variant -cne $variant -or $Manifest.region -cne $Region -or $Receipt.region -cne $Region -or [bool]$Manifest.writable -ne $Writable -or [bool]$Receipt.writable -ne $Writable -or $Receipt.manifest_sha256 -cne $ManifestSHA) { throw 'RAM variant does not establish the selected eMMC region.' }
    if ($Receipt.computer_name -cne $Identity.computer_name -or $Receipt.usb_location_path -cnotin @($Identity.usb_location_paths)) { throw 'RAM transfer and UMS device were not on the same host/physical USB port.' }
    $age=Get-AgeMinutes $Receipt.completed_utc
    if ($age -lt 0 -or $age -gt 30) { throw 'RAM transfer receipt is stale; make a fresh verified transfer.' }
}
function Assert-Environment([byte[]]$Bytes,[string]$Stage) {
    Initialize-StorageNative
    if ($Bytes.Length -ne 4096 -or [BitConverter]::ToUInt32($Bytes,0) -ne [FamilyMirror.StorageNative]::Crc32($Bytes,4,4092)) { throw 'Invalid 4KiB U-Boot environment CRC.' }
    $s=[Text.Encoding]::ASCII.GetString($Bytes,4,4092);$end=$s.IndexOf("`0`0",[StringComparison]::Ordinal)
    if ($end -lt 0) { throw 'Missing environment terminator.' }
    $entries=@($s.Substring(0,$end).Split([char]0));$keys=@{}
    foreach($entry in $entries){$eq=$entry.IndexOf('=');if($eq -le 0){throw 'Invalid environment entry.'};$key=$entry.Substring(0,$eq);if($keys.ContainsKey($key)){throw 'Duplicate environment key.'};$keys[$key]=$entry.Substring($eq+1)}
    $expected=if ($Stage -ceq 'EnvTest') { 'ums 0 mmc 2' } else { 'mmc dev 2; fatload mmc 2:4 0x40800000 /boot.scr; source 0x40800000' }
    if ($keys['bootcmd'] -cne $expected) { throw 'Environment does not contain the approved boot command.' }
}
function Get-StageSpec($Plan,[string]$Stage) {
    $key=switch -CaseSensitive ($Stage) { 'EnvTest' {'env_test'} 'Rootfs' {'rootfs'} 'Boot' {'boot'} 'EnvFinal' {'env_final'} default {throw 'Unknown write stage.'} }
    $a=$Plan.artifacts.$key;Assert-SHA ([string]$a.sha256)
    $offset=switch -CaseSensitive ($Stage) { 'EnvTest' {4194304L} 'EnvFinal' {4194304L} 'Boot' {83886080L} 'Rootfs' {7675576320L} }
    $size=[long]$a.bytes
    if ([long]$a.target_offset -ne $offset -or $size -le 0 -or $size%512 -ne 0) { throw 'Artifact violates a fixed stage boundary.' }
    if (($Stage -in @('EnvTest','EnvFinal') -and $size -ne 4096) -or ($Stage -ceq 'Boot' -and $size -ne 67108864) -or ($Stage -ceq 'Rootfs' -and $size -gt 6274678784)) { throw 'Artifact length exceeds the fixed allowlist.' }
    [pscustomobject]@{stage=$Stage;key=$key;offset=$offset;bytes=$size;sha256=[string]$a.sha256;path=[string]$a.path}
}
function Assert-Plan($Plan) {
    if ($Plan.schema -cne 'family-mirror-install-plan-v1' -or $Plan.status -cne 'ready-for-reviewed-write' -or [long]$Plan.source_disk_bytes -ne $script:DiskBytes -or [int]$Plan.layout.sector_bytes -ne 512) { throw 'Unsupported or incomplete installation plan.' }
    Assert-ReferenceLayout $Plan.layout.partitions
    foreach ($stage in @('EnvTest','Rootfs','Boot','EnvFinal')) { $null=Get-StageSpec $Plan $stage }
    if ([long]$Plan.environment.offset -ne 4194304 -or [int]$Plan.environment.bytes -ne 4096 -or $Plan.environment.original_sha256 -cne (Get-BytesHash ([byte[]]::new(4096)))) { throw 'Reference profile requires the original empty 4KiB environment window.' }
    if ($Plan.environment.test_sha256 -cne $Plan.artifacts.env_test.sha256 -or $Plan.environment.final_sha256 -cne $Plan.artifacts.env_final.sha256) { throw 'Environment hash graph disagrees.' }
    $required=@(@(0L,17408L),@(($script:DiskBytes-16896L),16896L),@(16777216L,4096L),@(83881984L,4096L),@(159383552L,12288L))
    foreach ($r in $required) {
        $match=@($Plan.anchors | Where-Object { [long]$_.offset -eq $r[0] -and [long]$_.bytes -eq $r[1] })
        if ($match.Count -ne 1) { throw 'Missing or duplicate mandatory GPT/Android anchor.' }; Assert-SHA ([string]$match[0].sha256)
    }
    if (@($Plan.anchors).Count -ne 5) { throw 'Unexpected anchor definition.' }
}
function Open-PlanPayload([string]$PlanPath,$Plan,[string]$Stage) {
    $s=Get-StageSpec $Plan $Stage
    if ([IO.Path]::IsPathRooted($s.path) -or $s.path -match '(^|[\\/])\.\.([\\/]|$)' -or $s.path.Contains(':')) { throw 'Payload path must stay beneath the plan directory.' }
    $path=Assert-LocalFile (Join-Path ([IO.Path]::GetDirectoryName([IO.Path]::GetFullPath($PlanPath))) $s.path)
    $f=[IO.FileStream]::new($path,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
    try {
        if ($f.Length -ne $s.bytes -or (Get-StreamHash $f 0 $s.bytes) -cne $s.sha256) { throw 'Payload length/hash changed.' }
        if ($Stage -in @('EnvTest','EnvFinal')) { Assert-Environment (Read-ExactRange $f 0 4096) $Stage }
        return [pscustomobject]@{spec=$s;stream=$f;path=$path}
    } catch { $f.Dispose();throw }
}
function Open-VerifiedBackups($Plan) {
    $opened=[Collections.Generic.List[object]]::new()
    try {
        foreach ($region in @('UserArea','Boot0','Boot1')) {
            $b=$Plan.backups.$region;$path=Assert-LocalFile ([string]$b.path);$receipt=Read-PinnedJson ([string]$b.receipt_path) ([string]$b.receipt_sha256)
            $size=if ($region -ceq 'UserArea') {$script:DiskBytes} else {4194304L}
            Assert-SHA ([string]$b.sha256)
            if ([long]$b.bytes -ne $size -or $receipt.schema -cne 'family-mirror-backup-v1' -or $receipt.status -cne 'verified' -or $receipt.region -cne $region -or [long]$receipt.bytes -ne $size -or $receipt.windows_write_protection -isnot [bool] -or -not $receipt.windows_write_protection) {throw 'Backup receipt/profile mismatch.'}
            foreach($key in @('first_source_sha256','second_source_sha256','stored_image_sha256')) {if($receipt.$key -cne $b.sha256){throw 'Backup verification passes differ.'}}
            if ([IO.Path]::GetFullPath([string]$receipt.image_path) -cne $path) {throw 'Backup receipt references a different image path.'}
            $f=[IO.FileStream]::new($path,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
            $opened.Add([pscustomobject]@{region=$region;stream=$f;receipt=$receipt;path=$path})
            if ($f.Length -ne $size -or (Get-StreamHash $f 0 $size) -cne $b.sha256) {throw 'Full backup hash differs.'}
        }
        Assert-SameUnit $opened[0].receipt.identity $opened[1].receipt.identity
        Assert-SameUnit $opened[0].receipt.identity $opened[2].receipt.identity
        return $opened.ToArray()
    } catch {foreach($b in $opened){$b.stream.Dispose()};throw}
}
function Assert-AnchorData([IO.Stream]$Stream,$Plan,[bool]$Normalized=$false) {
    foreach ($a in $Plan.anchors) {
        $expected=[string]$a.sha256
        if ($Normalized -and [long]$a.offset -eq 0 -and [long]$a.bytes -eq 17408) { Assert-SHA ([string]$Plan.gpt_normalized_first34_sha256);$expected=[string]$Plan.gpt_normalized_first34_sha256 }
        if ((Get-StreamHash $Stream ([long]$a.offset) ([long]$a.bytes)) -cne $expected) {throw 'Exact GPT/Android anchor differs; no repair or generic normalization is allowed.'}
    }
}
function Assert-WriteReceipt($Receipt,$Plan,[string]$PlanSHA,[string]$Stage,$Identity) {
    $s=Get-StageSpec $Plan $Stage
    if ($Receipt.schema -cne 'family-mirror-write-receipt-v1' -or $Receipt.status -cne 'verified' -or $Receipt.stage -cne $Stage -or $Receipt.plan_sha256 -cne $PlanSHA -or [long]$Receipt.offset -ne $s.offset -or [long]$Receipt.bytes -ne $s.bytes -or $Receipt.payload_sha256 -cne $s.sha256 -or $Receipt.readback_sha256 -cne $s.sha256 -or $Receipt.anchors_unchanged -isnot [bool] -or $Receipt.adjacent_guards_unchanged -isnot [bool] -or -not $Receipt.anchors_unchanged -or -not $Receipt.adjacent_guards_unchanged) {throw 'Prerequisite write receipt does not prove this plan and stage.'}
    Assert-SameUnit $Receipt.identity $Identity
}
function Assert-PlanBackupAnchors($Plan,[IO.Stream]$Backup) {
    Assert-AnchorData $Backup $Plan
    if ((Get-StreamHash $Backup 4194304 4096) -cne $Plan.environment.original_sha256) {throw 'Original environment window differs from plan.'}
    if ($Plan.PSObject.Properties['gpt_normalized_first34_sha256'] -and $Plan.gpt_normalized_first34_sha256) {
        Initialize-StorageNative
        $b=Read-ExactRange $Backup 0 17408
        if ([Text.Encoding]::ASCII.GetString($b,512,8) -cne 'EFI PART' -or [BitConverter]::ToUInt64($b,544) -ne 27262975 -or [BitConverter]::ToUInt64($b,560) -ne 27262942) {throw 'Only the documented reference primary-GPT normalization is supported.'}
        $headerBytes=[BitConverter]::ToInt32($b,524)
        if ($headerBytes -ne 92) {throw 'Unexpected GPT header length.'}
        [BitConverter]::GetBytes([uint64]30777343).CopyTo($b,544)
        [BitConverter]::GetBytes([uint64]30777310).CopyTo($b,560)
        [Array]::Clear($b,528,4)
        [BitConverter]::GetBytes([FamilyMirror.StorageNative]::Crc32($b,512,$headerBytes)).CopyTo($b,528)
        if ((Get-BytesHash $b) -cne $Plan.gpt_normalized_first34_sha256) {throw 'Normalized GPT hash is not the exact backup-derived reference transform.'}
    }
}
function Write-ApprovedRange([IO.Stream]$Target,[IO.Stream]$Source,$Plan,[string]$Stage) {
    $s=Get-StageSpec $Plan $Stage
    if (-not $Target.CanRead -or -not $Target.CanWrite -or -not $Target.CanSeek -or $Source.Length -ne $s.bytes) {throw 'Invalid approved write streams.'}
    if ((Get-StreamHash $Source 0 $s.bytes) -cne $s.sha256) {throw 'Source hash changed before the first write.'}
    [void]$Target.Seek($s.offset,[IO.SeekOrigin]::Begin)
    $hash=Get-StreamHash $Source 0 $s.bytes $Target
    if ($Target -is [IO.FileStream]) {$Target.Flush($true)} else {$Target.Flush()}
    return $hash
}
function Lock-MirrorVolumes($Identity) {
    Initialize-StorageNative
    $opened=[Collections.Generic.List[object]]::new()
    try {
        foreach($n in @(4,9)) {
            $parts=@(Get-Partition -DiskNumber $Identity.disk_number -PartitionNumber $n -ErrorAction Stop)
            if($parts.Count -ne 1){throw 'Target partition association changed.'};$p=$parts[0]
            $volumes=@(Get-CimAssociatedInstance -InputObject $p -Association MSFT_PartitionToVolume -ResultClassName MSFT_Volume -ErrorAction Stop)
            if($volumes.Count -gt 1){throw 'Ambiguous target volume.'}
            if($volumes.Count -eq 0){if(@($p.AccessPaths | Where-Object {$_}).Count){throw 'Target mount path has no volume association.'};continue}
            $v=$volumes[0];$path=[string]$v.Path
            if($path -notmatch '^\\\\\?\\Volume\{[0-9a-fA-F-]{36}\}\\$'){throw 'Not a canonical target volume GUID path.'}
            $f=[IO.FileStream]::new($path.TrimEnd([char]'\'),[IO.FileMode]::Open,[IO.FileAccess]::ReadWrite,[IO.FileShare]::ReadWrite)
            $opened.Add($f)
            [FamilyMirror.StorageNative]::LockVolume($f,$Identity.disk_number,[long]$p.Offset,[long]$p.Size)
        }
        return $opened.ToArray()
    }catch{foreach($f in $opened){$f.Dispose()};throw}
}
Export-ModuleMember -Function *
