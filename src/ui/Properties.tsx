import React, { useRef } from 'react';
import { useStore, store, editSkin, type Brush } from './store';
import { Slider, ColorInput, Select, Toggle, Segmented, Section, TextInput, Vec3Input, pct, PALETTE } from './controls';
import { Icon } from './icons';
import { FINISHES, PATTERNS, uid, type Layer, type Part, type MaskSpec, type Finish, type AnchorId, type Skin } from '../lib/skin';
import { BONE_GROUPS, FACTIONS, FACTION_KEYS, hideableBones } from '../lib/acu';
import { PART_BY_ID } from '../lib/parts/library';
import { STICKERS, stickerDataUrl } from '../lib/stickers';
import { SHADING } from '../lib/shading';
import { copySkinTo, saveAsPreset } from './actions';

const finishOptions = FINISHES.map((f) => ({ id: f.id, name: f.name }));

export function Properties() {
  const skin = useStore((s) => s.pack[s.faction]);
  const sel = useStore((s) => s.selection);
  const faction = useStore((s) => s.faction);
  const note = SHADING[FACTIONS[faction].shader].note;
  const layer = sel?.kind === 'layer' ? skin?.layers.find((l) => l.id === sel.id) : undefined;
  const part = sel?.kind === 'part' ? skin?.parts.find((p) => p.id === sel.id) : undefined;
  return (
    <div className="props">
      {layer && <LayerProps layer={layer} />}
      {part && <PartProps part={part} />}
      {!layer && !part && <SkinProps skin={skin ?? null} />}
      {note && (layer || part || skin) && <div className="note"><Icon.warn /> {note}</div>}
    </div>
  );
}

function SkinProps({ skin }: { skin: Skin | null }) {
  const faction = useStore((s) => s.faction);
  const available = useStore((s) => s.available);
  const pack = useStore((s) => s.pack);
  const bake = useStore((s) => s.lastBake);
  return (
    <>
      <Section title={skin ? 'Skin' : 'Stock ACU'}>
        {skin ? (
          <>
            <TextInput label="Name" value={skin.name} onChange={(v) => editSkin((s) => { s.name = v; }, 'name')} />
            {skin.parts.length > 0 && <Slider label="All parts size" value={skin.partScale ?? 1} min={0.3} max={3} format={pct} onChange={(v) => editSkin((s) => { s.partScale = v; }, 'pscale')} />}
            <p className="muted small">{skin.layers.length} layers · {skin.parts.length} parts{bake ? ` · ${bake.mesh.vertexCount - bake.mesh.stockVertexCount} added vertices` : ''}</p>
            <button onClick={() => saveAsPreset(skin)}><Icon.sparkle /> Save as my preset</button>
          </>
        ) : <p className="muted">No skin on the {FACTIONS[faction].name} ACU yet. Pick a preset on the left, or add layers and parts.</p>}
      </Section>
      {skin && available.length > 1 && (
        <Section title="Copy to another ACU">
          <p className="muted small">Copies colours, patterns and parts. Decals and paint strokes sit on this model's shape, so they stay here.</p>
          <div className="row gap wrap">
            {available.filter((f) => f !== faction).map((f) => (
              <button key={f} onClick={() => copySkinTo(f)}>{FACTIONS[f].name}{pack[f] ? ' (replace)' : ''}</button>
            ))}
          </div>
        </Section>
      )}
      <Section title="How it works">
        <ul className="tips">
          <li>The keys work like Blender: middle-drag orbits, Shift+middle-drag pans, the wheel zooms, numpad 1 / 3 / 7 give front, side and top views. Left-drag on empty space orbits too. Press F1 for the full list.</li>
          <li>Click a part on the model to select it and drag it to move it, or press G, R or S to move, rotate or resize it, then X, Y or Z to lock an axis.</li>
          <li>Use the Upgrades menu in the viewport to check your skin with every upgrade, since upgrades add armour and guns.</li>
          <li>Team colour areas keep showing each player's colour unless a layer covers them.</li>
          <li>When you are done, use Install in game. Your skins are visible only on your PC, on every ACU of that faction.</li>
        </ul>
      </Section>
      <div className="muted small faction-list">{FACTION_KEYS.length} commanders supported: {FACTION_KEYS.map((f) => FACTIONS[f].name).join(', ')}.</div>
    </>
  );
}

