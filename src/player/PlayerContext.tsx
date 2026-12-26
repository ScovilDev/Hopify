import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { PlayRecord, Track } from '../lib/types';
import { getTrending, resolveStream, searchTracks } from '../lib/musicApi';
import { hasTaste, rankPopular, recommendationQueries, rankSimilar } from '../lib/recommendations';
import { broadcastState, onIslandCommand, type IslandCommand } from '../lib/islandBus';

export interface PlayerCtx {
  current: Track | null;
  queue: Track[];
  playing: boolean;
  position: number;
  duration: number;
  volume: number;
  repeatOne: boolean;
  shuffle: boolean;
  error: string | null;
  blocked: boolean; // автоплей заблокирован политикой браузера — ждём клик 
  playTrack: (track: Track, queue?: Track[]) => void;
  playQueueAt: (index: number) => void;
  toggle: () => void;
  next: () => void;
  prev: () => void;
  seek: (sec: number) => void;
  setVolume: (v: number) => void;
  toggleRepeat: () => void;
  toggleShuffle: () => void;
  removeFromQueue: (id: string) => void;
}

const Ctx = createContext<PlayerCtx | null>(null);
export const usePlayer = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error('PlayerContext missing');
  return c;
};

interface Props {
  children: React.ReactNode;
  onPlayRecord: (rec: PlayRecord) => void;
  history: PlayRecord[];
}

