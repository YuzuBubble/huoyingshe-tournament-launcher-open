param([string]$Work='artifacts/private/offline-server',[string]$OutDir='output/火影社赛事服务端-离线安装包')
$ErrorActionPreference='Stop'
$d=(Resolve-Path -LiteralPath $Work).Path
$compiler=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$src=Join-Path $PSScriptRoot 'windows'
$dest=Join-Path $d 'win-payload'
$utf8=[System.Text.UTF8Encoding]::new($false)
New-Item -Path $dest, $OutDir -ItemType Directory -Force | Out-Null
$target=Join-Path (Resolve-Path -LiteralPath $OutDir).Path '火影社赛事服务端-Windows-x64.exe'
Get-ChildItem -LiteralPath (Join-Path $d 'payload') | ForEach-Object {Copy-Item -LiteralPath $_.FullName -Destination $dest -Recurse -Force}
New-Item -Path "$dest/runtime" -ItemType Directory -Force|Out-Null
Copy-Item -LiteralPath "$d/cache/node.exe" -Destination "$dest/runtime/node.exe" -Force
Copy-Item -LiteralPath "$src/panel-server.mjs" -Destination "$dest/server/panel-server.mjs" -Force
$qr=Join-Path $d 'cache/qrcode.mjs'
if(-not (Test-Path -LiteralPath $qr)){$qr='node_modules/qrcode-generator/dist/qrcode.mjs'}
Copy-Item -LiteralPath $qr -Destination "$dest/runtime/qrcode.mjs" -Force
$license=[System.IO.File]::ReadAllText("$dest/licenses/LICENSE")
$body=$license.Substring($license.IndexOf('Permission is hereby granted'))
[System.IO.File]::WriteAllText("$dest/licenses/qrcode-generator.txt","qrcode-generator 2.0.4  |  MIT`r`nCopyright (c) 2009 Kazuhiko Arase`r`n`r`n"+$body,$utf8)
[System.IO.File]::WriteAllText("$dest/hys-package.txt","hys-server-windows-x64-v1",$utf8)
& $compiler /nologo /utf8output /codepage:65001 /optimize+ /target:winexe /platform:x64 "/win32icon:$d\app.ico" "/out:$dest\HysServer.exe" "$src\ServerPanel.cs"
if($LASTEXITCODE){throw 'Panel build failed'}
$zip=Join-Path $d 'windows.zip'
Add-Type -AssemblyName System.IO.Compression.FileSystem
if(Test-Path -LiteralPath $zip){Remove-Item -LiteralPath $zip}
[System.IO.Compression.ZipFile]::CreateFromDirectory($dest,$zip,[System.IO.Compression.CompressionLevel]::Optimal,$false)
[System.IO.File]::WriteAllText("$zip.sha256",(Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash,$utf8)
& $compiler /nologo /utf8output /codepage:65001 /target:winexe /platform:x64 /optimize+ /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll /r:Microsoft.CSharp.dll "/win32icon:$d\app.ico" "/out:$target" "/resource:$zip,package.zip" "/resource:$zip.sha256,package.sha256" "$src\Setup.cs"
if($LASTEXITCODE){throw 'Setup build failed'}
Get-Item -LiteralPath $target | Select-Object Name,Length
