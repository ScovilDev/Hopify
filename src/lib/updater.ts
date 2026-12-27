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

export const MANIFEST_URL =
  (import.meta.env.VITE_UPDATE_MANIFEST_URL as string | undefined)?.replace(/\/$/, '') ||
  'https://raw.githubusercontent.com/ScovilDev/Hopify/arena/2944875f-hopify/update-server/latest.json';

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

export async function checkForUpdates(manual = false): Promise<UpdateState> {
  if (state.status === 'checking') return state;
  setState({ status: 'checking', error: null });
  try {
    const url = `${MANIFEST_URL}?t=${Date.now()}`;
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const manifest = (await res.json()) as UpdateManifest;
    if (!manifest || typeof manifest.version !== 'string' || !manifest.downloads) {
      throw new Error('битый манифест обновлений');
    }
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
