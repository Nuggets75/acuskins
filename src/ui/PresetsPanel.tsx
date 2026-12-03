import React, { useState } from 'react';
import { PRESETS } from '../lib/presets';
import { PART_BY_ID } from '../lib/parts/library';
import { useStore } from './store';
import { applyPreset, startEmpty, resetToStock } from './actions';
import { FACTIONS } from '../lib/acu';

export function PresetsPanel() {
  const faction = useStore((s) => s.faction);
  const skin = useStore((s) => s.pack[s.faction]);
  const info = useStore((s) => s.info[s.faction]);
  const [tag, setTag] = useState<string>('all');
  const tags = ['all', ...Array.from(new Set(PRESETS.flatMap((p) => p.tags)))];
  const shown = PRESETS.filter((p) => tag === 'all' || p.tags.includes(tag));
  return (
    <div className="presets">
      <div className="preset-head">
        <p className="muted">Click a preset to put it on the {FACTIONS[faction].name} ACU. Everything stays editable in Layers and Parts.</p>
        <div className="row gap">
          <button onClick={startEmpty}>Start from scratch</button>
          {skin && <button onClick={resetToStock} title="Remove the skin from this ACU">Back to stock</button>}
        </div>
        <div className="chips">
          {tags.map((t) => <button key={t} className={'chip' + (t === tag ? ' on' : '')} onClick={() => setTag(t)}>{t}</button>)}
        </div>
      </div>
      <div className="preset-grid">
        {shown.map((p) => {
          const parts = info ? p.build(faction, info.anchors).parts.map((x) => PART_BY_ID.get(x.shape)?.name ?? x.name) : [];
          const active = skin?.preset === p.id;
          return (
            <div key={p.id} className={'preset-card' + (active ? ' active' : '')}>
              <button className="preset-main" onClick={() => applyPreset(p.id)} disabled={!info}>
                <div className="swatch-strip">{p.swatch.map((c) => <span key={c} style={{ background: c }} />)}</div>
                <div className="preset-name">{p.name}</div>
                <div className="preset-parts">{parts.length ? parts.join(' · ') : 'Paint only'}</div>
              </button>
              <button className="preset-all" title="Apply to all four ACUs" onClick={() => applyPreset(p.id, true)} disabled={!info}>All ACUs</button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
