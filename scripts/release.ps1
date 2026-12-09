# 把 release\ 里打好的安装包发布到公开的 HStackPie-releases 仓库，供应用自动更新
# 用法：先改 package.json 的 version，再运行 npm run release
# gh 查询不到时会写 stderr，PowerShell 5 在 Stop 模式下会把它当成致命错误，所以用 Continue + 显式 throw
$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
$pkg = Get-Content (Join-Path $root 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$version = $pkg.version
$pub = $pkg.build.publish[0]
$repo = "$($pub.owner)/$($pub.repo)"
$tag = "v$version"
$rel = Join-Path $root 'release'

$exe = Join-Path $rel "HStackPie-Setup-$version.exe"
$files = @($exe, "$exe.blockmap", (Join-Path $rel 'latest.yml'))
foreach ($f in $files) {
  if (-not (Test-Path -LiteralPath $f)) { throw "缺少发布文件：$f（先运行 npm run dist）" }
}
$yml = Get-Content (Join-Path $rel 'latest.yml') -Raw
if ($yml -notmatch "version:\s*$([regex]::Escape($version))") { throw "latest.yml 的版本不是 $version，请重新打包" }

# 发布库不存在就建一个（公开，只放安装包）
gh repo view $repo --json name 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) {
  Write-Host "创建公开发布库 $repo"
  gh repo create $repo --public --add-readme --description 'HStackPie 安装包与自动更新（源码不在这里）' | Out-Null
  if ($LASTEXITCODE -ne 0) { throw '创建发布库失败' }
}

gh release view $tag --repo $repo 2>$null | Out-Null
if ($LASTEXITCODE -eq 0) { throw "$tag 已经发布过了。请先把 package.json 的 version 改大再发布。" }

$notes = "HStackPie $version`n`n下载 HStackPie-Setup-$version.exe 安装。已安装的用户会自动收到更新。"
gh release create $tag @files --repo $repo --title "HStackPie $version" --notes $notes
if ($LASTEXITCODE -ne 0) { throw '发布失败' }
Write-Host "已发布 $tag -> https://github.com/$repo/releases/tag/$tag"
