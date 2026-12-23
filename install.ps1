# 一键安装自媒体工作台：检查 Node.js 和 FFmpeg，安装工作台，然后打开。
$ErrorActionPreference = "Stop"

$repo = "codeAnqiang-ma/open-media-workbench"
$file = "open-media-workbench.tgz"
$videos = if ($env:OMW_WORKSPACE) { $env:OMW_WORKSPACE } else { Join-Path ([Environment]::GetFolderPath("MyVideos")) "AI剪辑项目" }

function Install-Missing($command, $package, $name) {
  if (Get-Command $command -ErrorAction SilentlyContinue) { return }
  if (-not (Get-Command winget -ErrorAction SilentlyContinue)) { throw "没有找到 $name，先安装它，再运行一次。" }
  Write-Host "正在安装 $name"
  winget install --id $package -e --accept-source-agreements --accept-package-agreements
  $env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [Environment]::GetEnvironmentVariable("Path", "User")
}

Install-Missing "node" "OpenJS.NodeJS.LTS" "Node.js 22.19 或更高版本"
Install-Missing "ffmpeg" "Gyan.FFmpeg" "FFmpeg"
if ([version](node -p "process.versions.node") -lt [version]"22.19.0") {
  throw "Node.js 的版本是 $(node -v)，工作台需要 22.19 或更高版本，更新后再运行一次。"
}

$package = Join-Path ([IO.Path]::GetTempPath()) $file
Write-Host "正在下载工作台"
Invoke-WebRequest "https://github.com/$repo/releases/latest/download/$file" -OutFile $package -UseBasicParsing

Write-Host "正在安装工作台"
npm install -g --no-fund --no-audit --loglevel error $package
if ($LASTEXITCODE -ne 0) { throw "工作台没有安装成功。" }

New-Item -ItemType Directory -Force $videos | Out-Null
Start-Process "omw.cmd" -ArgumentList "workbench", "open", "--workspace", "`"$videos`"" -WindowStyle Minimized
Write-Host "工作台正在打开：http://localhost:3031/?mode=workbench"
Write-Host "下次打开：omw workbench open --workspace `"$videos`""
