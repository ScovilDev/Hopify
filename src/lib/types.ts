export interface Track {
  id: string;
  title: string;
  artist: string;
  album: string;
  duration: number; // seconds, 0 = unknown
  durationLabel: string;
  image: string;
  streamUrl: string;
  language: string;
  year: string;
  label: string;
  sourceUrl: string;
}

export interface PlayRecord {
  trackId: string;
  title: string;
  artist: string;
  album: string;
  image: string;
  language: string;
  duration: number;
  playedSec: number;
  completed: boolean;      // дослушал до конца (>=85%)
  skippedEarly: boolean;   // пролистнул в первые 15 секунд
  counted: boolean;        // засчитан как «прослушанная песня» (>=30 сек)
  startedAt: number;       // epoch ms
  seedUrl?: string;
}

export type TagId =
  | 'owner' | 'thanks' | 'donater' | 'rich' | 'beer'
  | 'listener' | 'addict' | 'isEverythingOk' | 'russian' | 'vibe'
  | 'nightRaider' | 'marathon' | 'archaeologist' | 'onelove';

export interface Account {
  id: string;
  nick: string;
  email?: string;
  provider: 'google' | 'yandex' | 'vk' | 'local' | 'guest';
  avatarSeed: number;
  role: 'owner' | 'user';
  createdAt: number;
  manualTags: TagId[];   // выданы владельцем вручную: 'beer', 'rich', ...
  donorTotal: number;    // подтверждённая сумма донатов (руб)
}

export interface DonationRequest {
  id: string;
  accountId: string;
  nick: string;
  amount: number;
  comment: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: number;
}

export interface Stats {
  listened: number;       // всего прослушано (counted)
  russian: number;        // треков из РФ
  vibe: number;           // атмосферных/вайбовых треков
  totalPlays: number;     // все старты (вкл. повторы и скипы)
  perTrack: Record<string, number>; // повторы одного трека
  marathonStreak: number; // подряд без early-skip (counted)
  bestStreak: number;
  nightListened: boolean;
  archaeology: boolean;
  donorTotal: number;
}

export const emptyStats = (): Stats => ({
  listened: 0, russian: 0, vibe: 0, totalPlays: 0, perTrack: {},
  marathonStreak: 0, bestStreak: 0, nightListened: false,
  archaeology: false, donorTotal: 0,
});
