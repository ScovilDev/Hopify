# Hopify 🎵

Настольный музыкальный плеер в стиле **Material 3 (Material You)** на **Tauri 2 + React + TypeScript**: интерфейс, очередь, история, умные рекомендации, аккаунты (Google / Яндекс / VK), теги и достижения, донаты через Donatty и нативный **Dynamic Island** поверх экрана.

Итоговая сборка для Windows — **`Hopify.exe`** (NSIS-установщик + MSI): `npm run tauri build` на Windows-машине (см. «Сборка .exe»).

![Иконка Hopify](public/icons/hopify.svg)

---

## Быстрый старт (dev)

```bash
npm install
cp .env.example .env     # необязательно: без ключей работает локальный демо-режим
npm run dev              # http://localhost:5173
```

Открой `/island.html` — это Dynamic Island как отдельная страница (в Tauri — прозрачное always-on-top окно).

## Сборка готового Hopify.exe (Windows)

Нужны: Node.js 20+, Rust (rustup, MSVC toolchain) — Tauri собирает `.exe` только на Windows.

```powershell
npm install
npm run tauri build
```

Результат в `src-tauri/target/release/bundle/`:
- `nsis/Hopify_1.0.0_x64-setup.exe` — установщик (иконка Hopify, ярлыки, деинсталлятор)
- `msi/Hopify_1.0.0_x64_en-US.msi`

Иконки (`.ico` мультиразмерный 16–256, `.png` 32/128/256/512, tray) уже сгенерированы в `src-tauri/icons/` и `public/icons/`. Перегенерация из `icons/icon-source.png`:

```bash
npm run icon   # scripts/make-icons.py (нужен Pillow)
```

## Что внутри

| Модуль | Файл | Что делает |
|---|---|---|
| Музыкальный API | `src/lib/musicApi.ts` | Клиент `zade-music-api-dun.vercel.app`: search / trending / browse / song / lyrics. Нормализация схемы, таймауты, **мок-fallback** (демо-треки SoundHelix) при недоступности API. В dev есть vite-proxy `/api-music`. |
| Аудиодвижок | `src/player/PlayerContext.tsx` | HTMLAudio: очередь, **история назад для Prev**, Repeat One, Shuffle, seek, громкость, автоподхват рекомендаций в конце очереди, Media Session (системные медиа-клавиши), горячие клавиши. |
| Рекомендации | `src/lib/recommendations.ts` | Профиль вкуса из истории: артисты ×, язык/регион, вайб-классификатор (lofi/ambient/acoustic/night/sad + кириллица → RU), длительность, дослушивание до конца. Скип в первые 15 сек **понижает вес**. Блок «Похожее на то, что ты слушаешь» + автоподбор после очереди. |
| Аккаунты | `src/lib/auth.ts`, `src/lib/store.ts` | Google / Яндекс / VK OAuth (desktop deep-link `hopify://auth`), **первый аккаунт = owner** с бейджем «Владелец». Без ключей — локальный профиль. |
| Бэкенд | `src/lib/backend.ts`, `store.ts` | Локально: localStorage (аккаунты, статистика, история, донаты). Готовая точка расширения под Supabase REST (`VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY`). |
| Теги | `src/lib/tags.ts` | Все теги со спецификации + tooltip у каждого. Автоподсчёт по счётчикам, ручная выдача владельцем. |
| Донаты | вкладка «Донат» | Ссылка `https://donatty.com/hopify`, форма проверки → заявка владельцу → автоначисление тегов по сумме. |
| Dynamic Island | `island.html`, `src/island.tsx`, `src/lib/islandBus.ts`, `src-tauri/src/main.rs` | Отдельное прозрачное окно: центрируется по **текущему монитору с учётом DPI**, компактное состояние (обложка+эквалайзер+название), по ховеру — артист, тайминг, seek, Prev/Play/Next/Repeat и возврат в Hopify. В вебе — оверлей в главном окне. |
| Трей | `src-tauri/src/main.rs` | Иконка в трее, меню «Показать Hopify / Dynamic Island / Выход», закрытие окна сворачивает в трей. |

