// Hopify Desktop — нативный Windows-хост (WebView2 через webview.h, собирается zig cc).
//
// Окно: безрамочное (свой заголовок в React), остров — внутри приложения,
// бридж для React: window.desktop_cmd('minimize'|'maximize'|'close'|'drag')
// и window.check_war_thunder() -> Promise<boolean> (пасхалка «Пиво»).
//
// Ассеты интерфейса (dist/) и WebView2Loader.dll лежат в блобе, пришитом
// к концу .exe (формат: scripts/native/build-native.py), и распаковываются
// при старте в %LOCALAPPDATA%\Hopify\web.
#include <winsock2.h>
#include <ws2tcpip.h>
#define WEBVIEW_IMPLEMENTATION
#define WEBVIEW_MSWEBVIEW2_EXPLICIT_LINK 1
#include "vendor/webview.h"

#include <windows.h>
#include <winhttp.h>
#include <tlhelp32.h>
#include <shlwapi.h>
#include <dwmapi.h>
#include <commctrl.h>
#include <shellapi.h>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <fstream>
#include <string>
#include <vector>
#include <thread>
#include <functional>
#include <cctype>
#include <cstdlib>

#pragma comment(lib, "shlwapi")
#pragma comment(lib, "shell32")

static void die(const char *msg) {
  MessageBoxA(nullptr, msg, "Hopify", MB_ICONERROR | MB_OK);
}

// ── Распаковка встроенного блоба ассетов ────────────────────────────────
struct Footer {
  char magic[4]; // "HOPF"
  uint32_t pad;
  uint64_t blobOffset;
};

static bool ensureDir(const std::string &path) {
  // SHCreateDirectoryEx создаёт все промежуточные каталоги
  return SHCreateDirectoryExA(nullptr, path.c_str(), nullptr) == ERROR_SUCCESS ||
         GetLastError() == ERROR_ALREADY_EXISTS;
}

static std::string exePath() {
  char buf[MAX_PATH];
  GetModuleFileNameA(nullptr, buf, MAX_PATH);
  return buf;
}
static std::string dirOf(const std::string &p) {
  auto pos = p.find_last_of("\\/");
  return pos == std::string::npos ? std::string(".") : p.substr(0, pos);
}

static bool extractAssets(const std::string &exe, std::string &outIndexHtml, std::string &outWebDir) {
  std::ifstream f(exe, std::ios::binary | std::ios::ate);
  if (!f) return false;
  std::streamoff size = f.tellg();
  if (size < 16) return false;
  Footer footer{};
  f.seekg(size - 16);
  f.read(reinterpret_cast<char *>(&footer), sizeof(footer));
  if (std::memcmp(footer.magic, "HOPF", 4) != 0) return false;
  uint64_t blob = footer.blobOffset;

  char appData[MAX_PATH];
  std::string root;
  if (GetEnvironmentVariableA("LOCALAPPDATA", appData, MAX_PATH) > 0)
    root = std::string(appData) + "\\Hopify";
  else
    root = std::string(std::getenv("TEMP") ? std::getenv("TEMP") : ".") + "\\Hopify";
  std::string webDir = root + "\\web";
  ensureDir(root);
  ensureDir(webDir);
  // чтобы загрузчик WebView2 нашёл dll по имени
  SetDllDirectoryA(root.c_str());

  f.seekg(static_cast<std::streamoff>(blob));
  uint32_t count = 0;
  f.read(reinterpret_cast<char *>(&count), sizeof(count));
  struct Entry { std::string name; uint64_t len; uint64_t off; };
  std::vector<Entry> entries;
  for (uint32_t i = 0; i < count; i++) {
    uint16_t nameLen = 0;
    f.read(reinterpret_cast<char *>(&nameLen), sizeof(nameLen));
    std::string name(nameLen, '\0');
    f.read(&name[0], nameLen);
    uint64_t len = 0, off = 0;
    f.read(reinterpret_cast<char *>(&len), sizeof(len));
    f.read(reinterpret_cast<char *>(&off), sizeof(off));
    entries.push_back({name, len, off});
  }
  for (auto &e : entries) {
    std::string rel = e.name;
    for (auto &c : rel) if (c == '/') c = '\\';
    std::string full = webDir + "\\" + rel;
    ensureDir(dirOf(full));
    std::ofstream out(full, std::ios::binary | std::ios::trunc);
    if (!out) continue;
    f.seekg(static_cast<std::streamoff>(blob + e.off));
    std::vector<char> buf(static_cast<size_t>(e.len));
    if (e.len) f.read(buf.data(), static_cast<std::streamsize>(e.len));
    out.write(buf.data(), static_cast<std::streamsize>(e.len));
    // WebView2Loader.dll дополнительно кладём рядом с exe (если получится)
    if (e.name == "WebView2Loader.dll") {
      std::ofstream nearExe(dirOf(exe) + "\\WebView2Loader.dll", std::ios::binary | std::ios::trunc);
      if (nearExe) nearExe.write(buf.data(), static_cast<std::streamsize>(e.len));
    }
  }
  outIndexHtml = webDir + "\\index.html";
  outWebDir = webDir;
  return true;
}

