import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { PlayerProvider, usePlayer } from './player/PlayerContext';
import PlayerBar from './components/PlayerBar';
import SnowOverlay, { WinterCard } from './components/SnowOverlay';
import IslandView from './components/IslandView';
import { Avatar, Equalizer, ExplicitMark, Icon, TagBadge, TrackCover, fmtDurationLabel, fmtTime } from './components/ui';
import type { Account, DonationRequest, PlayRecord, Stats, TagId, Track } from './lib/types';
import { emptyStats } from './lib/types';
import {
  addDonation, currentAccount, loadDB, logout, pushSearchHistory,
  recordPlay, registerAccount, resolveDonation, saveDB, setManualTag, type DB,
} from './lib/store';
import { allTagsOf, TAG_DEFS, tagDef } from './lib/tags';
import { getBrowse, getTrending, isMockForced, searchTracks, setMockForced, usingMock } from './lib/musicApi';
import { isRussianTrack, isVibeTrack } from './lib/recommendations';
import { backendEnabled, cloudSession, cloudSignIn, cloudSignOut, cloudSignUp, syncCurrentLocalProfile, syncServerEnabled, SYNC_URL } from './lib/backend';
import { APP_VERSION, formatVersion } from './lib/version';
import { applyOta, checkForUpdates, dismissVersion, dismissedVersion, ensureOtaDownload, fmtBytes, getOtaState, getUpdateState, handleNativeOta, otaKind, otaPostponed, postponeOta, resetOta, startUpdater, stopUpdater, subscribeOta, subscribeUpdates } from './lib/updater';
import { discordClientId, discordEnabledPref, maybeSendPresence, setDiscordClientId, setDiscordEnabledPref } from './lib/discord';
import { explicitMarksOn, setExplicitMarksOn } from './lib/explicit';
import { BG_TRACKS, bgEnabledPref, bgTrackPref, bgVolumePref, bgDuckPref, initBgMusic, onMainPlayingChange, setBgEnabled, setBgTrack, setBgVolume, setBgDuckMode, type BgDuckMode, type BgTrackId } from './lib/bgMusic';
import { BG_PRESETS, applyBgCustom, clearBgImage, getBgImage, loadBgCustom, resetBgCustom, saveBgCustom, setBgImageFromFile, type BgCustomState, type BgPresetId } from './lib/bgCustom';
import type { IslandCommand } from './lib/islandBus';

type View = 'home' | 'search' | 'queue' | 'profile' | 'donate' | 'settings' | 'updates';
type Theme = 'amoled' | 'dark' | 'light' | 'dynamic';

const DONATE_URL = 'https://donatty.com/hopify';
const SEEDS: Record<string, { primary: string; container: string; onPrimary: string }> = {
  'Зелёный (Hopify)': { primary: '#4ade80', container: '#14532d', onPrimary: '#052e16' },
  'Фиолетовый': { primary: '#c4b5fd', container: '#4c1d95', onPrimary: '#2e1065' },
  'Синий': { primary: '#93c5fd', container: '#1e3a8a', onPrimary: '#172554' },
  'Оранжевый': { primary: '#fdba74', container: '#7c2d12', onPrimary: '#431407' },
  'Розовый': { primary: '#f9a8d4', container: '#831843', onPrimary: '#500724' },
};

function useDBState() {
  const [db, setDb] = useState<DB>(() => loadDB());
  const refresh = useCallback(() => setDb(loadDB()), []);
  return { db, setDb, refresh };
}

export default function App() {
  const { db, refresh } = useDBState();
  const account = currentAccount(db);
  const stats: Stats = db.statsByAccount[account.id] || emptyStats();
  const history: PlayRecord[] = db.historyByAccount[account.id] || [];

  const [theme, setTheme] = useState<Theme>(() => (localStorage.getItem('hopify:theme') as Theme) || 'amoled');
  const [seed, setSeed] = useState(() => localStorage.getItem('hopify:seed') || 'Зелёный (Hopify)');
  const [islandOn, setIslandOn] = useState(() => localStorage.getItem('hopify:island') !== '0');
  const [wtCheck, setWtCheck] = useState(() => localStorage.getItem('hopify:wt') === '1');
  const [mock, setMockState] = useState(isMockForced());

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('hopify:theme', theme);
    const root = document.documentElement.style;
    if (theme === 'dynamic' && SEEDS[seed]) {
      root.setProperty('--primary', SEEDS[seed].primary);
      root.setProperty('--primary-container', SEEDS[seed].container);
      root.setProperty('--on-primary', SEEDS[seed].onPrimary);
    } else { root.removeProperty('--primary'); root.removeProperty('--primary-container'); root.removeProperty('--on-primary'); }
  }, [theme, seed]);

  const onPlayRecord = useCallback((rec: PlayRecord) => {
    setDbNow(d => {
      const acc = currentAccount(d);
      recordPlay(d, acc.id, rec);
      return d;
    });
  }, []);

  // recordPlay пишет в localStorage и мутирует DB — перечитываем снапшот для React
  function setDbNow(fn: (d: DB) => DB) {
    const d = loadDB();
    fn(d);
    saveDB(d);
    refresh();
  }
  // expose для обработчиков ниже
  (window as any).__hopifyDb = { setDbNow, refresh };

  return (
    <PlayerProvider onPlayRecord={onPlayRecord} history={history}>
      <Shell
        db={db} account={account} stats={stats} history={history}
        theme={theme} setTheme={setTheme} seed={seed} setSeed={setSeed}
        islandOn={islandOn} setIslandOn={v => { setIslandOn(v); localStorage.setItem('hopify:island', v ? '1' : '0'); }}
        wtCheck={wtCheck} setWtCheck={v => { setWtCheck(v); localStorage.setItem('hopify:wt', v ? '1' : '0'); }}
        mock={mock} setMock={v => { setMockForced(v); setMockState(v); }}
        refresh={refresh}
      />
    </PlayerProvider>
  );
}

interface ShellProps {
  db: DB; account: Account; stats: Stats; history: PlayRecord[];
  theme: Theme; setTheme: (t: Theme) => void; seed: string; setSeed: (s: string) => void;
  islandOn: boolean; setIslandOn: (v: boolean) => void;
  wtCheck: boolean; setWtCheck: (v: boolean) => void;
  mock: boolean; setMock: (v: boolean) => void; refresh: () => void;
}

