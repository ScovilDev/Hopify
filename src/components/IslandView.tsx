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
  );
}