// ── Бридж-команды из React ───────────────────────────────────────────────
// Остров: JS шлёт "region:x,y,w,h,r" (CSS px) — окно обрезается регионом по пилюле:
// снаружи него окна просто нет, поэтому белый фон не виден в принципе.
static void onIslandCmd(const char *seq, const char *req, void *arg) {
  auto *w = static_cast<webview_t>(arg);
  HWND hwnd = static_cast<HWND>(webview_get_window(w));
  std::string r = req ? req : "";
  auto pos = r.find("region:");
  if (pos != std::string::npos && hwnd) {
    const char *p = r.c_str() + pos + 7;
    double v[5] = {};
    for (int i = 0; i < 5; i++) {
      char *end = nullptr;
      v[i] = strtod(p, &end);
      if (end == p) break;
      p = end;
      if (*p == ',') p++;
    }
    HDC hdc = GetDC(hwnd);
    double scale = 1.0;
    if (hdc) {
      int dpi = GetDeviceCaps(hdc, LOGPIXELSX);
      if (dpi > 0) scale = dpi / 96.0;
      ReleaseDC(hwnd, hdc);
    }
    RECT client{};
    GetClientRect(hwnd, &client);
    int x0 = (int)(v[0] * scale), y0 = (int)(v[1] * scale);
    int x1 = (int)((v[0] + v[2]) * scale), y1 = (int)((v[1] + v[3]) * scale);
    if (x0 < 0) x0 = 0;
    if (y0 < 0) y0 = 0;
    if (x1 > client.right) x1 = client.right;
    if (y1 > client.bottom) y1 = client.bottom;
    int ew = (int)(2.0 * v[4] * scale), eh = ew;
    if (ew > x1 - x0) ew = x1 - x0;
    if (eh > y1 - y0) eh = y1 - y0;
    if (x1 > x0 && y1 > y0) {
      HRGN rgn = CreateRoundRectRgn(x0, y0, x1, y1, ew, eh);
      if (rgn) SetWindowRgn(hwnd, rgn, TRUE);
    }
  }
  webview_return(w, seq, 0, "null");
}

static void onDesktopCmd(const char *seq, const char *req, void *arg) {
  auto *w = static_cast<webview_t>(arg);
  HWND hwnd = static_cast<HWND>(webview_get_window(w));
  std::string r = req ? req : "";
  if (r.find("minimize") != std::string::npos) {
    ShowWindow(hwnd, SW_MINIMIZE);
  } else if (r.find("maximize") != std::string::npos) {
    ShowWindow(hwnd, IsZoomed(hwnd) ? SW_RESTORE : SW_MAXIMIZE);
  } else if (r.find("close") != std::string::npos) {
    webview_terminate(w);
  } else if (r.find("drag") != std::string::npos) {
    ReleaseCapture();
    SendMessageW(hwnd, WM_NCLBUTTONDOWN, HTCAPTION, 0);
  }
  webview_return(w, seq, 0, "null");
}

static bool warThunderRunning() {
  HANDLE snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
  if (snap == INVALID_HANDLE_VALUE) return false;
  PROCESSENTRY32 pe{};
  pe.dwSize = sizeof(pe);
  bool found = false;
  if (Process32First(snap, &pe)) {
    do {
      std::string exe = pe.szExeFile;
      if (exe == "aces.exe" || exe == "awc_blenc_tmp.exe" ||
          exe.find("WarThunder") != std::string::npos ||
          exe.find("war_thunder") != std::string::npos) {
        found = true;
        break;
      }
    } while (Process32Next(snap, &pe));
  }
  CloseHandle(snap);
  return found;
}

static void onCheckWarThunder(const char *seq, const char *, void *arg) {
  auto *w = static_cast<webview_t>(arg);
  webview_return(w, seq, 0, warThunderRunning() ? "true" : "false");
}

// Остров: не заливаем фон белым при стирании (прозрачное окно поверх экрана)
static LRESULT CALLBACK islandSubclassProc(HWND hwnd, UINT msg, WPARAM wp, LPARAM lp,
                                           UINT_PTR, DWORD_PTR);
static BOOL CALLBACK enumIslandChild(HWND hwnd, LPARAM) {
  SetWindowSubclass(hwnd, islandSubclassProc, 2, 0);
  SetClassLongPtrW(hwnd, GCLP_HBRBACKGROUND, 0); // NULL-кисть: окно не заливается белым
  return TRUE;
}
static void islandFixups(HWND hwnd) {
  SetClassLongPtrW(hwnd, GCLP_HBRBACKGROUND, 0);
  EnumChildWindows(hwnd, enumIslandChild, 0);
}
static LRESULT CALLBACK islandSubclassProc(HWND hwnd, UINT msg, WPARAM wp, LPARAM lp,
                                           UINT_PTR, DWORD_PTR) {
  if (msg == WM_ERASEBKGND) return TRUE;
  if (msg == WM_WINDOWPOSCHANGED) islandFixups(hwnd); // дети WebView2 могут появиться позже
  return DefSubclassProc(hwnd, msg, wp, lp);
}

// Иконка приложения в таскбаре/заголовке (ресурс иконки №1 из .rc, см. build-native.py)
static void setWindowIcons(HWND hwnd) {
  if (!hwnd) return;
  HMODULE hmod = GetModuleHandleW(nullptr);
  HICON big = (HICON)LoadImageW(hmod, MAKEINTRESOURCEW(1), IMAGE_ICON, 32, 32, LR_SHARED);
  HICON small = (HICON)LoadImageW(hmod, MAKEINTRESOURCEW(1), IMAGE_ICON, 16, 16, LR_SHARED);
  if (big) SendMessageW(hwnd, WM_SETICON, ICON_BIG, (LPARAM)big);
  if (small) SendMessageW(hwnd, WM_SETICON, ICON_SMALL, (LPARAM)small);
}

static void makeFrameless(HWND hwnd) {
  LONG_PTR style = GetWindowLongPtrW(hwnd, GWL_STYLE);
  style &= ~(WS_CAPTION | WS_THICKFRAME | WS_SYSMENU | WS_MINIMIZEBOX | WS_MAXIMIZEBOX);
  style |= WS_POPUP;
  SetWindowLongPtrW(hwnd, GWL_STYLE, style);
  RECT rc{};
  GetWindowRect(hwnd, &rc);
  int cx = rc.right - rc.left, cy = rc.bottom - rc.top;
  SetWindowPos(hwnd, nullptr, rc.left, rc.top, cx, cy,
               SWP_FRAMECHANGED | SWP_NOZORDER | SWP_NOACTIVATE);
  PostMessageW(hwnd, WM_SIZE, SIZE_RESTORED, MAKELPARAM(cx, cy));
}