function Shell(props: ShellProps) {
  const [view, setView] = useState<View>('home');
  const [authOpen, setAuthOpen] = useState(false);
  // Стартовый экран выбора режима: показывается при первом входе и после выхода из профиля.
  // Выбор запоминается в localStorage 'hopify:entered' ('guest' или id профиля).
  const [gateDismissed, setGateDismissed] = useState(false);
  const gateOpen = !localStorage.getItem('hopify:entered') && !gateDismissed;
  const chooseGuest = () => { localStorage.setItem('hopify:entered', 'guest'); setGateDismissed(true); };
  const profileChosen = (id: string) => { localStorage.setItem('hopify:entered', id); setGateDismissed(true); };
  useEffect(() => {
    const onLogout = () => setGateDismissed(false);
    window.addEventListener('hopify:logged-out', onLogout);
    return () => window.removeEventListener('hopify:logged-out', onLogout);
  }, []);
  const [toast, setToast] = useState<string | null>(null);
  const player = usePlayer();

  // Система обновлений: проверка сервера каждые 20 секунд + тост при новой версии
  const updateState = useSyncExternalStore(subscribeUpdates, getUpdateState);
  const [dismissedVer, setDismissedVer] = useState<string | null>(() => dismissedVersion());
  const prevUpdateStatus = React.useRef<string>('idle');
  useEffect(() => {
    startUpdater();
    return () => stopUpdater();
  }, []);
  useEffect(() => {
    if (updateState.status === 'available' && updateState.manifest &&
        prevUpdateStatus.current !== 'available' &&
        updateState.manifest.version !== dismissedVer) {
      showToast(`Доступно обновление ${formatVersion(updateState.manifest.version)} — вкладка «Обновления»`);
    }
    prevUpdateStatus.current = updateState.status;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [updateState.status, updateState.manifest?.version]);
  const updateDot = updateState.status === 'available' && !!updateState.manifest &&
    updateState.manifest.version !== dismissedVer;

  // Автообновление: фоновая загрузка апдейта и перезапуск с применением
  const otaState = useSyncExternalStore(subscribeOta, getOtaState);
  useEffect(() => {
    (window as any).__hopifyOta = (kind: string, val: unknown) => handleNativeOta(kind, val);
  }, []);
  useEffect(() => {
    if (updateState.status === 'available' && updateState.manifest) {
      ensureOtaDownload(updateState.manifest);
    }
  }, [updateState.status, updateState.manifest?.version]);
  useEffect(() => {
    if (otaState.phase !== 'ready') return;
    showToast('Обновление скачано — перезапуск и применение через 5 секунд…');
    const t = setTimeout(() => { if (!otaPostponed()) applyOta(); }, 5000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [otaState.phase, otaState.version]);

  // Discord Rich Presence: что слушаем и прогресс трека (троттлинг внутри discord.ts)
  useEffect(() => {
    maybeSendPresence({
      track: player.current, playing: player.playing,
      position: player.position, duration: player.duration,
    });
  }, [player.current, player.playing, player.position, player.duration]);

  // Кастомный фон + фоновая музыка: старт при входе, приглушение за основным треком
  useEffect(() => { applyBgCustom(); initBgMusic(); }, []);
  useEffect(() => { onMainPlayingChange(player.playing); }, [player.playing]);

  const showToast = (msg: string) => { setToast(msg); setTimeout(() => setToast(null), 3200); };
  (window as any).__hopifyToast = showToast;

  // Пасхалка «Пиво»: если разрешено в настройках и запущен War Thunder (Tauri: tasklist через Rust-команду)
  useEffect(() => {
    if (!props.wtCheck) return;
    const id = setInterval(async () => {
      let running = false;
      try {
        const bridge = (window as any).hopifyDesktop;
        if (bridge?.checkWarThunder) running = await bridge.checkWarThunder();
        if (typeof (window as any).check_war_thunder === 'function') {
          try { running = await (window as any).check_war_thunder(); } catch { /* noop */ }
        }
        const tauri = (window as any).__TAURI_INTERNALS__;
        if (tauri && !running) {
          const { invoke } = await import('@tauri-apps/api/core');
          running = await invoke<boolean>('check_war_thunder');
        }
      } catch { /* в вебе детект недоступен */ }
      if (running) {
        const { setDbNow } = (window as any).__hopifyDb;
        setDbNow((d: DB) => {
          const acc = currentAccount(d);
          if (!acc.manualTags.includes('beer')) setManualTag(d, acc.id, 'beer', true);
          return d;
        });
        showToast('War Thunder замечен! Тег «Пиво» выдан 🍺');
      }
    }, 30000);
    return () => clearInterval(id);
  }, [props.wtCheck]);

  // Горячие клавиши: Space (не в инпуте), Ctrl+←/→
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement)?.isContentEditable;
      if (e.code === 'Space' && !typing) { e.preventDefault(); player.toggle(); }
      if (e.ctrlKey && e.key === 'ArrowRight') player.next();
      if (e.ctrlKey && e.key === 'ArrowLeft') player.prev();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [player]);

  const nav: { id: View; label: string; icon: string }[] = [
    { id: 'home', label: 'Главная', icon: 'home' },
    { id: 'search', label: 'Поиск', icon: 'search' },
    { id: 'queue', label: 'Очередь', icon: 'queue_music' },
    { id: 'profile', label: 'Профиль', icon: 'account_circle' },
    { id: 'donate', label: 'Донат', icon: 'volunteer_activism' },
    { id: 'settings', label: 'Настройки', icon: 'settings' },
    { id: 'updates', label: 'Обновления', icon: 'system_update' },
  ];

  // Десктопный мост: WebView2-хост (bind desktop_cmd) или Electron (preload hopifyDesktop)
  const desktopCmd = (c: string) => {
    const w = window as any;
    if (typeof w.desktop_cmd === 'function') { w.desktop_cmd(c); return; }
    w.hopifyDesktop?.cmd?.(c);
  };
  const isDesktopApp = typeof (window as any).desktop_cmd === 'function' || !!(window as any).hopifyDesktop;
  const onTitlebarMouseDown = (e: React.MouseEvent) => {
    if (!isDesktopApp) return;
    if ((e.target as HTMLElement).closest('button')) return;
    if (e.detail === 2) desktopCmd('maximize'); else desktopCmd('drag');
  };

  const islandCommand = (c: IslandCommand) => {
    switch (c.type) {
      case 'toggle': player.toggle(); break;
      case 'next': player.next(); break;
      case 'prev': player.prev(); break;
      case 'repeat': player.toggleRepeat(); break;
      case 'shuffle': player.toggleShuffle(); break;
      case 'seek': player.seek(c.value); break;
      case 'open-main': window.focus(); break;
    }
  };

  return (
    <div className="app">
      <header className="topnav" onMouseDown={onTitlebarMouseDown}>
        <div className="logo" onClick={() => setView('home')}>
          <img src="/icons/icon.png" width="38" height="38" alt="Hopify" />
          <div className="logo-name">Hopify</div>
        </div>
        <nav className="topnav-tabs">
          {nav.map(n => (
            <button key={n.id} className={`topnav-item ${view === n.id ? 'active' : ''}`} onClick={() => setView(n.id)}>
              {n.label}{n.id === 'updates' && updateDot && <span className="nav-dot" title="Доступно обновление" />}
            </button>
          ))}
        </nav>
        <div className="topnav-actions">
          {usingMock && <span className="mock-badge" data-tip="API недоступен — включён мок-режим с демо-треками. Лечится в Настройках или переменной VITE_MUSIC_API_BASE."><Icon name="science" size={16} /> мок-API</span>}
          <button className="icon-btn" title="Dynamic Island" onClick={() => props.setIslandOn(!props.islandOn)}>
            <Icon name="picture_in_picture_alt" filled={props.islandOn} />
          </button>
          <button className="profile-chip" onClick={() => setView('profile')}>
            <Avatar seed={props.account.avatarSeed} nick={props.account.nick} size={32} />
            <span className="pc-meta"><b>{props.account.nick}</b><small>{props.account.role === 'owner' ? 'Владелец' : props.account.provider === 'guest' ? 'гость' : 'локальный профиль'}</small></span>
          </button>
          <button className="tonal-btn" onClick={() => setAuthOpen(true)}>
            <Icon name={props.account.provider === 'guest' ? 'login' : 'manage_accounts'} size={19} />
            {props.account.provider === 'guest' ? 'Профили' : 'Сменить'}
          </button>
          {isDesktopApp && (
            <div className="window-controls">
              <button title="Свернуть" onClick={() => desktopCmd('minimize')}><Icon name="remove" size={18} /></button>
              <button title="Развернуть" onClick={() => desktopCmd('maximize')}><Icon name="crop_square" size={16} /></button>
              <button className="win-close" title="Закрыть" onClick={() => desktopCmd('close')}><Icon name="close" size={19} /></button>
            </div>
          )}
        </div>
      </header>

      <main className="main">
        {view === 'home' && <HomeView goSearch={() => setView('search')} />}
        {view === 'search' && <SearchView db={props.db} refresh={props.refresh} />}
        {view === 'queue' && <QueueView />}
        {view === 'profile' && <ProfileView {...props} openAuth={() => setAuthOpen(true)} showToast={showToast} />}
        {view === 'donate' && <DonateView {...props} showToast={showToast} />}
        {view === 'settings' && <SettingsView {...props} />}
        {view === 'updates' && <UpdatesView onDismiss={v => { dismissVersion(v); setDismissedVer(v); }} />}
      </main>

      {props.islandOn && !isDesktopApp && (
        <div className="island-overlay">
          <IslandView
            state={{
              track: player.current, playing: player.playing, position: Math.floor(player.position),
              duration: Math.floor(player.duration), repeatOne: player.repeatOne,
              shuffle: player.shuffle, volume: player.volume,
            }}
            onCommand={islandCommand}
          />
        </div>
      )}

      <PlayerBar />
      {authOpen && <AuthModal close={() => setAuthOpen(false)} refresh={props.refresh} showToast={showToast} onChosen={profileChosen} />}
      {gateOpen && (
        <EntryGate
          hasAccounts={props.db.accounts.length > 0}
          onGuest={chooseGuest}
          onRegister={() => setAuthOpen(true)}
        />
      )}
      <SnowOverlay />
      {toast && <div className="toast"><Icon name="check_circle" filled size={19} />{toast}</div>}
    </div>
  );
}

/* ---------------- Главная ---------------- */
function HomeView({ goSearch }: { goSearch: () => void }) {
  const player = usePlayer();
  const [trending, setTrending] = useState<Track[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    getTrending(24)
      .then(t => { if (alive) setTrending(t); })
      .catch(() => {})
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, []);

  const playFrom = (list: Track[], t: Track) => player.playTrack(t, list);

  return (
    <div className="view fade">
      <section className="hero hero-big">
        {player.current ? (
          <>
            <div className="hero-eyebrow"><Icon name="graphic_eq" size={18} /> сейчас играет</div>
            <h1 className="hero-title">{player.current.title} <ExplicitMark track={player.current} /></h1>
            <div className="hero-artist">{player.current.artist}</div>
            <div className="hero-progress-row">
              <div className="hero-pill">
                <span className="hero-pct">{player.duration > 0 ? Math.round((player.position / player.duration) * 100) : 0} %</span>
                <span className="hero-seek">
                  <input type="range" min={0} max={Math.max(1, player.duration)} step={0.1} value={player.position}
                    onChange={e => player.seek(Number(e.target.value))}
                    style={{ '--p': `${player.duration > 0 ? (player.position / player.duration) * 100 : 0}%` } as any} />
                </span>
                <span className="hero-left">−{fmtTime(Math.max(0, player.duration - player.position))}</span>
              </div>
              <button className="hero-toggle" onClick={player.toggle} title="Play / Pause">
                <Icon name={player.playing ? 'pause' : 'play_arrow'} filled size={30} />
              </button>
              <button className="hero-toggle ghost" onClick={player.next} title="Следующий трек">
                <Icon name="skip_next" filled size={26} />
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="hero-eyebrow"><Icon name="graphic_eq" size={18} /> музыкальный плеер · material 3</div>
            <h1 className="hero-title">С возвращением<br />в Hopify</h1>
            <p className="hero-sub">Главные хиты сейчас — в чарте ниже. Нажми на трек, чтобы послушать.</p>
            <div className="hero-progress-row">
              <button className="filled-btn big-link" onClick={goSearch}><Icon name="search" size={19} />Найти музыку</button>
            </div>
          </>
        )}
      </section>

      {loading && <div className="loading"><span className="spinner" />Загружаем чарт…</div>}

      {!loading && trending.length > 0 && (
        <section>
          <h2 className="sec-title"><Icon name="trending_up" filled />Сейчас в тренде</h2>
          <div className="track-list">
            {trending.map((t, i) => (
              <TrackRow key={t.id} track={t} num={i + 1}
                onPlay={() => playFrom(trending, t)} active={player.current?.id === t.id} playing={player.playing} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
export function TrackRow({ track, num, onPlay, active, playing, right, onRemove }: {
  track: Track; num?: number; onPlay: () => void; active?: boolean; playing?: boolean;
  right?: React.ReactNode; onRemove?: () => void;
}) {
  return (
    <div className={`track-row ${active ? 'active' : ''}`} onDoubleClick={onPlay}>
      <span className="row-num">{num ?? ''}</span>
      <button className="row-cover" onClick={onPlay}><TrackCover track={track} size={44} /></button>
      <div className="row-meta" onClick={onPlay}>
        <div className="row-title">{track.title} <ExplicitMark track={track} /> {active && <Equalizer playing={!!playing} />}</div>
        <div className="row-artist">{track.artist} {track.album ? `· ${track.album}` : ''}</div>
      </div>
      <span className="row-lang">{isRussianTrack(track) ? 'RU' : (track.language || '').toUpperCase().slice(0, 2)}</span>
      <span className="row-dur">{fmtDurationLabel(track)}</span>
      {right ?? (onRemove && <button className="icon-btn" onClick={onRemove} title="Убрать из очереди"><Icon name="remove" size={19} /></button>)}
      {!right && !onRemove && <button className="icon-btn" onClick={onPlay} title="Играть"><Icon name={active && playing ? 'pause' : 'play_arrow'} filled /></button>}
    </div>
  );
}

/* ---------------- Поиск ---------------- */
function SearchView({ db, refresh }: { db: DB; refresh: () => void }) {
  const player = usePlayer();
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Track[]>([]);
  const [loading, setLoading] = useState(false);
  const [browse, setBrowse] = useState<Track[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => { getBrowse(18).then(setBrowse).catch(() => {}); }, []);

  const run = (query: string) => {
    setQ(query);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      const queryTrim = query.trim();
      if (!queryTrim) { setResults([]); return; }
      setLoading(true);
      const res = await searchTracks(queryTrim, 30);
      setResults(res);
      setLoading(false);
      const d = loadDB(); pushSearchHistory(d, queryTrim); refresh();
    }, 600); // дебаунс
  };

  const list = q.trim() ? results : browse;
  return (
    <div className="view fade">
      <div className="search-box">
        <Icon name="search" />
        <input value={q} placeholder="Поиск треков, артистов, альбомов…" onChange={e => run(e.target.value)} autoFocus />
        {q && <button className="icon-btn" onClick={() => run('')}><Icon name="close" size={19} /></button>}
      </div>
      {db.searchHistory.length > 0 && (
        <div className="chips">
          <span className="chips-label"><Icon name="history" size={16} />Недавние:</span>
          {db.searchHistory.map(h => <button key={h} className="chip" onClick={() => run(h)}>{h}</button>)}
        </div>
      )}
      {loading && <div className="loading"><span className="spinner" />Ищем…</div>}
      <h2 className="sec-title">{q.trim() ? `Результаты: «${q}»` : 'Может понравиться'}</h2>
      <div className="track-list">
        {list.map((t, i) => <TrackRow key={t.id} track={t} num={i + 1} onPlay={() => player.playTrack(t, list)} active={player.current?.id === t.id} playing={player.playing} />)}
        {!loading && list.length === 0 && <div className="empty">Ничего не нашлось. Попробуй другой запрос.</div>}
      </div>
    </div>
  );
}

/* ---------------- Очередь ---------------- */
function QueueView() {
  const player = usePlayer();
  const [, force] = useState(0);
  return (
    <div className="view fade">
      <h2 className="sec-title"><Icon name="queue_music" filled />Очередь воспроизведения ({player.queue.length})</h2>
      {player.queue.length === 0 && <div className="empty">Очередь пуста — включи трек из поиска или главной.</div>}
      <div className="track-list">
        {player.queue.map((t, i) => (
          <TrackRow key={`${t.id}-${i}`} track={t} num={i + 1}
            active={player.current?.id === t.id} playing={player.playing}
            onPlay={() => player.playQueueAt(i)}
            onRemove={() => { player.removeFromQueue(t.id); force(x => x + 1); }}
          />
        ))}
      </div>
      <p className="hint-text"><Icon name="info" size={16} />Когда очередь закончится, Hopify сам подберёт следующее похожее по вкусу. Prev идёт назад по истории прослушанного.</p>
    </div>
  );
}

/* ---------------- Профиль ---------------- */
function ProfileView(props: ShellProps & { openAuth: () => void; showToast: (m: string) => void }) {
  const { account, stats, history, db } = props;
  const tags = allTagsOf(account, stats);
  const isOwner = account.role === 'owner';
  const pending = db.donations.filter(d => d.status === 'pending');

  const ownerToggle = (targetId: string, tag: TagId, on: boolean) => {
    const { setDbNow } = (window as any).__hopifyDb;
    setDbNow((d: DB) => { setManualTag(d, targetId, tag, on); return d; });
    props.showToast(on ? `Тег «${tagDef(tag).label}» выдан` : `Тег «${tagDef(tag).label}» снят`);
  };

  return (
    <div className="view fade">
      <section className="profile-head">
        <Avatar seed={account.avatarSeed} nick={account.nick} size={96} />
        <div>
          <h1>{account.nick} {isOwner && <span className="owner-crown" data-tip={tagDef('owner').hint}><Icon name="crown" filled size={24} />Владелец</span>}</h1>
          <p className="muted">{account.email || (account.provider === 'guest' ? 'Гостевой профиль' : 'Локальный профиль')} · {account.provider === 'guest' ? 'гость' : 'локальный профиль'} · с {new Date(account.createdAt).toLocaleDateString('ru-RU')}</p>
          <div className="tags-row">
            {tags.length ? tags.map(id => <TagBadge key={id} id={id} />) : <span className="muted">Тегов пока нет — слушай музыку, и они появятся сами.</span>}
          </div>
        </div>
        <div className="profile-actions">
          {account.provider === 'guest'
            ? <button className="filled-btn" onClick={props.openAuth}><Icon name="login" size={19} />Войти / зарегистрироваться</button>
            : <button className="tonal-btn" onClick={() => { const d = loadDB(); logout(d); localStorage.removeItem('hopify:entered'); props.refresh(); window.dispatchEvent(new CustomEvent('hopify:logged-out')); props.showToast('Вы вышли из аккаунта'); }}><Icon name="logout" size={19} />Выйти</button>}
        </div>
      </section>

      <section className="stat-grid">
        <StatCard icon="library_music" value={stats.listened} label="Всего прослушано" sub="засчитано от 30 секунд" />
        <StatCard icon="flag" value={stats.russian} label="Треков из РФ" sub="цель тега «Русский»: 50" />
        <StatCard icon="water_waves" value={stats.vibe} label="Вайб-треков" sub="цель тега «Вайб»: 50" />
        <StatCard icon="volunteer_activism" value={`${stats.donorTotal} ₽`} label="Донатов подтверждено" sub="Спасибо! от 10 ₽ · Донатер от 100 ₽" />
        <StatCard icon="history" value={history.length} label="Записей в истории" sub={`лучшая серия без скипов: ${stats.bestStreak}`} />
        <StatCard icon="repeat_one" value={Object.values(stats.perTrack).sort((a, b) => b - a)[0] || 0} label="Макс. повторов трека" sub="для «Однолюба» нужно 30" />
      </section>

      <section className="card">
        <h3><Icon name="military_tech" /> Все теги Hopify</h3>
        <p className="muted">Наведи курсор на тег — увидишь условие выдачи.</p>
        <div className="tags-row big">
          {TAG_DEFS.map(d => <TagBadge key={d.id} id={d.id} />)}
        </div>
      </section>

      {isOwner && (
        <section className="card owner-panel">
          <h3><Icon name="crown" filled />Панель владельца</h3>
          <p className="muted">Ручная выдача тегов и подтверждение донатов. Первый зарегистрированный аккаунт получает роль owner автоматически.</p>
          {db.accounts.map(acc => (
            <div key={acc.id} className="owner-row">
              <Avatar seed={acc.avatarSeed} nick={acc.nick} size={34} />
              <b>{acc.nick}</b><span className="muted">{acc.role}</span>
              <label className="switch"><input type="checkbox" checked={acc.manualTags.includes('beer')} onChange={e => ownerToggle(acc.id, 'beer', e.target.checked)} />Пиво</label>
              <label className="switch"><input type="checkbox" checked={acc.manualTags.includes('rich')} onChange={e => ownerToggle(acc.id, 'rich', e.target.checked)} />Богатый</label>
            </div>
          ))}
          <h4>Заявки на подтверждение донатов</h4>
          {pending.length === 0 && <p className="muted">Ожидающих заявок нет.</p>}
          {pending.map(d => (
            <div key={d.id} className="owner-row">
              <b>{d.nick}</b><span>{d.amount} ₽</span><span className="muted">{d.comment || '— компонент'}</span>
              <button className="filled-btn small" onClick={() => { const { setDbNow } = (window as any).__hopifyDb; setDbNow((x: DB) => { resolveDonation(x, d.id, true); return x; }); props.showToast(`Донат ${d.amount} ₽ подтверждён — теги начислены`); }}>Подтвердить</button>
              <button className="text-btn" onClick={() => { const { setDbNow } = (window as any).__hopifyDb; setDbNow((x: DB) => { resolveDonation(x, d.id, false); return x; }); }}>Отклонить</button>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

function StatCard({ icon, value, label, sub }: { icon: string; value: React.ReactNode; label: string; sub?: string }) {
  return (
    <div className="stat-card"><div className="stat-icon"><Icon name={icon} filled /></div>
      <div className="stat-value">{value}</div><div className="stat-label">{label}</div>{sub && <div className="stat-sub">{sub}</div>}</div>
  );
}

/* ---------------- Донат ---------------- */
function DonateView(props: ShellProps & { showToast: (m: string) => void }) {
  const [amount, setAmount] = useState(100);
  const [comment, setComment] = useState('');
  const mine = props.db.donations.filter(d => d.accountId === props.account.id);

  const presets = [10, 50, 100, 250, 500];
  const submit = () => {
    const req: DonationRequest = {
      id: `don-${Date.now()}`, accountId: props.account.id, nick: props.account.nick,
      amount: Math.max(1, Math.round(amount)), comment: comment.trim(),
      status: 'pending', createdAt: Date.now(),
    };
    const { setDbNow } = (window as any).__hopifyDb;
    setDbNow((d: DB) => { addDonation(d, req); return d; });
    props.showToast('Заявка отправлена владельцу на подтверждение');
    setComment('');
  };

  return (
    <div className="view fade">
      <section className="hero donate-hero">
        <div className="donate-emoji"><Icon name="volunteer_activism" size={54} filled /></div>
        <div>
          <h1>Поддержи Hopify</h1>
          <p>Донаты помогают оплачивать серверы и развивать плеер. После перевода заполни форму ниже — владелец подтвердит, и теги донатера придут автоматически.</p>
          <a className="filled-btn big-link" href={DONATE_URL} target="_blank" rel="noreferrer">
            <Icon name="open_in_new" size={19} />Открыть donatty.com/hopify
          </a>
        </div>
      </section>

      <div className="donate-tiers">
        <div className="tier" data-tip="Выдан за донат в размере 10+ рублей"><TagBadge id="thanks" /><p>от 10 ₽</p></div>
        <div className="tier" data-tip="Выдан за донат в размере 100+ рублей"><TagBadge id="donater" /><p>от 100 ₽</p></div>
        <div className="tier" data-tip="Лично от владельца: тигр лев, спасибо!"><TagBadge id="rich" /><p>выдаёт владелец лично</p></div>
      </div>

      <section className="card narrow">
        <h3>Проверка доната</h3>
        <p className="muted">Переведи сумму на donatty, затем оставь заявку. Автовебхук при подключении Donatty заменит ручное подтверждение — см. README, раздел «Донаты».</p>
        <label className="field">Сумма, ₽
          <div className="chips">{presets.map(v => <button key={v} className={`chip ${amount === v ? 'sel' : ''}`} onClick={() => setAmount(v)}>{v} ₽</button>)}</div>
          <input type="number" min={1} value={amount} onChange={e => setAmount(Number(e.target.value))} />
        </label>
        <label className="field">Комментарий / ник платежа
          <input value={comment} placeholder="Например: перевёл с карты •• 1234" onChange={e => setComment(e.target.value)} />
        </label>
        <button className="filled-btn" onClick={submit} disabled={!amount || amount < 1}><Icon name="send" size={19} />Отправить заявку</button>
      </section>

      {mine.length > 0 && (
        <section className="card narrow">
          <h3>Мои заявки</h3>
          {mine.map(d => (
            <div key={d.id} className="owner-row"><b>{d.amount} ₽</b><span className="muted">{new Date(d.createdAt).toLocaleString('ru-RU')}</span>
              <span className={`status ${d.status}`}>{d.status === 'pending' ? 'Ожидает подтверждения' : d.status === 'approved' ? 'Подтверждено' : 'Отклонено'}</span></div>
          ))}
        </section>
      )}
    </div>
  );
}

/* ---------------- Настройки ---------------- */
function CloudCard() {
  const [session, setSession] = useState(cloudSession());
  const [email, setEmail] = useState('');
  const [pass, setPass] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  if (syncServerEnabled && !backendEnabled) {
    const doSyncOwn = async () => {
      setBusy(true); setStatus('');
      try {
        const ok = await syncCurrentLocalProfile();
        setStatus(ok ? 'Профиль синхронизирован со своим сервером ✅' : 'Ошибка: сервер не принял профиль (проверь, что Hopify Sync запущен)');
      } catch (e: any) { setStatus(`Ошибка: ${e?.message || e}`); }
      finally { setBusy(false); }
    };
    return (
      <>
        <p className="muted">Подключён <b>свой сервер Hopify Sync</b>: <code>{SYNC_URL}</code>. Профиль заливается туда при создании/смене локального профиля и по кнопке ниже. Бесплатные хостинги засыпают после недели тишины — будильник `.github/workflows/keepalive.yml` пингует сервер каждые 3 дня (задай Variables → SYNC_URL, см. server/sync/README.md).</p>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button className="tonal-btn" onClick={() => void doSyncOwn()} disabled={busy}><Icon name="cloud_sync" size={18} />Синхронизировать профиль</button>
        </div>
        {status && <p className="muted">{status}</p>}
      </>
    );
  }

  if (!backendEnabled) {
    return (
      <p className="muted">
        Не подключено: профили живут только на этом устройстве. Чтобы пользователи хранились на бесплатном
        приватном сервере, есть два пути:
        <br />1) <b>Свой сервер Hopify Sync</b> (код в <code>server/sync</code>, запускается одной командой) —
        впиши в <code>.env</code> <code>VITE_SYNC_URL</code> и пересобери. Будильник от сна зашит в GitHub Actions.
        <br />2) <b>Supabase</b>: создай проект на <b>supabase.com</b> (Free: 500 МБ БД, 50 000 пользователей/мес,
        таблица защищена RLS), выполни SQL из <code>supabase/schema.sql</code>, впиши <code>VITE_SUPABASE_URL</code>
        и <code>VITE_SUPABASE_ANON_KEY</code> и пересобери. Нюанс: проект засыпает после недели без активности.
      </p>
    );
  }

  const act = async (fn: () => Promise<unknown>, okMsg: string) => {
    setBusy(true); setStatus('');
    try { await fn(); setSession(cloudSession()); setStatus(okMsg); }
    catch (e: any) { setStatus(`Ошибка: ${e?.message || e}`); }
    finally { setBusy(false); }
  };
  const doSync = () => act(async () => {
    const ok = await syncCurrentLocalProfile();
    if (!ok) throw new Error('нечего синхронизировать (нет активного профиля)');
  }, 'Профиль синхронизирован с облаком ✅');

  if (session) {
    return (
      <>
        <p className="muted">Облачный вход: <b>{session.email}</b>. Текущий профиль заливается в облако при создании/смене локального профиля и по кнопке:</p>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button className="tonal-btn" onClick={doSync} disabled={busy}><Icon name="cloud_sync" size={18} />Синхронизировать профиль</button>
          <button className="text-btn" onClick={() => act(async () => cloudSignOut(), 'Вы вышли из облачного аккаунта')} disabled={busy}>Выйти из облака</button>
        </div>
        {status && <p className="muted">{status}</p>}
      </>
    );
  }
  return (
    <>
      <label className="field">Email<input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="username" /></label>
      <label className="field">Пароль<input type="password" value={pass} onChange={e => setPass(e.target.value)} placeholder="••••••••" autoComplete="current-password" onKeyDown={e => e.key === 'Enter' && void act(() => cloudSignIn(email.trim(), pass), 'Вы вошли в облачный аккаунт ✅')} /></label>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <button className="filled-btn" onClick={() => void act(() => cloudSignIn(email.trim(), pass), 'Вы вошли в облачный аккаунт ✅')} disabled={busy || !email || !pass}><Icon name="login" size={18} />Войти</button>
        <button className="tonal-btn" onClick={() => void act(() => cloudSignUp(email.trim(), pass), 'Аккаунт создан, вы вошли ✅')} disabled={busy || !email || !pass}><Icon name="person_add" size={18} />Регистрация</button>
      </div>
      {status && <p className="muted">{status}</p>}
      <p className="muted">Облако нужно только для синхронизации между устройствами: локальная работа продолжается, даже если сервер недоступен.</p>
    </>
  );
}

/* ---------------- Обновления ---------------- */
function UpdatesView({ onDismiss }: { onDismiss: (v: string) => void }) {
  const st = useSyncExternalStore(subscribeUpdates, getUpdateState);
  const ota = useSyncExternalStore(subscribeOta, getOtaState);
  const [, force] = useState(0);
  useEffect(() => {
    const id = setInterval(() => force(x => x + 1), 1000); // живой «N сек назад»
    return () => clearInterval(id);
  }, []);
  const m = st.manifest;
  const ago = st.lastChecked ? Math.max(0, Math.floor((Date.now() - st.lastChecked) / 1000)) : null;

  return (
    <div className="view fade">
      <section className="card">
        <h3><Icon name="system_update" />Обновления Hopify</h3>
        <p className="muted">
          У тебя установлена версия <b>{formatVersion(APP_VERSION)}</b> ({APP_VERSION}).
          Приложение само проверяет сервер обновлений каждые 20 секунд — вручную можно кнопкой ниже.
          {ago !== null && <> Последняя проверка: {ago === 0 ? 'только что' : `${ago} сек назад`}.</>}
        </p>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button className="tonal-btn" onClick={() => void checkForUpdates(true)} disabled={st.status === 'checking'}>
            <Icon name="refresh" size={18} />{st.status === 'checking' ? 'Проверяем…' : 'Проверить сейчас'}
          </button>
        </div>
      </section>

      {st.status === 'checking' && !m && (
        <div className="loading"><span className="spinner" />Спрашиваем сервер обновлений…</div>
      )}

      {st.status === 'error' && (
        <section className="card">
          <h3><Icon name="cloud_off" />Не удалось проверить обновления</h3>
          <p className="muted">Сервер обновлений недоступен ({st.error || 'ошибка сети'}). Попробуй позже — приложение само повторит через 20 секунд.</p>
        </section>
      )}

      {st.status === 'latest' && m && (
        <section className="card">
          <h3><Icon name="check_circle" filled />Установлена последняя версия</h3>
          <p className="muted">Hopify {formatVersion(m.version)} — самая свежая сборка. Обновления появятся здесь автоматически, как только выйдут.</p>
        </section>
      )}

      {st.status === 'available' && m && (
        <section className="card upd-available">
          <h3><Icon name="new_releases" filled />Доступно обновление: {formatVersion(m.version)}</h3>
          <p className="muted">
            Версия {m.version}{m.publishedAt ? ` · опубликована ${m.publishedAt}` : ''}
            {m.channel ? ` · канал ${m.channel}` : ''}
          </p>
          <div className="upd-sizes">
            <span><Icon name="desktop_windows" size={18} />Десктопная версия: <b>{fmtBytes(m.sizeDesktop)}</b></span>
            <span><Icon name="language" size={18} />Портативная версия: <b>{fmtBytes(m.sizePortable)}</b></span>
          </div>
          <h4 className="modal-sub">Что изменилось</h4>
          <ul className="upd-list">
            {m.changelog.map((c, i) => <li key={i}>{c}</li>)}
          </ul>
          {otaKind() !== 'manual' && ota.phase === 'downloading' && (
            <div style={{ margin: '12px 0' }}>
              <p className="muted">Скачиваем обновление автоматически… {ota.pct}%</p>
              <div className="upd-progress"><i style={{ width: `${Math.min(100, ota.pct)}%` }} /></div>
            </div>
          )}
          {otaKind() !== 'manual' && ota.phase === 'ready' && (
            <div style={{ margin: '12px 0' }}>
              <p className="muted">Обновление скачано. Приложение само перезапустится и применит его через несколько секунд{otaPostponed() ? ' — но вы отложили перезапуск, жмите кнопку ниже, когда удобно' : ''}.</p>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <button className="filled-btn" onClick={() => applyOta()}><Icon name="restart_alt" size={18} />Перезапустить и обновить сейчас</button>
                <button className="tonal-btn" onClick={() => postponeOta()}>Отложить</button>
              </div>
            </div>
          )}
          {otaKind() !== 'manual' && ota.phase === 'applying' && (
            <p className="muted">Применяем обновление — приложение перезапускается…</p>
          )}
          {otaKind() !== 'manual' && ota.phase === 'error' && (
            <div style={{ margin: '12px 0' }}>
              <p className="muted">Не удалось скачать обновление автоматически ({ota.error}). Можно скачать вручную ниже или повторить:</p>
              <button className="tonal-btn" onClick={() => { resetOta(); ensureOtaDownload(m); }}><Icon name="refresh" size={18} />Повторить загрузку</button>
            </div>
          )}
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <a className="filled-btn" href={m.downloads.desktop} target="_blank" rel="noreferrer">
              <Icon name="download" size={18} />Скачать десктопную ({fmtBytes(m.sizeDesktop)})
            </a>
            <a className="tonal-btn" href={m.downloads.portable} target="_blank" rel="noreferrer">
              <Icon name="download" size={18} />Скачать портативную ({fmtBytes(m.sizePortable)})
            </a>
            <button className="text-btn" onClick={() => onDismiss(m.version)}>Напомнить позже</button>
          </div>
          <p className="muted">В десктопной и портативной сборках обновление скачивается само (кнопки выше — запасной вариант ручной загрузки).</p>
        </section>
      )}
    </div>
  );
}

function DiscordCard() {
  const [clientId, setClientId] = useState(() => discordClientId());
  const [on, setOn] = useState(() => discordEnabledPref());
  return (
    <>
      <label className="switch big">
        <input type="checkbox" checked={on} onChange={e => { setOn(e.target.checked); setDiscordEnabledPref(e.target.checked); }} />
        Показывать в Discord, что слушаю
      </label>
      <label className="field">Discord Application ID
        <input type="text" placeholder="например, 123456789012345678" value={clientId}
          onChange={e => { setClientId(e.target.value); setDiscordClientId(e.target.value); }} />
      </label>
      <ol className="muted upd-list">
        <li>Зайди на <b>discord.com/developers/applications</b> → New Application → назови «Hopify».</li>
        <li>Слева General Information → скопируй <b>Application ID</b> и вставь в поле выше.</li>
        <li>Включи тумблер — в профиле Discord появятся название трека, артист и прогресс прослушивания.</li>
      </ol>
      <p className="muted">Rich Presence работает в десктопной сборке (Windows) при запущенном Discord. Application ID никогда не хранится открытым текстом — только в зашифрованном виде.</p>
    </>
  );
}

function ExplicitToggle() {
  const [on, setOn] = useState(() => explicitMarksOn());
  return (
    <label className="switch big">
      <input type="checkbox" checked={on} onChange={e => { setOn(e.target.checked); setExplicitMarksOn(e.target.checked); }} />
      Пометка «#» у треков с нецензурной лексикой
    </label>
  );
}

function SettingsView(props: ShellProps) {
  const themes: { id: Theme; label: string; desc: string; icon: string }[] = [
    { id: 'amoled', label: 'AMOLED', desc: 'Чистый чёрный, по умолчанию', icon: 'dark_mode' },
    { id: 'dark', label: 'Тёмная M3', desc: 'Классическая Material You тьма', icon: 'nights_stay' },
    { id: 'light', label: 'Светлая', desc: 'Светлая Material You', icon: 'light_mode' },
    { id: 'dynamic', label: 'Динамическая', desc: 'Цвет задаётся seed-оттенком ниже', icon: 'palette' },
  ];
  return (
    <div className="view fade">
      <section className="card">
        <h3><Icon name="palette" />Тема оформления</h3>
        <div className="theme-grid">
          {themes.map(t => (
            <button key={t.id} className={`theme-opt ${props.theme === t.id ? 'sel' : ''}`} onClick={() => props.setTheme(t.id)}>
              <Icon name={t.icon} filled size={28} /><b>{t.label}</b><small>{t.desc}</small>
            </button>
          ))}
        </div>
        {props.theme === 'dynamic' && (
          <div className="chips" style={{ marginTop: 14 }}>
            {Object.keys(SEEDS).map(s => <button key={s} className={`chip ${props.seed === s ? 'sel' : ''}`} onClick={() => { props.setSeed(s); localStorage.setItem('hopify:seed', s); }}>{s}</button>)}
          </div>
        )}
      </section>

      <BgCustomCard />
      <BgMusicCard />
      <WinterCard />

      <section className="card">
        <h3><Icon name="picture_in_picture_alt" />Dynamic Island</h3>
        <label className="switch big"><input type="checkbox" checked={props.islandOn} onChange={e => props.setIslandOn(e.target.checked)} />Показывать плавающий остров поверх приложения</label>
        <p className="muted">В десктопной сборке (Tauri) это отдельное прозрачное always-on-top окно по центру верхнего края монитора — island.html. В вебе нажми на остров или нажми сюда, чтобы раскрыть.</p>
      </section>

      <section className="card">
        <h3><Icon name="sports_bar" />Пасхалка «Пиво»</h3>
        <label className="switch big"><input type="checkbox" checked={props.wtCheck} onChange={e => props.setWtCheck(e.target.checked)} />Проверять запущенный War Thunder (только десктоп)</label>
        <p className="muted">В Tauri-сборке Rust-команда <code>check_war_thunder</code> смотрит список процессов Windows. В браузере детект недоступен — тег можно выдать только вручную владельцем.</p>
      </section>

      <section className="card">
        <h3><Icon name="sports_esports" />Discord Rich Presence</h3>
        <DiscordCard />
      </section>

      <section className="card">
        <h3><Icon name="science" />Музыкальный API</h3>
        <ExplicitToggle />
        <label className="switch big"><input type="checkbox" checked={props.mock} onChange={e => props.setMock(e.target.checked)} />Принудительный мок-режим (демо-треки)</label>
        <p className="muted">Источник: zade-music-api-dun.vercel.app (search / trending / browse). Если API недоступен или поменял схему — клиент сам уходит в мок и показывает бейдж «мок-API» в шапке. Базовый URL меняется в .env: VITE_MUSIC_API_BASE.</p>
      </section>

      <section className="card">
        <h3><Icon name="cloud" />Облачные аккаунты (Supabase)</h3>
        <CloudCard />
      </section>

      <section className="card">
        <h3><Icon name="keyboard" />Горячие клавиши</h3>
        <ul className="keys">
          <li><kbd>Space</kbd> — play / pause</li>
          <li><kbd>Ctrl</kbd>+<kbd>→</kbd> / <kbd>Ctrl</kbd>+<kbd>←</kbd> — следующий / предыдущий</li>
          <li>Системные медиа-клавиши (через Media Session API)</li>
        </ul>
      </section>
    </div>
  );
}

/* ---------------- Профили (локальные, без OAuth) ----------------
   Аккаунты Hopify хранятся на этом устройстве: создал профиль — он твой.
   Первый созданный профиль автоматически получает роль owner и бейдж «Владелец».
   Синхронизация между устройствами — опционально через Supabase (backend.ts). */
function AuthModal({ close, refresh, showToast, onChosen }: { close: () => void; refresh: () => void; showToast: (m: string) => void; onChosen?: (id: string) => void }) {
  const [nick, setNick] = useState('');
  const db = loadDB();
  const { setDbNow } = (window as any).__hopifyDb;

  const create = () => {
    const name = nick.trim() || 'Hopify User';
    let isOwner = false;
    let newId = '';
    setDbNow((d: DB) => {
      isOwner = d.accounts.length === 0;
      newId = registerAccount(d, name, 'local').id;
      return d;
    });
    if (newId) onChosen?.(newId);
    refresh(); close();
    void syncCurrentLocalProfile().catch(() => {});
    showToast(isOwner ? 'Добро пожаловать, Владелец! 👑 Первый аккаунт получает бейдж «Владелец»' : `Профиль «${name}» создан`);
  };

  const switchTo = (id: string, name: string) => {
    setDbNow((d: DB) => { d.sessionId = id; saveDB(d); return d; });
    onChosen?.(id);
    refresh(); close();
    void syncCurrentLocalProfile().catch(() => {});
    showToast(`Активный профиль: ${name}`);
  };

  return (
    <div className="modal-bg" onClick={close}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-head"><img src="/icons/icon.png" width="40" height="40" alt="" />
          <div><h2>Профили Hopify</h2><p className="muted">Локальные профили на этом устройстве — без серверов и OAuth. Первый профиль становится владельцем 👑</p></div>
          <button className="icon-btn" onClick={close}><Icon name="close" /></button>
        </div>

        <label className="field">Ник нового профиля
          <input value={nick} placeholder="Например, hop_fan" onChange={e => setNick(e.target.value)} onKeyDown={e => e.key === 'Enter' && create()} autoFocus />
        </label>
        <button className="filled-btn wide-btn" onClick={create}><Icon name="person_add" size={19} />Создать профиль</button>

        {db.accounts.length > 0 && (
          <>
            <h4 className="modal-sub">Существующие профили</h4>
            {db.accounts.map(acc => (
              <div key={acc.id} className="owner-row">
                <Avatar seed={acc.avatarSeed} nick={acc.nick} size={36} />
                <b>{acc.nick}</b>
                {acc.role === 'owner' && <TagBadge id="owner" />}
                {db.sessionId === acc.id
                  ? <span className="status approved">активен</span>
                  : <button className="text-btn" style={{ marginLeft: 'auto' }} onClick={() => switchTo(acc.id, acc.nick)}>Переключиться</button>}
              </div>
            ))}
          </>
        )}
        <p className="muted small-note">Профиль, история и статистика хранятся локально (localStorage). Если позже захочешь синхронизацию между устройствами — подключается Supabase в src/lib/backend.ts, интерфейс аккаунтов от этого не меняется.</p>
      </div>
    </div>
  );
}

/* ---------------- Стартовый экран: выбор режима (spring M3) ---------------- */
function EntryGate({ hasAccounts, onGuest, onRegister }: {
  hasAccounts: boolean; onGuest: () => void; onRegister: () => void;
}) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [bgm, setBgm] = useState(() => bgEnabledPref());
  const toggleBgm = () => { const v = !bgm; setBgm(v); void setBgEnabled(v); };

  // Реактивность: карточка слегка наклоняется за курсором, свечение следует за мышью
  const onMove = (e: React.MouseEvent) => {
    const elx = cardRef.current; if (!elx) return;
    const r = elx.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
    elx.style.setProperty('--ry', `${((px - 0.5) * 5).toFixed(2)}deg`);
    elx.style.setProperty('--rx', `${((0.5 - py) * 5).toFixed(2)}deg`);
    elx.querySelectorAll('.mode-card').forEach(c => {
      const cr = (c as HTMLElement).getBoundingClientRect();
      (c as HTMLElement).style.setProperty('--mx', `${Math.round(e.clientX - cr.left)}px`);
      (c as HTMLElement).style.setProperty('--my', `${Math.round(e.clientY - cr.top)}px`);
    });
  };
  const onLeave = () => {
    const elx = cardRef.current; if (!elx) return;
    elx.style.setProperty('--rx', '0deg');
    elx.style.setProperty('--ry', '0deg');
  };

  return (
    <div className="entry-gate">
      <div className="gate-blobs" aria-hidden="true"><span className="b1" /><span className="b2" /><span className="b3" /></div>
      <button className={`gate-music ${bgm ? '' : 'off'}`} onClick={toggleBgm} title="Фоновая музыка под интерфейс">
        <Icon name={bgm ? 'music_note' : 'music_off'} filled={bgm} size={19} />Фоновая музыка
      </button>
      <div className="entry-card gate-card" ref={cardRef} onMouseMove={onMove} onMouseLeave={onLeave}>
        <div className="gate-logo">
          <img src="/icons/icon.png" width="112" height="112" alt="Hopify" />
          <span className={`gate-eq ${bgm ? 'on' : ''}`} aria-hidden="true"><i /><i /><i /><i /><i /></span>
        </div>
        <h1>Hopify</h1>
        <p className="gate-sub">Музыкальный плеер в стиле Material 3.<br />Как начнём?</p>
        <div className="mode-grid">
          <button className="mode-card" onClick={onGuest}>
            <span className="mode-arrow"><Icon name="arrow_outward" size={22} /></span>
            <span className="mode-icon"><Icon name="person_outline" size={28} /></span>
            <b>Режим гостя</b>
            <small>Слушать сразу, без профиля. История и статистика хранятся отдельно, на этом устройстве.</small>
          </button>
          <button className="mode-card" onClick={onRegister}>
            <span className="mode-arrow"><Icon name="arrow_outward" size={22} /></span>
            <span className="mode-icon"><Icon name="account_circle" filled size={28} /></span>
            <b>{hasAccounts ? 'Войти / зарегистрироваться' : 'Зарегистрироваться'}</b>
            <small>Создать локальный профиль или войти в существующий. Первый профиль получает бейдж «Владелец» 👑, историю и теги.</small>
          </button>
        </div>
        <div className="entry-note">Выбор запомнится на этом устройстве. Из профиля можно выйти в любой момент — и вернуться к этому экрану.</div>
      </div>
    </div>
  );
}

/* ---------------- Общие мелочи настроек ---------------- */
function Slider({ label, icon, value, display, min, max, step = 1, onChange }: {
  label: string; icon: string; value: number; display: string; min: number; max: number; step?: number;
  onChange: (v: number) => void;
}) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <label className="bg-slider">
      <span className="bg-slider-lab"><Icon name={icon} size={19} />{label}<b>{display}</b></span>
      <input type="range" min={min} max={max} step={step} value={value}
        style={{ '--p': `${pct}%` } as any} onChange={e => onChange(Number(e.target.value))} />
    </label>
  );
}

function toastNow(m: string) {
  const f = (window as any).__hopifyToast as ((x: string) => void) | undefined;
  f?.(m);
}

/* ---------------- Настройки: фон приложения ---------------- */
function BgCustomCard() {
  const [st, setSt] = useState<BgCustomState>(() => loadBgCustom());
  const [hasImg, setHasImg] = useState(() => !!getBgImage());
  const fileRef = useRef<HTMLInputElement>(null);
  const upd = (patch: Partial<BgCustomState>) => {
    const n = { ...st, ...patch };
    setSt(n); saveBgCustom(n);
  };
  const pickPreset = (id: BgPresetId) => {
    clearBgImage(); setHasImg(false);
    upd({ preset: id });
  };
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    const ok = await setBgImageFromFile(f);
    setHasImg(ok);
    toastNow(ok ? 'Фон установлен' : 'Не удалось сохранить картинку: файл слишком большой для локального хранилища');
  };
  const reset = () => {
    const d = resetBgCustom();
    setSt(d); setHasImg(false);
    toastNow('Фон сброшен к стандартному');
  };
  const customActive = hasImg || st.preset !== 'none';
  return (
    <section className="card">
      <h3><Icon name="wallpaper" />Фон приложения</h3>
      <div className="bg-swatches">
        {BG_PRESETS.map(p => (
          <button key={p.id} className={`bg-swatch ${st.preset === p.id && !hasImg ? 'sel' : ''}`}
            onClick={() => pickPreset(p.id)} title={p.label}>
            <span className="bg-swatch-img" style={{ background: p.css }} />
            <small>{p.label}</small>
          </button>
        ))}
        <button className={`bg-swatch ${hasImg ? 'sel' : ''}`} onClick={() => fileRef.current?.click()} title="Своя картинка с устройства">
          <span className="bg-swatch-img">{hasImg
            ? <img src={getBgImage() || ''} alt="" />
            : <Icon name="add_photo_alternate" size={26} />}</span>
          <small>{hasImg ? 'Своя картинка' : 'Свой файл…'}</small>
        </button>
      </div>
      <input ref={fileRef} type="file" accept="image/*" hidden
        onChange={e => { void onFile(e.target.files?.[0]); e.target.value = ''; }} />
      <Slider label="Размытие фона" icon="blur_on" value={st.blur} display={`${Math.round(st.blur)}px`}
        min={0} max={40} onChange={v => upd({ blur: v })} />
      <Slider label="Затемнение (scrim)" icon="contrast" value={st.scrim} display={`${Math.round(st.scrim * 100)}%`}
        min={0} max={0.85} step={0.01} onChange={v => upd({ scrim: v })} />
      <Slider label="Плотность карточек" icon="layers" value={st.cardAlpha} display={`${Math.round(st.cardAlpha * 100)}%`}
        min={0.3} max={1} step={0.01} onChange={v => upd({ cardAlpha: v })} />
      {!customActive && <p className="muted small-note">Затемнение действует, когда выбран фон отличный от стандартного (пресет или своя картинка).</p>}
      <button className="text-btn" onClick={reset}><Icon name="restart_alt" size={18} />Сбросить фон</button>
      <p className="muted">Своя картинка хранится локально на этом устройстве. Размытие смягчает края, затемнение держит текст читаемым, плотность делает стеклянные карточки плотнее или прозрачнее.</p>
    </section>
  );
}

/* ---------------- Настройки: фоновая музыка ---------------- */
function BgMusicCard() {
  const [on, setOn] = useState(() => bgEnabledPref());
  const [track, setTrack] = useState<BgTrackId>(() => bgTrackPref());
  const [vol, setVol] = useState(() => bgVolumePref());
  const [duck, setDuck] = useState<BgDuckMode>(() => bgDuckPref());
  return (
    <section className="card">
      <h3><Icon name="music_note" />Фоновая музыка</h3>
      <label className="switch big"><input type="checkbox" checked={on}
        onChange={e => { setOn(e.target.checked); void setBgEnabled(e.target.checked); }} />Включена — тихий луп под интерфейс</label>
      <div className="field-label">Трек фона</div>
      <div className="chips">
        {BG_TRACKS.map(t => (
          <button key={t.id} className={`chip ${track === t.id ? 'sel' : ''}`}
            onClick={() => { setTrack(t.id); setBgTrack(t.id); }}>
            {t.artist} — {t.label}
          </button>
        ))}
      </div>
      <Slider label="Громкость фона" icon="volume_up" value={vol} display={`${Math.round(vol * 100)}%`}
        min={0} max={0.6} step={0.01} onChange={v => { setVol(v); setBgVolume(v); }} />
      <div className="field-label">Когда играет основной трек</div>
      <div className="chips">
        <button className={`chip ${duck === 'duck' ? 'sel' : ''}`}
          onClick={() => { setDuck('duck'); setBgDuckMode('duck'); }}>Приглушать</button>
        <button className={`chip ${duck === 'pause' ? 'sel' : ''}`}
          onClick={() => { setDuck('pause'); setBgDuckMode('pause'); }}>Ставить на паузу</button>
        <button className={`chip ${duck === 'off' ? 'sel' : ''}`}
          onClick={() => { setDuck('off'); setBgDuckMode('off'); }}>Не трогать</button>
      </div>
      <p className="muted">Плавный fade-in при старте и fade-out при выключении. «Приглушать» уводит фон на 85% вниз, «Пауза» полностью останавливает его и возвращает после основного трека.</p>
    </section>
  );
}
