# Pure validation shared by the RAM launcher and its offline tests.
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Assert-Condition([bool]$Condition, [string]$Message) {
    if (-not $Condition) { throw $Message }
}

function Get-RegularFile([string]$Path) {
    $item = Get-Item -LiteralPath $Path -Force -ErrorAction Stop
    Assert-Condition (-not $item.PSIsContainer) 'Expected an ordinary file.'
    $check = $item
    while ($null -ne $check) {
        Assert-Condition (($check.Attributes -band [IO.FileAttributes]::ReparsePoint) -eq 0) 'Reparse-point file paths are forbidden.'
        $check = if ($check -is [IO.FileInfo]) { $check.Directory } else { $check.Parent }
    }
    return $item
}

function Get-FileSHA([string]$Path) {
    [void](Get-RegularFile $Path)
    return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()
}

function Get-Required($Object, [string]$Name) {
    Assert-Condition ($null -ne $Object -and $null -ne $Object.PSObject.Properties[$Name]) "Missing property: $Name"
    return $Object.$Name
}

function Get-VariantSpec([string]$Variant) {
    switch -CaseSensitive ($Variant) {
        'readonly-UserArea' { return [pscustomobject]@{Region='UserArea';Writable=$false;Command='ums 0 mmc 2'} }
        'readonly-Boot0' { return [pscustomobject]@{Region='Boot0';Writable=$false;Command='ums 0 mmc 2.1:0'} }
        'readonly-Boot1' { return [pscustomobject]@{Region='Boot1';Writable=$false;Command='ums 0 mmc 2.2:0'} }
        'writable-UserArea' { return [pscustomobject]@{Region='UserArea';Writable=$true;Command='ums 0 mmc 2.0:0'} }
        default { throw 'Unknown RAM build variant.' }
    }
}

