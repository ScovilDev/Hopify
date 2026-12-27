/**
 * Hopify Sync — свой маленький сервер синхронизации профилей.
 * Один файл, ноль зависимостей (Bun). Данные — JSON-файлы в ./data рядом с сервером.
 *
 * Запуск локально:   bun run server.ts
 * Сборка в exe:      bun build --compile --target=bun-windows-x64 server.ts --outfile hopify-sync.exe
 * Docker:            docker build -t hopify-sync . && docker run -p 8787:8787 -v hopify-data:/app/data hopify-sync
 * Порт: SYNC_PORT (по умолчанию 8787).
 *
 * Приложение подключается через VITE_SYNC_URL=http://твой-сервер:8787 при сборке.
 * Бесплатные хостинги засыпают после недели тишины — от этого есть будильник:
 * .github/workflows/keepalive.yml пингует /health каждые 3 дня.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const PORT = Number(process.env.SYNC_PORT || 8787);
const DIR = join(import.meta.dir, 'data');
mkdirSync(DIR, { recursive: true });

const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,PUT,DELETE,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};
const json = (obj: unknown, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', ...CORS } });
const keyOf = (k: string) => (/^[a-z0-9][a-z0-9:_-]{0,63}$/i.test(k) ? k.replace(/:/g, '_') : null);

Bun.serve({
  port: PORT,
  hostname: '0.0.0.0',
  async fetch(req) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    if (url.pathname === '/health') return json({ ok: true, service: 'hopify-sync', ts: Date.now() });

    const m = url.pathname.match(/^\/kv\/(.+)$/);
    if (m) {
      const key = keyOf(decodeURIComponent(m[1]));
      if (!key) return json({ error: 'bad key' }, 400);
      const file = join(DIR, `${key}.json`);
      if (req.method === 'GET') {
        if (!existsSync(file)) return json({ error: 'not found' }, 404);
        return new Response(readFileSync(file), { headers: { 'Content-Type': 'application/json', ...CORS } });
      }
      if (req.method === 'PUT') {
        const body = await req.text();
        if (body.length > 2_000_000) return json({ error: 'too large' }, 413);
        const tmp = `${file}.tmp`;
        writeFileSync(tmp, body);
        renameSync(tmp, file);
        return json({ ok: true });
      }
      if (req.method === 'DELETE') {
        try { rmSync(file); } catch { /* noop */ }
        return json({ ok: true });
      }
      return json({ error: 'method not allowed' }, 405);
    }
    return json({ error: 'not found' }, 404);
  },
});

console.log(`Hopify Sync запущен: http://0.0.0.0:${PORT} (данные: ${DIR})`);
