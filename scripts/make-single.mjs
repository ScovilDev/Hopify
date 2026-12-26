// Собирает однофайловые index.html/island.html для костыльного Hopify.exe (Bun compile):
// инлайнит JS/CSS, rounded-шрифт Material Symbols — data URI, остальные семейства вырезает.
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'fs';

const dist = process.argv[2] || 'dist';
const out = 'dist-single';
mkdirSync(out, { recursive: true });
const assets = Object.fromEntries(readdirSync(`${dist}/assets`).map(f => [f, `${dist}/assets/${f}`]));
function inlineCss(css) {
  // убираем @font-face семейства sharp/outlined (используется только rounded)
  css = css.replace(/@font-face\s*{[^}]*Material Symbols (Sharp|Outlined)[^}]*}/g, '');
  // КАЖДЫЙ woff2 инлайним своим содержимым (был баг: все url заменялись одним шрифтом)
  css = css.replace(/url\((?:\.\/)?assets\/([^)]+\.woff2)\)/g, (m, name) => {
    const file = assets[name];
    return file ? `url(data:font/woff2;base64,${readFileSync(file).toString('base64')})` : m;
  });
  // фоновый арт инлайним data URI (vite переписывает путь в ../art/... из assets/)
  css = css.replace(/url\(['"]?((?:\.\.\/|\.\/|\/)art\/[^)'"]+\.(?:jpg|jpeg|png|webp))['"]?\)/g, (m, name) => {
    const rel = name.replace(/^(\.\.\/|\.\/|\/)+/, '');
    try { return `url(data:image/jpeg;base64,${readFileSync(`${dist}/${rel}`).toString('base64')})`; }
    catch { return m; }
  });
  css = css.replace(/url\(([^)]+\.woff2)\)/g, (m, name) => {
    const base = name.split('/').pop();
    const file = assets[base];
    return file ? `url(data:font/woff2;base64,${readFileSync(file).toString('base64')})` : m;
  });
  return css;
}

function single(htmlFile, outFile) {
  let html = readFileSync(`${dist}/${htmlFile}`, 'utf8');
  html = html.replace(/<link[^>]+rel="modulepreload"[^>]*>/g, '');
  html = html.replace(/<link[^>]+href="\.\/assets\/([^"]+)\.css"[^>]*>/g, (m, name) => {
    const file = Object.keys(assets).find(f => f.startsWith(name));
    return `<style>${inlineCss(readFileSync(assets[file], 'utf8'))}</style>`;
  });
  html = html.replace(/<script[^>]+src="\.\/assets\/([^"]+)\.js"[^>]*><\/script>/g, (m, name) => {
    const file = Object.keys(assets).find(f => f.startsWith(name));
    const js = readFileSync(assets[file], 'utf8').replace(/<\/script/g, '<\\/script');
    return `<script type="module">${js}</script>`;
  });
  writeFileSync(`${out}/${outFile}`, html);
  console.log(outFile, (html.length / 1024 / 1024).toFixed(2) + ' MB');
}
const only = process.argv[3];
if (only) single(only, only);
else { single('index.html', 'index.html'); single('island.html', 'island.html'); }
