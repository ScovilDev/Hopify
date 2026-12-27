/**
 * Фоновая музыка: тихий луп под интерфейс с плавными fade-in / fade-out.
 * По умолчанию играет Passion Pit «Sleepyhead», запасной пресет — Dxnkwer «CUTE»
 * (оба ищутся через музыкальное API в момент старта, резолвится свежий stream_url).
 * Когда включается основной трек, фон по настройке пригибается (duck: −85% громкости),
 * ставится на паузу или не трогается.
 */
import { resolveStream, searchTracks } from './musicApi';
import type { Track } from './types';

export type BgTrackId = 'sleepyhead' | 'cute';
export type BgDuckMode = 'duck' | 'pause' | 'off';

export const BG_TRACKS: { id: BgTrackId; label: string; artist: string }[] = [
  { id: 'sleepyhead', label: 'Sleepyhead', artist: 'Passion Pit' },
  { id: 'cute', label: 'CUTE', artist: 'Dxnkwer' },
];

const K_ON = 'hopify:bgm-on';
const K_TRACK = 'hopify:bgm-track';
const K_VOL = 'hopify:bgm-vol';
const K_DUCK = 'hopify:bgm-duck';

export function bgEnabledPref(): boolean {
  try { return localStorage.getItem(K_ON) !== '0'; } catch { return true; }
}
export function bgTrackPref(): BgTrackId {
  try { return localStorage.getItem(K_TRACK) === 'cute' ? 'cute' : 'sleepyhead'; } catch { return 'sleepyhead'; }
}
export function bgVolumePref(): number {
  try {
    const v = parseFloat(localStorage.getItem(K_VOL) || '');
    return isNaN(v) ? 0.18 : Math.min(1, Math.max(0, v));
  } catch { return 0.18; }
}
export function bgDuckPref(): BgDuckMode {
  try {
    const v = localStorage.getItem(K_DUCK);
    return v === 'pause' || v === 'off' ? v : 'duck';
  } catch { return 'duck'; }
}

let audio: HTMLAudioElement | null = null;
let loadedFor: BgTrackId | null = null;
let rampTimer: number | null = null;
let suspendedByMain = false;
let ducked = false;
let mainPlaying = false;
let gestureArmed = false;

function el(): HTMLAudioElement {
  if (!audio) {
    audio = new Audio();
    audio.loop = true;
    audio.preload = 'auto';
    audio.volume = 0;
  }
  return audio;
}

function effectiveVol(): number {
  const v = bgVolumePref();
  return ducked && bgDuckPref() === 'duck' ? v * 0.15 : v;
}

/** Плавный линейный пандус громкости; при thenPause в конце ставит на паузу. */
function rampTo(target: number, ms: number, thenPause = false) {
  const a = el();
  const from = a.volume;
  const t0 = performance.now();
  if (rampTimer) clearInterval(rampTimer);
  rampTimer = window.setInterval(() => {
    const p = Math.min(1, (performance.now() - t0) / ms);
    a.volume = Math.max(0, Math.min(1, from + (target - from) * p));
    if (p >= 1) {
      if (rampTimer) clearInterval(rampTimer);
      rampTimer = null;
      if (thenPause) a.pause();
    }
  }, 40);
}

function pickTrack(list: Track[], id: BgTrackId): Track | null {
  if (!list.length) return null;
  const title = (t: Track) => t.title.trim().toLowerCase();
  const artist = (t: Track) => t.artist.toLowerCase();
  if (id === 'sleepyhead') {
    return list.find(t => title(t) === 'sleepyhead' && artist(t).includes('passion pit'))
      || list.find(t => title(t).includes('sleepyhead') && !title(t).includes('2025') && !title(t).includes('stripped'))
      || list.find(t => title(t).includes('sleepyhead'))
      || list[0];
  }
  return list.find(t => title(t) === 'cute' && artist(t).includes('dxnkwer'))
    || list.find(t => title(t) === 'cute')
    || list[0];
}

async function ensureSrc(): Promise<boolean> {
  const id = bgTrackPref();
  if (loadedFor === id && el().src) return true;
  const query = id === 'sleepyhead' ? 'Passion Pit Sleepyhead' : 'Dxnkwer CUTE';
  const list = await searchTracks(query, 10).catch(() => [] as Track[]);
  const found = pickTrack(list, id);
  if (!found) return false;
  const resolved = await resolveStream(found).catch(() => found);
  const url = resolved.streamUrl || found.streamUrl;
  if (!url) return false;
  el().src = url;
  loadedFor = id;
  return true;
}

/** Автоплей без жеста может отклонить play() — тогда стартуем по первому клику/клавише. */
function armGesture() {
  if (gestureArmed) return;
  gestureArmed = true;
  const go = () => {
    window.removeEventListener('pointerdown', go);
    window.removeEventListener('keydown', go);
    gestureArmed = false;
    void playWithFade();
  };
  window.addEventListener('pointerdown', go);
  window.addEventListener('keydown', go);
}

async function playWithFade() {
  if (!bgEnabledPref()) return;
  if (!(await ensureSrc())) return;
  const a = el();
  try {
    await a.play();
    rampTo(effectiveVol(), 2400); // fade-in от нуля
  } catch {
    armGesture();
  }
}

export async function setBgEnabled(on: boolean) {
  try { localStorage.setItem(K_ON, on ? '1' : '0'); } catch { /* noop */ }
  if (on) void playWithFade();
  else rampTo(0, 1200, true); // fade-out + пауза
}

export function setBgTrack(id: BgTrackId) {
  try { localStorage.setItem(K_TRACK, id); } catch { /* noop */ }
  if (!bgEnabledPref()) return;
  rampTo(0, 700);
  window.setTimeout(() => {
    if (!bgEnabledPref()) return;
    void (async () => {
      if (!(await ensureSrc())) return;
      try {
        await el().play();
        rampTo(effectiveVol(), 1600);
      } catch { armGesture(); }
    })();
  }, 750);
}

export function setBgVolume(v: number) {
  try { localStorage.setItem(K_VOL, String(v)); } catch { /* noop */ }
  if (bgEnabledPref() && !el().paused) rampTo(effectiveVol(), 350);
}

export function setBgDuckMode(m: BgDuckMode) {
  try { localStorage.setItem(K_DUCK, m); } catch { /* noop */ }
  onMainPlayingChange(mainPlaying);
}

/** Вызывается при каждом изменении состояния основного плеера. */
export function onMainPlayingChange(playing: boolean) {
  mainPlaying = playing;
  if (!bgEnabledPref()) return;
  const mode = bgDuckPref();
  const a = el();
  if (playing) {
    ducked = true;
    if (mode === 'pause') {
      if (!a.paused) { suspendedByMain = true; rampTo(0, 500, true); }
    } else if (mode === 'duck') {
      if (!a.paused) rampTo(effectiveVol(), 700);
    }
    return;
  }
  ducked = false;
  if (mode === 'pause') {
    if (suspendedByMain || a.paused) { suspendedByMain = false; void playWithFade(); }
  } else if (mode === 'duck') {
    if (!a.paused) rampTo(effectiveVol(), 1200);
  }
}

/** Старт при входе в приложение (если фон включён в настройках). */
export function initBgMusic() {
  if (!bgEnabledPref()) return;
  void playWithFade();
}