function setLayer(id: string, fn: (l: Layer) => void, coalesce?: string) {
  editSkin((s) => { const l = s.layers.find((x) => x.id === id); if (l) fn(l); }, coalesce ? id + coalesce : undefined);
}

function LayerProps({ layer }: { layer: Layer }) {
  const L = <T extends Layer>(fn: (l: T) => void, c?: string) => setLayer(layer.id, fn as (l: Layer) => void, c);
  return (
    <>
      <Section title={layer.type === 'fill' ? 'Colour layer' : layer.type === 'pattern' ? 'Pattern layer' : layer.type === 'decal' ? 'Decal layer' : 'Paint layer'}>
        <TextInput label="Name" value={layer.name} onChange={(v) => L((l) => { l.name = v; }, 'name')} />
        <Slider label="Opacity" value={layer.opacity} min={0} max={1} format={pct} onChange={(v) => L((l) => { l.opacity = v; }, 'op')} />
        {layer.type !== 'paint' && <FinishPicker finish={layer.finish} glow={layer.glow}
          onFinish={(f) => L((l) => { l.finish = f; })} onGlow={(g) => L((l) => { l.glow = g; }, 'glow')} />}
      </Section>
      {layer.type === 'fill' && (
        <Section title="Colour">
          <ColorInput value={layer.color} swatches={PALETTE} onChange={(c) => L<typeof layer>((l) => { l.color = c; }, 'color')} />
          <Slider label="Keep detail" value={layer.detail} min={0} max={1} format={pct} onChange={(v) => L<typeof layer>((l) => { l.detail = v; }, 'detail')} />
        </Section>
      )}
      {layer.type === 'pattern' && <PatternProps layer={layer} />}
      {layer.type === 'decal' && <DecalProps layer={layer} />}
      {layer.type === 'paint' && <PaintProps layer={layer} />}
      <MaskEditor mask={layer.mask} onChange={(fn) => L((l) => fn(l.mask))} isDecalOrPaint={layer.type === 'decal' || layer.type === 'paint'} />
    </>
  );
}

function FinishPicker({ finish, glow, onFinish, onGlow, label = 'Finish' }: { finish: Finish; glow: number; onFinish: (f: Finish) => void; onGlow: (g: number) => void; label?: string }) {
  return (
    <>
      <Select label={label} value={finish} options={finishOptions} onChange={onFinish} />
      {finish === 'glow' && <Slider label="Glow" value={glow} min={0} max={1} format={pct} onChange={onGlow} />}
      <p className="muted small">{FINISHES.find((f) => f.id === finish)?.hint}</p>
    </>
  );
}

