import { useState } from 'react';
import type { IslandState } from '../lib/islandBus';
import { sendCommand } from '../lib/islandBus';
import { Equalizer, ExplicitMark, Icon, TrackCover, fmtTime } from './ui';

/**
 * Dynamic Island: компактное состояние (обложка + эквалайзер + название),
 * раскрытое — по ховеру/клику (артист, тайминг, Prev/Play/Next/Repeat, открыть Hopify).
 * Используется и в отдельном окне island.html, и как web-оверлей в главном окне.
 */
export default function IslandView({ state, onCommand }: {
  state: IslandState;
  onCommand?: (c: import('../lib/islandBus').IslandCommand) => void;
}) {
  const cmd = (c: import('../lib/islandBus').IslandCommand) => (onCommand ? onCommand(c) : sendCommand(c));
  const [open, setOpen] = useState(false);
  const t = state.track;
  const pct = state.duration > 0 ? (state.position / state.duration) * 100 : 0;

  return (
    <div
      className={`island ${open ? 'open' : ''}`}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <div className="island-row" onClick={() => setOpen(v => !v)}>
        {t
          ? <><div className="island-cover"><TrackCover track={t} size={open ? 44 : 30} /></div>
              <div className="island-title">{t.title}</div>
              <ExplicitMark track={t} />
              <Equalizer playing={state.playing} /></>
          : <><img src="/icons/icon.png" width="30" height="30" className="island-logo" alt="" />
              <div className="island-title">Hopify</div>
              <span className="island-idle">ничего не играет</span></>}
      </div>

      {open && (
        <div className="island-panel">
          <div className="island-meta">
            <div className="island-artist">{t ? t.artist : '—'}</div>
            <div className="island-time">{fmtTime(state.position)} / {fmtTime(state.duration)}</div>
          </div>
          <div className="island-seek">
            <input type="range" min={0} max={Math.max(1, state.duration)} step={1} value={state.position}
              style={{ '--p': `${pct}%` } as any}
              onChange={e => cmd({ type: 'seek', value: Number(e.target.value) })} />
            <div className="island-seekbar"><i style={{ width: `${pct}%` }} /></div>
          </div>
          <div className="island-controls">
            <button onClick={() => cmd({ type: 'prev' })} title="Назад"><Icon name="skip_previous" filled /></button>
            <button className="island-play" onClick={() => cmd({ type: 'toggle' })} title="Play / Pause">
              <Icon name={state.playing ? 'pause' : 'play_arrow'} filled size={26} />
            </button>
            <button onClick={() => cmd({ type: 'next' })} title="Вперёд"><Icon name="skip_next" filled /></button>
            <button className={state.repeatOne ? 'active' : ''} onClick={() => cmd({ type: 'repeat' })} title="Repeat One">
              <Icon name="repeat_one" filled={state.repeatOne} />
            </button>
            <button onClick={() => cmd({ type: 'open-main' })} title="Открыть Hopify"><Icon name="open_in_new" /></button>
          </div>
        </div>
      )}
    </div>
  );
}
