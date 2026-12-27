# Hopify Sync — свой сервер синхронизации

Крошечный личный сервер для профилей Hopify: один файл `server.ts`, ноль зависимостей (Bun).
Данные — JSON-файлы в `./data/` рядом с сервером. Никаких аккаунтов Supabase и их 7-дневного сна — сервер твой.

## Запуск

Локально (нужен [Bun](https://bun.sh)):

```bash
bun run server.ts            # порт 8787 (SYNC_PORT — другой)
```

Собрать как exe для Windows:

```bash
bun build --compile --target=bun-windows-x64 server.ts --outfile hopify-sync.exe
hopify-sync.exe
```

Docker:

```bash
docker build -t hopify-sync .
docker run -p 8787:8787 -v hopify-data:/app/data hopify-sync
```

## Деплой на бесплатный хост

- **Render / Railway / Fly.io / любой VPS** — деплой из этого каталога (Dockerfile уже есть).
- ⚠️ На бесплатных тарифах диск часто эфемерный: при редеплое данные в `./data` могут сброситься, если не подключить постоянный volume. Для профилей это не критично (локальные копии в приложении остаются главными), но учти.
- Также бесплатные хостинги **засыпают после ~7 дней без обращений** — от этого есть будильник ниже.

## Подключение к Hopify

В `.env` при сборке приложения:

```
VITE_SYNC_URL=https://твой-сервер:8787
```

Профиль заливается на сервер при создании/смене локального профиля и по кнопке в Настройки → Облачные аккаунты.

## Будильник от 7-дневного сна

Файл `.github/workflows/keepalive.yml` каждые 3 дня пингует `SYNC_URL` — сервер не успевает заснуть.

1. Репозиторий → **Settings → Secrets and variables → Actions → Variables → New variable**
2. Имя: `SYNC_URL`, значение: `https://твой-сервер:8787/health`
3. Расписание GitHub запускает **только с default-ветки (`main`)** — после мержа PR будильник заработает сам. До этого можно дёргать вручную: вкладка **Actions → Hopify keep-alive alarm → Run workflow**.

## API

| Метод | Путь | Что делает |
|---|---|---|
| GET | `/health` | `{ok:true,...}` — живость сервера |
| GET | `/kv/:key` | прочитать значение ключа (JSON) |
| PUT | `/kv/:key` | записать значение (тело — JSON, до 2 МБ) |
| DELETE | `/kv/:key` | удалить ключ |