// ── Локальный HTTP-сервер для ассетов ────────────────────────────────────
// Нужен, потому что Chromium/WebView2 блокирует ES-модули с file:// (белый экран),
// а origin на http://127.0.0.1:5173 даёт стабильный localStorage между запусками.
static std::string g_webDir;
static int g_port = 5173;

static std::string mimeOf(const std::string &path) {
  auto ends = [&](const char *ext) {
    size_t n = std::string(ext).size();
    return path.size() >= n && path.compare(path.size() - n, n, ext) == 0;
  };
  if (ends(".html")) return "text/html; charset=utf-8";
  if (ends(".js") || ends(".mjs")) return "text/javascript; charset=utf-8";
  if (ends(".css")) return "text/css; charset=utf-8";
  if (ends(".json")) return "application/json";
  if (ends(".woff2")) return "font/woff2";
  if (ends(".woff")) return "font/woff";
  if (ends(".png")) return "image/png";
  if (ends(".jpg") || ends(".jpeg")) return "image/jpeg";
  if (ends(".svg")) return "image/svg+xml";
  if (ends(".ico")) return "image/x-icon";
  return "application/octet-stream";
}

static std::string urlDecode(const std::string &s) {
  std::string out;
  for (size_t i = 0; i < s.size(); i++) {
    if (s[i] == '%' && i + 2 < s.size()) {
      auto hex = [](char c) -> int {
        if (c >= '0' && c <= '9') return c - '0';
        if (c >= 'a' && c <= 'f') return c - 'a' + 10;
        if (c >= 'A' && c <= 'F') return c - 'A' + 10;
        return 0;
      };
      out += static_cast<char>(hex(s[i + 1]) * 16 + hex(s[i + 2]));
      i += 2;
    } else if (s[i] == '+') out += ' ';
    else out += s[i];
  }
  return out;
}

// Прокси к музыкальному API: /api-music/* -> https://zade-music-api-dun.vercel.app/*
// Прямой fetch из страницы на 127.0.0.1 режется CORS — отсюда поиск уходил в мок.
static int proxyApi(const std::string &path, std::string &out) {
  out = "{\"success\":false,\"error\":\"upstream unavailable\"}";
  HINTERNET hSession = WinHttpOpen(L"Hopify/1.0", WINHTTP_ACCESS_TYPE_DEFAULT_PROXY,
                                   WINHTTP_NO_PROXY_NAME, WINHTTP_NO_PROXY_BYPASS, 0);
  if (!hSession) return 502;
  WinHttpSetTimeouts(hSession, 5000, 5000, 10000, 20000);
  HINTERNET hConnect = WinHttpConnect(hSession, L"zade-music-api-dun.vercel.app", INTERNET_DEFAULT_HTTPS_PORT, 0);
  if (!hConnect) { WinHttpCloseHandle(hSession); return 502; }
  std::wstring wpath;
  for (char ch : path) wpath += (wchar_t)(unsigned char)ch;
  HINTERNET hReq = WinHttpOpenRequest(hConnect, L"GET", wpath.c_str(), nullptr, WINHTTP_NO_REFERER,
                                      WINHTTP_DEFAULT_ACCEPT_TYPES, WINHTTP_FLAG_SECURE);
  int status = 502;
  if (hReq) {
    if (WinHttpSendRequest(hReq, WINHTTP_NO_ADDITIONAL_HEADERS, 0, WINHTTP_NO_REQUEST_DATA, 0, 0, 0) &&
        WinHttpReceiveResponse(hReq, nullptr)) {
      std::string body;
      DWORD avail = 0;
      while (WinHttpQueryDataAvailable(hReq, &avail) && avail > 0) {
        std::vector<char> buf(avail);
        DWORD readn = 0;
        if (!WinHttpReadData(hReq, buf.data(), avail, &readn) || readn == 0) break;
        body.append(buf.data(), readn);
      }
      // Статус не важен: API при ошибке отдаёт JSON с success:false — клиент это разрулит.
      if (!body.empty()) { out = body; status = 200; }
    }
    WinHttpCloseHandle(hReq);
  }
  WinHttpCloseHandle(hConnect);
  WinHttpCloseHandle(hSession);
  return status;
}

