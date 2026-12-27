/**
 * Пометка треков с нецензурной лексикой («#» в кружке рядом с названием).
 *
 * Музыкальный API поле explicit не отдаёт, поэтому детект эвристический —
 * по названию, артисту и альбому (русские корни мата + английская брань).
 * Это не гарантия: трек без мата в названии может содержать мат в тексте,
 * и наоборот. Но явные случаи (большинство «взрослых» релизов) помечаются.
 */
import type { Track } from './types';

// Русские корни (после нормализации ё -> е проверяем подстрокой)
const RU_STEMS = [
  'хуй', 'хуя', 'хую', 'хуе', 'охуе', 'ахуе', 'похуй', 'нахуй',
  'пизд', 'бляд', 'блят', 'сука', 'суки', 'сукин',
  'ебат', 'ебан', 'ебал', 'ебли', 'ебло', 'еблан',
  'долбо', 'мудак', 'пидор', 'пидар', 'пидр',
  'заеб', 'впизд', 'мудозвон', 'херн', 'шлюх', 'гандон',
  'пиздец', 'охуел', 'ахуел', 'хуесос', 'ебушк',
];

// Английская брань — целыми словами/корнями по границе слова (чтобы не цеплять assassin и т.п.)
const EN_RE = /\b(fuck\w*|motherfucker\w*|shit\w*|bullshit\w*|bitch\w*|nigga\w*|nigger\w*|whore\w*|slut\w*|asshole\w*|cunt\w*|bastard\w*|dickhead\w*|pussy\w*)\b/;

export function containsProfanity(t: Pick<Track, 'title' | 'artist' | 'album'>): boolean {
  const text = `${t.title} ${t.artist} ${t.album || ''}`.toLowerCase().replace(/ё/g, 'е');
  if (EN_RE.test(text)) return true;
  return RU_STEMS.some(s => text.includes(s));
}

/* ───────────────── Настройка показа пометок ───────────────── */

const KEY = 'hopify:explicit-marks';

export function explicitMarksOn(): boolean {
  try { return localStorage.getItem(KEY) !== '0'; } catch { return true; }
}

export function setExplicitMarksOn(on: boolean) {
  try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* noop */ }
}