function PatternProps({ layer }: { layer: Extract<Layer, { type: 'pattern' }> }) {
  const L = (fn: (l: typeof layer) => void, c?: string) => setLayer(layer.id, fn as (l: Layer) => void, c);
  const def = PATTERNS.find((p) => p.id === layer.pattern)!;
  const hasAngle = ['stripes', 'tiger', 'zebra', 'gradient'].includes(layer.pattern);
  return (
    <Section title="Pattern">
      <div className="pattern-grid">
        {PATTERNS.map((p) => (
          <button key={p.id} className={'chip' + (p.id === layer.pattern ? ' on' : '')} onClick={() => L((l) => {
            l.pattern = p.id;
            while (l.colors.length < p.colors) l.colors.push(PALETTE[(l.colors.length * 3 + 2) % PALETTE.length]);
            l.colors = l.colors.slice(0, p.colors);
            l.transparent = l.transparent.filter((i) => i < p.colors);
          })}>{p.name}</button>
        ))}
      </div>
      {layer.colors.slice(0, def.colors).map((c, i) => (
        <div key={i} className="pattern-color">
          <ColorInput label={`Colour ${i + 1}`} value={c} onChange={(v) => L((l) => { l.colors[i] = v; }, 'c' + i)} />
          <Toggle label="See-through" value={layer.transparent.includes(i)} onChange={(v) => L((l) => { l.transparent = v ? [...l.transparent, i] : l.transparent.filter((x) => x !== i); })} />
        </div>
      ))}
      <Slider label="Scale" value={layer.scale} min={0.2} max={5} onChange={(v) => L((l) => { l.scale = v; }, 'scale')} />
      <Slider label="Balance" value={layer.balance} min={0} max={1} format={pct} onChange={(v) => L((l) => { l.balance = v; }, 'bal')} />
      {hasAngle && <Slider label="Angle" value={layer.angle} min={-90} max={90} step={1} format={(v) => v + '°'} onChange={(v) => L((l) => { l.angle = v; }, 'ang')} />}
      <Slider label="Keep detail" value={layer.detail} min={0} max={1} format={pct} onChange={(v) => L((l) => { l.detail = v; }, 'detail')} />
      <button onClick={() => L((l) => { l.seed = Math.floor(Math.random() * 10000); })}><Icon.reset /> Shuffle</button>
    </Section>
  );
}

function DecalProps({ layer }: { layer: Extract<Layer, { type: 'decal' }> }) {
  const L = (fn: (l: typeof layer) => void, c?: string) => setLayer(layer.id, fn as (l: Layer) => void, c);
  const tool = useStore((s) => s.tool);
  const height = useStore((s) => s.info[s.faction]?.height ?? 10);
  const images = useStore((s) => s.pack[s.faction]?.images ?? []);
  const fileIn = useRef<HTMLInputElement>(null);
  const current = images.find((i) => i.id === layer.imageId);
  const setImage = (name: string, src: string, aspect: number) => {
    const existing = images.find((i) => i.src === src);
    const id = existing?.id ?? uid('i');
    editSkin((s) => {
      if (!existing) s.images.push({ id, name, src });
      const l = s.layers.find((x) => x.id === layer.id);
      if (l && l.type === 'decal') { l.imageId = id; l.aspect = aspect; }
      // drop images no longer used
      const used = new Set<string>();
      s.layers.forEach((x) => { if (x.type === 'decal') used.add(x.imageId); });
      s.meshes.forEach((m) => { if (m.textureId) used.add(m.textureId); });
      s.images = s.images.filter((i) => used.has(i.id));
    });
  };
  const onUpload = (f: File) => {
    const r = new FileReader();
    r.onload = () => {
      const src = r.result as string;
      const img = new Image();
      img.onload = () => setImage(f.name, src, img.naturalWidth / Math.max(1, img.naturalHeight));
      img.src = src;
    };
    r.readAsDataURL(f);
  };
  return (
    <Section title="Decal">
      <button className={'wide' + (tool === 'decal' ? ' on' : '')} onClick={() => store.set({ tool: tool === 'decal' ? 'orbit' : 'decal' })}>
        <Icon.target /> {tool === 'decal' ? 'Click or drag on the model to place…' : 'Place on the model'}
      </button>
      <div className="sticker-grid">
        {STICKERS.map((s) => {
          const src = stickerDataUrl(s);
          return <button key={s.id} className={'sticker' + (current?.src === src ? ' on' : '')} title={s.name} onClick={() => setImage('sticker:' + s.id, src, 1)}><img src={src} alt={s.name} /></button>;
        })}
        <button className="sticker upload" title="Upload your own image (PNG with transparency works best)" onClick={() => fileIn.current?.click()}><Icon.upload /></button>
        <input ref={fileIn} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) onUpload(f); e.target.value = ''; }} />
      </div>
      {current && !current.name.startsWith('sticker:') && <p className="muted small">Image: {current.name}</p>}
      <Slider label="Size" value={layer.size / height} min={0.02} max={0.8} format={pct} onChange={(v) => L((l) => { l.size = v * height; }, 'size')} />
      <Slider label="Rotation" value={layer.rotation} min={-180} max={180} step={1} format={(v) => v + '°'} onChange={(v) => L((l) => { l.rotation = v; }, 'rot')} />
      <Slider label="Stretch" value={Math.log2(layer.aspect)} min={-2} max={2} format={(v) => (2 ** v).toFixed(2)} onChange={(v) => L((l) => { l.aspect = 2 ** v; }, 'asp')} />
      <Toggle label="Mirror to the other side" value={layer.mirror} onChange={(v) => L((l) => { l.mirror = v; })} />
      <Toggle label="Single colour" value={layer.tint !== null} onChange={(v) => L((l) => { l.tint = v ? '#ffffff' : null; })} />
      {layer.tint !== null && <ColorInput value={layer.tint} swatches={PALETTE} onChange={(c) => L((l) => { l.tint = c; }, 'tint')} />}
      <Slider label="Keep detail" value={layer.detail} min={0} max={1} format={pct} onChange={(v) => L((l) => { l.detail = v; }, 'detail')} />
    </Section>
  );
}

