#!/bin/zsh
set -eu
cd "$(dirname "$0")"
if [[ ! -d node_modules/electron/dist/Electron.app || ! -f dist/main.mjs ]]; then
  print '请先按 README 安装依赖并构建 Bolter。'
  exit 1
fi
open -n "$PWD/node_modules/electron/dist/Electron.app" --args "$PWD"
