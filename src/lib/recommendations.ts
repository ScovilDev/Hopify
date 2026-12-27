import type { PlayRecord, Track } from './types';

/**
 * «Умные» рекомендации Hopify — не рандом.
 * Профиль вкуса строится из истории прослушиваний:
 *  - вес артиста: дослушанные треки дают +, скипнутые в первые 15 сек — минус;
 *  - язык/регион (русский профиль выделяется отдельно);
 *  - вайб (lofi/chill/ambient/acoustic/...) по классификатору ниже;
 *  - длительность: предпочитаем «средний» чек дослушанных треков;
 *  - частота дослушивания до конца повышает вес похожего материала.
 */

const CYRILLIC = /[\u0400-\u04FF]/;
const RU_HINTS = ['russian', 'ru', 'русск'];

export function isRussianTrack(t: Track | PlayRecord): boolean {
  const lang = (t.language || '').toLowerCase();
  if (RU_HINTS.some(h => lang === h || lang.includes(h))) return true;
  const text = `${t.title} ${(t as any).artist || ''} ${(t as any).album || ''}`;
  return CYRILLIC.test(text);
}

const VIBE_WORDS: Record<string, string[]> = {
  lofi: ['lofi', 'lo-fi', 'chill', 'laid back', 'mellow'],
  ambient: ['ambient', 'atmosphere', 'atmospheric', 'space', 'drone', 'meditation'],
  acoustic: ['acoustic', 'унplug', 'unplugged', 'кавер', 'cover', 'гитара'],
  night: ['night', 'midnight', 'ночь', 'ночной', 'noche', 'afterglow'],
  sad: ['sad', 'груст', 'меланхол', 'sorrow', 'lonely', 'alone', 'rain', 'дождь'],
  drive: ['drive', 'road', 'speed', 'night drive', 'highway'],
  BollywoodHint: ['bollywood', 'hindi', 'desi'],
};

export function vibeTags(t: Track | PlayRecord): string[] {
  const text = `${t.title} ${(t as any).artist || ''} ${(t as any).album || ''} ${(t as any).label || ''}`.toLowerCase();
  const tags: string[] = [];
  for (const [tag, words] of Object.entries(VIBE_WORDS)) {
    if (words.some(w => text.includes(w))) tags.push(tag);
  }
  if (isRussianTrack(t)) tags.push('ru');
  return tags;
}

export const isVibeTrack = (t: Track | PlayRecord) =>
  vibeTags(t).some(v => ['lofi', 'ambient', 'acoustic', 'night', 'sad'].includes(v));

export interface TasteProfile {
  artists: Map<string, number>;
  languages: Map<string, number>;
  vibes: Map<string, number>;
  avgDuration: number;
  ruAffinity: number; // 0..1
  total: number;
}

export function buildTasteProfile(history: PlayRecord[]): TasteProfile {
  const artists = new Map<string, number>();
  const languages = new Map<string, number>();
  const vibes = new Map<string, number>();
  let durSum = 0, durN = 0, ru = 0, langN = 0;

  for (const r of history) {
    const weight: number = r.completed ? 3 : r.counted ? 1.5 : r.skippedEarly ? -2.5 : 0.4;
    if (weight === 0) continue;
    const key = r.artist.toLowerCase().split(/,|\bfeaturing\b|&/)[0].trim();
    artists.set(key, (artists.get(key) || 0) + weight);
    if (r.language) languages.set(r.language, (languages.get(r.language) || 0) + weight);
    for (const v of vibeTags(r)) vibes.set(v, (vibes.get(v) || 0) + weight);
    if (r.completed && r.duration > 0) { durSum += r.duration; durN++; }
    if (weight > 0) { langN++; if (isRussianTrack(r)) ru++; }
  }
  return {
    artists, languages, vibes,
    avgDuration: durN ? durSum / durN : 210,
    ruAffinity: langN ? ru / langN : 0.3,
    total: history.length,
  };
}

const trackKey = (title: string, artist: string) =>
  `${title.toLowerCase().replace(/[^a-zа-я0-9]+/gi, ' ').trim()}|${artist.toLowerCase().split(/,|\bfeaturing\b|&/)[0].trim()}`;

/** Всё прослушанное пользователем — подлежит исключению из подборок целиком
 *  (и по id, и по «название|артист»: один трек приходит с разными id). */
