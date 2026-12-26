/**
 * Бэкенд-адаптер Hopify (Supabase REST, опционально).
 *
 * Пока ключи не заданы (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY) приложение
 * работает полностью локально (localStorage, см. store.ts) — аккаунты,
 * статистика, история и донаты не теряются на этой машине.
 *
 * Когда подключишь Supabase (проект → Settings → API → url + anon key),
 * этот модуль начнёт синхронизацию профиля и счётчиков в таблицы:
 *   profiles(id, nick, provider, role, donor_total, created_at)
 *   play_history(account_id, track_id, title, artist, counted, started_at)
 *   donations(id, account_id, amount, status)
 * Роль owner выдаётся БД-триггером первому профилю (id = min(created_at))
 * или в Edge Function при регистрации — клиент в этом не участвует.
 */
export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
export const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
export const backendEnabled = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

export async function supabaseRest<T>(path: string, init?: RequestInit): Promise<T | null> {
  if (!backendEnabled) return null;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: SUPABASE_ANON_KEY!,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) throw new Error(`Supabase ${res.status}: ${await res.text()}`);
  return res.json() as Promise<T>;
}
