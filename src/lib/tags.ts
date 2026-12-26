import type { Account, Stats, TagId } from './types';

/** Определения тегов Hopify. Tooltip — обязателен у каждого тега. */
export interface TagDef {
  id: TagId;
  label: string;
  icon: string;       // Material Symbol
  hint: string;       // tooltip при наведении
  kind: 'owner' | 'donor' | 'auto' | 'manual';
  color: string;
}

export const TAG_DEFS: TagDef[] = [
  { id: 'owner', label: 'Владелец', icon: 'crown', hint: 'Самый первый зарегистрированный аккаунт Hopify', kind: 'owner', color: '#ffc53d' },
  { id: 'thanks', label: 'Спасибо!', icon: 'favorite', hint: 'Выдан за донат в размере 10+ рублей', kind: 'donor', color: '#7bf1b3' },
  { id: 'donater', label: 'Донатер', icon: 'volunteer_activism', hint: 'Выдан за донат в размере 100+ рублей', kind: 'donor', color: '#69c0ff' },
  { id: 'rich', label: 'Богатый', icon: 'diamond', hint: 'Лично от владельца: тигр лев, спасибо!', kind: 'manual', color: '#ffb020' },
  { id: 'beer', label: 'Пиво', icon: 'sports_bar', hint: 'Выдаётся владельцем вручную. Иногда — если запущен War Thunder 🍺', kind: 'manual', color: '#f5a623' },
  { id: 'listener', label: 'Слушатель', icon: 'headphones', hint: '100+ прослушанных песен', kind: 'auto', color: '#9db2ff' },
  { id: 'addict', label: 'Зависимый', icon: 'library_music', hint: '500+ прослушанных песен', kind: 'auto', color: '#c792ff' },
  { id: 'isEverythingOk', label: 'Все нормально?', icon: 'sentiment_neutral', hint: '5000+ прослушанных песен. Всё нормально?', kind: 'auto', color: '#ff8a80' },
  { id: 'russian', label: 'Русский', icon: 'flag', hint: '50+ песен из РФ', kind: 'auto', color: '#8fd0ff' },
  { id: 'vibe', label: 'Вайб', icon: 'water_waves', hint: '50+ атмосферных/вайбовых треков', kind: 'auto', color: '#7bf1b3' },
  { id: 'nightRaider', label: 'Ночной рейдер', icon: 'nightlight', hint: 'Дослушать трек после полуночи (00:00–05:59)', kind: 'auto', color: '#aab7ff' },
  { id: 'marathon', label: 'Марафонец', icon: 'directions_run', hint: '50+ треков подряд без скипов в первые секунды', kind: 'auto', color: '#ffd54f' },
  { id: 'archaeologist', label: 'Археолог', icon: 'travel_explore', hint: 'Вернуться к треку из истории месячной давности', kind: 'auto', color: '#bcaaa4' },
  { id: 'onelove', label: 'Однолюб', icon: 'repeat_one', hint: '30+ прослушиваний одного и того же трека', kind: 'auto', color: '#ff80ab' },
];

export const tagDef = (id: TagId) => TAG_DEFS.find(t => t.id === id)!;

/** Автоматическая выдача по счётчикам (вызывается после каждого прослушивания). */
export function evaluateAutoTags(stats: Stats, account: Account): TagId[] {
  const earned: TagId[] = [];
  const push = (id: TagId, cond: boolean) => { if (cond) earned.push(id); };
  push('listener', stats.listened >= 100);
  push('addict', stats.listened >= 500);
  push('isEverythingOk', stats.listened >= 5000);
  push('russian', stats.russian >= 50);
  push('vibe', stats.vibe >= 50);
  push('nightRaider', stats.nightListened);
  push('marathon', stats.bestStreak >= 50);
  push('archaeologist', stats.archaeology);
  push('onelove', Object.values(stats.perTrack).some(n => n >= 30));
  push('thanks', stats.donorTotal >= 10);
  push('donater', stats.donorTotal >= 100);
  return earned;
}

export function allTagsOf(account: Account, stats: Stats): TagId[] {
  const set = new Set<TagId>([...account.manualTags, ...evaluateAutoTags(stats, account)]);
  if (account.role === 'owner') set.add('owner');
  return [...set].filter(id => tagDef(id));
}