function Read-RamBundle([string]$Bundle, [string]$ManifestSHA256) {
    Assert-Condition ($ManifestSHA256 -cmatch '^[a-f0-9]{64}$') 'Supply the reviewed lowercase RAM manifest SHA256.'
    $root = (Get-Item -LiteralPath $Bundle -Force).FullName
    $manifestPath = Join-Path $root 'ram-manifest.json'
    Assert-Condition ((Get-FileSHA $manifestPath) -ceq $ManifestSHA256) 'RAM manifest hash mismatch.'
    $m = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
    Assert-Condition ((Get-Required $m 'schema') -ceq 'family-mirror-ram-bundle-v1') 'Unsupported RAM manifest.'
    Assert-Condition ((Get-Required $m 'model') -ceq 'lululemon Mirror V1.1') 'Unexpected model.'
    $spec = Get-VariantSpec (Get-Required $m 'variant')
    Assert-Condition ((Get-Required $m 'region') -ceq $spec.Region) 'Region/profile mismatch.'
    $writable = Get-Required $m 'writable'
    Assert-Condition ($writable -is [bool] -and $writable -eq $spec.Writable) 'Writable/profile mismatch.'
    Assert-Condition ((Get-Required $m 'boot_command') -ceq $spec.Command) 'Boot command/profile mismatch.'
    $revisions = @{
        reference_commit='2f48c62a6576f27bc0da5f26ce1f54d8a69ddde5'
        uboot_commit='d26632454196662187c2562e404655fa88eea4cb'
        imx_mkimage_commit='1b577853ae1afe1f26cdef27548da52fb424af48'
    }
    foreach ($key in $revisions.Keys) { Assert-Condition ((Get-Required $m $key) -ceq $revisions[$key]) "Wrong revision: $key" }
    $addresses = [ordered]@{'spl_0-60k.img'=$null;'atf.bin'='0x00920000';'tee.bin'='0xbe000000';'u-boot.bin'='0x40200000';'fdt.dtb'='0x43000000';'shim.imx'='0x40000000'}
    $referencePins = @{
        'spl_0-60k.img'=@(393216L,'2b46eb4059d59bfd60df1d8f159a27de84fbe6ca91c140b26ffe6dad7368daad')
        'atf.bin'=@(45552L,'4c881c3e6c8936c883ba0c60a40f1c2bf3136a483e026f414da3eee1f26fc2b4')
        'tee.bin'=@(1420560L,'ae58ee74c5ab118fa2034c263bc925172232175a907c407789b546ba9eef1c1d')
        'fdt.dtb'=@(35632L,'d6f8dc9aac1dcbf8fe7733f8d8b9c5fd8e7cbae56718f862c641ce2609b5e619')
    }
    $payloads = Get-Required $m 'payloads'
    $actualNames = @($payloads.PSObject.Properties.Name | Sort-Object)
    Assert-Condition (($actualNames -join '|') -ceq (@($addresses.Keys | Sort-Object) -join '|')) 'Unexpected payload set.'
    foreach ($name in $addresses.Keys) {
        $record = Get-Required $payloads $name
        $path = Join-Path $root $name
        $item = Get-RegularFile $path
        $digest = Get-Required $record 'sha256'
        Assert-Condition ($digest -cmatch '^[a-f0-9]{64}$' -and (Get-FileSHA $path) -ceq $digest) "Payload hash mismatch: $name"
        Assert-Condition ($item.Length -eq (Get-Required $record 'bytes')) "Payload length mismatch: $name"
        Assert-Condition ((Get-Required $record 'ram_address') -ceq $addresses[$name]) "Unexpected RAM address: $name"
        if ($referencePins.ContainsKey($name)) {
            Assert-Condition ($item.Length -eq $referencePins[$name][0] -and $digest -ceq $referencePins[$name][1]) "Unrecognized reference component: $name"
        } elseif ($name -ceq 'u-boot.bin') {
            Assert-Condition ($item.Length -ge 65536 -and $item.Length -le 8388608) 'U-Boot exceeds the bounded RAM payload range.'
        } else {
            Assert-Condition ($item.Length -gt 64 -and $item.Length -le 65536) 'Shim exceeds the bounded RAM payload range.'
        }
    }
    $evidence = Get-Required $m 'build_evidence'
    Assert-Condition ((Get-Required $evidence 'path') -ceq 'build-evidence.json') 'Unexpected build evidence path.'
    $evidencePath = Join-Path $root 'build-evidence.json'
    Assert-Condition ((Get-FileSHA $evidencePath) -ceq (Get-Required $evidence 'sha256')) 'Build evidence changed.'
    $b = Get-Content -LiteralPath $evidencePath -Raw | ConvertFrom-Json
    Assert-Condition ((Get-Required $b 'status') -ceq 'built-and-statically-checked-not-device-tested') 'Build did not pass static checks.'
    Assert-Condition ((Get-Required $b 'region') -ceq $spec.Region -and (Get-Required $b 'boot_command') -ceq $spec.Command) 'Build evidence variant mismatch.'
    foreach ($key in $revisions.Keys) { Assert-Condition ((Get-Required $b $key) -ceq $revisions[$key]) "Build evidence revision mismatch: $key" }
    $outputs = Get-Required $b 'outputs'
    foreach ($pair in @(@('uboot/u-boot.bin','u-boot.bin'),@('shim/shim.imx','shim.imx'))) {
        $output = Get-Required $outputs $pair[0]
        $payload = Get-Required $payloads $pair[1]
        Assert-Condition ((Get-Required $output 'sha256') -ceq $payload.sha256 -and (Get-Required $output 'bytes') -eq $payload.bytes) 'Payload is not from recorded build.'
    }
    $inputs = Get-Required $b 'inputs'
    $builder = if ($spec.Writable) {'scripts/build-linux-install-userarea.py'} else {'scripts/build-linux-backup.py'}
    $builderHash = if ($spec.Writable) {'344b0bfb1f8105d6a364a4b04284a93df609d42b7494b4fe0f9638d6ff8a116d'} else {'a8311976066e0d38df6b1ca129f3b07567db0c0d88f5b44416013d35bd0e70be'}
    Assert-Condition ((Get-Required $inputs $builder) -ceq $builderHash) 'Unreviewed builder source.'
    Assert-Condition ((Get-Required $inputs 'scripts/verify-linux-shim.py') -ceq '804ff918071b910b49995997919f9d44d7f2f6802e3d0783d68451d5568cb014') 'Unreviewed shim verifier.'
    if ($spec.Writable) {
        $buildWritable = Get-Required $b 'writable'
        Assert-Condition ((Get-Required $b 'profile') -ceq 'InstallUserAreaWritable' -and $buildWritable -is [bool] -and $buildWritable) 'Missing writable-build evidence.'
        Assert-Condition ((Get-Required $b 'storage_implementation') -ceq 'pinned-upstream-writable-verified-byte-identical') 'Wrong writable storage implementation.'
    } else {
        if ($null -ne $b.PSObject.Properties['writable']) {
            Assert-Condition ($b.writable -is [bool] -and -not $b.writable) 'Writable build cannot be used as a backup helper.'
        }
        if ($null -ne $b.PSObject.Properties['profile']) { Assert-Condition ([string]::IsNullOrEmpty($b.profile)) 'Unexpected backup build profile.' }
        Assert-Condition ((Get-Required (Get-Required $b 'applied_patches') 'uboot-backup-ums-readonly.patch') -ceq 'f46f1bb4413273b5ff1751bc9e1ebf8e34b85fdc14fab2f741bd6d9b26044d47') 'Read-only UMS patch not verified.'
    }
    return [pscustomobject]@{Root=$root;Manifest=$m;SHA256=$ManifestSHA256;Addresses=$addresses;Spec=$spec}
}

