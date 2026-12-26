import { describe, expect, it } from 'vitest';
import { emptyStats, type Account } from '../src/lib/types';
import { allTagsOf, evaluateAutoTags } from '../src/lib/tags';

const acc = (p: Partial<Account>): Account => ({
  id: 'u1', nick: 'n', provider: 'local', avatarSeed: 1, role: 'user',
  createdAt: 0, manualTags: [], donorTotal: 0, ...p,
});

describe('автовыдача тегов по счётчикам', () => {
  it('пороги прослушанных песен', () => {
    const s99 = { ...emptyStats(), listened: 99 };
    expect(evaluateAutoTags(s99, acc({}))).not.toContain('listener');
    const s100 = { ...emptyStats(), listened: 100 };
    expect(evaluateAutoTags(s100, acc({}))).toContain('listener');
    expect(evaluateAutoTags({ ...emptyStats(), listened: 500 }, acc({}))).toContain('addict');
    expect(evaluateAutoTags({ ...emptyStats(), listened: 5000 }, acc({}))).toContain('isEverythingOk');
  });
  it('русский/вайб/ночь/марафон/однолюб', () => {
    const s = {
      ...emptyStats(), russian: 50, vibe: 50, nightListened: true,
      bestStreak: 50, perTrack: { 'one-track': 30 },
    };
    const tags = evaluateAutoTags(s, acc({}));
    for (const t of ['russian', 'vibe', 'nightRaider', 'marathon', 'onelove'] as const) expect(tags).toContain(t);
  });
  it('донатерские теги по сумме', () => {
    expect(evaluateAutoTags({ ...emptyStats(), donorTotal: 10 }, acc({}))).toContain('thanks');
    expect(evaluateAutoTags({ ...emptyStats(), donorTotal: 100 }, acc({}))).toContain('donater');
    expect(evaluateAutoTags({ ...emptyStats(), donorTotal: 99 }, acc({}))).not.toContain('donater');
  });
});

describe('allTagsOf', () => {
  it('owner получает бейдж «Владелец» + ручные теги', () => {
    const tags = allTagsOf(acc({ role: 'owner', manualTags: ['beer', 'rich'] }), emptyStats());
    expect(tags).toContain('owner');
    expect(tags).toContain('beer');
    expect(tags).toContain('rich');
  });
});
