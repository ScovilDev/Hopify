import { describe, expect, it, beforeEach } from 'vitest';
import './setup';
import { loadDB, registerAccount, recordPlay, resolveDonation, addDonation, setManualTag, currentAccount } from '../src/lib/store';
import { emptyStats, type PlayRecord } from '../src/lib/types';
import { evaluateAutoTags } from '../src/lib/tags';

const rec = (p: Partial<PlayRecord>): PlayRecord => ({
  trackId: 't1', title: 'Ночной город', artist: 'Miyagi', album: '', image: '', language: 'russian',
  duration: 200, playedSec: 190, completed: true, skippedEarly: false, counted: true,
  startedAt: Date.now(), ...p,
});

beforeEach(() => (globalThis as any).localStorage.clear());

describe('аккаунты', () => {
  it('первый зарегистрированный аккаунт становится owner, второй — user', () => {
    const db = loadDB();
    const first = registerAccount(db, 'first', 'local');
    const second = registerAccount(db, 'second', 'local');
    expect(first.role).toBe('owner');
    expect(second.role).toBe('user');
    expect(currentAccount(loadDB()).id).toBe(second.id);
  });
});

describe('учёт прослушиваний', () => {
  it('counted трек увеличивает счётчики, русский считается отдельно', () => {
    const db = loadDB();
    const acc = registerAccount(db, 'u', 'local');
    recordPlay(db, acc.id, rec({}));
    const stats = db.statsByAccount[acc.id];
    expect(stats.listened).toBe(1);
    expect(stats.russian).toBe(1);
    expect(stats.totalPlays).toBe(1);
  });
  it('early-skip не считается прослушанным и сбрасывает серию марафона', () => {
    const db = loadDB();
    const acc = registerAccount(db, 'u', 'local');
    recordPlay(db, acc.id, rec({}));
    recordPlay(db, acc.id, rec({ trackId: 't2', counted: false, completed: false, skippedEarly: true, playedSec: 4 }));
    const stats = db.statsByAccount[acc.id];
    expect(stats.listened).toBe(1);
    expect(stats.marathonStreak).toBe(0);
    expect(stats.bestStreak).toBe(1);
  });
  it('археолог: возврат к треку с записью старше 30 дней', () => {
    const db = loadDB();
    const acc = registerAccount(db, 'u', 'local');
    db.historyByAccount[acc.id] = [rec({ startedAt: Date.now() - 40 * 86400_000 })];
    recordPlay(db, acc.id, rec({}));
    expect(db.statsByAccount[acc.id].archaeology).toBe(true);
  });
});

describe('донаты и ручные теги', () => {
  it('подтверждённый донат начисляет сумму и теги по порогам', () => {
    const db = loadDB();
    const acc = registerAccount(db, 'donor', 'local');
    addDonation(db, { id: 'd1', accountId: acc.id, nick: acc.nick, amount: 150, comment: '', status: 'pending', createdAt: Date.now() });
    resolveDonation(db, 'd1', true);
    const stats = db.statsByAccount[acc.id];
    expect(stats.donorTotal).toBe(150);
    expect(evaluateAutoTags(stats, acc)).toContain('donater');
    expect(evaluateAutoTags(stats, acc)).toContain('thanks');
  });
  it('ручная выдача тега владельцем', () => {
    const db = loadDB();
    const acc = registerAccount(db, 'u', 'local');
    setManualTag(db, acc.id, 'beer', true);
    expect(db.accounts[0].manualTags).toContain('beer');
    expect({ ...emptyStats(), donorTotal: 0 }).toBeTruthy();
  });
});