export function BrushSettings({ compact = false }: { compact?: boolean }) {
  const brush = useStore((s) => s.brush);
  const set = (p: Partial<Brush>) => store.set({ brush: { ...store.get().brush, ...p } });
  return (
    <div className={compact ? 'brush compact' : 'brush'}>
      <ColorInput label={compact ? undefined : 'Colour'} value={brush.color} swatches={compact ? undefined : PALETTE} onChange={(c) => set({ color: c, erase: false })} />
      <Select label="Finish" value={brush.finish} options={finishOptions} onChange={(f) => set({ finish: f })} />
      {brush.finish === 'glow' && <Slider label="Glow" value={brush.glow} min={0} max={1} format={pct} onChange={(v) => set({ glow: v })} />}
      <Slider label="Size" value={brush.radius} min={0.004} max={0.15} step={0.001} format={(v) => (v * 100).toFixed(1) + '%'} onChange={(v) => set({ radius: v })} />
      <Slider label="Hardness" value={brush.hardness} min={0} max={1} format={pct} onChange={(v) => set({ hardness: v })} />
      <Slider label="Strength" value={brush.opacity} min={0.05} max={1} format={pct} onChange={(v) => set({ opacity: v })} />
      <div className="row gap wrap">
        <Toggle label="Mirror" value={brush.mirror} onChange={(v) => set({ mirror: v })} hint="Paint both sides at once" />
        <Toggle label="Eraser" value={brush.erase} onChange={(v) => set({ erase: v })} />
      </div>
    </div>
  );
}

function PaintProps({ layer }: { layer: Extract<Layer, { type: 'paint' }> }) {
  const tool = useStore((s) => s.tool);
  const L = (fn: (l: typeof layer) => void, c?: string) => setLayer(layer.id, fn as (l: Layer) => void, c);
  return (
    <Section title="Brush">
      <button className={'wide' + (tool === 'paint' ? ' on' : '')} onClick={() => store.set({ tool: tool === 'paint' ? 'orbit' : 'paint' })}>
        <Icon.brush /> {tool === 'paint' ? 'Painting: left-drag on the model' : 'Paint on the model'}
      </button>
      <BrushSettings />
      <Slider label="Keep detail" value={layer.detail} min={0} max={1} format={pct} onChange={(v) => L((l) => { l.detail = v; }, 'detail')} />
      <div className="row gap">
        <button disabled={!layer.strokes.length} onClick={() => L((l) => { l.strokes.pop(); })}><Icon.undo /> Last stroke</button>
        <button disabled={!layer.strokes.length} onClick={() => L((l) => { l.strokes = []; })}><Icon.trash /> Clear</button>
      </div>
    </Section>
  );
}