// Прокси аудио: /api-stream?u=<url> -> upstream с пробросом Range (нужен seek).
// CDN стримов режет прямые ссылки с localhost Referer/Origin — серверный запрос без них проходит.
static void proxyStreamApi(const std::string &target, const std::string &range,
                           const std::function<void(const std::string &)> &sendAll) {
  auto fail = [&]() {
    std::string body = "{\"success\":false,\"error\":\"stream unavailable\"}";
    sendAll("HTTP/1.1 502 Bad Gateway\r\nContent-Type: application/json\r\nContent-Length: " +
            std::to_string(body.size()) + "\r\nConnection: close\r\n\r\n" + body);
  };
  bool secure = target.rfind("https://", 0) == 0;
  size_t hostBeg = target.find("://");
  if (hostBeg == std::string::npos) { fail(); return; }
  hostBeg += 3;
  size_t pathBeg = target.find('/', hostBeg);
  std::string host = target.substr(hostBeg, (pathBeg == std::string::npos ? target.size() : pathBeg) - hostBeg);
  std::string path = pathBeg == std::string::npos ? "/" : target.substr(pathBeg);
  INTERNET_PORT port = secure ? INTERNET_DEFAULT_HTTPS_PORT : INTERNET_DEFAULT_HTTP_PORT;
  std::string hostName = host;
  auto colon = host.find(':');
  if (colon != std::string::npos) {
    port = (INTERNET_PORT)atoi(host.c_str() + colon + 1);
    hostName = host.substr(0, colon);
  }
  auto toWide = [](const std::string &str) {
    std::wstring w;
    for (char ch : str) w += (wchar_t)(unsigned char)ch;
    return w;
  };
  HINTERNET hSession = WinHttpOpen(L"Hopify/1.0", WINHTTP_ACCESS_TYPE_DEFAULT_PROXY,
                                   WINHTTP_NO_PROXY_NAME, WINHTTP_NO_PROXY_BYPASS, 0);
  if (!hSession) { fail(); return; }
  WinHttpSetTimeouts(hSession, 5000, 5000, 10000, 30000);
  HINTERNET hConnect = WinHttpConnect(hSession, toWide(hostName).c_str(), port, 0);
  HINTERNET hReq = hConnect ? WinHttpOpenRequest(hConnect, L"GET", toWide(path).c_str(), nullptr,
                                                  WINHTTP_NO_REFERER, WINHTTP_DEFAULT_ACCEPT_TYPES,
                                                  secure ? WINHTTP_FLAG_SECURE : 0)
                             : nullptr;
  if (!hReq) {
    if (hConnect) WinHttpCloseHandle(hConnect);
    WinHttpCloseHandle(hSession);
    fail();
    return;
  }
  WinHttpAddRequestHeaders(hReq, L"User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36", -1, WINHTTP_ADDREQ_FLAG_ADD);
  if (!range.empty()) {
    std::wstring rh = L"Range: " + toWide(range);
    WinHttpAddRequestHeaders(hReq, rh.c_str(), -1, WINHTTP_ADDREQ_FLAG_ADD);
  }
  bool ok = WinHttpSendRequest(hReq, WINHTTP_NO_ADDITIONAL_HEADERS, 0, WINHTTP_NO_REQUEST_DATA, 0, 0, 0) &&
            WinHttpReceiveResponse(hReq, nullptr);
  if (!ok) {
    WinHttpCloseHandle(hReq); WinHttpCloseHandle(hConnect); WinHttpCloseHandle(hSession);
    fail();
    return;
  }
  DWORD code = 0, codeLen = sizeof(code);
  WinHttpQueryHeaders(hReq, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
                      WINHTTP_HEADER_NAME_BY_INDEX, &code, &codeLen, nullptr);
  auto queryStr = [&](DWORD level, const wchar_t *name) -> std::string {
    wchar_t buf[1024] = {};
    DWORD len = sizeof(buf);
    if (!WinHttpQueryHeaders(hReq, level, name, buf, &len, nullptr)) return "";
    std::string out;
    for (int i = 0; i < 1024 && buf[i]; i++) out += (char)buf[i];
    return out;
  };
  std::string ctype = queryStr(WINHTTP_QUERY_CONTENT_TYPE, WINHTTP_HEADER_NAME_BY_INDEX);
  if (ctype.empty()) ctype = "audio/mp4";
  std::string clen = queryStr(WINHTTP_QUERY_CONTENT_LENGTH, WINHTTP_HEADER_NAME_BY_INDEX);
  std::string crange = queryStr(WINHTTP_QUERY_CUSTOM, L"Content-Range");
  std::string head = "HTTP/1.1 " + std::to_string(code ? code : 200) + (code == 206 ? " Partial Content" : " OK") +
                     "\r\nContent-Type: " + ctype + "\r\n";
  if (!clen.empty()) head += "Content-Length: " + clen + "\r\n";
  if (!crange.empty()) head += "Content-Range: " + crange + "\r\n";
  head += "Accept-Ranges: bytes\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Expose-Headers: Content-Length, Content-Range\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n";
  sendAll(head);
  DWORD avail = 0;
  while (WinHttpQueryDataAvailable(hReq, &avail) && avail > 0) {
    std::vector<char> buf(avail);
    DWORD readn = 0;
    if (!WinHttpReadData(hReq, buf.data(), avail, &readn) || readn == 0) break;
    sendAll(std::string(buf.data(), readn));
  }
  WinHttpCloseHandle(hReq);
  WinHttpCloseHandle(hConnect);
  WinHttpCloseHandle(hSession);
}

// ── Discord Rich Presence (IPC-пайп \ discord-ipc-0..9) ──────────────────────────
// Статус «слушает Hopify»: название трека, артист и прогресс (timestamps).
static HANDLE g_discordPipe = INVALID_HANDLE_VALUE;
static std::string g_discordClientId;

static std::string jsonEscape(const std::string &in) {
  std::string out;
  for (unsigned char ch : in) {
    switch (ch) {
      case '"': out += "\\\""; break;
      case '\\': out += "\\\\"; break;
      case '\n': out += "\\n"; break;
      case '\r': out += "\\r"; break;
      case '\t': out += "\\t"; break;
      default:
        if (ch < 0x20) { char b[8]; snprintf(b, sizeof(b), "\\u%04x", ch); out += b; }
        else out += (char)ch;
    }
  }
  return out;
}

static bool discordSendFrame(uint32_t opcode, const std::string &json) {
  if (g_discordPipe == INVALID_HANDLE_VALUE) return false;
  uint32_t hdr[2] = {opcode, (uint32_t)json.size()};
  DWORD written = 0;
  auto kill = [&]() { CloseHandle(g_discordPipe); g_discordPipe = INVALID_HANDLE_VALUE; g_discordClientId.clear(); return false; };
  if (!WriteFile(g_discordPipe, hdr, sizeof(hdr), &written, nullptr)) return kill();
  if (!WriteFile(g_discordPipe, json.data(), (DWORD)json.size(), &written, nullptr)) return kill();
  return true;
}

static bool discordConnect(const std::string &clientId) {
  if (clientId.empty()) return false;
  if (g_discordPipe != INVALID_HANDLE_VALUE && g_discordClientId == clientId) return true;
  if (g_discordPipe != INVALID_HANDLE_VALUE) {
    CloseHandle(g_discordPipe);
    g_discordPipe = INVALID_HANDLE_VALUE;
    g_discordClientId.clear();
  }
  for (int i = 0; i < 10; i++) {
    char name[64];
    snprintf(name, sizeof(name), "\\\\.\\pipe\\discord-ipc-%d", i);
    HANDLE h = CreateFileA(name, GENERIC_READ | GENERIC_WRITE, 0, nullptr, OPEN_EXISTING, 0, nullptr);
    if (h != INVALID_HANDLE_VALUE) {
      g_discordPipe = h;
      g_discordClientId = clientId;
      discordSendFrame(0, "{\"v\":1,\"client_id\":\"" + clientId + "\"}");
      return true;
    }
  }
  return false;
}

