// Костыльный Hopify.exe: встроенный Bun-сервер раздаёт однофайловую сборку Hopify
// и открывает браузер. Настоящая десктопная сборка — Tauri (npm run tauri build на Windows),
// этот .exe нужен, чтобы приложение работало из одного файла без установки.
//
// Сборка (scripts/build-exe.sh): две отдельные vite-сборки по одному входу
// (HOP_ENTRY=main/island) -> make-single -> без shared-chunk, который ломал модули.
//          bun build scripts/exe/server.ts --compile --target=bun-windows-x64 --outfile dist-exe/Hopify.exe
import indexHtml from "../../dist-single/index.html" with { type: "text" };
import islandHtml from "../../dist-single/island.html" with { type: "text" };
import iconPngPath from "../../dist-main/icons/icon.png" with { type: "file" };
import iconIcoPath from "../../dist-main/icons/icon.ico" with { type: "file" };
import { readFileSync } from "node:fs";

const iconPng = readFileSync(iconPngPath);
const iconIco = readFileSync(iconIcoPath);

function openBrowser(url: string) {
  try {
    if (process.platform === "win32") {
      Bun.spawn(["cmd", "/c", "start", "", url], { stdout: "ignore", stderr: "ignore" });
    } else if (process.platform === "darwin") {
      Bun.spawn(["open", url], { stdout: "ignore", stderr: "ignore" });
    } else {
      Bun.spawn(["xdg-open", url], { stdout: "ignore", stderr: "ignore" });
    }
  } catch { /* браузер откроют вручную по адресу из консоли */ }
}

async function handler(req: Request) {
  const url = new URL(req.url);
  const { pathname } = url;
  // Прокси стримов: CDN режет прямые ссылки с localhost — гоняем аудио через себя (с Range для seek).
  if (pathname === "/api-stream") {
    const target = url.searchParams.get("u");
    if (!target) return new Response("no url", { status: 400 });
    try {
      const headers: Record<string, string> = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
      };
      const range = req.headers.get("range");
      if (range) headers["Range"] = range;
      const res = await fetch(target, { headers });
      const out = new Headers();
      for (const h of ["content-type", "content-length", "content-range", "accept-ranges"]) {
        const v = res.headers.get(h);
        if (v) out.set(h, v);
      }
      out.set("Access-Control-Allow-Origin", "*");
      out.set("Access-Control-Expose-Headers", "Content-Length, Content-Range, Accept-Ranges");
      return new Response(res.body, { status: res.status, headers: out });
    } catch (e) {
      return new Response(JSON.stringify({ success: false, error: String(e) }), {
        status: 502, headers: { "Content-Type": "application/json" },
      });
    }
  }
  // Прокси к музыкальному API: прямой fetch с 127.0.0.1 режется CORS, серверный — нет.
  if (pathname.startsWith("/api-music/")) {
    try {
      const upstream = `https://zade-music-api-dun.vercel.app${pathname.slice("/api-music".length)}${url.search}`;
      const res = await fetch(upstream, { headers: { "User-Agent": "Hopify/1.0" } });
      const body = await res.text();
      return new Response(body, {
        status: res.status,
        headers: {
          "Content-Type": res.headers.get("content-type") || "application/json; charset=utf-8",
          "Access-Control-Allow-Origin": "*",
        },
      });
    } catch (e) {
      return new Response(JSON.stringify({ success: false, error: String(e) }), {
        status: 502, headers: { "Content-Type": "application/json" },
      });
    }
  }
  if (pathname.includes("island")) {
    return new Response(islandHtml, { headers: { "Content-Type": "text/html; charset=utf-8" } });
  }
  if (pathname.endsWith("icons/icon.png")) {
    return new Response(iconPng, { headers: { "Content-Type": "image/png" } });
  }
  if (pathname.endsWith("icons/icon.ico")) {
    return new Response(iconIco, { headers: { "Content-Type": "image/x-icon" } });
  }
  return new Response(indexHtml, { headers: { "Content-Type": "text/html; charset=utf-8" } });
}

// порт 5173, а если занят — случайный свободный
let server;
try {
  server = Bun.serve({ port: 5173, fetch: handler });
} catch {
  server = Bun.serve({ port: 0, fetch: handler });
}

const url = `http://127.0.0.1:${server.port}/`;
console.log(`Hopify запущен: ${url}  (Dynamic Island: ${url}island.html)`);
openBrowser(url);
