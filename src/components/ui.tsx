import React, { useState } from 'react';
import type { Track } from '../lib/types';
import { containsProfanity, explicitMarksOn } from '../lib/explicit';
import { tagDef, type TagDef } from '../lib/tags';
import type { TagId } from '../lib/types';

export const Icon = ({ name, filled, size = 22 }: { name: string; filled?: boolean; size?: number }) => (
  <span className={`material-symbols-rounded ${filled ? 'filled' : ''}`} style={{ fontSize: size }}>{name}</span>
);

export const fmtTime = (s: number) => {
  if (!isFinite(s) || s < 0) s = 0;
  const m = Math.floor(s / 60), sec = Math.floor(s % 60);
  return `${m}:${String(sec).padStart(2, '0')}`;
};

export function TrackCover({ track, size = 48 }: { track: Track; size?: number }) {
  const [err, setErr] = useState(false);
  if (!track.image || err) {
    return (
      <div className="cover-fallback" style={{ width: size, height: size }}>
        <img src="/icons/icon.ico" alt="" onError={e => { (e.target as HTMLImageElement).style.display = 'none'; }} />
        <span className="material-symbols-rounded">music_note</span>
        <span className="cover-hash">{track.id.length % 360}deg</span>
      </div>
    );
  }
  return <img className="cover" src={track.image} alt="" width={size} height={size} loading="lazy" onError={() => setErr(true)} />;
}

/** Бейдж тега с обязательным tooltip (hint из спецификации). */
export function TagBadge({ id }: { id: TagId }) {
  const def: TagDef = tagDef(id);
  return (
    <span className="tag-badge" style={{ '--tag': def.color } as React.CSSProperties} data-tip={def.hint} tabIndex={0}>
      <Icon name={def.icon} size={16} filled />
      {def.label}
    </span>
  );
}

export function Avatar({ seed, nick, size = 42 }: { seed: number; nick: string; size?: number }) {
  const hue = (seed * 47) % 360;
  return (
    <div className="avatar" style={{
      width: size, height: size, fontSize: size * 0.42,
      background: `linear-gradient(135deg, hsl(${hue} 75% 45%), hsl(${(hue + 60) % 360} 80% 32%))`,
    }} title={nick}>
      {nick.trim().charAt(0).toUpperCase() || 'H'}
    </div>
  );
}

export function Equalizer({ playing }: { playing: boolean }) {
  return (
    <span className={`eq ${playing ? 'on' : ''}`} aria-hidden>
      <i /><i /><i /><i />
    </span>
  );
}

/** Кружок с «#» у треков с нецензурной лексикой (если включено в настройках). */
export function ExplicitMark({ track }: { track: Track }) {
  if (!explicitMarksOn() || !containsProfanity(track)) return null;
  return (
    <span className="explicit-badge" title="Содержит нецензурную лексику" aria-label="Содержит нецензурную лексику">
      #
    </span>
  );
}

export function fmtDurationLabel(t: Track) {
  return t.durationLabel || fmtTime(t.duration);
}
