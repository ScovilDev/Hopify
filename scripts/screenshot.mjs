// Скриншоты Hopify для README/проверки. Запуск: node scripts/screenshot.mjs
// Использует @sparticuz/chromium (бинарник из npm) + puppeteer-core. Требует запущенный dev-сервер на :5173.
import puppeteer from 'puppeteer-core';
import chromium from '@sparticuz/chromium';
import { mkdirSync } from 'fs';

const URL = process.env.HOPIPY_URL || 'http://127.0.0.1:5173/';
const OUT = 'screenshots';
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const historySeed = [
  ['mock-1', 'Ночной город', 'Miyagi & Andy Panda', 'russian'],
  ['mock-2', 'Kesariya (Lofi Flip)', 'VIBIE, Arijit Singh', 'hindi'],
  ['mock-4', 'Плачу на техно', 'Cream Soda', 'russian'],
  ['mock-1', 'Ночной город', 'Miyagi & Andy Panda', 'russian'],
  ['mock-6', 'Тёплый вечер', 'Zivert', 'russian'],
  ['mock-7', 'Rainy Day Chill', 'LoFi Astronaut', 'english'],
  ['mock-3', 'Midnight Drive', 'Neon Coast', 'english'],
].map(([trackId, title, artist, language], i) => ({
  trackId, title, artist, album: '', image: '', language, duration: 200,
  playedSec: 195, completed: true, skippedEarly: false, counted: true,
  startedAt: Date.now() - i * 3600_000,
}));

const dbSeed = {
  accounts: [{
    id: 'u-demo', nick: 'hop_fan', provider: 'local', avatarSeed: 42, role: 'owner',
    createdAt: Date.now() - 86400_000 * 120, manualTags: ['beer'], donorTotal: 150,
  }],
  statsByAccount: {
    guest: { listened: 0, russian: 0, vibe: 0, totalPlays: 0, perTrack: {}, marathonStreak: 0, bestStreak: 0, nightListened: false, archaeology: false, donorTotal: 0 },
    'u-demo': {
      listened: 612, russian: 87, vibe: 64, totalPlays: 740,
      perTrack: { 'mock-1': 33, 'mock-2': 12 }, marathonStreak: 57, bestStreak: 57,
      nightListened: true, archaeology: false, donorTotal: 150,
    },
  },
  historyByAccount: { guest: [], 'u-demo': historySeed },
  donations: [{
    id: 'don-demo', accountId: 'u-demo', nick: 'hop_fan', amount: 50,
    comment: 'спасибо за плеер!', status: 'pending', createdAt: Date.now() - 7200_000,
  }],
  sessionId: 'u-demo',
  searchHistory: ['lofi', 'miyagi', 'cream soda'],
};

const browser = await puppeteer.launch({
  executablePath: await chromium.executablePath(),
  args: [...chromium.args, '--no-sandbox', '--disable-dev-shm-usage'],
  headless: true,
});
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
page.on('console', m => { if (m.type() === 'error') console.log('[page]', m.text().slice(0, 160)); });

await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
// стартовый экран выбора режима (до всякого сида — как у нового пользователя)
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'domcontentloaded' });
await sleep(1600);
await page.screenshot({ path: `${OUT}/00-entry.png` });
console.log('00-entry done');
await page.evaluate((seed) => {
  localStorage.setItem('hopify:mock', '1');
  localStorage.setItem('hopify:entered', 'u-demo');
  localStorage.setItem('hopify:db:v1', JSON.stringify(seed));
  localStorage.setItem('hopify:theme', 'amoled');
}, dbSeed);
await page.reload({ waitUntil: 'domcontentloaded' });
await sleep(2800);
await page.screenshot({ path: `${OUT}/01-home.png` });
console.log('01-home done');

async function goNav(label) {
  await page.evaluate((label) => {
    const btn = [...document.querySelectorAll('.topnav-item, .nav-item')].find(b => b.textContent.includes(label));
    btn?.click();
  }, label);
  await sleep(1100);
}

await goNav('Профиль');
await page.screenshot({ path: `${OUT}/02-profile.png` });
console.log('02-profile done');

await goNav('Поиск');
await page.type('.search-box input', 'lofi');
await sleep(1800);
await page.screenshot({ path: `${OUT}/03-search.png` });
console.log('03-search done');

await goNav('Донат');
await sleep(600);
await page.screenshot({ path: `${OUT}/04-donate.png` });
console.log('04-donate done');

await goNav('Настройки');
await page.screenshot({ path: `${OUT}/05-settings.png` });
console.log('05-settings done');

// Главная → включить трек → остров раскрывается по ховеру
await goNav('Главная');
await page.evaluate(() => document.querySelector('.track-card')?.click());
await sleep(1600);
const island = await page.$('.island');
if (island) {
  const box = await island.boundingBox();
  if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
}
await sleep(800);
await page.screenshot({ path: `${OUT}/06-playing-island.png` });
console.log('06-playing-island done');

await browser.close();
console.log('all screenshots saved to', OUT);
