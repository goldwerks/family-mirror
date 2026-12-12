#requires -Version 7.2
# Offline only. This harness creates ordinary temporary files and synthetic
# streams. It never calls Get-Disk, PnP, Open-MirrorDisk or a native device IOCTL.
[CmdletBinding()]
param([switch]$SkipLargeCountTest)
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
Import-Module (Join-Path $PSScriptRoot 'MirrorStorage.psm1') -Force -DisableNameChecking
$script:passed=0
function Check([bool]$condition,[string]$name){if(-not $condition){throw "FAILED: $name"};$script:passed++;Write-Host "PASS $name"}
function Reject([scriptblock]$action,[string]$name){$failed=$false;try{& $action | Out-Null}catch{$failed=$true};Check $failed $name}
function Clone($obj){$obj | ConvertTo-Json -Depth 40 | ConvertFrom-Json -Depth 40}
Initialize-StorageNative # Compiles CRC/native declarations; does not call IOCTLs.
if(-not ('FamilyMirror.TestSparseStream' -as [type])) {
Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.Collections.Generic;
namespace FamilyMirror {
 public class TestSparseStream:Stream {
  public long Size,Pos,Written;public int WriteCalls;
  readonly Dictionary<long,byte[]> pages=new Dictionary<long,byte[]>();
  public TestSparseStream(long length){Size=length;}
  public override bool CanRead=>true;public override bool CanWrite=>true;public override bool CanSeek=>true;
  public override long Length=>Size;public override long Position{get=>Pos;set=>Pos=value;}
  public override long Seek(long p,SeekOrigin o){Pos=o==SeekOrigin.Begin?p:o==SeekOrigin.Current?Pos+p:Size+p;if(Pos<0)throw new IOException();return Pos;}
  public override void Flush(){}public override void SetLength(long n){Size=n;}
  public override int Read(byte[] b,int o,int n){n=(int)Math.Min((long)n,Math.Max(0,Size-Pos));Array.Clear(b,o,n);int done=0;while(done<n){long page=Pos/4096;int off=(int)(Pos%4096),take=Math.Min(4096-off,n-done);byte[] data;if(pages.TryGetValue(page,out data))Array.Copy(data,off,b,o+done,take);done+=take;Pos+=take;}return n;}
  public override void Write(byte[] b,int o,int n){if(Pos+n>Size)throw new IOException("past fixture boundary");WriteCalls++;Written+=n;int done=0;while(done<n){long page=Pos/4096;int off=(int)(Pos%4096),take=Math.Min(4096-off,n-done);byte[] data;if(!pages.TryGetValue(page,out data)){data=new byte[4096];pages[page]=data;}Array.Copy(b,o+done,data,off,take);done+=take;Pos+=take;}}
 }
 public class TestZeroStream:Stream {
  public long Size,Pos,Count;public int Calls;public TestZeroStream(long n){Size=n;}
  public override bool CanRead=>true;public override bool CanWrite=>true;public override bool CanSeek=>true;
  public override long Length=>Size;public override long Position{get=>Pos;set=>Pos=value;}
  public override long Seek(long p,SeekOrigin o){if(o!=SeekOrigin.Begin)throw new NotSupportedException();return Pos=p;}
  public override void Flush(){}public override void SetLength(long n){Size=n;}
  public override int Read(byte[] b,int o,int n){n=(int)Math.Min((long)n,Math.Max(0,Size-Pos));Array.Clear(b,o,n);Pos+=n;Calls++;return n;}
  public override void Write(byte[] b,int o,int n){Pos+=n;Count+=n;Calls++;}
 }
}
'@
}
function Env([string]$bootcmd){
    $b=[byte[]]::new(4096);$s=[Text.Encoding]::ASCII.GetBytes("bootcmd=$bootcmd`0`0");$s.CopyTo($b,4)
    [BitConverter]::GetBytes([FamilyMirror.StorageNative]::Crc32($b,4,4092)).CopyTo($b,0)
    return ,$b
}
$test=Env 'ums 0 mmc 2';$final=Env 'mmc dev 2; fatload mmc 2:4 0x40800000 /boot.scr; source 0x40800000'
$geometry=@(@(1,'dtbo_a',8388608L,4194304L),@(2,'dtbo_b',12582912L,4194304L),@(3,'boot_a',16777216L,67108864L),@(4,'boot_b',83886080L,67108864L),@(5,'misc',150994944L,4194304L),@(6,'metadata',155189248L,2097152L),@(7,'presistdata',157286400L,1048576L),@(8,'super',159383552L,7516192768L),@(9,'userdata',7675576320L,6274678784L),@(10,'fbmisc',13950255104L,1048576L),@(11,'vbmeta_a',13952352256L,1048576L),@(12,'vbmeta_b',13954449408L,1048576L))
$parts=@($geometry | ForEach-Object {[pscustomobject]@{number=$_[0];name=$_[1];offset=$_[2];bytes=$_[3];guid='00000000-0000-0000-0000-000000000001'}})
$anchors=@(@(0L,17408),@(15757983232L,16896),@(16777216L,4096),@(83881984L,4096),@(159383552L,12288))
$p=[pscustomobject]@{
    schema='family-mirror-install-plan-v1';status='ready-for-reviewed-write';source_disk_bytes=15758000128L
    layout=[pscustomobject]@{sector_bytes=512;partitions=$parts}
    environment=[pscustomobject]@{offset=4194304;bytes=4096;original_sha256=(Get-BytesHash ([byte[]]::new(4096)));test_sha256=(Get-BytesHash $test);final_sha256=(Get-BytesHash $final)}
    artifacts=[pscustomobject]@{
        env_test=[pscustomobject]@{path='env-test.bin';bytes=4096;target_offset=4194304;sha256=(Get-BytesHash $test)}
        env_final=[pscustomobject]@{path='env-final.bin';bytes=4096;target_offset=4194304;sha256=(Get-BytesHash $final)}
        rootfs=[pscustomobject]@{path='rootfs.img';bytes=3670016000L;target_offset=7675576320L;sha256=('a'*64)}
        boot=[pscustomobject]@{path='boot.img';bytes=67108864;target_offset=83886080;sha256=('b'*64)}
    }
    anchors=@($anchors | ForEach-Object {[pscustomobject]@{offset=$_[0];bytes=$_[1];sha256=(Get-BytesHash ([byte[]]::new($_[1])))}})
    gpt_normalized_first34_sha256=$null
}
Assert-Plan $p;Check $true 'reference geometry and 64-bit rootfs length accepted'
foreach($file in (Get-ChildItem $PSScriptRoot -File | Where-Object Extension -In '.ps1','.psm1')) {
    $parse=$null;$null=[Management.Automation.Language.Parser]::ParseFile($file.FullName,[ref]$null,[ref]$parse)
    Check ($parse.Count -eq 0) "PowerShell syntax $($file.Name)"
}
$bad=Clone $p;$bad.layout.partitions[3].offset++
Reject {Assert-Plan $bad} 'altered partition geometry rejected'
$bad=Clone $p;$bad.artifacts.rootfs.bytes=6274679296L
Reject {Assert-Plan $bad} 'rootfs cannot reach adjacent fbmisc partition'
$bad=Clone $p;$bad.artifacts.env_test.target_offset=0
Reject {Assert-Plan $bad} 'arbitrary raw write offset rejected'
$bad=Clone $p;$bad.anchors=$bad.anchors[0..3]
Reject {Assert-Plan $bad} 'missing protected anchor rejected'
Assert-Environment $test 'EnvTest';Assert-Environment $final 'EnvFinal';Check $true 'both approved environment commands validate'
$badEnv=$test.Clone();$badEnv[40]=$badEnv[40] -bxor 1
Reject {Assert-Environment $badEnv 'EnvTest'} 'corrupt environment CRC rejected'
$badEnv=Env 'run arbitrary_command'
Reject {Assert-Environment $badEnv 'EnvTest'} 'unapproved boot command rejected'
$target=[FamilyMirror.TestSparseStream]::new(15758000128L)
try {
    $source=[IO.MemoryStream]::new($test,$false)
    try {$hash=Write-ApprovedRange $target $source $p 'EnvTest'} finally {$source.Dispose()}
    Check ($hash -ceq $p.environment.test_sha256 -and $target.Written -eq 4096) 'only exact EnvTest bytes written'
    Check ((Get-StreamHash $target 4194304 4096) -ceq $hash) 'full independent range readback matches'
    Check ((Get-StreamHash $target 4193792 512) -ceq (Get-BytesHash ([byte[]]::new(512))) -and (Get-StreamHash $target 4198400 512) -ceq (Get-BytesHash ([byte[]]::new(512)))) 'both adjacent sectors untouched'
    Assert-AnchorData $target $p;Check $true 'all protected GPT/Android anchors unchanged'
    $calls=$target.WriteCalls;$source=[IO.MemoryStream]::new([byte[]]::new(4096),$false)
    try {Reject {Write-ApprovedRange $target $source $p 'EnvTest'} 'payload hash mismatch fails before write'} finally {$source.Dispose()}
    Check ($target.WriteCalls -eq $calls) 'rejected payload performed zero writes'
    $source=[IO.MemoryStream]::new([byte[]]::new(2048),$false)
    try {Reject {Write-ApprovedRange $target $source $p 'EnvTest'} 'short payload fails before write'} finally {$source.Dispose()}
    Check ($target.WriteCalls -eq $calls) 'short source performed zero writes'
    $target.Position=0;$target.Write([byte[]]@(1),0,1)
    Reject {Assert-AnchorData $target $p} 'changed protected GPT bytes rejected'
} finally {$target.Dispose()}
$id=[pscustomobject]@{computer_name='OFFLINE-TEST';serial='TEST-ONLY';usb_instance_id='USB\VID_0525&PID_A4A5\TEST-ONLY';usb_location_paths=@('TEST-PORT');disk_number=7}
$m=[pscustomobject]@{schema='family-mirror-ram-bundle-v1';variant='readonly-Boot0';region='Boot0';writable=$false}
$r=[pscustomobject]@{schema='family-mirror-ram-transfer-v1';status='ram-jump-acknowledged-not-ums-verified';variant='readonly-Boot0';region='Boot0';writable=$false;manifest_sha256=('c'*64);computer_name='OFFLINE-TEST';usb_location_path='TEST-PORT';completed_utc=[DateTimeOffset]::UtcNow.ToString('o')}
Assert-RamBinding $m $r $id ('c'*64) 'Boot0' $false;Check $true 'same-host same-port Boot0 RAM binding accepted'
Reject {Assert-RamBinding $m $r $id ('c'*64) 'Boot1' $false} 'equal-size Boot0 cannot masquerade as Boot1'
$bad=Clone $r;$bad.usb_location_path='ANOTHER-PORT'
Reject {Assert-RamBinding $m $bad $id ('c'*64) 'Boot0' $false} 'different USB port rejected'
$bad=Clone $r;$bad.completed_utc=[DateTimeOffset]::UtcNow.AddMinutes(-31).ToString('o')
Reject {Assert-RamBinding $m $bad $id ('c'*64) 'Boot0' $false} 'stale RAM session rejected'
$bad=Clone $r;$bad.writable='false'
Reject {Assert-RamBinding $m $bad $id ('c'*64) 'Boot0' $false} 'string pretending to be boolean rejected'
$roundtrip=([pscustomobject]@{completed_utc=[DateTimeOffset]::UtcNow.ToString('o')} | ConvertTo-Json | ConvertFrom-Json)
$age=Get-AgeMinutes $roundtrip.completed_utc
Check ($age -ge 0 -and $age -lt 1) 'JSON-roundtrip timestamp preserves UTC freshness'
$age=Get-AgeMinutes ([DateTime]::UtcNow)
Check ($age -ge 0 -and $age -lt 1) 'deserialized DateTime preserves UTC freshness'
Reject {Get-AgeMinutes ([DateTime]::SpecifyKind([DateTime]::UtcNow,[DateTimeKind]::Unspecified))} 'ambiguous timestamp timezone rejected'
$receipt=[pscustomobject]@{schema='family-mirror-write-receipt-v1';status='verified';stage='EnvTest';plan_sha256=('d'*64);offset=4194304;bytes=4096;payload_sha256=$p.environment.test_sha256;readback_sha256=$p.environment.test_sha256;anchors_unchanged=$true;adjacent_guards_unchanged=$true;identity=$id}
Assert-WriteReceipt $receipt $p ('d'*64) 'EnvTest' $id;Check $true 'matching verified receipt accepted'
$bad=Clone $receipt;$bad.readback_sha256='e'*64
Reject {Assert-WriteReceipt $bad $p ('d'*64) 'EnvTest' $id} 'receipt with corrupt readback rejected'
$bad=Clone $receipt;$bad.plan_sha256='e'*64
Reject {Assert-WriteReceipt $bad $p ('d'*64) 'EnvTest' $id} 'receipt from a different plan rejected'
$badId=Clone $id;$badId.serial='WRONG'
Reject {Assert-WriteReceipt $receipt $p ('d'*64) 'EnvTest' $badId} 'receipt from a different mirror rejected'
$storageModule=Get-Module MirrorStorage
& $storageModule {
    function script:Get-Partition {
        param($DiskNumber,$ErrorAction)
        throw [Management.Automation.ErrorRecord]::new([Exception]::new('fixture no partitions'),'CmdletizationQuery_NotFound_DiskNumber,Get-Partition',[Management.Automation.ErrorCategory]::ObjectNotFound,$DiskNumber)
    }
}
try {
    $parts=@(Get-SelectedPartitions 7 'RAW');Check ($parts.Count -eq 0) 'expected RAW disk partition-not-found becomes empty list'
    Reject {Get-SelectedPartitions 7 'GPT'} 'GPT partition-not-found remains fatal'
    & $storageModule {function script:Get-Partition {param($DiskNumber,$ErrorAction) throw 'fixture access denied'}}
    Reject {Get-SelectedPartitions 7 'RAW'} 'RAW access or enumeration error remains fatal'
} finally {& $storageModule {Remove-Item Function:script:Get-Partition}}
if(-not $SkipLargeCountTest){
    $bytes=2147484160L;$large=[FamilyMirror.TestZeroStream]::new($bytes);$sink=[FamilyMirror.TestZeroStream]::new($bytes)
    try {$hash=Get-StreamHash $large 0 $bytes $sink;Check ($hash.Length -eq 64 -and $large.Position -eq $bytes -and $sink.Count -eq $bytes -and $sink.Calls -gt 512) 'greater-than-2GiB copy/hash stays 64-bit without truncation'} finally {$large.Dispose();$sink.Dispose()}
}
$temp=Join-Path ([IO.Path]::GetTempPath()) ('mirror-storage-test-'+[guid]::NewGuid().ToString('N'))
$null=[IO.Directory]::CreateDirectory($temp)
try {
    $path=Join-Path $temp 'receipt.json';$hash=Write-NewJson $path $receipt
    $again=Read-PinnedJson $path $hash;Check ($again.stage -ceq 'EnvTest') 'pinned ordinary JSON roundtrip'
    Reject {Write-NewJson $path $receipt} 'receipt cannot be silently overwritten'
    [IO.File]::AppendAllText($path,' ')
    Reject {Read-PinnedJson $path $hash} 'changed receipt bytes rejected by explicit hash pin'
    [IO.File]::WriteAllBytes((Join-Path $temp 'env-test.bin'),$test)
    $pp=Join-Path $temp 'plan.json';$null=Write-NewJson $pp $p
    $opened=Open-PlanPayload $pp $p 'EnvTest';$opened.stream.Dispose();Check $true 'relative pinned payload opens read-only'
    $bad=Clone $p;$bad.artifacts.env_test.path='../outside.bin'
    Reject {Open-PlanPayload $pp $bad 'EnvTest'} 'payload path traversal rejected'
} finally {
    # Delete only files this test itself created; no recursion or computed device paths.
    foreach($name in @('receipt.json','env-test.bin','plan.json')){ $file=Join-Path $temp $name;if([IO.File]::Exists($file)){[IO.File]::Delete($file)} }
    [IO.Directory]::Delete($temp)
}
& (Join-Path $PSScriptRoot 'Test-StorageWorkflow.ps1') -FixturePlan $p -EnvironmentBytes $test -FixtureIdentity $id
$script:passed+=5
Write-Host "Storage guards: $script:passed offline checks passed. No physical device was opened."