function MaskEditor({ mask, onChange, isDecalOrPaint }: { mask: MaskSpec; onChange: (fn: (m: MaskSpec) => void) => void; isDecalOrPaint: boolean }) {
  const all = mask.groups.length === 0 && mask.bones.length === 0;
  return (
    <Section title="Where" collapsible startOpen={!isDecalOrPaint}>
      <div className="chips">
        <button className={'chip' + (all ? ' on' : '')} onClick={() => onChange((m) => { m.groups = []; m.bones = []; })}>Everything</button>
        {BONE_GROUPS.map((g) => (
          <button key={g.id} className={'chip' + (mask.groups.includes(g.id) ? ' on' : '')}
            onClick={() => onChange((m) => { m.groups = m.groups.includes(g.id) ? m.groups.filter((x) => x !== g.id) : [...m.groups, g.id]; })}>{g.name}</button>
        ))}
      </div>
      <Segmented value={mask.side} options={[{ id: 'both', name: 'Both sides' }, { id: 'left', name: 'Left' }, { id: 'right', name: 'Right' }]} onChange={(v) => onChange((m) => { m.side = v; })} />
      <Segmented value={mask.material} options={[{ id: 'all', name: 'All panels' }, { id: 'light', name: 'Light panels', title: 'The brighter areas of the stock paint' }, { id: 'dark', name: 'Dark trim', title: 'The darker areas of the stock paint' }]} onChange={(v) => onChange((m) => { m.material = v; })} />
      <Toggle label="Cover team colour areas" value={mask.includeTeamColour} onChange={(v) => onChange((m) => { m.includeTeamColour = v; })} hint="Off keeps each player's colour visible" />
      <Toggle label="Affect added parts" value={mask.includeParts} onChange={(v) => onChange((m) => { m.includeParts = v; })} />
      <Toggle label="Affect the ACU" value={mask.includeAcu} onChange={(v) => onChange((m) => { m.includeAcu = v; })} />
    </Section>
  );
}

// ---------------------------------------------------------------------------

function setPart(id: string, fn: (p: Part) => void, coalesce?: string) {
  editSkin((s) => { const p = s.parts.find((x) => x.id === id); if (p) fn(p); }, coalesce ? id + coalesce : undefined);
}

const ANCHORS: { id: AnchorId; name: string }[] = [
  { id: 'headTop', name: 'Top of head' }, { id: 'face', name: 'Face' }, { id: 'neck', name: 'Neck' }, { id: 'chest', name: 'Chest' },
  { id: 'back', name: 'Back' }, { id: 'pelvisBack', name: 'Rear (tail)' }, { id: 'leftShoulder', name: 'Left shoulder' },
  { id: 'rightShoulder', name: 'Right shoulder' }, { id: 'leftHand', name: 'Left arm end' }, { id: 'rightHand', name: 'Right arm end' },
];

export function partWarnings(part: Part, faction: keyof typeof FACTIONS, info: ReturnType<typeof store.get>['info'][keyof typeof FACTIONS]): string[] {
  if (!info) return [];
  const out: string[] = [];
  const def = FACTIONS[faction];
  const anchor = part.anchor === 'bone' ? info.anchors.headTop : info.anchors[part.anchor];
  const boneName = part.bone || anchor.bone;
  const bones = info.bonesLod0;
  const idx = bones.findIndex((b) => b.name === boneName);
  // which upgrade slot hides this bone
  const fakeMesh = { bones: bones.map((b) => ({ name: b.name, parent: b.parent })) } as never;
  const hide = hideableBones(def, fakeMesh);
  if (idx >= 0 && hide.has(idx)) {
    const slot = def.slots.find((s) => s.options.some((o) => o.show.some((n) => { let i = idx; while (i >= 0) { if (bones[i].name === n) return true; i = bones[i].parent; } return false; })));
    out.push(slot ? `Rides on upgrade armour: only visible with a ${slot.name.toLowerCase()} upgrade.` : 'Rides on a part that upgrades can hide.');
  }
  if (!info.bonesLod1.some((n) => n.toLowerCase().replace(/^lod1_/, '') === boneName.toLowerCase()) && idx >= 0 && hide.has(idx)) {
    out.push('Not shown when zoomed out (the far model has no such bone).');
  }
  return out;
}

