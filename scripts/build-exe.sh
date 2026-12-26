#!/usr/bin/env bash
# Браузерный Hopify.exe одним файлом (Bun compile): сервер + однофайловый интерфейс.
# Важно: собираем КАЖДЫЙ вход отдельно (HOP_ENTRY), иначе vite делает shared-chunk,
# а однофайловая сборка с import-ом чанка ломается в браузере (чёрный экран).
set -euo pipefail
npm install --no-save bun
HOP_ENTRY=main   npx vite build --outDir dist-main
HOP_ENTRY=island npx vite build --outDir dist-island
node scripts/make-single.mjs dist-main index.html
node scripts/make-single.mjs dist-island island.html
mkdir -p dist-exe
node_modules/.bin/bun build scripts/exe/server.ts --compile \
  --target=bun-windows-x64 --icon dist-main/icons/icon.ico \
  --outfile dist-exe/Hopify-Browser.exe
echo "Готово: dist-exe/Hopify-Browser.exe (браузерная версия; десктопная — scripts/build-desktop.sh)"
