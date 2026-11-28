# 打包两套发布包：MySQL 5.7 版 / MariaDB(MySQL 8.0) 版
# 用法：powershell -File tools\build-release.ps1 [-Version v19]
param(
    [string]$Version = "v19"
)

$ErrorMonitorPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot          # 项目根（home_h5）
$stage = "E:\123\rental-build-" + [guid]::NewGuid().ToString('N')
$outDir = Join-Path $root "release"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
New-Item -ItemType Directory -Force -Path $stage | Out-Null

$items = @('api','assets','deploy','docs','sql','tools','admin.html','index.html','README.md')

function NewPackage([string]$name, [string]$dbKind) {
    $dir = Join-Path $stage $name
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    foreach ($i in $items) {
        Copy-Item -LiteralPath (Join-Path $root $i) -Destination $dir -Recurse -Force
    }
    # 去掉部署/开发产生的临时文件
    Get-ChildItem -Path $dir -Recurse -File -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -in @('*.check.js','a.js','i.js','rw_bills.py') -or $_.Name -like '*.check.js' -or $_.Name -like '*.tar.gz' } |
        Remove-Item -Force
    Remove-Item -Path (Join-Path $dir 'uploads') -Recurse -Force -ErrorAction SilentlyContinue

    if ($dbKind -eq 'mysql57') {
        Copy-Item -LiteralPath (Join-Path $root 'deploy\bootstrap-mysql57.sh') -Destination (Join-Path $dir 'deploy\bootstrap.sh') -Force
        $banner = @"
> **本包为 MySQL 5.7 专用版**：数据库需提前安装并运行（脚本不会安装/升级数据库）。
> 详细步骤见 `docs/MySQL5.7部署与迁移.md`。

"@
    } else {
        $banner = @"
> **本包为 MariaDB 10.x / MySQL 8.0 版**：一键脚本会安装并启用 MariaDB，也可直接用于已装好的 MySQL 8.0。

"@
    }
    $readme = Join-Path $dir 'README.md'
    $text = Get-Content -Raw -LiteralPath $readme
    $text = $banner + "`r`n" + $text
    Set-Content -LiteralPath $readme -Value $text -Encoding UTF8

    $tar = Join-Path $outDir ("rental-$dbKind-$Version.tar.gz")
    if (Test-Path $tar) { Remove-Item -LiteralPath $tar -Force }
    tar -czf $tar -C $stage $name
    $size = (Get-Item $tar).Length
    Write-Output ("{0}  {1:N0} B" -f $tar, $size)
}

NewPackage "rental-mysql57-$Version" 'mysql57'
NewPackage "rental-mariadb-$Version" 'mariadb'
Remove-Item -Path $stage -Recurse -Force
