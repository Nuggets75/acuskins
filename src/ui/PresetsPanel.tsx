import React, { useState } from 'react';
import { PRESETS } from '../lib/presets';
import { PART_BY_ID } from '../lib/parts/library';
import { useStore } from './store';
import { applyPreset, startEmpty, resetToStock, applyUserPreset, deleteUserPreset } from './actions';
import { Icon } from './icons';
import { FACTIONS } from '../lib/acu';

export function PresetsPanel() {
  const faction = useStore((s) => s.faction);
  const skin = useStore((s) => s.pack[s.faction]);
  const info = useStore((s) => s.info[s.faction]);
  const userPresets = useStore((s) => s.userPresets);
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
      {userPresets.length > 0 && (
        <>
          <h4 className="group-title">My presets</h4>
          <div className="preset-grid">
            {userPresets.map((p) => {
              const sw = p.layers.flatMap((l) => (l.type === 'fill' ? [l.color] : l.type === 'pattern' ? l.colors.slice(0, 2) : [])).slice(0, 3);
              return (
                <div key={p.id} className="preset-card">
                  <button className="preset-main" onClick={() => applyUserPreset(p.id)}>
                    <div className="swatch-strip">{(sw.length ? sw : ['#444']).map((c, i) => <span key={i} style={{ background: c }} />)}</div>
                    <div className="preset-name">{p.name}</div>
                    <div className="preset-parts">{FACTIONS[p.faction].name} · {p.parts.map((x) => x.name).join(' · ') || 'paint only'}</div>
                  </button>
                  <div className="row">
                    <button className="preset-all" style={{ flex: 1 }} onClick={() => applyUserPreset(p.id, true)}>All ACUs</button>
                    <button className="preset-all" title="Delete" onClick={() => deleteUserPreset(p.id)}><Icon.trash size={12} /></button>
                  </div>
                </div>
              );
            })}
          </div>
          <h4 className="group-title">Built-in</h4>
        </>
      )}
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
