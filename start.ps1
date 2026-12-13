param([switch]$Rebuild)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$disk = Join-Path (Split-Path $PSScriptRoot -Qualifier) '\UptrailTools'
$env:TEMP = Join-Path $disk 'tmp'
$env:TMP = $env:TEMP
$env:npm_config_cache = Join-Path $disk 'npm'
$env:NODE_OPTIONS='--max-old-space-size=320'
New-Item -ItemType Directory -Force -Path $env:TEMP | Out-Null
wsl.exe -d Uptrail -u root -- sh -c 'docker info 2>/dev/null' | Out-Null
if ($LASTEXITCODE -ne 0) {
    Start-Process -FilePath wsl.exe -ArgumentList '-d Uptrail -u root -- env GOMAXPROCS=2 dockerd --max-concurrent-downloads=2 --log-level=warn' -WindowStyle Hidden -RedirectStandardError (Join-Path $disk 'daemon.log') -RedirectStandardOutput (Join-Path $disk 'out.log')
    for ($i = 0; $i -lt 15; $i++) {
        Start-Sleep -Seconds 2
        wsl.exe -d Uptrail -u root -- docker version --format '{{.Server.Version}}' | Out-Null
        if ($LASTEXITCODE -eq 0) { break }
    }
    if ($LASTEXITCODE -ne 0) { throw 'Docker belum siap. Periksa UptrailTools\daemon.log' }
}
# A new .env still reaches Compose on a cache hit. No credentials enter the stamp.
function Get-UptrailImageIds {
    $ids = wsl.exe -d Uptrail -u root -- sh -c 'docker image inspect -f {{.Id}} uptrail-site:1 uptrail-local:1 2>/dev/null'
    if ($LASTEXITCODE -eq 0) { return ($ids -join ',') }
    return ''
}
$sources = @(Get-ChildItem -File -Recurse -LiteralPath backend,web/src,web/public)
$sources += @(Get-Item web/index.html,web/package.json,web/package-lock.json,web/tsconfig.json,web/compress.mjs,scripts/local.sh,start.ps1)
$manifest = ($sources | Sort-Object FullName | ForEach-Object {
    $_.FullName + '=' + (Get-FileHash -Algorithm SHA256 -LiteralPath $_.FullName).Hash
}) -join "`n"
$sha = [Security.Cryptography.SHA256]::Create()
try { $digest = [Convert]::ToBase64String($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($manifest))) }
finally { $sha.Dispose() }
$stamp = '.cache/local-build.txt'
$images = Get-UptrailImageIds
if (!$Rebuild -and $images -and (Test-Path $stamp) -and (Get-Content -LiteralPath $stamp -TotalCount 1) -eq "$digest $images") {
    Write-Output 'Kode dan image sama. Menggunakan hasil build sebelumnya.'
    wsl.exe -d Uptrail -u root -- docker compose up -d --no-build
} else {
    if (!(Test-Path web/node_modules/.package-lock.json) -or (Get-Item web/package-lock.json).LastWriteTime -gt (Get-Item web/node_modules/.package-lock.json).LastWriteTime) {
        npm.cmd --prefix web ci --no-audit --no-fund --maxsockets=3
        if ($LASTEXITCODE) { throw 'npm ci gagal' }
    }
    npm.cmd --prefix web run build
    if ($LASTEXITCODE) { throw 'UI gagal dibangun' }
    wsl.exe -d Uptrail -u root -- sh scripts/local.sh
    if ($LASTEXITCODE) { throw 'Build lokal gagal' }
    $images = Get-UptrailImageIds
    if ($images) {
        New-Item -ItemType Directory -Force -Path .cache | Out-Null
        Set-Content -LiteralPath $stamp -Value "$digest $images" -Encoding ascii
    }
}
if ($LASTEXITCODE) { throw 'Compose gagal' }
for ($i = 0; $i -lt 15; $i++) {
    curl.exe --silent --fail --max-time 2 http://localhost:8787/api/config | Out-Null
    if ($LASTEXITCODE -eq 0) { Write-Output 'Uptrail siap di http://localhost:8787'; exit 0 }
    Start-Sleep -Seconds 1
}
throw 'API belum siap. Periksa log Compose.'
