#!/usr/bin/env bash
# 一键安装自媒体工作台：检查 Node.js 和 FFmpeg，安装工作台，然后打开。
set -euo pipefail

REPO="codeAnqiang-ma/open-media-workbench"
FILE="open-media-workbench.tgz"
VIDEOS="${OMW_WORKSPACE:-$HOME/Movies/AI剪辑项目}"

need() { # 命令 安装包 说明
  command -v "$1" >/dev/null 2>&1 && return
  if ! command -v brew >/dev/null 2>&1; then
    echo "没有找到 $3，先安装它，再运行一次。" >&2
    exit 1
  fi
  echo "正在安装 $3"
  brew install "$2"
}

need node node "Node.js 22.19 或更高版本（https://nodejs.org/）"
need ffmpeg ffmpeg "FFmpeg（https://ffmpeg.org/）"
if ! node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 19) ? 0 : 1)'; then
  echo "Node.js 的版本是 $(node -v)，工作台需要 22.19 或更高版本，更新后再运行一次。" >&2
  exit 1
fi

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
echo "正在下载工作台"
# 仓库没有公开时，直接下载会失败，改用已经登录的 GitHub 命令行。
curl -fsSL -o "$tmp/$FILE" "https://github.com/$REPO/releases/latest/download/$FILE" 2>/dev/null ||
  gh release download --repo "$REPO" --pattern "$FILE" --dir "$tmp" ||
  { echo "没有下载成功，检查网络后再运行一次。" >&2; exit 1; }

echo "正在安装工作台"
prefix="$(npm prefix -g)"
# 用官网安装包装的 Node.js，全局文件夹需要管理员权限，这时装到个人文件夹。
[ -w "$prefix/lib/node_modules" ] || prefix="$HOME/.local"
npm install -g --prefix "$prefix" --no-fund --no-audit --loglevel error "$tmp/$FILE"
omw="$prefix/bin/omw"

mkdir -p "$VIDEOS"
# 由 AI 助手运行时没有终端，它执行完命令会结束这里启动的程序，所以只安装，由它用后台任务打开。
if [ ! -t 1 ]; then
  echo "工作台已经安装：$omw"
  echo "用后台任务运行下面的命令，保持运行："
  echo "\"$omw\" workbench open --workspace \"$VIDEOS\""
  echo "再打开 http://localhost:3031/?mode=workbench"
  exit 0
fi
log="$tmp.log"
nohup "$omw" workbench open --workspace "$VIDEOS" >"$log" 2>&1 </dev/null &
for _ in $(seq 1 60); do
  if grep -q "工作台已经打开" "$log"; then
    grep "工作台已经打开" "$log"
    [ "$(command -v omw || true)" = "$omw" ] || echo "omw 命令在 $omw"
    echo "下次打开：omw workbench open --workspace \"$VIDEOS\""
    exit 0
  fi
  sleep 0.5
done
echo "工作台已经安装，但是没有打开，运行下面的命令查看原因：" >&2
echo "\"$omw\" workbench open --workspace \"$VIDEOS\"" >&2
exit 1