function Assert-UuuListing([string]$Listing, [string]$USBPath, [ValidateSet('SDP','SDPV')][string]$Protocol) {
    Assert-Condition ($USBPath -cmatch '^[0-9]+:[0-9]+(?:\.[0-9]+)*$') 'Invalid UUU physical port selector.'
    $chip = if ($Protocol -ceq 'SDP') {'MX8MM'} else {'SPL1'}
    $pattern = '(?m)^\s*' + [regex]::Escape($USBPath) + '\s+' + $chip + '\s+' + $Protocol + ':?\s'
    $matches = [regex]::Matches($Listing, $pattern)
    Assert-Condition ($matches.Count -eq 1) "Expected exactly one $chip/$Protocol device at the selected port."
}

function Assert-SplRecord($Record, [string]$Computer, [string]$Location, [string]$USBPath, [string]$ManifestSHA256, [DateTimeOffset]$Now) {
    Assert-Condition ((Get-Required $Record 'schema') -ceq 'family-mirror-spl-session-v1') 'Unexpected SPL session.'
    Assert-Condition ((Get-Required $Record 'computer_name') -ceq $Computer) 'SPL session is from another computer.'
    Assert-Condition ((Get-Required $Record 'usb_location_path') -ceq $Location) 'SPL session physical port changed.'
    Assert-Condition ((Get-Required $Record 'uuu_usb_path') -ceq $USBPath) 'SPL session UUU port changed.'
    Assert-Condition ((Get-Required $Record 'manifest_sha256') -ceq $ManifestSHA256) 'SPL session bundle changed.'
    $timestamp = Get-Required $Record 'completed_utc'
    # PowerShell 7.5+ may deserialize ISO JSON timestamps as DateTime automatically.
    $completed = if ($timestamp -is [DateTime]) { [DateTimeOffset]::new($timestamp) } else { [DateTimeOffset]::Parse([string]$timestamp,[Globalization.CultureInfo]::InvariantCulture) }
    $age = ($Now - $completed).TotalMinutes
    Assert-Condition ($age -ge 0 -and $age -le 30) 'SPL session expired or is dated in the future.'
    $id = [guid]::Empty
    Assert-Condition ([guid]::TryParse((Get-Required $Record 'session_id'), [ref]$id) -and $id -ne [guid]::Empty) 'Invalid SPL session identifier.'
}

Export-ModuleMember -Function Assert-Condition, Get-RegularFile, Get-FileSHA, Get-Required, Get-VariantSpec, Read-RamBundle, Assert-UuuListing, Assert-SplRecord
