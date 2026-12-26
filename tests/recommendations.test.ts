import { describe, expect, it } from 'vitest';
import type { PlayRecord, Track } from '../src/lib/types';
import { buildTasteProfile, isRussianTrack, isVibeTrack, rankSimilar, scoreCandidate } from '../src/lib/recommendations';

const track = (p: Partial<Track>): Track => ({
  id: 'x1', title: 'Song', artist: 'Artist', album: '', duration: 200, durationLabel: '3:20',
  image: '', streamUrl: 'u', language: 'english', year: '2024', label: '', sourceUrl: '', ...p,
});
const rec = (p: Partial<PlayRecord>): PlayRecord => ({
  trackId: 'x1', title: 'Song', artist: 'Artist', album: '', image: '', language: 'english',
  duration: 200, playedSec: 200, completed: true, skippedEarly: false, counted: true,
  startedAt: Date.now(), ...p,
});

describe('классификаторы', () => {
  it('русский трек по кириллице в названии', () => {
    expect(isRussianTrack(track({ title: 'Ночной город', language: '' }))).toBe(true);
  });
  it('русский трек по language=russian', () => {
    expect(isRussianTrack(track({ title: 'Night', language: 'russian' }))).toBe(true);
  });
  it('английский трек — не русский', () => {
    expect(isRussianTrack(track({ title: 'Midnight Drive', artist: 'Neon' }))).toBe(false);
  });
  it('вайб по lofi в названии', () => {
    expect(isVibeTrack(track({ title: 'Kesariya (Lofi Flip)' }))).toBe(true);
  });
});

describe('профиль вкуса', () => {
  it('дослушанный трек даёт артисту больший вес, чем скипнутый в первые секунды', () => {
    const loved = buildTasteProfile([rec({ artist: 'Loved One', completed: true })]);
    const skipped = buildTasteProfile([rec({ artist: 'Skipped One', completed: false, counted: false, skippedEarly: true, playedSec: 5 })]);
    expect(loved.artists.get('loved one')!).toBeGreaterThan(0);
    expect(skipped.artists.get('skipped one')!).toBeLessThan(0);
  });
  it('кандидат любимого артиста оценивается выше чужого', () => {
    const profile = buildTasteProfile([rec({ artist: 'Loved One' }), rec({ artist: 'Loved One', trackId: 'y' })]);
    const same = scoreCandidate(track({ id: 'a', artist: 'Loved One' }), profile, new Set());
    const other = scoreCandidate(track({ id: 'b', artist: 'Random Dude' }), profile, new Set());
    expect(same).toBeGreaterThan(other);
  });
});

describe('rankSimilar', () => {
  it('исключает недавно игранные и дедуплицирует', () => {
    const history = [rec({ trackId: 'played', artist: 'A' })];
    const pool = [track({ id: 'played', artist: 'A' }), track({ id: 'n1', artist: 'A' }), track({ id: 'n1', artist: 'A' }), track({ id: 'n2', artist: 'B' })];
    const out = rankSimilar(pool, history, 10);
    expect(out.map(t => t.id)).not.toContain('played');
    expect(out.filter(t => t.id === 'n1')).toHaveLength(1);
    expect(out[0].id).toBe('n1'); // артист A в приоритете
  });
});