// JS шлёт: presence|clientId|title|artist|album|start|end|playing|cover (поля — encodeURIComponent)
static void onDiscordPresence(const char *seq, const char *req, void *arg) {
  auto *w = static_cast<webview_t>(arg);
  std::string r = req ? req : "";
  auto pos = r.find("presence|");
  if (pos != std::string::npos) {
    std::string flat = r.substr(pos);
    auto qend = flat.find('"');
    if (qend != std::string::npos) flat = flat.substr(0, qend);
    std::vector<std::string> f;
    size_t beg = 0;
    while (true) {
      auto bar = flat.find('|', beg);
      if (bar == std::string::npos) { f.push_back(urlDecode(flat.substr(beg))); break; }
      f.push_back(urlDecode(flat.substr(beg, bar - beg)));
      beg = bar + 1;
    }
    if (f.size() >= 8 && discordConnect(f[1])) {
      const std::string &title = f[2], &artist = f[3];
      std::string activity;
      if (title.empty()) {
        activity = "null";
      } else {
        activity = "{\"details\":\"" + jsonEscape(title) + "\",\"state\":\"" + jsonEscape(artist) + "\"";
        if (f[7] == "1" && !f[5].empty() && f[5] != "0") {
          activity += ",\"timestamps\":{\"start\":" + f[5];
          if (!f[6].empty() && f[6] != "0") activity += ",\"end\":" + f[6];
          activity += "}";
        }
        activity += ",\"buttons\":[{\"label\":\"Слушать в Hopify\",\"url\":\"https://donatty.com/hopify\"}],\"instance\":true}";
      }
      std::string nonce = std::to_string(GetTickCount64());
      std::string json = "{\"cmd\":\"SET_ACTIVITY\",\"args\":{\"pid\":" +
                         std::to_string(GetCurrentProcessId()) +
                         ",\"activity\":" + activity + "},\"nonce\":\"" + nonce + "\"}";
      discordSendFrame(1, json);
    }
  }
  webview_return(w, seq, 0, "null");
}

static std::wstring exePathW() {
  wchar_t buf[MAX_PATH] = {};
  GetModuleFileNameW(nullptr, buf, MAX_PATH);
  return buf;
}

// ── Автообновление: скачать новый exe рядом, заменить себя и перезапуститься ──────
static webview_t g_mainWebview = nullptr;
static std::wstring g_otaNewPath;

static void otaEval(const char *kind, const std::string &val) {
  if (!g_mainWebview) return;
  std::string js = "window.__hopifyOta && window.__hopifyOta('" + std::string(kind) + "', " + val + ")";
  webview_eval(g_mainWebview, js.c_str());
}
static void otaError(const std::string &msg) {
  otaEval("error", "\"" + jsonEscape(msg) + "\"");
}

