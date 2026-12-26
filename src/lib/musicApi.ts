import type { Track } from './types';

/**
 * Клиент Zade Music API — https://zade-music-api-dun.vercel.app
 * Реальные эндпоинты (проверено по корню API):
 *   GET /api/search?q=kesariya&limit=10
 *   GET /api/trending
 *   GET /api/browse
 *   GET /api/song?id=...  /api/lyrics?id=...
 *   GET /api/search/albums?q=..  /api/search/artists?q=..  /api/search/playlists?q=..
 * Схема трека: {id,title,artist,album,duration:"4:28",year,image,stream_url,language,label,url}
 *
 * Порядок попыток: прямой базовый URL -> vite-proxy (/api-music) -> мок-режим.
 * Переопределить базу можно в .env: VITE_MUSIC_API_BASE.
 */
export const API_BASE =
  (import.meta.env.VITE_MUSIC_API_BASE as string | undefined)?.replace(/\/$/, '') ||
  'https://zade-music-api-dun.vercel.app';

export let usingMock = false;

/** Страница отдана нашим локальным сервером (десктоп-хост/Bun/vite-dev) — есть прокси. */
export const localServing =
  typeof location !== 'undefined' && (location.hostname === '127.0.0.1' || location.hostname === 'localhost');
let mockForced = localStorage.getItem('hopify:mock') === '1';

export function setMockForced(v: boolean) {
  mockForced = v;
  localStorage.setItem('hopify:mock', v ? '1' : '0');
}
export const isMockForced = () => mockForced;

const parseDur = (d: unknown): number => {
  if (typeof d === 'number') return d;
  if (typeof d === 'string') {
    const p = d.split(':').map(Number);
    if (p.length === 2) return p[0] * 60 + (p[1] || 0);
    const n = Number(d); return isNaN(n) ? 0 : n;
  }
  return 0;
};
const fmtDur = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function normalize(raw: any): Track | null {
  if (!raw || typeof raw !== 'object') return null;
  const stream = raw.stream_url || raw.streamUrl || raw.url_audio || raw.audio;
  const id = String(raw.id || raw.song_id || '');
  const title = raw.title || raw.name || raw.song || '';
  if (!id || !title) return null;
  const dur = parseDur(raw.duration ?? raw.durationSec ?? 0);
  return {
    id, title: String(title),
    artist: String(raw.artist || raw.singers || raw.artist_name || 'Неизвестный артист'),
    album: String(raw.album || ''),
    duration: dur, durationLabel: raw.durationLabel || (typeof raw.duration === 'string' ? raw.duration : fmtDur(dur)),
    image: String(raw.image || raw.cover || raw.thumbnail || ''),
    // CDN стримов (saavn и др.) режет прямые ссылки с localhost Referer/Origin —
    // на локальных серверах гоняем аудио через свой прокси /api-stream.
    streamUrl: stream && localServing && /^https?:\/\//i.test(String(stream))
      ? `/api-stream?u=${encodeURIComponent(String(stream))}`
      : String(stream || ''),
    language: String(raw.language || '').toLowerCase(),
    year: String(raw.year || ''),
    label: String(raw.label || ''),
    sourceUrl: String(raw.url || ''),
  };
}

async function fetchJson(path: string, timeout = 12000): Promise<any> {
  // С localhost (десктоп-хост/Bun/vite-dev) прямой запрос к API режется CORS —
  // наши серверы проксируют /api-music/* на upstream, поэтому прокси идёт первым.
  const bases = (location.hostname === '127.0.0.1' || location.hostname === 'localhost')
    ? ['/api-music', API_BASE]
    : [API_BASE, '/api-music'];
  let lastErr: unknown;
  for (const base of bases) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), timeout);
      const res = await fetch(`${base}${path}`, { signal: ctrl.signal });
      clearTimeout(t);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) { lastErr = e; /* пробуем следующий базовый URL */ }
  }
  throw lastErr instanceof Error ? lastErr : new Error('API unavailable');
}

const dataArray = (j: any): any[] =>
  Array.isArray(j?.data) ? j.data : Array.isArray(j?.results) ? j.results : Array.isArray(j) ? j : [];

export async function searchTracks(query: string, limit = 30): Promise<Track[]> {
  if (mockForced) { usingMock = true; return mockSearch(query, limit); }
  try {
    const j = await fetchJson(`/api/search?q=${encodeURIComponent(query)}&limit=${limit}`);
    const tracks = dataArray(j).map(normalize).filter(Boolean) as Track[];
    if (!tracks.length) throw new Error('empty');
    usingMock = false;
    return tracks;
  } catch (e) {
    console.warn('[Hopify] music API search failed, mock fallback:', e);
    usingMock = true;
    return mockSearch(query, limit);
  }
}

export async function getTrending(limit = 30): Promise<Track[]> {
  if (mockForced) { usingMock = true; return MOCK_TRACKS.slice(0, limit); }
  try {
    const j = await fetchJson('/api/trending');
    const tracks = dataArray(j).map(normalize).filter(Boolean) as Track[];
    if (!tracks.length) throw new Error('empty');
    usingMock = false;
    return tracks.slice(0, limit);
  } catch (e) {
    console.warn('[Hopify] trending failed, mock fallback:', e);
    usingMock = true;
    return MOCK_TRACKS.slice(0, limit);
  }
}

