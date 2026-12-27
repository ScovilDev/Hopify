import { useEffect, useRef, useState } from 'react';
import type { IslandState } from '../lib/islandBus';
import { sendCommand } from '../lib/islandBus';
import { Equalizer, ExplicitMark, Icon, TrackCover, fmtTime } from './ui';

/**
 * Dynamic Island: компактное состояние (обложка + эквалайзер + название),
 * раскрытое — по ховеру/клику (артист, тайминг, Prev/Play/Next/Repeat, открыть Hopify).
 * Используется и в отдельном окне island.html, и как web-оверлей в главном окне.
 */
function IslandMascot({ withBall }: { withBall: boolean }) {
  return (
    <svg viewBox="0 0 60 52" aria-hidden="true">
      <rect x="10" y="2" width="40" height="8" rx="2" fill="#ffa15c" />
      <rect x="6" y="10" width="48" height="22" fill="#f2833f" />
      <rect x="0" y="20" width="8" height="10" fill="#f2833f" />
      <rect x="52" y="20" width="8" height="10" fill="#f2833f" />
      <rect x="6" y="30" width="48" height="4" fill="#dd6f31" />
      <g className="m-eyes">
        <rect x="16" y="16" width="5" height="8" fill="#191009" />
        <rect x="39" y="16" width="5" height="8" fill="#191009" />
      </g>
      <rect x="10" y="34" width="7" height="12" fill="#dd6f31" />
      <rect x="23" y="34" width="7" height="12" fill="#dd6f31" />
      <rect x="36" y="34" width="7" height="12" fill="#dd6f31" />
      <rect x="47" y="34" width="7" height="12" fill="#dd6f31" />
      {withBall && <circle cx="56" cy="18" r="5" fill="#f4f9ff" />}
    </svg>
  );
}

export default function IslandView({ state, onCommand }: {
  state: IslandState;
  onCommand?: (c: import('../lib/islandBus').IslandCommand) => void;
}) {
  const cmd = (c: import('../lib/islandBus').IslandCommand) => (onCommand ? onCommand(c) : sendCommand(c));
  const [open, setOpen] = useState(false);
  // Маскот иногда заглядывает из-за острова: приветствие при старте, дальше — сам по таймеру
  const [peeking, setPeeking] = useState(() => typeof location !== 'undefined' && location.hash.includes('peek'));
  const [withBall, setWithBall] = useState(false);
  const prevTrackId = useRef<string | null>(null);
  useEffect(() => {
    if (open) { setPeeking(false); return; }
    let alive = true;
    let t1 = 0, t2 = 0;
    const schedule = () => { t1 = window.setTimeout(doPeek, 12000 + Math.random() * 20000); };
    const doPeek = () => {
      if (!alive) return;
      setWithBall(Math.random() < 0.45);
      setPeeking(true);
      t2 = window.setTimeout(() => { if (alive) { setPeeking(false); schedule(); } }, 2400 + Math.random() * 1400);
    };
    const t0 = window.setTimeout(doPeek, 1600);
    schedule();
    return () => { alive = false; window.clearTimeout(t0); window.clearTimeout(t1); window.clearTimeout(t2); };
  }, [open]);
  // И выглядывает, когда начинается новый трек
  useEffect(() => {
    const id = state.track?.id || null;
    const started = !!id && prevTrackId.current !== null && id !== prevTrackId.current && state.playing && !open;
    prevTrackId.current = id;
    if (!started) return;
    setWithBall(Math.random() < 0.4);
    setPeeking(true);
    const t = window.setTimeout(() => setPeeking(false), 2600);
    return () => window.clearTimeout(t);
  }, [state.track?.id, state.playing, open]);
  const t = state.track;
  const pct = state.duration > 0 ? (state.position / state.duration) * 100 : 0;

  return (
    <div className={`island-wrap ${peeking && !open ? 'peeking' : ''}`}>
      <div className="island-mascot" aria-hidden="true"><IslandMascot withBall={withBall} /></div>
    <div
      className={`island ${open ? 'open' : ''}`}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <div className="island-row" onClick={() => setOpen(v => !v)}>
        {t
          ? <><div className="island-cover"><TrackCover track={t} size={open ? 48 : 36} /></div>
              <div className="island-texts">
                <div className="island-title">{t.title}<ExplicitMark track={t} /></div>
                {open && <div className="island-artist">{t.artist}</div>}
              </div>
              <Equalizer playing={state.playing} /></>
          : <><img src="/icons/icon.png" width="36" height="36" className="island-logo" alt="" />
              <div className="island-title is-idle">Hopify</div>
              <span className="island-idle">ничего не играет</span></>}
      </div>

      {open && (t ? (
        <div className="island-panel">
          <div className="island-seekrow">
            <span className="island-time">{fmtTime(state.position)}</span>
            <input type="range" className="island-seekinput" min={0} max={Math.max(1, state.duration)} step={1} value={state.position}
              style={{ '--p': `${pct}%` } as any}
              onChange={e => cmd({ type: 'seek', value: Number(e.target.value) })} />
            <span className="island-time">{fmtTime(state.duration)}</span>
          </div>
          <div className="island-controls">
            <div className="isl-side left">
              <button className={state.shuffle ? 'active' : ''} onClick={() => cmd({ type: 'shuffle' })} title="Случайный порядок">
                <Icon name="shuffle" filled={state.shuffle} size={20} />
              </button>
            </div>
            <div className="isl-center">
              <button onClick={() => cmd({ type: 'prev' })} title="Назад"><Icon name="skip_previous" filled /></button>
              <button className="island-play" onClick={() => cmd({ type: 'toggle' })} title="Play / Pause">
                <Icon name={state.playing ? 'pause' : 'play_arrow'} filled size={28} />
              </button>
              <button onClick={() => cmd({ type: 'next' })} title="Вперёд"><Icon name="skip_next" filled /></button>
            </div>
            <div className="isl-side right">
              <button className={state.repeatOne ? 'active' : ''} onClick={() => cmd({ type: 'repeat' })} title="Repeat One">
                <Icon name="repeat_one" filled={state.repeatOne} size={20} />
              </button>
              <button onClick={() => cmd({ type: 'open-main' })} title="Открыть Hopify" style={{ opacity: .75 }}>
                <Icon name="open_in_new" size={20} />
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="island-hint">Включи музыку в Hopify — она появится здесь</div>
      ))}
    </div>
    </div>
  );
}
