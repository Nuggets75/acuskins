import React from 'react';
import { useStore, store, editSkin } from './store';
import { addLayer, duplicateLayer, startEmpty } from './actions';
import { Icon } from './icons';
import type { Layer } from '../lib/skin';
import { hexToRgb } from '../lib/skin';
import { FafNotice } from './FafNotice';

const TYPE_NAME: Record<Layer['type'], string> = { fill: 'Colour', pattern: 'Pattern', decal: 'Decal', paint: 'Paint' };

function swatchOf(l: Layer): string[] {
  if (l.type === 'fill') return [l.color];
  if (l.type === 'pattern') return l.colors.filter((_, i) => !l.transparent.includes(i));
  if (l.type === 'paint') return Array.from(new Set(l.strokes.filter((s) => !s.erase).map((s) => s.color))).slice(0, 4);
  return [];
}

export function LayersPanel() {
  const skin = useStore((s) => s.pack[s.faction]);
  const sel = useStore((s) => s.selection);
  if (!skin) {
    return (
      <div className="empty-state">
        <p>This ACU is stock. Pick a preset or start a new skin.</p>
        <button className="primary" onClick={startEmpty}>Start a new skin</button>
        <div className="add-grid">
          <AddButtons />
        </div>
      </div>
    );
  }
  const layers = [...skin.layers].map((l, i) => ({ l, i })).reverse();
  const move = (i: number, d: number) => editSkin((sk) => {
    const j = i + d;
    if (j < 0 || j >= sk.layers.length) return;
    const [x] = sk.layers.splice(i, 1);
    sk.layers.splice(j, 0, x);
  });
  return (
    <div className="layers">
      <FafNotice />
      <div className="add-grid"><AddButtons /></div>
      <p className="muted small">Top layers paint over lower ones. Click a layer to edit it.</p>
      <ul className="item-list">
        {layers.map(({ l, i }) => (
          <li key={l.id} className={sel?.kind === 'layer' && sel.id === l.id ? 'sel' : ''}
            onClick={() => store.set({ selection: { kind: 'layer', id: l.id }, tool: l.type === 'paint' ? 'paint' : l.type === 'decal' ? store.get().tool : 'orbit' })}>
            <button className="icon-btn" title={l.visible ? 'Hide' : 'Show'} onClick={(e) => { e.stopPropagation(); editSkin((sk) => { const x = sk.layers.find((y) => y.id === l.id); if (x) x.visible = !x.visible; }); }}>
              {l.visible ? <Icon.eye /> : <Icon.eyeOff />}
            </button>
            <div className="item-swatches">
              {swatchOf(l).map((c, k) => {
                const [r, g, b] = hexToRgb(c);
                return <span key={k} style={{ background: `rgb(${r * 255},${g * 255},${b * 255})` }} />;
              })}
              {l.type === 'decal' && <DecalThumb id={l.imageId} />}
            </div>
            <div className="item-text">
              <div className="item-name">{l.name}</div>
              <div className="item-sub">{TYPE_NAME[l.type]}{l.opacity < 1 ? ` · ${Math.round(l.opacity * 100)}%` : ''}{l.type === 'paint' ? ` · ${l.strokes.length} strokes` : ''}</div>
            </div>
            <div className="item-actions">
              <button className="icon-btn" title="Move up" onClick={(e) => { e.stopPropagation(); move(i, 1); }}><Icon.up /></button>
              <button className="icon-btn" title="Move down" onClick={(e) => { e.stopPropagation(); move(i, -1); }}><Icon.down /></button>
              <button className="icon-btn" title="Duplicate" onClick={(e) => { e.stopPropagation(); duplicateLayer(l.id); }}><Icon.copy /></button>
              <button className="icon-btn danger" title="Delete" onClick={(e) => { e.stopPropagation(); editSkin((sk) => { sk.layers = sk.layers.filter((x) => x.id !== l.id); }); if (sel?.id === l.id) store.set({ selection: null }); }}><Icon.trash /></button>
            </div>
          </li>
        ))}
        {!layers.length && <li className="placeholder">No layers yet. Add one above.</li>}
      </ul>
    </div>
  );
}

function DecalThumb({ id }: { id: string }) {
  const img = useStore((s) => s.pack[s.faction]?.images.find((i) => i.id === id));
  return img ? <img className="decal-thumb" src={img.src} alt="" /> : null;
}

function AddButtons() {
  return (
    <>
      <button onClick={() => addLayer('fill')} title="Recolour regions of the ACU"><Icon.plus /> Colour</button>
      <button onClick={() => addLayer('pattern')} title="Camo, stripes, tiger, hex, carbon…"><Icon.plus /> Pattern</button>
      <button onClick={() => addLayer('decal')} title="Stickers and your own images"><Icon.plus /> Decal</button>
      <button onClick={() => addLayer('paint')} title="Paint directly on the model"><Icon.brush /> Paint</button>
    </>
  );
}
