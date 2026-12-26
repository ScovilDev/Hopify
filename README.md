# Hopify 🎵

Настольный музыкальный плеер в стиле **Material 3 (Material You)** на **Tauri 2 + Electron-костыле + React + TypeScript**: очередь, история, умные рекомендации, локальные профили, теги и достижения, донаты через Donatty и **Dynamic Island** поверх экрана.

Итоговая сборка для Windows — **`Hopify.exe`**. Есть две версии:

1. **Костыльная, одним файлом (уже собрана):** `dist-exe/Hopify.exe` (+ `Hopify-portable.zip`). Внутри — Bun-сервер, который раздаёт интерфейс и открывает браузер. Запустил — слушаешь. Не в git из-за размера (~175 МБ), пересобирается одной командой `bash scripts/build-exe.sh`.
2. **Настоящая десктопная (Tauri):** на Windows `npm install && npm run tauri build` → установщик NSIS/MSI с нативным окном, треем и always-on-top островом.

![Иконка Hopify](public/icons/hopify.svg)

## Скриншоты

| Главная | Профиль и теги |
|---|---|
| ![Главная](screenshots/01-home.png) | ![Профиль](screenshots/02-profile.png) |

| Поиск | Донат |
|---|---|
| ![Поиск](screenshots/03-search.png) | ![Донат](screenshots/04-donate.png) |

| Настройки | Играет трек + Dynamic Island |
|---|---|
| ![Настройки](screenshots/05-settings.png) | ![Island](screenshots/06-playing-island.png) |

Переснять: `npm run dev` + `node scripts/screenshot.mjs` (headless Chromium из npm-пакета `@sparticuz/chromium`).

## Быстрый старт (dev)

```bash
npm install
cp .env.example .env     # необязательно
npm run dev              # http://localhost:5173
```

Открой `/island.html` — это Dynamic Island как отдельная страница (в Tauri — прозрачное always-on-top окно).

## Тесты

```bash
npm test   # vitest, 20 тестов
```

- `tests/recommendations.test.ts` — классификаторы RU/вайб, профиль вкуса (дослушанный vs скипнутый), ранжирование похожего.
- `tests/tags.test.ts` — пороги автовыдачи тегов (100/500/5000, Русский, Вайб, Марафонец, Однолюб, донатерские 10/100 ₽).
- `tests/store.test.ts` — первый аккаунт = owner, учёт прослушиваний и скипов, «Археолог», подтверждение донатов, ручные теги.
- `tests/musicApi.test.ts` — парсинг реальной схемы Zade API (`duration "4:28"` → 268), мок-fallback.

## Что внутри

| Модуль | Файл | Что делает |
|---|---|---|
| Музыкальный API | `src/lib/musicApi.ts` | Клиент `zade-music-api-dun.vercel.app`: search / trending / browse / song / lyrics. Нормализация схемы, таймауты, **мок-fallback** при недоступности. |
| Аудиодвижок | `src/player/PlayerContext.tsx` | HTMLAudio: очередь, **история назад для Prev**, Repeat One, Shuffle, seek, громкость, автоподхват рекомендаций, Media Session (медиа-клавиши), горячие клавиши. |
| Рекомендации | `src/lib/recommendations.ts` | Профиль вкуса из истории: артисты, язык/регион, вайб (lofi/ambient/acoustic/night/sad + кириллица → RU), длительность, дослушивание. Скип в первые 15 сек **понижает вес**. |
| Профили | `src/lib/store.ts` | Локальные профили на устройстве (без OAuth — так проще и приватнее): создал профиль — он твой. **Первый профиль = владелец** с бейджем «Владелец». Переключение между профилями — в модалке профиля. |
| Бэкенд | `src/lib/backend.ts` | Опциональная синхронизация между устройствами через Supabase REST (`VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY`). Без ключей всё локально. |
| Теги | `src/lib/tags.ts` | Все теги со спецификации + tooltip у каждого. Автоподсчёт по счётчикам, ручная выдача владельцем. |
| Донаты | вкладка «Донат» | Ссылка `https://donatty.com/hopify`, форма проверки → заявка владельцу → автоначисление тегов по сумме. |
| Dynamic Island | `island.html`, `src/island.tsx`, `src/lib/islandBus.ts`, `src-tauri/src/main.rs` | Прозрачное окно по центру верхнего края монитора (с учётом DPI): компактное состояние → по ховеру артист, тайминг, seek, Prev/Play/Next/Repeat и возврат в Hopify. |
| Трей | `src-tauri/src/main.rs` | Иконка в трее, меню, закрытие окна сворачивает в трей. |
| Костыльный .exe | `scripts/exe/server.ts`, `scripts/make-single.mjs`, `scripts/build-exe.sh` | Однофайловая сборка интерфейса (JS/CSS/шрифт инлайн) + Bun compile в Windows PE. |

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

Донаты сейчас подтверждаются владельцем вручную (Профиль → Панель владельца). Когда подключишь вебхук Donatty на своём бэкенде, он просто вызывает ту же логику, что и кнопка «Подтвердить» (`resolveDonation` в `store.ts`).

## Структура

```
index.html  island.html         — главный экран + Dynamic Island
src/  (App, player/, components/, lib/)
src-tauri/                      — нативная сборка: окна, остров, трей
scripts/exe/server.ts           — сервер для костыльного Hopify.exe
scripts/make-single.mjs         — однофайловая сборка для .exe
scripts/build-exe.sh            — пересборка Hopify.exe одной командой
scripts/screenshot.mjs          — скриншоты выше
tests/                          — vitest
screenshots/                    — картинки из этого README
```

## Проверка без .exe

```bash
npm run build   # tsc + vite → dist/
npm test        # тесты
```
