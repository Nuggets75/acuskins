import React, { useEffect, useRef, useState } from 'react';
import { useStore, store, editSkin } from './store';
import { addPart, duplicatePart, ensureSkin } from './actions';
import { PARTS, PART_BY_ID } from '../lib/parts/library';
import { Icon } from './icons';
import { importModel } from './importModel';
import { uid } from '../lib/skin';
import { part as makePart } from '../lib/factory';
import { toast } from './store';
import { FafNotice, useMeshLocked } from './FafNotice';

const CATS = ['Hats', 'Ears & horns', 'Costume', 'Accessories', 'Shapes'] as const;

export function PartsPanel() {
  const skin = useStore((s) => s.pack[s.faction]);
  const sel = useStore((s) => s.selection);
  const [lib, setLib] = useState(!skin || skin.parts.length === 0);
  // Shift+A opens the library
  useEffect(() => {
    const open = () => setLib(true);
    window.addEventListener('acu-open-library', open);
    return () => window.removeEventListener('acu-open-library', open);
  }, []);
  const fileIn = useRef<HTMLInputElement>(null);
  const parts = skin?.parts ?? [];
  const locked = useMeshLocked();

  const onImport = async (file: File) => {
    try {
      const res = await importModel(file);
      ensureSkin();
      const meshId = uid('m');
      let texId: string | undefined;
      const p = makePart('sphere');
      editSkin((sk) => {
        if (res.texture) { texId = uid('i'); sk.images.push({ id: texId, name: file.name + ' texture', src: res.texture }); }
        sk.meshes.push({ id: meshId, name: file.name, positions: res.positions, normals: res.normals, uvs: res.uvs, indices: res.indices, textureId: texId });
        Object.assign(p, { name: file.name.replace(/\.[^.]+$/, ''), shape: 'mesh', meshId, params: {}, useTexture: !!res.texture, slots: [{ color: res.color ?? '#cccccc', finish: 'satin', glow: 0 }] });
        sk.parts.push(p);
      });
      store.set({ selection: { kind: 'part', id: p.id } });
      setLib(false);
      toast(`Imported ${file.name} (${res.indices.length / 3} triangles)`);
    } catch (e) {
      toast('Import failed: ' + (e as Error).message, 'error');
    }
  };

  return (
    <div className="parts">
      <FafNotice only="mesh" />
      <div className="row gap">
        <button className={lib && !locked ? 'on' : ''} disabled={locked} onClick={() => setLib(!lib)}><Icon.plus /> Add part</button>
        <button disabled={locked} onClick={() => fileIn.current?.click()} title="Import a .glb, .gltf or .obj model"><Icon.upload /> Import model</button>
        <input ref={fileIn} type="file" accept=".glb,.gltf,.obj" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) onImport(f); e.target.value = ''; }} />
      </div>
      {lib && !locked && (
        <div className="part-library">
          {CATS.map((c) => (
            <div key={c} className="part-cat">
              <h4>{c}</h4>
              <div className="part-grid">
                {PARTS.filter((p) => p.category === c).map((p) => (
                  <button key={p.id} className="part-card" onClick={() => { addPart(p.id); setLib(false); }}>
                    <div className="swatch-strip">{p.slots.map((s, i) => <span key={i} style={{ background: s.slot.color }} />)}</div>
                    <span>{p.name}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
      <p className="muted small">Parts ride on a bone of the ACU, so they move with the animations. They have no hitbox and do not change gameplay.</p>
      <ul className="item-list">
        {parts.map((p) => (
          <li key={p.id} className={sel?.kind === 'part' && sel.id === p.id ? 'sel' : ''} onClick={() => store.set({ selection: { kind: 'part', id: p.id }, tool: 'orbit' })}>
            <button className="icon-btn" title={p.visible ? 'Hide' : 'Show'} onClick={(e) => { e.stopPropagation(); editSkin((sk) => { const x = sk.parts.find((y) => y.id === p.id); if (x) x.visible = !x.visible; }); }}>
              {p.visible ? <Icon.eye /> : <Icon.eyeOff />}
            </button>
            <div className="item-swatches">{p.slots.map((s, i) => <span key={i} style={{ background: s.color }} />)}</div>
            <div className="item-text">
              <div className="item-name">{p.name}</div>
              <div className="item-sub">{p.shape === 'mesh' ? 'Imported model' : PART_BY_ID.get(p.shape)?.name}{p.mirror ? ' · mirrored' : ''}</div>
            </div>
            <div className="item-actions">
              <button className="icon-btn" title="Duplicate" onClick={(e) => { e.stopPropagation(); duplicatePart(p.id); }}><Icon.copy /></button>
              <button className="icon-btn danger" title="Delete" onClick={(e) => { e.stopPropagation(); editSkin((sk) => { sk.parts = sk.parts.filter((x) => x.id !== p.id); }); if (sel?.id === p.id) store.set({ selection: null }); }}><Icon.trash /></button>
            </div>
          </li>
        ))}
        {!parts.length && !lib && <li className="placeholder">No parts yet.</li>}
      </ul>
    </div>
  );
}