export function playedKeys(history: PlayRecord[]): Set<string> {
  const out = new Set<string>();
  for (const h of history) {
    out.add(`id:${h.trackId}`);
    out.add(`key:${trackKey(h.title, h.artist)}`);
  }
  return out;
}

const isPlayed = (t: Track, played: Set<string>) =>
  played.has(`id:${t.id}`) || played.has(`key:${trackKey(t.title, t.artist)}`);

/** Оценка кандидата 0..~10. Чем выше — тем больше похож на вкус пользователя. */
export function scoreCandidate(t: Track, profile: TasteProfile, excludeIds: Set<string>): number {
  if (excludeIds.has(`id:${t.id}`) || excludeIds.has(`key:${trackKey(t.title, t.artist)}`)) return -Infinity;
  let s = 0;
  const mainArtist = t.artist.toLowerCase().split(/,|\bfeaturing\b|&/)[0].trim();
  s += (profile.artists.get(mainArtist) || 0) * 1.6;
  // частичное совпадение артиста
  for (const [a, w] of profile.artists) {
    if (a && (t.artist.toLowerCase().includes(a) || a.includes(mainArtist))) s += Math.max(0, w) * 0.5;
  }
  if (t.language) s += (profile.languages.get(t.language) || 0) * 0.9;
  for (const v of vibeTags(t)) s += (profile.vibes.get(v) || 0) * 0.7;
  if (isRussianTrack(t)) s += profile.ruAffinity * 4;
  // близость длительности к «дослушанной средней»
  if (t.duration > 0 && profile.total > 3) {
    const diff = Math.abs(t.duration - profile.avgDuration) / Math.max(1, profile.avgDuration);
    s += Math.max(0, 2 - diff * 2);
  }
  return s;
}

export function rankSimilar(candidates: Track[], history: PlayRecord[], limit = 12): Track[] {
  const profile = buildTasteProfile(history);
  const played = playedKeys(history); // исключаем ВСЁ прослушанное, не только последние 40
  const unique: Track[] = [];
  const seenIds = new Set<string>(), seenKeys = new Set<string>();
  for (const c of candidates) {
    const k = trackKey(c.title, c.artist);
    if (seenIds.has(c.id) || seenKeys.has(k)) continue; // один трек с разными id — один раз в подборке
    seenIds.add(c.id); seenKeys.add(k);
    unique.push(c);
  }
  return unique
    .map(t => ({ t, s: scoreCandidate(t, profile, played) }))
    .filter(x => x.s > -Infinity)
    .sort((a, b) => b.s - a.s)
    .slice(0, limit)
    .map(x => x.t);
}

/** Достаточно ли истории, чтобы персоналка имела смысл (иначе показываем популярный чарт). */
export function hasTaste(history: PlayRecord[]): boolean {
  return history.filter(h => h.counted || h.completed).length >= 5;
}

/** Популярное сейчас: сохраняем порядок чарта API (популярность), исключая недавно сыгранное. */
export function rankPopular(candidates: Track[], history: PlayRecord[], limit = 12): Track[] {
  const played = playedKeys(history); // прослушанное не показываем снова — ни в чарте-подборке, нигде
  const unique: Track[] = [];
  const seenIds = new Set<string>(), seenKeys = new Set<string>();
  for (const c of candidates) {
    const k = trackKey(c.title, c.artist);
    if (isPlayed(c, played) || seenIds.has(c.id) || seenKeys.has(k)) continue;
    seenIds.add(c.id); seenKeys.add(k);
    unique.push(c);
  }
  return unique.slice(0, limit);
}

/** Запросы для автоподбора: топ-артист, топ-язык/вайб — чтобы API искал похожее, а не рандом. */
export function recommendationQueries(history: PlayRecord[], current?: Track): string[] {
  const profile = buildTasteProfile(history);
  const q: string[] = [];
  const topArtist = [...profile.artists.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (topArtist) q.push(topArtist);
  if (current) q.push(current.artist.split(',')[0].trim());
  const topVibe = [...profile.vibes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (topVibe && topVibe !== 'ru') q.push(topVibe);
  if (profile.ruAffinity > 0.5) q.push('русский хиты');
  if (topVibe === 'lofi') q.push('lofi chill');
  // Без истории запросов нет: вызывающий код уходит в популярный чарт, а не в случайный поиск.
  return [...new Set(q)].slice(0, 3);
}
