import { usePlayer } from '../player/PlayerContext';
import { Equalizer, ExplicitMark, Icon, TrackCover, fmtTime } from './ui';

export default function PlayerBar() {
  const p = usePlayer();
  const t = p.current;
  const pct = p.duration > 0 ? Math.min(100, (p.position / p.duration) * 100) : 0;

  return (
    <footer className="playerbar">
      {p.error && <div className="player-error"><Icon name="error" size={18} />{p.error}</div>}
      <div className="pb-track">
        {t ? <TrackCover track={t} size={56} /> : <img src="/icons/icon.png" className="cover" width="56" height="56" alt="Hopify" />}
        <div className="pb-meta">
          <div className="pb-title">{t ? t.title : 'Выбери трек'} {t && <ExplicitMark track={t} />}</div>
          <div className="pb-artist">{t ? t.artist : 'Hopify'}</div>
        </div>
        {t && p.playing && <Equalizer playing />}
        <button className="icon-btn" title="Добавить в понравившиеся" disabled={!t}><Icon name="favorite" filled={false} /></button>
      </div>

      <div className="pb-center">
        <div className="pb-controls">
          <button className={`icon-btn big ${p.shuffle ? 'active' : ''}`} onClick={p.toggleShuffle} title="Случайный порядок">
            <Icon name="shuffle" filled={p.shuffle} />
          </button>
          <button className="icon-btn big" onClick={p.prev} title="Предыдущий (история прослушивания)"><Icon name="skip_previous" filled /></button>
          <button className={`fab-play ${p.blocked ? 'blocked' : ''}`} onClick={p.toggle} title={p.blocked ? 'Браузер заблокировал автоплей — нажми Play' : 'Play / Pause (Space)'} disabled={!t}>
            <Icon name={p.playing ? 'pause' : 'play_arrow'} filled size={30} />
          </button>
          <button className="icon-btn big" onClick={p.next} title="Следующий"><Icon name="skip_next" filled /></button>
          <button className={`icon-btn big ${p.repeatOne ? 'active' : ''}`} onClick={p.toggleRepeat} title="Repeat One — повтор текущего трека">
            <Icon name="repeat_one" filled={p.repeatOne} />
            {p.repeatOne && <span className="repeat-dot" />}
          </button>
        </div>
        <div className="pb-progress">
          <span>{fmtTime(p.position)}</span>
          <input
            type="range" min={0} max={Math.max(1, p.duration)} step={0.1} value={p.position}
            disabled={!t}
            onChange={e => p.seek(Number(e.target.value))}
            className="seek" style={{ '--p': `${pct}%` } as any}
            aria-label="Позиция воспроизведения"
          />
          <span>{fmtTime(p.duration)}</span>
        </div>
      </div>

      <div className="pb-vol">
        <Icon name={p.volume === 0 ? 'volume_off' : p.volume < 0.5 ? 'volume_down' : 'volume_up'} size={20} />
        <input type="range" min={0} max={1} step={0.01} value={p.volume} onChange={e => p.setVolume(Number(e.target.value))} className="vol" style={{ '--p': `${p.volume * 100}%` } as any} aria-label="Громкость" />
        <span className="vol-val">{Math.round(p.volume * 100)}%</span>
      </div>
    </footer>
  );
}
