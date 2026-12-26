#!/usr/bin/env bash
# Костыльная сборка Hopify.exe (один файл, Windows x64) через Bun compile.
# Настоящая десктопная сборка: npm run tauri build на Windows (см. README).
set -euo pipefail
npm install --no-save bun   # bun нужен только для сборки, в package.json не хранится
npm run build               # vite -> dist/
node scripts/make-single.mjs
mkdir -p dist-exe
node_modules/.bin/bun build scripts/exe/server.ts --compile \
  --target=bun-windows-x64 --icon dist/icons/icon.ico \
  --outfile dist-exe/Hopify.exe
echo "Готово: dist-exe/Hopify.exe — запусти, откроется браузер с Hopify (127.0.0.1:5173)"