export function PlayerProvider({ children, onPlayRecord, history }: Props) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  if (!audioRef.current) {
    audioRef.current = new Audio();
    audioRef.current.preload = 'metadata';
  }
  const audio: HTMLAudioElement = audioRef.current;

  const [queue, setQueue] = useState<Track[]>([]);
  const [index, setIndex] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(0.85);
  const [repeatOne, setRepeatOne] = useState(false);
  const [shuffle, setShuffle] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [blocked, setBlocked] = useState(false);
  const pendingPlay = useRef(false);

  // стек истории для полноценного Prev («назад» по прослушанному, а не по очереди)
  const backStack = useRef<Track[]>([]);
  const playStartedAt = useRef(0);
  const countedRef = useRef(false);
  const historyRef = useRef(history);
  historyRef.current = history;
  const stateRef = useRef({ queue, index, repeatOne, shuffle, current: null as Track | null });
  const current = index >= 0 ? queue[index] : null;
  stateRef.current = { queue, index, repeatOne, shuffle, current };

  const commitRecord = useCallback((track: Track, ended: boolean) => {
    if (!playStartedAt.current) return;
    const playedSec = Math.floor((Date.now() - playStartedAt.current) / 1000);
    const dur = track.duration || audio.duration || 0;
    const rec: PlayRecord = {
      trackId: track.id, title: track.title, artist: track.artist, album: track.album,
      image: track.image, language: track.language, duration: dur,
      playedSec,
      completed: ended || (dur > 0 && playedSec >= dur * 0.85),
      skippedEarly: !ended && playedSec < 15,
      counted: countedRef.current || playedSec >= 30,
      startedAt: playStartedAt.current,
    };
    playStartedAt.current = 0;
    countedRef.current = false;
    onPlayRecord(rec);
  }, [audio, onPlayRecord]);

  const startPlayback = useCallback((t: Track) => {
    audio.src = t.streamUrl;
    audio.volume = volume;
    playStartedAt.current = Date.now();
    countedRef.current = false;
    const fail = (e: any) => {
      setPlaying(false);
      if (e && (e.name === 'NotAllowedError' || audio.paused)) {
        // Политика автоплея: не красная ошибка, а мягкий стендбай —
        // разблокируем по следующему клику/клавише (см. unlock-эффект ниже).
        pendingPlay.current = true;
        setBlocked(true);
      } else {
        setError('Не удалось запустить поток. Источник может быть недоступен.');
      }
    };
    try {
      const res: any = audio.play();
      if (res && typeof res.catch === 'function') {
        res.then(() => { setPlaying(true); setBlocked(false); pendingPlay.current = false; }).catch(fail);
      } else {
        setPlaying(true); setBlocked(false); pendingPlay.current = false;
      }
    } catch (e) { fail(e); }
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: t.title, artist: t.artist, album: t.album,
        artwork: t.image ? [{ src: t.image, sizes: '512x512', type: 'image/jpeg' }] : [],
      });
    }
  }, [audio, volume]);

  const loadAndPlay = useCallback(async (track: Track) => {
    setError(null);
    // ВАЖНО: play() вызываем СИНХРОННО в таске клика (если stream_url уже есть),
    // иначе transient activation браузера истекает за время await resolveStream
    // и политика автоплея режет воспроизведение («заблокирован автоплей»).
    if (track.streamUrl) startPlayback(track);
    const resolved = await resolveStream(track);
    if (!resolved.streamUrl) {
      if (!track.streamUrl) {
        setError('Не удалось получить поток: API не отдал stream_url для этого трека.');
      }
      return;
    }
    if (resolved.streamUrl !== track.streamUrl) startPlayback(resolved);
  }, [startPlayback]);

  const playTrack = useCallback((track: Track, q?: Track[]) => {
    const prev = stateRef.current.current;
    if (prev && prev.id !== track.id) {
      commitRecord(prev, false);
      backStack.current.push(prev);
    }
    const list = q && q.length ? q : [track];
    const at = Math.max(0, list.findIndex(t => t.id === track.id));
    setQueue(list); setIndex(at);
    void loadAndPlay(list[at] || track);
  }, [commitRecord, loadAndPlay]);

  const playQueueAt = useCallback((i: number) => {
    const { queue: q, current: cur } = stateRef.current;
    const t = q[i]; if (!t) return;
    if (cur && cur.id !== t.id) { commitRecord(cur, false); backStack.current.push(cur); }
    setIndex(i);
    void loadAndPlay(t);
  }, [commitRecord, loadAndPlay]);

  const nextTrack = useCallback(async (manual = true) => {
    const st = stateRef.current;
    const cur = st.current;
    if (cur) { commitRecord(cur, !manual); backStack.current.push(cur); }
    let nextIndex = st.index + 1;
    if (st.shuffle && st.queue.length > 1) {
      do { nextIndex = Math.floor(Math.random() * st.queue.length); } while (nextIndex === st.index);
    }
    if (nextIndex >= st.queue.length) {
      // Очередь кончилась: у слушателя с историей — умные рекомендации по вкусу,
      // у новичка — продолжение популярного чарта (не случайный поиск).
      const queries = recommendationQueries(historyRef.current, cur || undefined);
      const found: Track[] = [...await getTrending(24).catch(() => [] as Track[])];
      for (const q of queries) {
        try { found.push(...await searchTracks(q, 15)); } catch { /* noop */ }
      }
      const similar = hasTaste(historyRef.current)
        ? rankSimilar(found, historyRef.current, 12)
        : rankPopular(found, historyRef.current, 12);
      const fresh = similar.filter(t => t.id !== cur?.id);
      if (fresh.length) {
        setQueue(fresh); setIndex(0);
        void loadAndPlay(fresh[0]);
        return;
      }
      setPlaying(false);
      return;
    }
    setIndex(nextIndex);
    void loadAndPlay(st.queue[nextIndex]);
  }, [commitRecord, loadAndPlay]);

  const prevTrack = useCallback(() => {
    if (audio.currentTime > 10) { audio.currentTime = 0; return; }
    const st = stateRef.current;
    const back = backStack.current.pop();
    if (st.current) commitRecord(st.current, false);
    const target = back || st.queue[st.index - 1];
    if (!target) { audio.currentTime = 0; return; }
    const at = st.queue.findIndex(t => t.id === target.id);
    if (at >= 0) setIndex(at); else setQueue([target, ...st.queue]), setIndex(0);
    void loadAndPlay(target);
  }, [audio, commitRecord, loadAndPlay]);

  const toggle = useCallback(() => {
    if (!stateRef.current.current) return;
    if (audio.paused) {
      const res: any = audio.play();
      if (res && typeof res.catch === 'function') {
        res.then(() => { setPlaying(true); setBlocked(false); pendingPlay.current = false; })
           .catch(() => { pendingPlay.current = true; setBlocked(true); });
      } else { setPlaying(true); setBlocked(false); pendingPlay.current = false; }
    } else { audio.pause(); setPlaying(false); }
  }, [audio]);

  const seek = useCallback((sec: number) => { audio.currentTime = sec; setPosition(sec); }, [audio]);
  const setVolume = useCallback((v: number) => { setVolumeState(v); audio.volume = v; }, [audio]);

  // События аудиодвижка
  useEffect(() => {
    const onTime = () => {
      setPosition(audio.currentTime || 0);
      if (!countedRef.current && audio.currentTime >= 30) countedRef.current = true;
    };
    const onMeta = () => setDuration(audio.duration && isFinite(audio.duration) ? audio.duration : (current?.duration || 0));
    const onEnd = () => {
      const st = stateRef.current;
      if (st.repeatOne && st.current) {
        // Repeat One: повтор текущего трека, засчитываем завершённое прослушивание
        commitRecord(st.current, true);
        audio.currentTime = 0;
        playStartedAt.current = Date.now();
        void audio.play();
        return;
      }
      void nextTrack(false);
    };
    const onErr = () => setError('Ошибка потока: источник недоступен или API изменил схему ответа.');
    audio.addEventListener('timeupdate', onTime);
    audio.addEventListener('loadedmetadata', onMeta);
    audio.addEventListener('ended', onEnd);
    audio.addEventListener('error', onErr);
    return () => {
      audio.removeEventListener('timeupdate', onTime);
      audio.removeEventListener('loadedmetadata', onMeta);
      audio.removeEventListener('ended', onEnd);
      audio.removeEventListener('error', onErr);
    };
  }, [audio, commitRecord, nextTrack, current?.duration]);

  // Разблокировка автоплея по первому жесту (клик/клавиша) после отказа браузера
  useEffect(() => {
    const unlock = () => {
      if (!pendingPlay.current || !audio.paused || !stateRef.current.current) return;
      pendingPlay.current = false;
      const res: any = audio.play();
      if (res && typeof res.catch === 'function') {
        res.then(() => { setPlaying(true); setBlocked(false); })
           .catch(() => { pendingPlay.current = true; setBlocked(true); });
      } else { setPlaying(true); setBlocked(false); }
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, [audio]);

  // Media Session handlers (системные клавиши)
  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.setActionHandler('play', toggle);
    navigator.mediaSession.setActionHandler('pause', toggle);
    navigator.mediaSession.setActionHandler('nexttrack', () => void nextTrack(true));
    navigator.mediaSession.setActionHandler('previoustrack', prevTrack);
    navigator.mediaSession.setActionHandler('seekto', (d: any) => { if (typeof d.seekTime === 'number') seek(d.seekTime); });
  }, [toggle, nextTrack, prevTrack, seek]);

  // Команды с Dynamic Island
  useEffect(() => onIslandCommand((cmd: IslandCommand) => {
    switch (cmd.type) {
      case 'toggle': toggle(); break;
      case 'next': void nextTrack(true); break;
      case 'prev': prevTrack(); break;
      case 'repeat': setRepeatOne(v => !v); break;
      case 'seek': seek(cmd.value); break;
      case 'open-main':
        window.focus();
        (window as any).__TAURI_INTERNALS__ && window.dispatchEvent(new CustomEvent('hopify:show-main'));
        break;
    }
  }), [toggle, nextTrack, prevTrack, seek]);

  // Трансляция состояния на остров (позиция — раз в секунду достаточно)
  useEffect(() => {
    broadcastState({
      track: current, playing, position: Math.floor(position),
      duration: Math.floor(duration || current?.duration || 0),
      repeatOne, shuffle, volume,
    });
  }, [current, playing, Math.floor(position), duration, repeatOne, shuffle, volume]);

  const removeFromQueue = useCallback((id: string) => {
    setQueue(q => {
      const at = q.findIndex(t => t.id === id);
      const next = q.filter(t => t.id !== id);
      if (at === index) { /* текущий не трогаем */ return q; }
      if (at >= 0 && at < index) setIndex(index - 1);
      return next;
    });
  }, [index]);

  const value: PlayerCtx = {
    current, queue, playing, position,
    duration: duration || current?.duration || 0,
    volume, repeatOne, shuffle, error, blocked,
    playTrack, playQueueAt, toggle,
    next: () => void nextTrack(true), prev: prevTrack, seek, setVolume,
    toggleRepeat: () => setRepeatOne(v => !v),
    toggleShuffle: () => setShuffle(v => !v),
    removeFromQueue,
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
