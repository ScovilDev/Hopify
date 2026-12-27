/**
 * Бэкенд-адаптер Hopify (Supabase REST, опционально).
 *
 * Пока ключи не заданы (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY) приложение
 * работает полностью локально (localStorage, см. store.ts) — аккаунты,
 * статистика, история и донаты не теряются на этой машине.
 *
 * Когда подключишь Supabase (бесплатный проект на supabase.com → Settings → API →
 * url + anon key, затем выполни SQL из supabase/schema.sql в SQL Editor),
 * этот модуль включает:
 *   - облачные аккаунты по email/паролю (Supabase Auth, REST без SDK);
 *   - синхронизацию текущего локального профиля в таблицу profiles
 *     (RLS: каждый видит и меняет только свою строку — облако приватное).
 *
 * Бесплатный тариф Supabase (2026): 2 проекта, 500 МБ БД, 50 000 MAU, 1 ГБ файлов,
 * 5 ГБ egress. Нюанс: проект засыпает после недели без активности (будится одним
 * кликом в панели, данные не теряются) и нет автоматических бэкапов.
 *
 * Альтернатива без Supabase: собственный Hopify Sync (server/sync, VITE_SYNC_URL) —
 * профиль пишется в KV-сервер, а будильник .github/workflows/keepalive.yml каждые
 * 3 дня пингует /health, чтобы бесплатный хостинг не заснул раньше таймера.
 */
import { loadDB } from './store';

export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
export const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
export const backendEnabled = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

export const SYNC_URL = (import.meta.env.VITE_SYNC_URL as string | undefined)?.replace(/\/$/, '');
/** Собственный sync-сервер Hopify (server/sync): профиль пишется туда без Supabase. */
export const syncServerEnabled = Boolean(SYNC_URL);

export async function supabaseRest<T>(path: string, init?: RequestInit, token?: string): Promise<T | null> {
  if (!backendEnabled) return null;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: SUPABASE_ANON_KEY!,
      Authorization: `Bearer ${token || SUPABASE_ANON_KEY}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) throw new Error(`Supabase ${res.status}: ${await res.text()}`);
  return res.json() as Promise<T>;
}

/* ───────────────── Облачный аккаунт (email + пароль) ───────────────── */

export interface CloudSession {
  access_token: string;
  refresh_token?: string;
  user_id: string;
  email: string;
}

const SESSION_KEY = 'hopify:cloud-session';

export function cloudSession(): CloudSession | null {
  if (!backendEnabled) return null;
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as CloudSession) : null;
  } catch { return null; }
}

function saveSession(s: CloudSession | null) {
  if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
  else localStorage.removeItem(SESSION_KEY);
}

async function authRequest(path: string, body: Record<string, unknown>): Promise<CloudSession> {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/${path}`, {
    method: 'POST',
    headers: { apikey: SUPABASE_ANON_KEY!, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(j?.msg || j?.message || j?.error_description || `Ошибка входа (${res.status})`);
  }
  if (!j.access_token) {
    // Регистрация прошла, но подтверждения email ещё нет (Confirm email включён в панели Supabase)
    throw new Error('Подтверди email по ссылке из письма и войди снова.');
  }
  const session: CloudSession = {
    access_token: j.access_token,
    refresh_token: j.refresh_token,
    user_id: j.user?.id || j.user_id,
    email: j.user?.email || (body.email as string),
  };
  saveSession(session);
  return session;
}

export const cloudSignUp = (email: string, password: string) =>
  authRequest('signup', { email, password });

export const cloudSignIn = (email: string, password: string) =>
  authRequest('token?grant_type=password', { email, password });

export function cloudSignOut() { saveSession(null); }

/* ───────────────── Синхронизация профиля ───────────────── */

export interface CloudProfileRow {
  id: string;
  nick: string;
  role: string;
  donor_total: number;
  plays: number;
  avatar_seed: string;
  updated_at: string;
}

/** Заливка профиля в облако (upsert по id облачного пользователя; RLS пускает только свою строку). */
export async function cloudSyncProfile(p: Omit<CloudProfileRow, 'updated_at'>): Promise<void> {
  const s = cloudSession();
  if (!s) throw new Error('Сначала войди в облачный аккаунт (Настройки → Облако).');
  await supabaseRest('profiles', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates' },
    body: JSON.stringify([{ ...p, updated_at: new Date().toISOString() }]),
  }, s.access_token);
}

/** Синхронизировать текущий локальный профиль (сессионный, иначе первый). Ошибки наружу не бросает. */
export async function syncCurrentLocalProfile(): Promise<boolean> {
  try {
    const db = loadDB();
    const acc = db.accounts.find(a => a.id === db.sessionId) || db.accounts[0];
    if (!acc) return false;
    const plays = (db.historyByAccount[acc.id] || []).filter(h => h.counted || h.completed).length;
    if (syncServerEnabled) {
      const res = await fetch(`${SYNC_URL}/kv/profile:${encodeURIComponent(acc.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: acc.id, nick: acc.nick, role: acc.role, donor_total: acc.donorTotal,
          plays, avatar_seed: String(acc.avatarSeed), updated_at: new Date().toISOString(),
        }),
      });
      return res.ok;
    }
    if (!backendEnabled || !cloudSession()) return false;
    const s = cloudSession()!;
    await cloudSyncProfile({
      id: s.user_id,
      nick: acc.nick,
      role: acc.role,
      donor_total: acc.donorTotal,
      plays,
      avatar_seed: String(acc.avatarSeed),
    });
    return true;
  } catch (e) {
    console.warn('[Hopify] cloud sync failed:', e);
    return false;
  }
}

/** Прочитать свою облачную строку профиля (если таблица создана по supabase/schema.sql). */
export async function cloudFetchProfile(): Promise<CloudProfileRow | null> {
  if (syncServerEnabled) {
    try {
      const db = loadDB();
      const acc = db.accounts.find(a => a.id === db.sessionId) || db.accounts[0];
      if (!acc) return null;
      const res = await fetch(`${SYNC_URL}/kv/profile:${encodeURIComponent(acc.id)}`);
      if (!res.ok) return null;
      return (await res.json()) as CloudProfileRow;
    } catch { return null; }
  }
  const s = cloudSession();
  if (!s) return null;
  const rows = await supabaseRest<CloudProfileRow[]>(`profiles?id=eq.${s.user_id}&select=*`, undefined, s.access_token);
  return rows?.[0] || null;
}
