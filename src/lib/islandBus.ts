import type { Track } from './types';

/**
 * Шина Dynamic Island ↔ главный плеер.
 * Работает в трёх окружениях:
 *  1) Tauri: отдельный прозрачный always-on-top webview island.html
 *  2) Браузер: тот же island.html в отдельной вкладке / оверлей в главном окне
 *  3) BroadcastChannel + localStorage fallback (storage-события)
 */
export interface IslandState {
  track: Track | null;
  playing: boolean;
  position: number;
  duration: number;
  repeatOne: boolean;
  shuffle: boolean;
  volume: number;
}

export type IslandCommand =
  | { type: 'toggle' } | { type: 'next' } | { type: 'prev' }
  | { type: 'repeat' } | { type: 'shuffle' } | { type: 'seek'; value: number } | { type: 'open-main' };

const STATE_KEY = 'hopify:island-state';
const CMD_KEY = 'hopify:island-command';

let channel: BroadcastChannel | null = null;
try { channel = 'BroadcastChannel' in window ? new BroadcastChannel('hopify-island') : null; } catch { channel = null; }

export function broadcastState(state: IslandState) {
  try { localStorage.setItem(STATE_KEY, JSON.stringify(state)); } catch { /* noop */ }
  channel?.postMessage({ kind: 'state', state });
}

export function readIslandState(): IslandState | null {
  try {
    const raw = localStorage.getItem(STATE_KEY);
    return raw ? (JSON.parse(raw) as IslandState) : null;
  } catch { return null; }
}

export function sendCommand(cmd: IslandCommand) {
  const stamped = { ...cmd, _t: Date.now() };
  try { localStorage.setItem(CMD_KEY, JSON.stringify(stamped)); } catch { /* noop */ }
  channel?.postMessage({ kind: 'command', cmd: stamped });
}

/** Подписка на состояние (Island) и команды (Main). Возвращает отписку. */
export function onIslandState(cb: (s: IslandState) => void): () => void {
  const onChannel = (e: MessageEvent) => { if (e.data?.kind === 'state') cb(e.data.state); };
  const onStorage = (e: StorageEvent) => {
    if (e.key === STATE_KEY && e.newValue) { try { cb(JSON.parse(e.newValue)); } catch { /* noop */ } }
  };
  channel?.addEventListener('message', onChannel);
  window.addEventListener('storage', onStorage);
  return () => { channel?.removeEventListener('message', onChannel); window.removeEventListener('storage', onStorage); };
}

export function onIslandCommand(cb: (c: IslandCommand) => void): () => void {
  const seen = new Set<number>();
  const handle = (cmd: any) => {
    if (!cmd?._t || seen.has(cmd._t)) return;
    seen.add(cmd._t);
    const { _t, ...rest } = cmd;
    cb(rest as IslandCommand);
  };
  const onChannel = (e: MessageEvent) => { if (e.data?.kind === 'command') handle(e.data.cmd); };
  const onStorage = (e: StorageEvent) => {
    if (e.key === CMD_KEY && e.newValue) { try { handle(JSON.parse(e.newValue)); } catch { /* noop */ } }
  };
  channel?.addEventListener('message', onChannel);
  window.addEventListener('storage', onStorage);
  return () => { channel?.removeEventListener('message', onChannel); window.removeEventListener('storage', onStorage); };
}
