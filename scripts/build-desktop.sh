#!/usr/bin/env bash
# Нативный Hopify.exe (окно приложения, WebView2): zig cc + webview.h
# Нужен zig: npm install --no-save @oven/zig-linux-x64
set -euo pipefail
npm run build
python3 scripts/native/build-native.py --zig node_modules/@oven/zig-linux-x64/zig
echo "Готово: dist-exe/Hopify.exe — настоящее десктопное окно"
