$ErrorActionPreference = 'Stop'
$desktop = [Environment]::GetFolderPath('Desktop')
$lnk = Join-Path $desktop 'StackPie.lnk'
$target = 'D:\StackPieApp\app\electron.exe'
$appDir = 'D:\StackPieApp\app'
$icon = 'D:\StackPieApp\stackpie.ico'

$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($lnk)
$shortcut.TargetPath = $target
$shortcut.Arguments = '.'
$shortcut.WorkingDirectory = $appDir
$shortcut.IconLocation = "$icon,0"
$shortcut.Description = 'StackPie - 多服务器与数据库管理'
$shortcut.WindowStyle = 1
$shortcut.Save()

Write-Output "CREATED: $lnk"
$check = $shell.CreateShortcut($lnk)
Write-Output "TARGET: $($check.TargetPath)"
Write-Output "ARGS: $($check.Arguments)"
Write-Output "WORKDIR: $($check.WorkingDirectory)"
Write-Output "ICON: $($check.IconLocation)"
