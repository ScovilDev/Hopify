// Собирает однофайловые index.html/island.html для костыльного Hopify.exe (Bun compile):
// инлайнит JS/CSS, rounded-шрифт Material Symbols — data URI, остальные семейства вырезает.
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'fs';

const dist = 'dist';
const out = 'dist-single';
mkdirSync(out, { recursive: true });
const assets = Object.fromEntries(readdirSync(`${dist}/assets`).map(f => [f, `${dist}/assets/${f}`]));
const rounded = Object.keys(assets).find(f => f.includes('material-symbols-rounded'));
const roundedB64 = readFileSync(assets[rounded]).toString('base64');
const dataUri = `data:font/woff2;base64,${roundedB64}`;

function inlineCss(css) {
  // убираем @font-face семейства sharp/outlined (используется только rounded)
  css = css.replace(/@font-face\s*{[^}]*Material Symbols (Sharp|Outlined)[^}]*}/g, '');
  css = css.replace(/url\([^)]*\.woff2\)/g, `url(${dataUri})`);
  return css;
}

function single(htmlFile, outFile) {
  let html = readFileSync(`${dist}/${htmlFile}`, 'utf8');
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
single('index.html', 'index.html');
single('island.html', 'island.html');
