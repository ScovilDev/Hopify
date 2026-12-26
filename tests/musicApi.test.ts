import { beforeAll, describe, expect, it } from 'vitest';
import './setup';

let api: typeof import('../src/lib/musicApi');
beforeAll(async () => { api = await import('../src/lib/musicApi'); });

describe('normalize (схема Zade API)', () => {
  it('парсит реальную схему: stream_url, duration "4:28" → 268 сек', () => {
    const t = api.normalize({
      id: 'KGfDrbWe', title: 'Kesariya', artist: 'Pritam, Arijit Singh', album: 'Brahmastra',
      duration: '4:28', year: '2022', image: 'https://x/img.jpg',
      stream_url: 'https://x/stream.mp4', language: 'hindi', label: 'Sony', url: 'https://x',
    });
    expect(t?.duration).toBe(268);
    expect(t?.streamUrl).toBe('https://x/stream.mp4');
    expect(t?.language).toBe('hindi');
  });
  it('отбрасывает мусор без id/title', () => {
    expect(api.normalize(null)).toBeNull();
    expect(api.normalize({ nope: 1 })).toBeNull();
  });
});

describe('мок-режим fallback', () => {
  it('принудительный мок: поиск по русскому запросу отдаёт треки', async () => {
    api.setMockForced(true);
    const res = await api.searchTracks('ночной', 5);
    expect(res.length).toBeGreaterThan(0);
    expect(res[0].streamUrl).toContain('mp3');
    api.setMockForced(false);
  });
});
