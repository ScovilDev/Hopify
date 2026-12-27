/**
 * Discord Rich Presence (статус «слушает Hopify» с прогрессом трека).
 *
 * Работает только в десктопной сборке: нативный хост (native/main.cc) держит
 * Discord IPC-пайп и ставит активность по команде window.discord_presence(...).
 * ID приложения Hopify уже вшит в программу — но хранится только в
 * зашифрованном виде (XOR + base64): открытым текстом он не лежит ни в
 * localStorage, ни в исходниках. В Настройках можно подставить свой ID.
 */
import type { Track } from './types';

const CLIENT_ID_KEY = 'hopify:discord-client-id';
const ENABLED_KEY = 'hopify:discord-on';

/**
 * Application ID хранится ИСКЛЮЧИТЕЛЬНО в зашифрованном виде (XOR + base64,
 * префикс enc1:). Встроенный ID Hopify ниже — тоже лишь зашифрованная строка:
 * открытого номера нет ни в коде, ни в хранилище.
 */
const ENC_PREFIX = 'enc1:';
const ENC_KEY = 'hopify::discord::enc::v1';
const BUILTIN_CLIENT_ID_ENC = 'enc1:WVpIX1NMDwNXXUFWW0FUCwhVWA==';

function xorCrypt(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i++) {
    out += String.fromCharCode(input.charCodeAt(i) ^ ENC_KEY.charCodeAt(i % ENC_KEY.length));
  }
  return out;
}

export function encodeDiscordId(id: string): string {
  try { return ENC_PREFIX + btoa(xorCrypt(id)); } catch { return id; }
}

export function decodeDiscordId(stored: string): string {
  const v = (stored || '').trim();
  if (!v) return '';
  if (!v.startsWith(ENC_PREFIX)) return v; // легаси: ранее введённый открытым текстом
  try { return xorCrypt(atob(v.slice(ENC_PREFIX.length))); } catch { return ''; }
}

export function discordClientId(): string {
  try {
    const stored = localStorage.getItem(CLIENT_ID_KEY) || '';
    return decodeDiscordId(stored) || decodeDiscordId(BUILTIN_CLIENT_ID_ENC);
  } catch { return decodeDiscordId(BUILTIN_CLIENT_ID_ENC); }
}

export function setDiscordClientId(v: string) {
  try {
    const clean = v.trim();
    if (!clean) localStorage.removeItem(CLIENT_ID_KEY); // пустое поле → встроенный ID
    else localStorage.setItem(CLIENT_ID_KEY, encodeDiscordId(clean)); // только зашифрованный
  } catch { /* noop */ }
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