static void otaDownloadThread(std::string url) {
  std::wstring dest;
  {
    std::wstring self = exePathW();
    dest = self + L".new";
  }
  auto fail = [&](const char *m) { DeleteFileW(dest.c_str()); otaError(m); };
  // разбираем URL
  bool secure = url.rfind("https://", 0) == 0;
  size_t hostBeg = url.find("://");
  if (hostBeg == std::string::npos) { fail("неверный URL обновления"); return; }
  hostBeg += 3;
  size_t pathBeg = url.find('/', hostBeg);
  std::string host = url.substr(hostBeg, (pathBeg == std::string::npos ? url.size() : pathBeg) - hostBeg);
  std::string path = pathBeg == std::string::npos ? "/" : url.substr(pathBeg);
  INTERNET_PORT port = secure ? INTERNET_DEFAULT_HTTPS_PORT : INTERNET_DEFAULT_HTTP_PORT;
  std::string hostName = host;
  auto colon = host.find(':');
  if (colon != std::string::npos) { port = (INTERNET_PORT)atoi(host.c_str() + colon + 1); hostName = host.substr(0, colon); }
  auto toWide = [](const std::string &str) { std::wstring w; for (char ch : str) w += (wchar_t)(unsigned char)ch; return w; };

  HINTERNET hSession = WinHttpOpen(L"Hopify/1.0", WINHTTP_ACCESS_TYPE_DEFAULT_PROXY, WINHTTP_NO_PROXY_NAME, WINHTTP_NO_PROXY_BYPASS, 0);
  if (!hSession) { fail("WinHttpOpen не удался"); return; }
  WinHttpSetTimeouts(hSession, 10000, 10000, 15000, 60000);
  HINTERNET hConnect = nullptr;
  HINTERNET hReq = nullptr;
  DWORD code = 0;
  ULONGLONG total = 0;
  bool gotResponse = false;
  // raw.githubusercontent отвечает 302 на media.githubusercontent.com: идём за редиректами вручную
  for (int hop = 0; hop <= 5 && !gotResponse; hop++) {
    bool secure2 = url.rfind("https://", 0) == 0;
    size_t hb = url.find("://");
    if (hb == std::string::npos) break;
    hb += 3;
    size_t pb = url.find('/', hb);
    std::string host2 = url.substr(hb, (pb == std::string::npos ? url.size() : pb) - hb);
    std::string path2 = pb == std::string::npos ? "/" : url.substr(pb);
    INTERNET_PORT port2 = secure2 ? INTERNET_DEFAULT_HTTPS_PORT : INTERNET_DEFAULT_HTTP_PORT;
    std::string hostName2 = host2;
    auto colon2 = host2.find(':');
    if (colon2 != std::string::npos) { port2 = (INTERNET_PORT)atoi(host2.c_str() + colon2 + 1); hostName2 = host2.substr(0, colon2); }
    hConnect = WinHttpConnect(hSession, toWide(hostName2).c_str(), port2, 0);
    hReq = hConnect ? WinHttpOpenRequest(hConnect, L"GET", toWide(path2).c_str(), nullptr, WINHTTP_NO_REFERER,
                                          WINHTTP_DEFAULT_ACCEPT_TYPES, secure2 ? WINHTTP_FLAG_SECURE : 0) : nullptr;
    if (!hReq) break;
    { DWORD pol = WINHTTP_OPTION_REDIRECT_POLICY_ALWAYS; WinHttpSetOption(hReq, WINHTTP_OPTION_REDIRECT_POLICY, &pol, sizeof(pol)); }
    WinHttpAddRequestHeaders(hReq, L"User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36", -1, WINHTTP_ADDREQ_FLAG_ADD);
    if (!WinHttpSendRequest(hReq, WINHTTP_NO_ADDITIONAL_HEADERS, 0, WINHTTP_NO_REQUEST_DATA, 0, 0, 0) || !WinHttpReceiveResponse(hReq, nullptr)) break;
    DWORD codeLen = sizeof(code);
    WinHttpQueryHeaders(hReq, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER, WINHTTP_HEADER_NAME_BY_INDEX, &code, &codeLen, nullptr);
    if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
      WCHAR locBuf[2048]; DWORD locLen = sizeof(locBuf);
      if (WinHttpQueryHeaders(hReq, WINHTTP_QUERY_LOCATION, WINHTTP_HEADER_NAME_BY_INDEX, locBuf, &locLen, nullptr)) {
        std::string loc;
        for (DWORD i = 0; locBuf[i]; i++) loc += (char)(locBuf[i] > 127 ? '?' : (char)locBuf[i]);
        WinHttpCloseHandle(hReq); WinHttpCloseHandle(hConnect); hReq = nullptr; hConnect = nullptr;
        url = loc;
        continue;
      }
    }
    gotResponse = (code >= 200 && code < 300);
    if (gotResponse) {
      DWORD totalLen = sizeof(total);
      WinHttpQueryHeaders(hReq, WINHTTP_QUERY_CONTENT_LENGTH | WINHTTP_QUERY_FLAG_NUMBER, WINHTTP_HEADER_NAME_BY_INDEX, &total, &totalLen, nullptr);
    }
  }
  if (!gotResponse || !hReq) {
    if (hReq) WinHttpCloseHandle(hReq);
    if (hConnect) WinHttpCloseHandle(hConnect);
    WinHttpCloseHandle(hSession);
    fail(("сервер обновлений не ответил (HTTP " + std::to_string(code) + ")").c_str());
    return;
  }

  HANDLE hf = CreateFileW(dest.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
  if (hf == INVALID_HANDLE_VALUE) {
    WinHttpCloseHandle(hReq); WinHttpCloseHandle(hConnect); WinHttpCloseHandle(hSession); fail("не удалось создать файл обновления"); return;
  }
  uint64_t done = 0;
  int lastPct = -1;
  bool ok = true;
  DWORD avail = 0;
  while (WinHttpQueryDataAvailable(hReq, &avail) && avail > 0) {
    std::vector<char> buf(avail);
    DWORD readn = 0;
    if (!WinHttpReadData(hReq, buf.data(), avail, &readn) || readn == 0) { ok = false; break; }
    DWORD wrote = 0;
    if (!WriteFile(hf, buf.data(), readn, &wrote, nullptr) || wrote != readn) { ok = false; break; }
    done += readn;
    int pct = total ? (int)(done * 100 / total) : (int)(done / (1024 * 128));
    if (pct > 99) pct = 99;
    if (pct != lastPct && pct >= 0 && pct <= 100) { lastPct = pct; otaEval("progress", std::to_string(pct)); }
  }
  CloseHandle(hf);
  WinHttpCloseHandle(hReq); WinHttpCloseHandle(hConnect); WinHttpCloseHandle(hSession);
  if (!ok || code < 200 || code >= 300 || done < 1024 * 1024) { fail(("скачивание обновления оборвалось (HTTP " + std::to_string(code) + ", получено " + std::to_string(done / 1024) + " КБ)").c_str()); return; }
  g_otaNewPath = dest;
  otaEval("done", "0");
}

static void otaApply(webview_t w) {
  if (g_otaNewPath.empty()) { otaError("обновление ещё не скачано"); return; }
  std::wstring exe = exePathW();
  std::wstring oldPath = exe + L".old";
  // запущенный exe Windows позволяет переименовать (но не перезаписать)
  if (!MoveFileExW(exe.c_str(), oldPath.c_str(), MOVEFILE_REPLACE_EXISTING)) { otaError("не удалось освободить текущий exe"); return; }
  if (!CopyFileW(g_otaNewPath.c_str(), exe.c_str(), FALSE)) {
    MoveFileExW(oldPath.c_str(), exe.c_str(), MOVEFILE_REPLACE_EXISTING);
    otaError("не удалось записать новый exe");
    return;
  }
  DeleteFileW(g_otaNewPath.c_str());
  g_otaNewPath.clear();
  std::wstring cmd = L"\"" + exe + L"\"";
  STARTUPINFOW si{}; PROCESS_INFORMATION pi{};
  if (CreateProcessW(exe.c_str(), cmd.data(), nullptr, nullptr, FALSE, 0, nullptr, nullptr, &si, &pi)) {
    CloseHandle(pi.hThread);
    CloseHandle(pi.hProcess);
  }
  webview_terminate(w);
}

