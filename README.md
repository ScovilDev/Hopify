# Hopify 🎵

Настольный музыкальный плеер для Windows в стиле **Material 3**: очередь и история, локальные профили с тегами и статистикой, донаты через Donatty, **Dynamic Island** поверх экрана, Discord Rich Presence и пиксельный снежный маскот.

🌐 Страница проекта: <https://scovildev.github.io/Hopify/>

## ⬇️ Скачать Hopify для Windows

| Сборка | Что это | Скачать |
|---|---|---|
| 🖥 **Desktop** | Настоящее десктопное окно (WebView2), Dynamic Island поверх экрана. Распакуй и запусти `Hopify.exe` | [**Hopify-Desktop.zip**](https://raw.githubusercontent.com/ScovilDev/Hopify/arena/2944875f-hopify/releases/Hopify-Desktop.zip) (~13 МБ) |
| 🧳 **Портативная** | Один exe со встроенным сервером — открывает плеер в браузере (`127.0.0.1:5173`) | [**Hopify-portable.zip**](https://raw.githubusercontent.com/ScovilDev/Hopify/arena/2944875f-hopify/releases/Hopify-portable.zip) (~96 МБ) |
| ⚡ **Один файл** | Только `Hopify.exe` десктопной сборки, без распаковки архива | [**Hopify.exe**](https://raw.githubusercontent.com/ScovilDev/Hopify/arena/2944875f-hopify/releases/Hopify.exe) (~13 МБ) |

Windows 10/11; для Desktop нужен Microsoft Edge WebView2 Runtime (на Windows 11 уже установлен).
После установки обновления прилетают сами (OTA): приложение проверяет сервер обновлений каждые 20 секунд. Манифест: <https://scovildev.github.io/Hopify/update-server/latest.json> (запасные: raw-ветка репозитория и GitHub API).

![Иконка Hopify](public/icons/hopify.svg)

## Скриншоты

| Стартовый экран выбора режима | Главная |
|---|---|
| ![Вход](screenshots/00-entry.png) | ![Главная](screenshots/01-home.png) |

| Профиль и теги | Поиск |
|---|---|
| ![Профиль](screenshots/02-profile.png) | ![Поиск](screenshots/03-search.png) |

| Донат | Настройки |
|---|---|
| ![Донат](screenshots/04-donate.png) | ![Настройки](screenshots/05-settings.png) |

| Играет трек + Dynamic Island | |
|---|---|
| ![Island](screenshots/06-playing-island.png) | |

Переснять: `npm run dev` + `node scripts/screenshot.mjs` (headless Chromium из npm-пакета `@sparticuz/chromium`).

## Быстрый старт (dev)

```bash
npm install
cp .env.example .env     # необязательно
npm run dev              # http://localhost:5173
```

Открой `/island.html` — это Dynamic Island как отдельная страница (в Tauri — прозрачное always-on-top окно).

## Что внутри

| Модуль | Файл | Что делает |
|---|---|---|
| Музыкальный API | `src/lib/musicApi.ts` | Клиент `zade-music-api-dun.vercel.app`: search / trending / browse / song / lyrics. Нормализация схемы, таймауты, **мок-fallback** при недоступности. |
| Аудиодвижок | `src/player/PlayerContext.tsx` | HTMLAudio: очередь, **история назад для Prev**, Repeat One, Shuffle, seek, громкость, автоподхват рекомендаций, Media Session (медиа-клавиши), горячие клавиши. |
| Рекомендации | `src/lib/recommendations.ts` | Профиль вкуса из истории: артисты, язык/регион, вайб (lofi/ambient/acoustic/night/sad + кириллица → RU), длительность, дослушивание. Скип в первые 15 сек **понижает вес**. |
| Профили | `src/lib/store.ts` | При первом входе — стартовый экран выбора режима: **гость** или **зарегистрироваться/войти**. Профили локальные (без OAuth): создал профиль — он твой, **первый = владелец** 👑. Выбор запоминается; выход из профиля возвращает к стартовому экрану. |
| Бэкенд | `src/lib/backend.ts` | Опциональная синхронизация между устройствами через Supabase REST (`VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY`). Без ключей всё локально. |
| Теги | `src/lib/tags.ts` | Все теги со спецификации + tooltip у каждого. Автоподсчёт по счётчикам, ручная выдача владельцем. |
| Донаты | вкладка «Донат» | Ссылка `https://donatty.com/hopify`, форма проверки → заявка владельцу → автоначисление тегов по сумме. |
| Dynamic Island | `island.html`, `src/island.tsx`, `src/lib/islandBus.ts`, `src-tauri/src/main.rs` | Прозрачное окно по центру верхнего края монитора (с учётом DPI): компактное состояние → по ховеру артист, тайминг, seek, Prev/Play/Next/Repeat и возврат в Hopify. |
| Трей | `src-tauri/src/main.rs` | Иконка в трее, меню, закрытие окна сворачивает в трей. |
| Десктопный .exe | `native/main.cc`, `scripts/native/build-native.py`, `scripts/build-desktop.sh` | Zig cc + webview.h (WebView2): безрамочное окно, бридж `desktop_cmd` (minimize/maximize/close/drag), `check_war_thunder`, ассеты распакуются при старте. |
| Браузерный .exe | `scripts/exe/server.ts`, `scripts/make-single.mjs`, `scripts/build-exe.sh` | Однофайловая сборка интерфейса + Bun compile; открывает браузер. |

### Материал 3: что сверял по документации
Почитал [m3.material.io](https://m3.material.io/styles/color/system/overview): в теме используются роли цвета **primary / on-primary / primary-container**, surface-тональные поверхности, скругления вплоть до extra-large (28px), иконки Material Symbols, emphasized easing `cubic-bezier(0.2, 0, 0, 1)` для переходов острова и экранов. Динамическая тема в духе M3 dynamic color: один seed-цвет пересобирает акцентную схему (в настоящей Tauri-сборке seed можно брать из обложки текущего трека — content-based dynamic color).

### Темы
AMOLED (чёрный, по умолчанию) · Тёмная · Светлая · Динамическая (seed-цвета) — Настройки → Тема.

### Теги Hopify
- **Владелец** — первый созданный профиль.
- **Спасибо!** — донат 10+ ₽ · **Донатер** — 100+ ₽ · **Богатый** — вручную владельцем («тигр лев, спасибо!»)
- **Пиво** — вручную + пасхалка: детект запущенного War Thunder в Tauri-сборке.
- Авто: **Слушатель** 100+, **Зависимый** 500+, **Все нормально?** 5000+, **Русский** 50+ треков из РФ, **Вайб** 50+, **Ночной рейдер**, **Марафонец**, **Археолог**, **Однолюб**.

Прослушивание засчитывается от 30 секунд; дослушивание — от 85%.

## Куда вписать ключи

OAuth убран сознательно: профили локальные, серверы для входа не нужны. Осталось опциональное:

| Переменная | Где брать |
|---|---|
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | supabase.com → Project Settings → API — синхронизация профилей/истории между устройствами |
| `VITE_MUSIC_API_BASE` | базовый URL музыкального API (по умолчанию zade) |
| `VITE_DONATTY_URL` | ссылка на страницу доната (уже зашита в UI) |

## Бесплатные серверы для пользователей (приватно)

Локальные профили работают без сервера. Если нужен облачный аккаунт (один профиль на нескольких устройствах), бесплатные варианты на 2026 год:

| Сервис | Free-лимиты | Нюансы |
|---|---|---|
| **Supabase** (подключён в `src/lib/backend.ts`) | 2 проекта, 500 МБ Postgres, 50 000 MAU, 1 ГБ файлов, 5 ГБ egress | Проект засыпает после недели без активности (будится кликом в панели, данные целы), бэкапов нет |
| Appwrite Cloud | 2 проекта, 75 000 MAU, 2 ГБ файлов, 5 ГБ трафика | Та же пауза после 7 дней без активности в консоли; через 90 дней на паузе проект удаляют |
| Firebase (Spark) | Auth 50 000 MAU, Firestore 1 ГБ, 50k чтений/день | Паузы нет, карта не нужна; но Cloud Storage теперь требует платный Blaze |
| PocketBase | Бесплатно полностью (один бинарник, SQLite) | Своём сервер нужен: свой VPS/хостинг, сам отвечаешь за аптайм и бэкапы |

**Рекомендация для Hopify — Supabase:** готовая REST-схема уже в `src/lib/backend.ts`, а таблица `profiles` приватна через RLS (каждый пользователь видит только свою строку).

Быстрый старт:
1. Создай проект на supabase.com (Free).
2. SQL Editor → выполни `supabase/schema.sql`.
3. Project Settings → API: скопируй URL и anon key в `.env` (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`).
4. Пересобери приложение. В Настройках появится карточка «Облачные аккаунты» (email/пароль); локальный профиль синхронизируется одной кнопкой или автоматически при создании/смене. Если в панели Supabase включён Confirm email — сначала подтверди адрес по письму.

Донаты сейчас подтверждаются владельцем вручную (Профиль → Панель владельца). Когда подключишь вебхук Donatty на своём бэкенде, он просто вызывает ту же логику, что и кнопка «Подтвердить» (`resolveDonation` в `store.ts`).

## Структура

```
index.html  island.html         — главный экран + Dynamic Island
src/  (App, player/, components/, lib/)
src-tauri/                      — нативная сборка: окна, остров, трей
scripts/exe/server.ts           — сервер для костыльного Hopify.exe
scripts/make-single.mjs         — однофайловая сборка для .exe
scripts/build-exe.sh            — браузерный Hopify.exe (Bun)
scripts/build-desktop.sh        — десктопный Hopify.exe (zig + WebView2)
native/                         — C++ хост окна: main.cc, vendor/webview.h, WebView2 SDK headers
scripts/screenshot.mjs          — скриншоты выше
screenshots/                    — картинки из этого README
```

## Обновления и версии

С 1.1.0 релизы идут по бета-схеме: **Beta 1.x.x** (например, `1.1.0-beta`). Версия зашита в `src/lib/version.ts` (и продублирована в `package.json`).

Приложение каждые **20 секунд** опрашивает `update-server/latest.json` (raw-файл репозитория, URL можно переопределить `VITE_UPDATE_MANIFEST_URL`). Если в манифесте версия новее текущей — тост-уведомление, точка на вкладке «Обновления» и карточка обновления: версия, размер архивов и список изменений.

Как выпустить следующую версию:
1. Бампни `APP_VERSION` в `src/lib/version.ts` и `"version"` в `package.json`.
2. Пересобери оба exe (`scripts/build-desktop.sh`, `scripts/build-exe.sh`), обнови zip'ы в `releases/`.
3. Обнови `update-server/latest.json`: версию, `sizeDesktop`/`sizePortable` (размер zip в байтах), changelog и ссылки.
4. Закоммить и запушь, создай GitHub Release с тегом `v<версия>`.

## Проверка без .exe

```bash
npm run build   # tsc + vite → dist/
```
