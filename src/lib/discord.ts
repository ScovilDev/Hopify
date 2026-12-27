/**
 * Discord Rich Presence (статус «слушает Hopify» с прогрессом трека).
 *
 * Работает только в десктопной сборке: нативный хост (native/main.cc) держит
 * Discord IPC-пайп и ставит активность по команде window.discord_presence(...).
 * Нужен Client ID своего Discord-приложения (discord.com/developers →
 * New Application «Hopify» → Application ID) — кладётся в Настройках.
 * Без Client ID или вне десктопа presence просто не отправляется.
 */
import type { Track } from './types';

const CLIENT_ID_KEY = 'hopify:discord-client-id';
const ENABLED_KEY = 'hopify:discord-on';

export function discordClientId(): string {
  try { return (localStorage.getItem(CLIENT_ID_KEY) || '').trim(); } catch { return ''; }
}
export function setDiscordClientId(v: string) {
  try { localStorage.setItem(CLIENT_ID_KEY, v.trim()); } catch { /* noop */ }
}
export function discordEnabledPref(): boolean {
  try { return localStorage.getItem(ENABLED_KEY) !== '0'; } catch { return true; }
}
export function setDiscordEnabledPref(on: boolean) {
  try { localStorage.setItem(ENABLED_KEY, on ? '1' : '0'); } catch { /* noop */ }
}

export interface PresenceState {
  track: Track | null;
  playing: boolean;
  position: number; // сек
  duration: number; // сек
}

let lastSent = { trackId: '', playing: false, position: -1, at: 0 };

/**
 * Отправить presence, только если что-то значимо изменилось:
 * сменился трек / play-pause / перемотка (>2.5с) / прошло 15с с прошлой отправки.
 * Временные метки абсолютные — Discord сам рисует прогресс, лаймстемпы не плывут.
 */
export function maybeSendPresence(s: PresenceState) {
  const fn = (window as any).discord_presence;
  if (typeof fn !== 'function') return; // не десктопная сборка
  const clientId = discordClientId();
  if (!discordEnabledPref() || !clientId) return;

  const trackId = s.track?.id || '';
  const now = Date.now();
  const changed =
    lastSent.trackId !== trackId ||
    lastSent.playing !== s.playing ||
    Math.abs(s.position - lastSent.position) > 2.5 ||
    now - lastSent.at > 15_000;
  if (!changed) return;
  lastSent = { trackId, playing: s.playing, position: s.position, at: now };

  if (!s.track) {
    fn(['presence', clientId, '', '', '', '0', '0', '0', ''].map(encodeURIComponent).join('|'));
    return;
  }
  const start = Math.floor(now / 1000 - s.position);
  const end = s.duration > 0 ? start + Math.floor(s.duration) : 0;
  const fields = [
    'presence',
    clientId,
    s.track.title,
    s.track.artist,
    s.track.album || '',
    String(start),
    String(end),
    s.playing ? '1' : '0',
    s.track.image || '',
  ];
  fn(fields.map(f => encodeURIComponent(f)).join('|'));
}
