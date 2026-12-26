/**
 * Авторизация Hopify: Google / Яндекс / VK (OAuth для desktop).
 *
 * ════════════════════════════════════════════════════════════════════
 *  ЧТО НУЖНО ПОДКЛЮЧИТЬ (см. .env.example):
 *  1) Google:  console.cloud.google.com → OAuth client "Desktop app"
 *     → VITE_GOOGLE_CLIENT_ID
 *  2) Яндекс:  oauth.yandex.ru → приложение, доступ login:email, login:info
 *     → VITE_YANDEX_CLIENT_ID
 *  3) VK:      dev.vk.com → приложение, VK ID → VITE_VK_CLIENT_ID
 *  Redirect URI везде:  http://127.0.0.1:5173/auth/callback   (dev)
 *                       hopify://auth                          (Tauri, deep-link)
 *  Ответ должен приходить на этот URI; client_secret хранится ТОЛЬКО
 *  на бэкенде (Supabase Edge Function / свой REST) — не в клиенте!
 * ════════════════════════════════════════════════════════════════════
 */
import type { Account } from './types';

export type Provider = Extract<Account['provider'], 'google' | 'yandex' | 'vk'>;

export const OAUTH_CONFIG: Record<Provider, { clientId?: string; name: string; color: string; buildUrl: (redirect: string) => string }> = {
  google: {
    name: 'Google', color: '#fff',
    clientId: import.meta.env.VITE_GOOGLE_CLIENT_ID,
    buildUrl: (redirect) =>
      `https://accounts.google.com/o/oauth2/v2/auth?client_id=${import.meta.env.VITE_GOOGLE_CLIENT_ID}` +
      `&redirect_uri=${encodeURIComponent(redirect)}&response_type=code&scope=${encodeURIComponent('openid email profile')}&access_type=offline&prompt=consent`,
  },
  yandex: {
    name: 'Яндекс', color: '#fc0',
    clientId: import.meta.env.VITE_YANDEX_CLIENT_ID,
    buildUrl: (redirect) =>
      `https://oauth.yandex.ru/authorize?response_type=code&client_id=${import.meta.env.VITE_YANDEX_CLIENT_ID}&redirect_uri=${encodeURIComponent(redirect)}`,
  },
  vk: {
    name: 'VK', color: '#0077ff',
    clientId: import.meta.env.VITE_VK_CLIENT_ID,
    buildUrl: (redirect) =>
      `https://id.vk.com/oauth2/auth?response_type=code&client_id=${import.meta.env.VITE_VK_CLIENT_ID}` +
      `&redirect_uri=${encodeURIComponent(redirect)}&scope=email&state=hopify`,
  },
};

export const isOAuthConfigured = (p: Provider) => Boolean(OAUTH_CONFIG[p].clientId);

/** Desktop redirect: в Tauri — deep link hopify://auth, в вебе — localhost callback. */
export function redirectUri(): string {
  const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
  return isTauri ? 'hopify://auth' : `${window.location.origin}/auth/callback`;
}

/** Открыть OAuth-флоу провайдера в системном браузере (для Tauri — shell.open). */
export function startOAuth(provider: Provider) {
  const url = OAUTH_CONFIG[provider].buildUrl(redirectUri());
  window.location.href = url; // в обычном браузере; Tauri-обёртка перехватывает через opener
}
