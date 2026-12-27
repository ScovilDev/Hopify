/**
 * Система обновлений Hopify.
 *
 * Приложение каждые 20 секунд опрашивает update-server/latest.json
 * (raw-файл в репозитории; URL можно переопределить VITE_UPDATE_MANIFEST_URL).
 * Если версия в манифесте новее APP_VERSION — статус 'available': Shell показывает
 * тост и точку на вкладке «Обновления», а сама вкладка показывает версию, размер
 * и список изменений из манифеста.
 */
import { APP_VERSION, compareVersions } from './version';

export interface UpdateManifest {
  version: string;
  channel?: string;
  publishedAt?: string;
  sizeDesktop?: number;
  sizePortable?: number;
  changelog: string[];
  downloads: { desktop: string; portable: string };
}

export type UpdateStatus = 'idle' | 'checking' | 'available' | 'latest' | 'error';

export interface UpdateState {
  status: UpdateStatus;
  manifest: UpdateManifest | null;
  lastChecked: number | null;
  error: string | null;
}

const CUSTOM_MANIFEST_URL = (import.meta.env.VITE_UPDATE_MANIFEST_URL as string | undefined)?.replace(/\/$/, '');

/**
 * Адреса манифеста по приоритету. Pages — на вырост (если включён в репозитории,
 * он подхватится сам), raw-ветка — текущий рабочий, GitHub API с Accept: raw — запасной.
 */
export const MANIFEST_URLS: string[] = [
  ...(CUSTOM_MANIFEST_URL ? [CUSTOM_MANIFEST_URL] : []),
  'https://scovildev.github.io/Hopify/update-server/latest.json',
  'https://raw.githubusercontent.com/ScovilDev/Hopify/arena/2944875f-hopify/update-server/latest.json',
  'https://api.github.com/repos/ScovilDev/Hopify/contents/update-server/latest.json?ref=arena/2944875f-hopify',
];

export const MANIFEST_URL = MANIFEST_URLS[0];

export const CHECK_INTERVAL_MS = 20_000;

let state: UpdateState = { status: 'idle', manifest: null, lastChecked: null, error: null };
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;

function setState(patch: Partial<UpdateState>) {
  state = { ...state, ...patch };
  listeners.forEach(l => l());
}

export function getUpdateState(): UpdateState { return state; }

export function subscribeUpdates(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

let checkingSince = 0;

async function fetchManifest(): Promise<UpdateManifest> {
  let lastErr: unknown;
  for (const base of MANIFEST_URLS) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 8000); // таймаут: проверка не может висеть вечно
      const sep = base.includes('?') ? '&' : '?';
      const res = await fetch(`${base}${sep}t=${Date.now()}`, {
        cache: 'no-store',
        signal: ctrl.signal,
        headers: base.includes('api.github.com') ? { Accept: 'application/vnd.github.raw+json' } : undefined,
      });
      clearTimeout(t);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const manifest = (await res.json()) as UpdateManifest;
      if (!manifest || typeof manifest.version !== 'string' || !manifest.downloads) {
        throw new Error('битый манифест обновлений');
      }
      return manifest;
    } catch (e) { lastErr = e; /* пробуем следующий адрес */ }
  }
  throw lastErr instanceof Error ? lastErr : new Error('все адреса сервера обновлений недоступны');
}

export async function checkForUpdates(manual = false): Promise<UpdateState> {
  // Не даём проверке зависнуть навсегда: если 'checking' висит >15с — начинаем заново.
  if (state.status === 'checking' && Date.now() - checkingSince < 15_000) return state;
  checkingSince = Date.now();
  setState({ status: 'checking', error: null });
  try {
    const manifest = await fetchManifest();
    const available = compareVersions(manifest.version, APP_VERSION) > 0;
    setState({
      status: available ? 'available' : 'latest',
      manifest,
      lastChecked: Date.now(),
      error: null,
    });
  } catch (e: any) {
    setState({
      status: 'error',
      lastChecked: Date.now(),
      error: e?.message || String(e),
    });
    if (manual) console.warn('[Hopify] update check failed:', e);
  }
  return state;
}

/** Запуск цикла: первая проверка сразу, дальше каждые 20 секунд. */
export function startUpdater() {
  if (timer) return;
  void checkForUpdates();
  timer = setInterval(() => { void checkForUpdates(); }, CHECK_INTERVAL_MS);
}

export function stopUpdater() {
  if (timer) { clearInterval(timer); timer = null; }
}

/** Сокрытая пользователем версия (не беспокоить тостом/точкой про неё снова). */
export const DISMISSED_KEY = 'hopify:update-dismissed';
export function dismissedVersion(): string | null {
  try { return localStorage.getItem(DISMISSED_KEY); } catch { return null; }
}
export function dismissVersion(v: string) {
  try { localStorage.setItem(DISMISSED_KEY, v); } catch { /* noop */ }
}

export function fmtBytes(n?: number): string {
  if (!n || n <= 0) return '—';
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} КБ`;
  return `${(n / (1024 * 1024)).toFixed(1).replace(/\.0$/, '')} МБ`;
}
