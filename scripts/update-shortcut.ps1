# 打包后自动刷新桌面快捷方式
# 已有指向 HStackPie 的快捷方式就原地更新，没有就新建 HStackPie.lnk
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
# 装过安装版就指向安装版（只有安装版能自动更新），否则指向免安装目录
$installed = @(
  (Join-Path $env:LOCALAPPDATA 'Programs\HStackPie\HStackPie.exe'),
  (Join-Path $env:LOCALAPPDATA 'Programs\hstackpie\HStackPie.exe'),
  (Join-Path $env:ProgramFiles 'HStackPie\HStackPie.exe')
) | Where-Object { Test-Path $_ } | Select-Object -First 1
$exe = if ($installed) { $installed } else { Join-Path $root 'release\win-unpacked\HStackPie.exe' }
$icon = Join-Path $root 'build\icon.ico'
if (-not (Test-Path $exe)) { Write-Host "shortcut: $exe not found, skipped"; exit 0 }

$shell = New-Object -ComObject WScript.Shell
$desktop = [Environment]::GetFolderPath('Desktop')
$links = @(Get-ChildItem $desktop -Filter *.lnk | Where-Object {
  $shell.CreateShortcut($_.FullName).TargetPath -match 'HStackPie\.exe$'
})
if ($links.Count -eq 0) { $links = @(Get-Item -LiteralPath (Join-Path $desktop 'HStackPie.lnk') -ErrorAction SilentlyContinue) }
if ($links.Count -eq 0 -or -not $links[0]) { $paths = @(Join-Path $desktop 'HStackPie.lnk') } else { $paths = $links | ForEach-Object FullName }

foreach ($p in $paths) {
  $l = $shell.CreateShortcut($p)
  $l.TargetPath = $exe
  $l.WorkingDirectory = Split-Path $exe
  if (Test-Path $icon) { $l.IconLocation = "$icon,0" }
  $l.Save()
  Write-Host "shortcut: updated $p"
}
# 让资源管理器重新读取图标
Start-Process ie4uinit.exe -ArgumentList '-show' -WindowStyle Hidden -ErrorAction SilentlyContinue