export async function getBrowse(limit = 30): Promise<Track[]> {
  try {
    const j = await fetchJson('/api/browse');
    const tracks = dataArray(j).map(normalize).filter(Boolean) as Track[];
    if (tracks.length) return tracks.slice(0, limit);
    throw new Error('empty browse');
  } catch { return getTrending(limit); }
}

/** Резолв свежего stream_url по id (если в списке его не было). */
export async function resolveStream(track: Track): Promise<Track> {
  if (track.streamUrl) return track;
  try {
    const j = await fetchJson(`/api/song?id=${encodeURIComponent(track.id)}`);
    const t = normalize(j?.data ?? j);
    return t?.streamUrl ? { ...track, streamUrl: t.streamUrl, image: t.image || track.image } : track;
  } catch { return track; }
}

export async function getLyrics(id: string): Promise<string> {
  try {
    const j = await fetchJson(`/api/lyrics?id=${encodeURIComponent(id)}`);
    const d = j?.data;
    if (typeof d === 'string') return d;
    return d?.lyrics || d?.text || 'Текст не найден.';
  } catch { return 'Текст не удалось загрузить (API недоступен).'; }
}

/* ---------------- Мок-режим (офлайн / отладка) ---------------- */
const SH = (n: number) => `https://www.soundhelix.com/examples/mp3/SoundHelix-Song-${n}.mp3`;
const pic = (seed: string) => `https://picsum.photos/seed/hopify-${seed}/400/400`;

export const MOCK_TRACKS: Track[] = [
  { id: 'mock-1', title: 'Ночной город', artist: 'Miyagi & Andy Panda', album: 'Hajime', duration: 214, durationLabel: '3:34', image: pic('night'), streamUrl: SH(1), language: 'russian', year: '2023', label: 'Mock', sourceUrl: '' },
  { id: 'mock-2', title: 'Kesariya (Lofi Flip)', artist: 'VIBIE, Arijit Singh', album: 'Lofi Flips', duration: 240, durationLabel: '4:00', image: pic('lofi'), streamUrl: SH(2), language: 'hindi', year: '2022', label: 'Mock', sourceUrl: '' },
  { id: 'mock-3', title: 'Midnight Drive', artist: 'Neon Coast', album: 'Afterglow', duration: 188, durationLabel: '3:08', image: pic('drive'), streamUrl: SH(3), language: 'english', year: '2024', label: 'Mock', sourceUrl: '' },
  { id: 'mock-4', title: 'Плачу на техно', artist: 'Cream Soda', album: 'Плачу на техно', duration: 172, durationLabel: '2:52', image: pic('techno'), streamUrl: SH(4), language: 'russian', year: '2022', label: 'Mock', sourceUrl: '' },
  { id: 'mock-5', title: 'Solar Wind', artist: 'Auralis', album: 'Stratosphere', duration: 243, durationLabel: '4:03', image: pic('solar'), streamUrl: SH(5), language: 'english', year: '2023', label: 'Mock', sourceUrl: '' },
  { id: 'mock-6', title: 'Тёплый вечер', artist: 'Zivert', album: 'Vinyl #1', duration: 201, durationLabel: '3:21', image: pic('evening'), streamUrl: SH(6), language: 'russian', year: '2019', label: 'Mock', sourceUrl: '' },
  { id: 'mock-7', title: 'Rainy Day Chill', artist: 'LoFi Astronaut', album: 'Chill Beats', duration: 156, durationLabel: '2:36', image: pic('rain'), streamUrl: SH(7), language: 'english', year: '2021', label: 'Mock', sourceUrl: '' },
  { id: 'mock-8', title: 'Позиция', artist: 'Feduk', album: 'Позиция', duration: 168, durationLabel: '2:48', image: pic('pos'), streamUrl: SH(8), language: 'russian', year: '2023', label: 'Mock', sourceUrl: '' },
  { id: 'mock-9', title: 'Acoustic Sunset', artist: 'Marina Sol', album: 'Golden Hour', duration: 226, durationLabel: '3:46', image: pic('sunset'), streamUrl: SH(9), language: 'english', year: '2024', label: 'Mock', sourceUrl: '' },
  { id: 'mock-10', title: 'Дикая жара', artist: 'Instasamka', album: 'Дикая жара', duration: 149, durationLabel: '2:29', image: pic('heat'), streamUrl: SH(10), language: 'russian', year: '2023', label: 'Mock', sourceUrl: '' },
];

function mockSearch(query: string, limit: number): Track[] {
  const q = query.trim().toLowerCase();
  if (!q) return MOCK_TRACKS.slice(0, limit);
  const hit = MOCK_TRACKS.filter(t =>
    `${t.title} ${t.artist} ${t.album} ${t.language}`.toLowerCase().includes(q));
  // если ничего не нашлось — отдаём «похожие по вайбу» демо-треки, но помечаем в UI мок-режим
  return (hit.length ? hit : MOCK_TRACKS).slice(0, limit);
}
