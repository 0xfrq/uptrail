$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
Add-Type -AssemblyName System.IO.Compression.FileSystem
Add-Type -AssemblyName System.IO.Compression
$base = (Get-Location).Path
New-Item -Type Directory -Path 'dist' -Force | Out-Null
$out = Join-Path $base 'dist/Uptrail-review.zip'
$files = @(
    'REVIEW.md', 'compose.yaml', 'Dockerfile', '.dockerignore', '.env.example', '.gitignore', '.gitattributes',
    'backend/*.go', 'backend/site/*.go', 'backend/schema.sql', 'backend/go.mod', 'backend/go.sum',
    'web/src/*.ts', 'web/src/*.tsx', 'web/src/*.css', 'web/public/*.svg', 'web/package*.json',
    'web/tsconfig.json', 'web/index.html', 'web/compress.mjs',
    'tests/api.mjs', 'tests/browser.mjs', 'tests/recovery*.mjs', 'tests/templates.mjs', 'tests/quality.mjs', 'tests/language.mjs',
    'docs/arsitektur.md', 'docs/pemulihan.md',
    'demo/recovery.mp4', 'demo/recovery.mjs', 'demo/music.mjs', 'demo/recovery/*.png',
    'demo/recovery/*.json', 'demo/package*.json', 'demo/README.md'
)
$stream = [System.IO.File]::Open($out, [System.IO.FileMode]::Create)
$zip = [System.IO.Compression.ZipArchive]::new($stream, [System.IO.Compression.ZipArchiveMode]::Create)
try {
    foreach ($file in (Get-ChildItem -File -Path $files | Sort-Object FullName -Unique)) {
        $name = $file.FullName.Substring($base.Length + 1).Replace('\','/')
        if ($name -eq 'REVIEW.md') { $name = 'README.md' }
        if ($name -eq 'demo/README.md') {
            $guide = (Get-Content -Raw -Encoding utf8 -LiteralPath $file.FullName).Split([string[]]@('## Tur awal'), [StringSplitOptions]::None)[0]
            $writer = [System.IO.StreamWriter]::new($zip.CreateEntry($name).Open())
            try { $writer.Write($guide) } finally { $writer.Dispose() }
        } else {
            [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$file.FullName,$name) | Out-Null
        }
    }
} finally { $zip.Dispose(); $stream.Dispose() }
$digest = (Get-FileHash -LiteralPath $out -Algorithm SHA256).Hash.ToLowerInvariant()
Set-Content -LiteralPath (Join-Path $base 'dist/Uptrail-review.sha256') -Encoding Ascii -Value "$digest  Uptrail-review.zip"
Get-Item -LiteralPath $out | Select-Object Name, Length