### Темы Material 3
AMOLED (чёрный, по умолчанию) · Тёмная · Светлая · Динамическая (seed-цвета: зелёный Hopify, фиолет, синий, оранжевый, розовый) — Настройки → Тема.

### Теги Hopify
- **Владелец** — первый аккаунт системы.
- **Спасибо!** — донат 10+ ₽ (`Выдан за донат в размере 10+ рублей`)
- **Донатер** — донат 100+ ₽ (`Выдан за донат в размере 100+ рублей`)
- **Богатый** — вручную (`Лично от владельца: тигр лев, спасибо!`)
- **Пиво** — вручную владельцем; пасхалка: если в настройках разрешён детект War Thunder, Rust-команда `check_war_thunder` ищет процесс (`aces.exe`) и тег выдаётся сам.
- Авто: **Слушатель** 100+, **Зависимый** 500+, **Все нормально?** 5000+, **Русский** 50+ треков из РФ, **Вайб** 50+ атмосферных треков, **Ночной рейдер** (дослушать 00:00–05:59), **Марафонец** (50 подряд без early-скипов), **Археолог** (трек из истории 30+ дней назад), **Однолюб** (30+ повторов одного трека).

Прослушивание засчитывается от 30 секунд; дослушивание — от 85%.

---

## 🔑 Куда вписать ключи (без костылей)

Скопируй `.env.example` → `.env` и заполни:

| Переменная | Где брать |
|---|---|
| `VITE_GOOGLE_CLIENT_ID` | console.cloud.google.com → Credentials → OAuth client → **Desktop app** |
| `VITE_YANDEX_CLIENT_ID` | oauth.yandex.ru → создать приложение (доступ `login:email`, `login:info`) |
| `VITE_VK_CLIENT_ID` | dev.vk.com → создать приложение → VK ID |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | supabase.com → Project Settings → API (опционально, для облачной синхронизации) |
| `VITE_MUSIC_API_BASE` | базовый URL музыкального API (по умолчанию zade) |

Redirect URI у провайдеров: dev — `http://127.0.0.1:5173/auth/callback`, собранный `.exe` — `hopify://auth` (deep-link уже прописан в `tauri.conf.json` и регистрируется в Rust-коде).

⚠️ **`client_secret` никогда не кладётся в клиент.** Обмен `code → token → профиль пользователя` делается на бэкенде (Supabase Edge Function или свой REST): клиент приходит с `code`, бэкенд меняет его на токены, создаёт/находит аккаунт (первый → `role=owner`), возвращает сессию. Точки расширения: `src/lib/auth.ts` (URL провайдеров уже собраны), `src/lib/backend.ts`.

### Донаты и вебхук
Сейчас: пользователь жмёт «donatty.com/hopify», переводит, заполняет заявку во вкладке «Донат» → владелец подтверждает в Профиле → теги `Спасибо!` (10+ ₽) и `Донатер` (100+ ₽) начисляются автоматически, `Богатый` владелец выдаёт вручную.

С вебхуком Donatty: на бэкенде поднимается endpoint, который по событию оплаты находит аккаунт по нику/ID из комментария платежа и вызывает ту же логику (`resolveDonation` в `store.ts` / строка в таблице `donations`). Поле под URL вебхука — `VITE_DONATTY_URL` в `.env.example` (ссылка на страницу доната уже зашита в UI).

---

## Структура проекта

```
index.html  island.html         — два входа (главное окно + остров)
src/
  App.tsx                       — все экраны: Главная/Поиск/Очередь/Профиль/Донат/Настройки
  player/PlayerContext.tsx      — аудиодвижок
  components/                   — PlayerBar, IslandView, UI-атомы
  lib/                          — musicApi, recommendations, tags, store, auth, islandBus, backend
src-tauri/                      — Tauri: окна, Island-позиционирование, трей, check_war_thunder
public/icons/  src-tauri/icons/ — .ico/.png/.svg иконки
icons/icon-source.png           — исходник иконки (сгенерирована, H-волна в стиле M3)
```

## Проверка сборки без Tauri

```bash
npm run build   # tsc + vite → dist/ (index.html + island.html)
```
