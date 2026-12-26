import { emptyStats, type Account, type DonationRequest, type PlayRecord, type Stats } from './types';
import { isRussianTrack, isVibeTrack } from './recommendations';

/**
 * Локальная БД Hopify (localStorage).
 * TODO (бэкенд): заменить на Supabase/Firebase REST — интерфейс ниже намеренно
 * синхронный и маленький (loadDB/saveDB + record*), адаптер в backend.ts.
 * Первый зарегистрированный аккаунт автоматически получает роль owner.
 */
export interface DB {
  accounts: Account[];
  statsByAccount: Record<string, Stats>;
  historyByAccount: Record<string, PlayRecord[]>;
  donations: DonationRequest[];
  sessionId: string | null; // null = гость
  searchHistory: string[];
}

const KEY = 'hopify:db:v1';

export function guestAccount(): Account {
  return {
    id: 'guest', nick: 'Гость', provider: 'guest', avatarSeed: 7,
    role: 'user', createdAt: Date.now(), manualTags: [], donorTotal: 0,
  };
}

function blank(): DB {
  return {
    accounts: [], statsByAccount: { guest: emptyStats() },
    historyByAccount: { guest: [] }, donations: [], sessionId: null, searchHistory: [],
  };
}

export function loadDB(): DB {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return blank();
    const db = { ...blank(), ...JSON.parse(raw) };
    db.statsByAccount.guest ||= emptyStats();
    db.historyByAccount.guest ||= [];
    return db;
  } catch { return blank(); }
}

export function saveDB(db: DB) {
  try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { /* переполнение — молча */ }
}

export function currentAccount(db: DB): Account {
  const found = db.accounts.find(a => a.id === db.sessionId);
  if (found) return found;
  return guestAccount();
}

/** Регистрация аккаунта. ПЕРВЫЙ аккаунт в системе => owner + бейдж «Владелец». */
export function registerAccount(
  db: DB, nick: string, provider: Account['provider'], email?: string,
): Account {
  const isFirst = db.accounts.length === 0;
  const acc: Account = {
    id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    nick: nick.trim() || 'Hopify User',
    email, provider,
    avatarSeed: Math.floor(Math.random() * 100),
    role: isFirst ? 'owner' : 'user',
    createdAt: Date.now(),
    manualTags: [], donorTotal: 0,
  };
  db.accounts.push(acc);
  db.statsByAccount[acc.id] = emptyStats();
  db.historyByAccount[acc.id] = [];
  db.sessionId = acc.id;
  saveDB(db);
  return acc;
}

export function logout(db: DB) { db.sessionId = null; saveDB(db); }

/**
 * Учёт одного прослушивания: обновляет счётчики, историю и авто-теги.
 * counted = трек звучал >= 30 сек; skippedEarly = скип в первые 15 сек.
 */
export function recordPlay(db: DB, accountId: string, rec: PlayRecord) {
  const stats = (db.statsByAccount[accountId] ||= emptyStats());
  const history = (db.historyByAccount[accountId] ||= []);

  // Археолог: трек уже был в истории > 30 дней назад и его слушают снова
  const thirtyDaysAgo = Date.now() - 30 * 24 * 3600 * 1000;
  if (history.some(h => h.trackId === rec.trackId && h.startedAt < thirtyDaysAgo)) {
    stats.archaeology = true;
  }

  stats.totalPlays++;
  stats.perTrack[rec.trackId] = (stats.perTrack[rec.trackId] || 0) + 1;

  if (rec.counted) {
    stats.listened++;
    if (isRussianTrack(rec)) stats.russian++;
    if (isVibeTrack(rec)) stats.vibe++;
    const hour = new Date(rec.startedAt).getHours();
    if (hour >= 0 && hour < 6) stats.nightListened = true;
    stats.marathonStreak++;
    stats.bestStreak = Math.max(stats.bestStreak, stats.marathonStreak);
  }
  if (rec.skippedEarly) stats.marathonStreak = 0;

  history.unshift(rec);
  if (history.length > 2000) history.length = 2000;
  saveDB(db);
  return stats;
}

export function addDonation(db: DB, req: DonationRequest) {
  db.donations.unshift(req);
  saveDB(db);
}

export function resolveDonation(db: DB, reqId: string, approve: boolean) {
  const req = db.donations.find(d => d.id === reqId);
  if (!req) return;
  req.status = approve ? 'approved' : 'rejected';
  if (approve) {
    const acc = db.accounts.find(a => a.id === req.accountId);
    const stats = (db.statsByAccount[req.accountId] ||= emptyStats());
    stats.donorTotal += req.amount;
    if (acc) acc.donorTotal = stats.donorTotal;
  }
  saveDB(db);
}

export function setManualTag(db: DB, accountId: string, tag: Account['manualTags'][number], on: boolean) {
  const acc = db.accounts.find(a => a.id === accountId);
  if (!acc) return;
  acc.manualTags = on
    ? [...new Set([...acc.manualTags, tag])]
    : acc.manualTags.filter(t => t !== tag);
  saveDB(db);
}

export function pushSearchHistory(db: DB, q: string) {
  const query = q.trim();
  if (query.length < 3) return; // не засоряем историю обрывками ввода («I», «IK», «I Ki»…)
  const lower = query.toLowerCase();
  db.searchHistory = [
    query,
    // дубли и строгие префиксы этого запроса (обрывки, которые вели к нему) — вон
    ...db.searchHistory.filter(x => {
      const xl = x.toLowerCase();
      return xl !== lower && !(lower.length > xl.length && lower.startsWith(xl));
    }),
  ].slice(0, 10);
  saveDB(db);
}