// JS -> host: ota_update("download|<url>") / ota_update("apply")
static void onOtaUpdate(const char *seq, const char *req, void *arg) {
  auto *w = static_cast<webview_t>(arg);
  g_mainWebview = w;
  std::string r = req ? req : "";
  auto pos = r.find("download|");
  if (pos != std::string::npos) {
    std::string enc = r.substr(pos + 9);
    auto qend = enc.find('"');
    if (qend != std::string::npos) enc = enc.substr(0, qend);
    std::thread(otaDownloadThread, urlDecode(enc)).detach();
  } else if (r.find("apply") != std::string::npos) {
    otaApply(w);
  }
  webview_return(w, seq, 0, "null");
}

static void serveConn(SOCKET c) {
  std::string req;
  char buf[4096];
  while (req.find("\r\n\r\n") == std::string::npos && req.size() < 16384) {
    int n = recv(c, buf, sizeof(buf), 0);
    if (n <= 0) { closesocket(c); return; }
    req.append(buf, n);
  }
  // первая строка: METHOD path HTTP/...
  std::string method, rawPath;
  {
    auto sp1 = req.find(' ');
    auto sp2 = req.find(' ', sp1 + 1);
    method = req.substr(0, sp1);
    rawPath = req.substr(sp1 + 1, sp2 - sp1 - 1);
  }
  std::string rawPathFull = rawPath; // с query-строкой — нужен прокси к API
  auto q = rawPath.find('?');
  if (q != std::string::npos) rawPath = rawPath.substr(0, q);
  std::string path = urlDecode(rawPath);
  if (path.empty() || path == "/") path = "/index.html";
  for (auto &ch : path) if (ch == '/') ch = '\\';

  auto sendAll = [&](const std::string &data) {
    const char *p = data.data();
    size_t left = data.size();
    while (left > 0) {
      int n = send(c, p, static_cast<int>(left), 0);
      if (n <= 0) break;
      p += n; left -= n;
    }
  };

  if (method != "GET" && method != "HEAD") {
    sendAll("HTTP/1.1 405 Method Not Allowed\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
    closesocket(c); return;
  }
  if (rawPathFull.rfind("/api-stream", 0) == 0) {
    std::string target;
    auto upos = rawPathFull.find("u=");
    if (upos != std::string::npos) {
      std::string enc = rawPathFull.substr(upos + 2);
      auto amp = enc.find('&');
      if (amp != std::string::npos) enc = enc.substr(0, amp);
      target = urlDecode(enc);
    }
    std::string rangeHdr;
    {
      std::string low = req.substr(0, req.find("\r\n\r\n"));
      for (auto &ch : low) ch = (char)tolower((unsigned char)ch);
      auto rpos = low.find("\r\nrange:");
      if (rpos != std::string::npos) {
        size_t vbeg = rpos + 8; // после "\r\nrange:"
        while (vbeg < req.size() && (req[vbeg] == ' ' || req[vbeg] == '\t')) vbeg++;
        size_t vend = req.find("\r\n", vbeg);
        if (vend != std::string::npos) rangeHdr = req.substr(vbeg, vend - vbeg);
      }
    }
    proxyStreamApi(target, rangeHdr, sendAll);
    closesocket(c); return;
  }
  if (rawPathFull.rfind("/api-music/", 0) == 0) {
    std::string body;
    int status = proxyApi(rawPathFull.substr(10), body); // без "/api-music"
    sendAll("HTTP/1.1 " + std::to_string(status) + (status == 200 ? " OK" : " Error") +
            "\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: " +
            std::to_string(body.size()) +
            "\r\nAccess-Control-Allow-Origin: *\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n");
    if (method == "GET") sendAll(body);
    closesocket(c); return;
  }
  if (path.find("..") != std::string::npos) {
    sendAll("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
    closesocket(c); return;
  }

  std::string full = g_webDir + path;
  std::ifstream f(full, std::ios::binary | std::ios::ate);
  if (!f) {
    std::string body = "Hopify: file not found: " + path;
    sendAll("HTTP/1.1 404 Not Found\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: " +
            std::to_string(body.size()) + "\r\nConnection: close\r\n\r\n" + body);
    closesocket(c); return;
  }
  std::streamoff len = f.tellg();
  f.seekg(0);
  std::string header = "HTTP/1.1 200 OK\r\nContent-Type: " + mimeOf(path) +
                       "\r\nContent-Length: " + std::to_string(len) +
                       "\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n";
  sendAll(header);
  if (method == "GET") {
    std::vector<char> data(static_cast<size_t>(len));
    if (len > 0) f.read(data.data(), len);
    sendAll(std::string(data.data(), data.size()));
  }
  closesocket(c);
}

static bool startHttpServer(const std::string &webDir) {
  g_webDir = webDir;
  WSADATA wsa{};
  if (WSAStartup(MAKEWORD(2, 2), &wsa) != 0) return false;
  SOCKET listenSock = INVALID_SOCKET;
  for (int port = 5173; port <= 5180 && listenSock == INVALID_SOCKET; port++) {
    SOCKET sck = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    if (sck == INVALID_SOCKET) continue;
    sockaddr_in addr{};
    addr.sin_family = AF_INET;
    addr.sin_addr.s_addr = inet_addr("127.0.0.1");
    addr.sin_port = htons(static_cast<u_short>(port));
    if (bind(sck, reinterpret_cast<sockaddr *>(&addr), sizeof(addr)) == 0 &&
        listen(sck, 32) == 0) {
      listenSock = sck;
      g_port = port;
    } else {
      closesocket(sck);
    }
  }
  if (listenSock == INVALID_SOCKET) return false;
  std::thread([listenSock]() {
    while (true) {
      SOCKET c = accept(listenSock, nullptr, nullptr);
      if (c == INVALID_SOCKET) break;
      serveConn(c);
    }
  }).detach();
  return true;
}

int WINAPI WinMain(HINSTANCE, HINSTANCE, LPSTR, int) {
  CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);

  // После автообновления мог остаться предыдущий exe — убираем и его, и недокачанный .new
  {
    std::wstring self = exePathW();
    DeleteFileW((self + L".old").c_str());
    DeleteFileW((self + L".new").c_str());
  }

  std::string indexHtml, webDir;
  if (!extractAssets(exePath(), indexHtml, webDir)) {
    die("Не удалось распаковать встроенные файлы Hopify.\n"
        "Проверь, что exe не повреждён и папка не в защищённом месте.");
    return 1;
  }

  {
    std::string userdata = dirOf(webDir) + "\\userdata";
    _putenv_s("WEBVIEW2_USER_DATA_FOLDER", userdata.c_str());
  }
  webview_t w = webview_create(0, nullptr);
  if (!w) { die("WebView2 недоступен.\nНужен Microsoft Edge WebView2 Runtime (на Windows 11 он уже установлен)."); return 1; }
  webview_set_title(w, "Hopify");
  HWND hwnd = static_cast<HWND>(webview_get_window(w));
  if (hwnd) { makeFrameless(hwnd); setWindowIcons(hwnd); }
  { // Стартовый размер окна: дизайн рассчитан на 1280x820 CSS-пикселей. На экранах с DPI-масштабом
    // 125-150% голые 1280 ФИЗИЧЕСКИХ пикселей давали окно уже дизайна — интерфейс справа уезжал за край.
    // Поэтому умножаем на масштаб монитора и дополнительно не выходим за рабочую область.
    HMONITOR mon = MonitorFromPoint(POINT{0, 0}, MONITOR_DEFAULTTOPRIMARY);
    MONITORINFO mi{};
    mi.cbSize = sizeof(mi);
    double scale = 1.0;
    HDC dc = GetDC(nullptr);
    if (dc) {
      int dpi = GetDeviceCaps(dc, LOGPIXELSX);
      if (dpi > 0) scale = dpi / 96.0;
      ReleaseDC(nullptr, dc);
    }
    int wantW = (int)(1280 * scale), wantH = (int)(820 * scale);
    int wx = 0, wy = 0, ww = wantW, wh = wantH;
    if (mon && GetMonitorInfoW(mon, &mi)) {
      RECT work = mi.rcWork;
      ww = wantW < (work.right - work.left) ? wantW : (work.right - work.left);
      wh = wantH < (work.bottom - work.top) ? wantH : (work.bottom - work.top);
      wx = work.left + ((work.right - work.left) - ww) / 2;
      wy = work.top + ((work.bottom - work.top) - wh) / 2;
    }
    webview_set_size(w, ww, wh, WEBVIEW_HINT_NONE);
    if (hwnd) SetWindowPos(hwnd, nullptr, wx, wy, ww, wh, SWP_NOZORDER | SWP_NOACTIVATE);
  }

  webview_bind(w, "desktop_cmd", onDesktopCmd, w);
  webview_bind(w, "discord_presence", onDiscordPresence, w);
  webview_bind(w, "ota_update", onOtaUpdate, w);
  webview_bind(w, "check_war_thunder", onCheckWarThunder, w);

  if (!startHttpServer(webDir)) {
    die("Не удалось поднять локальный сервер на 127.0.0.1:5173-5180.\nПорт занят другим приложением?");
    return 1;
  }
  std::string url = "http://127.0.0.1:" + std::to_string(g_port) + "/index.html";
  webview_navigate(w, url.c_str());

  // ── Dynamic Island: отдельное прозрачное окно поверх экрана (не внутри приложения) ──
  // Прозрачность WebView2 включается патчем в vendor/webview.h по этой переменной окружения.
  SetEnvironmentVariableW(L"HOPIFY_ISLAND_WINDOW", L"1");
  webview_t island = webview_create(0, nullptr);
  // Переменную НЕ сбрасываем: контроллер WebView2 создаётся асинхронно и читает её позже.
  // Главное окно к этому моменту уже создано и патч вендора на него не действует.
  if (island) {
    webview_bind(island, "desktop_cmd", onIslandCmd, island);
    HWND ih = static_cast<HWND>(webview_get_window(island));
    if (ih) {
      makeFrameless(ih);
      setWindowIcons(ih);
      LONG_PTR ex = GetWindowLongPtrW(ih, GWL_EXSTYLE);
      SetWindowLongPtrW(ih, GWL_EXSTYLE, (ex | WS_EX_TOPMOST | WS_EX_TOOLWINDOW) & ~WS_EX_LAYERED);
      // DWM-стекло на всю клиентскую область: прозрачные пиксели WebView2 показывают рабочий стол.
      // (WS_EX_LAYERED для WebView2 не работает — окно остаётся белым прямоугольником.)
      MARGINS margins{-1, -1, -1, -1};
      DwmExtendFrameIntoClientArea(ih, &margins);
      SetWindowSubclass(ih, islandSubclassProc, 1, 0);
      islandFixups(ih);
      // по центру верхней части основного монитора (рабочая область, с учётом DPI — в пикселях)
      HMONITOR mon = MonitorFromWindow(hwnd, MONITOR_DEFAULTTOPRIMARY);
      MONITORINFO mi{};
      mi.cbSize = sizeof(mi);
      int ix = 0, iy = 14;
      if (GetMonitorInfoW(mon, &mi)) {
        RECT work = mi.rcWork;
        ix = work.left + ((work.right - work.left) - 480) / 2;
        iy = work.top + 12;
      }
      webview_set_size(island, 480, 190, WEBVIEW_HINT_FIXED);
      SetWindowPos(ih, HWND_TOPMOST, ix, iy, 480, 190, SWP_NOACTIVATE | SWP_SHOWWINDOW);
      PostMessageW(ih, WM_SIZE, SIZE_RESTORED, MAKELPARAM(480, 190));
    }
    std::string islandUrl = "http://127.0.0.1:" + std::to_string(g_port) + "/island.html";
    webview_navigate(island, islandUrl.c_str());
  }

  webview_run(w);
  if (island) webview_destroy(island);
  webview_destroy(w);
  CoUninitialize();
  return 0;
}
