#!/usr/bin/env python3
"""
Сборка нативного Hopify.exe (Windows x64): zig c++ + webview.h (WebView2) + ассеты из dist/.

Использование:
  python3 scripts/native/build-native.py [--zig /path/to/zig] [--loader /path/to/WebView2Loader.dll]

- zig: бинарь из npm-пакета @oven/zig-linux-x64 (ставится через npm, см. README)
- WebView2Loader.dll: скачивается из PyPI-колёса pywebview при отсутствии рядом (или лежит в native/)
Результат: dist-exe/Hopify-Desktop.exe (ассеты пришиты к концу файла)
"""
import argparse, os, shutil, struct, subprocess, sys, zipfile, io

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

def find_zig(arg):
    if arg: return arg
    for cand in [os.environ.get("ZIG"), os.path.join(ROOT, "node_modules/.bin/zig"),
                 "/tmp/native/node_modules/@oven/zig-linux-x64/zig"]:
        if cand and os.path.isfile(cand): return cand
    return None

def get_loader(arg):
    if arg and os.path.isfile(arg): return arg
    local = os.path.join(ROOT, "native", "WebView2Loader.dll")
    if os.path.isfile(local): return local
    print("[native] качаю WebView2Loader.dll из PyPI (pywebview wheel)…")
    subprocess.run([sys.executable, "-m", "pip", "download", "--no-deps", "--only-binary=:all:",
                    "--platform", "win_amd64", "--python-version", "311",
                    "-d", "/tmp/hopify-wheels", "pywebview"], check=True, capture_output=True)
    whl = [f for f in os.listdir("/tmp/hopify-wheels") if f.endswith(".whl")][0]
    z = zipfile.ZipFile(os.path.join("/tmp/hopify-wheels", whl))
    data = z.read("webview/lib/runtimes/win-x64/native/WebView2Loader.dll")
    open(local, "wb").write(data)
    return local

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--zig")
    ap.add_argument("--loader")
    ap.add_argument("--out", default=os.path.join(ROOT, "dist-exe", "Hopify.exe"))
    args = ap.parse_args()

    zig = find_zig(args.zig)
    if not zig:
        sys.exit("[native] не нашёл zig. Поставь: npm install --no-save @oven/zig-linux-x64 и укажи --zig node_modules/@oven/zig-linux-x64/zig")
    loader = get_loader(args.loader)
    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    tmp_exe = args.out + ".tmp"

    # стабы locale/crt собираются отдельным TU (C), основной код — C++
    stubs_o = tmp_exe + ".stubs.o"
    subprocess.run([zig, "cc", "-target", "x86_64-windows-gnu", "-O2", "-c",
                    os.path.join(ROOT, "native", "locale_stubs.c"), "-o", stubs_o], check=True)
    # иконка приложения: .rc -> .res через zig rc, ресурс №1 (CRT_PATH в resource script)
    icon_path = os.path.join(ROOT, "public", "icons", "icon.ico")
    rc_path = tmp_exe + ".rc"; res_path = tmp_exe + ".res"
    with open(rc_path, "w") as f:
        f.write(f'1 ICON "{icon_path.replace(chr(92), "/")}"\n')
    subprocess.run([zig, "rc", "--", rc_path, res_path], check=True)  # "--": абсолютный путь иначе парсится как опция
    cmd = [zig, "c++", "-target", "x86_64-windows-gnu", "-O2", "-std=c++17",
           "-Inative/vendor", os.path.join(ROOT, "native", "main.cc"), stubs_o, res_path, loader,
           "-Wl,--subsystem=windows", "-Wl,--dynamicbase", "-Wl,--nxcompat",
           "-lole32", "-loleaut32", "-lws2_32", "-lwinhttp", "-lgdi32", "-lcomctl32", "-lshell32", "-lshlwapi", "-ldwmapi", "-lversion",
           "-o", tmp_exe]
    print("[native] компилирую:", " ".join(cmd))
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        print(r.stdout[-3000:]); print(r.stderr[-3000:])
        sys.exit("[native] компиляция провалилась")

    # ── собираем блоб из dist/ + loader dll ──
    dist = os.path.join(ROOT, "dist")
    files = []  # (arcname, bytes)
    for dirpath, _, names in os.walk(dist):
        for n in sorted(names):
            full = os.path.join(dirpath, n)
            arc = os.path.relpath(full, dist).replace(os.sep, "/")
            files.append((arc, open(full, "rb").read()))
    files.append(("WebView2Loader.dll", open(loader, "rb").read()))

    header = struct.pack("<I", len(files))
    offset = 4
    entries = []
    data_parts = []
    cur = 4 + sum(2 + len(name.encode()) + 16 for name, _ in files)
    for name, data in files:
        entries.append((name, len(data), cur))
        data_parts.append(data)
        cur += len(data)
    blob = io.BytesIO()
    blob.write(header)
    for name, length, off in entries:
        nb = name.encode()
        blob.write(struct.pack("<H", len(nb)) + nb + struct.pack("<QQ", length, off))
    for part in data_parts:
        blob.write(part)
    blob_bytes = blob.getvalue()

    exe_bytes = open(tmp_exe, "rb").read()
    footer = struct.pack("<4sI Q", b"HOPF", 0, len(exe_bytes))
    with open(args.out, "wb") as f:
        f.write(exe_bytes); f.write(blob_bytes); f.write(footer)
    os.remove(tmp_exe)
    print(f"[native] готово: {args.out} ({os.path.getsize(args.out)/1e6:.1f} MB, файлов в блобе: {len(files)})")

if __name__ == "__main__":
    main()
