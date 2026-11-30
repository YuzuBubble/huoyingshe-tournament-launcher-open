param([int]$Port = 8787, [switch]$LocalOnly)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
if (-not (Test-Path -LiteralPath '.\node_modules')) { throw '请先执行 npm ci 安装依赖。' }
if (-not (Test-Path -LiteralPath '.\dist\index.html')) {
    & node '.\node_modules\vite\bin\vite.js' build
    if ($LASTEXITCODE -ne 0) { throw '前端构建失败。' }
}
$env:PORT = [string]$Port
$env:HOST = if ($LocalOnly) { '127.0.0.1' } else { '0.0.0.0' }
Write-Host "本机浏览器打开：http://localhost:$Port"
if (-not $LocalOnly) {
    Write-Host '手机和电脑连接同一网络，在 App 连接设置填写电脑局域网 IP 与端口。'
    Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
      Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } |
      ForEach-Object { Write-Host ('可用地址候选：http://' + $_.IPAddress + ':' + $Port) }
}
& node '.\server\index.mjs'