function PartProps({ part }: { part: Part }) {
  const faction = useStore((s) => s.faction);
  const info = useStore((s) => s.info[s.faction]);
  const gizmo = useStore((s) => s.tool);
  const P = (fn: (p: Part) => void, c?: string) => setPart(part.id, fn, c);
  const def = PART_BY_ID.get(part.shape);
  const warnings = partWarnings(part, faction, info);
  const weightedBones = info?.bonesLod0.filter((b) => b.vertexCount > 0).map((b) => ({ id: b.name, name: b.name.replace(/_/g, ' ') })) ?? [];
  return (
    <>
      <Section title="Part">
        <TextInput label="Name" value={part.name} onChange={(v) => P((p) => { p.name = v; }, 'name')} />
        <Slider label="Size" value={part.scale} min={0.1} max={5} format={pct} onChange={(v) => P((p) => { p.scale = v; }, 'scale')} />
        {warnings.map((w) => <div key={w} className="warning"><Icon.warn /> {w}</div>)}
        {def?.params.filter((pd) => pd.id !== 'size').map((pd) => (
          <Slider key={pd.id} label={pd.name} value={part.params[pd.id] ?? pd.value} min={pd.min} max={pd.max} step={pd.step} onChange={(v) => P((p) => { p.params[pd.id] = v; }, 'pp' + pd.id)} />
        ))}
        {part.shape === 'mesh' && <Toggle label="Use the model's own texture" value={part.useTexture} onChange={(v) => P((p) => { p.useTexture = v; })} />}
      </Section>
      <Section title="Colours">
        {part.slots.map((s, i) => (
          <div key={i} className="slot">
            <ColorInput label={def?.slots[i]?.name ?? `Colour ${i + 1}`} value={s.color} swatches={PALETTE} onChange={(c) => P((p) => { p.slots[i].color = c; }, 'sc' + i)} />
            <FinishPicker finish={s.finish} glow={s.glow} onFinish={(f) => P((p) => { p.slots[i].finish = f; })} onGlow={(g) => P((p) => { p.slots[i].glow = g; }, 'sg' + i)} />
          </div>
        ))}
      </Section>
      <Section title="Placement">
        <div className="row gap">
          <button className={gizmo === 'orbit' ? 'on' : ''} title="Drag the arrows in the viewport" onClick={() => store.set({ tool: 'orbit' })}><Icon.move /> Gizmo</button>
          <button onClick={() => P((p) => { p.offset = [0, 0, 0]; p.rotation = [0, 0, 0]; p.scale = 1; p.stretch = [1, 1, 1]; })}><Icon.reset /> Reset</button>
        </div>
        <Select label="Attach to" value={part.anchor} options={ANCHORS} onChange={(v) => P((p) => { p.anchor = v; p.bone = undefined; })} />
        <Select label="Follows bone" value={part.bone ?? ''} options={[{ id: '', name: 'Automatic' }, ...weightedBones]} onChange={(v) => P((p) => { p.bone = v || undefined; })} />
        <Vec3Input label="Offset" value={part.offset} onChange={(v) => P((p) => { p.offset = v; }, 'off')} />
        <Vec3Input label="Rotation°" value={part.rotation} step={1} onChange={(v) => P((p) => { p.rotation = v; }, 'rot')} />
        <Vec3Input label="Stretch" value={part.stretch} onChange={(v) => P((p) => { p.stretch = v.map((x) => Math.max(0.05, x)) as [number, number, number]; }, 'str')} />
        <Toggle label="Mirror copy on the other side" value={part.mirror} onChange={(v) => P((p) => { p.mirror = v; })} />
      </Section>
    </>
  );
}
