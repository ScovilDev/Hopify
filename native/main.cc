// Hopify Desktop — нативный Windows-хост (WebView2 через webview.h, собирается zig cc).
//
// Окно: безрамочное (свой заголовок в React), остров — внутри приложения,
// бридж для React: window.desktop_cmd('minimize'|'maximize'|'close'|'drag')
// и window.check_war_thunder() -> Promise<boolean> (пасхалка «Пиво»).
//
// Ассеты интерфейса (dist/) и WebView2Loader.dll лежат в блобе, пришитом
// к концу .exe (формат: scripts/native/build-native.py), и распаковываются
// при старте в %LOCALAPPDATA%\Hopify\web.
#define WEBVIEW_IMPLEMENTATION
#define WEBVIEW_MSWEBVIEW2_EXPLICIT_LINK 1
#include "vendor/webview.h"

#include <windows.h>
#include <tlhelp32.h>
#include <shlwapi.h>
#include <shellapi.h>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <fstream>
#include <string>
#include <vector>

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

static bool extractAssets(const std::string &exe, std::string &outIndexHtml) {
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
  return true;
}

// ── Бридж-команды из React ───────────────────────────────────────────────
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

int WINAPI WinMain(HINSTANCE, HINSTANCE, LPSTR, int) {
  CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);

  std::string indexHtml;
  if (!extractAssets(exePath(), indexHtml)) {
    die("Не удалось распаковать встроенные файлы Hopify.\n"
        "Проверь, что exe не повреждён и папка не в защищённом месте.");
    return 1;
  }

  webview_t w = webview_create(0, nullptr);
  if (!w) { die("WebView2 недоступен.\nНужен Microsoft Edge WebView2 Runtime (на Windows 11 он уже установлен)."); return 1; }
  webview_set_title(w, "Hopify");
  webview_set_size(w, 1280, 820, WEBVIEW_HINT_NONE);
  HWND hwnd = static_cast<HWND>(webview_get_window(w));
  if (hwnd) makeFrameless(hwnd);

  webview_bind(w, "desktop_cmd", onDesktopCmd, w);
  webview_bind(w, "check_war_thunder", onCheckWarThunder, w);

  std::string url = "file:///" + indexHtml;
  for (auto &c : url) if (c == '\\') c = '/';
  webview_navigate(w, url.c_str());
  webview_run(w);
  webview_destroy(w);
  CoUninitialize();
  return 0;
}
