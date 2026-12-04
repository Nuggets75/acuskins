// User actions that touch the engine, storage or several parts of state.
import { Engine } from './engine';
import { store, toast, setSkin, editSkin, type Pack } from './store';
import { kvGet, kvSet, kvDel } from './persist';
import { readInstalled, hasPermission } from './install';
import { FACTION_KEYS, FACTIONS, CACHE_VERSION, type FactionKey } from '../lib/acu';
import { FAF_FILES, FAF_RAW } from '../lib/faf';
import { PRESET_BY_ID } from '../lib/presets';
import { emptySkin, uid, cloneSkin, type Skin, type Layer, type Part } from '../lib/skin';
import { fill, pattern, decal, paint, part } from '../lib/factory';
import { STICKERS, stickerDataUrl } from '../lib/stickers';

export const engine = new Engine();
engine.onBakeStart = () => store.set({ baking: true });
engine.onBaked = (r) => {
  const s = store.get();
  if (r.faction === s.faction && r.lod === s.lod) store.set({ baking: false, lastBake: r });
  else store.set({ baking: false });
};
engine.onError = (m) => { store.set({ baking: false }); toast(m, 'error'); };

let saveTimer: ReturnType<typeof setTimeout> | null = null;
store.subscribe(() => {
  const s = store.get();
  if (s.phase !== 'editor') return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { kvSet('pack', store.get().pack); }, 800);
});

interface GameCache { version: number; blob: Blob; source: string }

interface FafCache { paths: string; fetched: number; files: Record<string, Uint8Array> }
const FAF_MAX_AGE = 7 * 24 * 3600 * 1000;

/** FAF's own copies of a few ACU files (faf.ts), from FAF's GitHub, kept for a week.
 *  Without them the preview falls back to the stock files; the export is right either way. */
async function fafFiles(): Promise<Record<string, Uint8Array>> {
  const paths = FAF_FILES.map((f) => f.path).join('|');
  const cached = await kvGet<FafCache>('fafFiles');
  const have = cached && cached.paths === paths ? cached.files : {};
  if (cached && cached.paths === paths && Date.now() - cached.fetched < FAF_MAX_AGE) return have;
  const got: Record<string, Uint8Array> = { ...have };
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 15000);
  try {
    await Promise.all(FAF_FILES.map(async (f) => {
      const r = await fetch(FAF_RAW + f.path, { signal: ctl.signal });
      if (r.ok) got[f.path] = new Uint8Array(await r.arrayBuffer());
    }));
    await kvSet('fafFiles', { paths, fetched: Date.now(), files: got } satisfies FafCache);
  } catch { /* offline or GitHub unreachable: keep what we have */ }
  clearTimeout(timer);
  return got;
}

async function afterOpen(file: Blob, name: string, fromCache = false) {
  store.set({ phase: 'opening', error: null });
  try {
    const { factions: available, cache } = await engine.open(file, await fafFiles());
    if (cache) await kvSet('gameCache', { version: CACHE_VERSION, blob: cache, source: name } satisfies GameCache);
    const saved = await kvGet<Pack>('pack');
    const pack: Pack = { uef: null, aeon: null, cybran: null, seraphim: null };
    if (saved) for (const f of FACTION_KEYS) if (saved[f]?.format === 'acuskin') pack[f] = saved[f];
    const userPresets = (await kvGet<Skin[]>('userPresets')) ?? [];
    // a game folder connected for direct installs earlier (handle only, no permission yet)
    const gameDir = (await kvGet<FileSystemDirectoryHandle>('gameDir')) ?? null;
    store.set({ available, pack, phase: 'editor', sourceName: name, past: [], future: [], userPresets, gameDir });
    await selectFaction(available[0]);
  } catch (e) {
    if (fromCache) {
      // a broken cache must never lock anyone out: drop it and ask for units.scd again
      await kvDel('gameCache');
      store.set({ phase: 'load', error: null });
    } else {
      store.set({ phase: 'load', error: (e as Error).message });
    }
  }
}

export async function openFile(file: File) {
  await afterOpen(file, file.name);
}

/** Opens the ACU files kept from an earlier visit. False when there are none.
 *  Runs once per page load. */
let cachedTry: Promise<boolean> | null = null;
export function openCached(): Promise<boolean> {
  if (!cachedTry) cachedTry = tryCached();
  return cachedTry;
}

async function tryCached(): Promise<boolean> {
  const c = await kvGet<GameCache>('gameCache');
  if (!c || c.version !== CACHE_VERSION || !(c.blob instanceof Blob)) {
    if (c) await kvDel('gameCache');
    return false;
  }
  await afterOpen(c.blob, c.source, true);
  return store.get().phase === 'editor';
}

export async function selectFaction(f: FactionKey) {
  if (store.get().faction === f && store.get().lastBake?.faction === f) return;
  store.set({ faction: f, selection: null, lastBake: null, tool: 'orbit', lod: FACTIONS[f].lods === 1 ? 0 : store.get().lod });
  const s = store.get();
  if (!s.info[f]) {
    try {
      const info = await engine.load(f);
      store.set({ info: { ...store.get().info, [f]: info } });
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }
}

export function applyPreset(id: string, allFactions = false) {
  const p = PRESET_BY_ID.get(id);
  if (!p) return;
  const s = store.get();
  const targets = allFactions ? s.available : [s.faction];
  const missing = targets.filter((f) => !s.info[f]);
  const go = () => {
    const st = store.get();
    const pack = { ...st.pack };
    for (const f of targets) {
      const info = st.info[f];
      if (info) pack[f] = p.build(f, info.anchors);
    }
    store.set({ pack, past: [...st.past.slice(-80), st.pack], future: [], selection: null, leftTab: 'layers' });
    toast(`${p.name} applied${allFactions ? ' to every ACU' : ''}`);
  };
  if (missing.length) Promise.all(missing.map((f) => engine.load(f).then((info) => store.set({ info: { ...store.get().info, [f]: info } })))).then(go);
  else go();
}

export function startEmpty() {
  const s = store.get();
  setSkin(s.faction, emptySkin(s.faction, `${FACTIONS[s.faction].name} custom`));
  store.set({ leftTab: 'layers' });
}

export function resetToStock() {
  const s = store.get();
  setSkin(s.faction, null);
  store.set({ selection: null });
}

export function ensureSkin(): Skin {
  const s = store.get();
  let sk = s.pack[s.faction];
  if (!sk) { sk = emptySkin(s.faction, `${FACTIONS[s.faction].name} custom`); setSkin(s.faction, sk); }
  return sk;
}

export function addLayer(kind: Layer['type']) {
  ensureSkin();
  const s = store.get();
  const info = s.info[s.faction];
  let layer: Layer;
  switch (kind) {
    case 'fill': layer = fill('Colour', '#c8102e', 'satin'); break;
    case 'pattern': layer = pattern('Pattern', 'camo', ['#4b5320', '#2f3a1f', '#6b5b3e', '#1d1f17'], 'matte'); break;
    case 'paint': layer = paint('Paint'); break;
    case 'decal': {
      const st = STICKERS[0];
      const imgId = uid('i');
      editSkin((sk) => { sk.images.push({ id: imgId, name: 'sticker:' + st.id, src: stickerDataUrl(st) }); });
      const a = info?.anchors.chest;
      layer = decal('Decal', imgId, { pos: a ? a.pos : [0, 0, 0], normal: [0, 0, 1], size: a ? a.size * 0.5 : 1 });
      break;
    }
  }
  editSkin((sk) => { sk.layers.push(layer); });
  store.set({ selection: { kind: 'layer', id: layer.id }, leftTab: 'layers', tool: kind === 'paint' ? 'paint' : kind === 'decal' ? 'decal' : 'orbit' });
}

export function addPart(shape: string) {
  ensureSkin();
  const p = part(shape);
  editSkin((sk) => { sk.parts.push(p); });
  store.set({ selection: { kind: 'part', id: p.id }, leftTab: 'parts', tool: 'orbit' });
}

export function duplicateLayer(id: string) {
  let nid = '';
  editSkin((sk) => {
    const i = sk.layers.findIndex((l) => l.id === id);
    if (i < 0) return;
    const c = JSON.parse(JSON.stringify(sk.layers[i])) as Layer;
    c.id = nid = uid('l');
    c.name += ' copy';
    sk.layers.splice(i + 1, 0, c);
  });
  if (nid) store.set({ selection: { kind: 'layer', id: nid } });
}

export function duplicatePart(id: string) {
  let nid = '';
  editSkin((sk) => {
    const i = sk.parts.findIndex((l) => l.id === id);
    if (i < 0) return;
    const c = JSON.parse(JSON.stringify(sk.parts[i])) as Part;
    c.id = nid = uid('p');
    c.name += ' copy';
    c.offset = [c.offset[0] + 0.1, c.offset[1], c.offset[2]];
    sk.parts.splice(i + 1, 0, c);
  });
  if (nid) store.set({ selection: { kind: 'part', id: nid } });
}

export function copySkinTo(target: FactionKey) {
  const s = store.get();
  const src = s.pack[s.faction];
  if (!src) return;
  const c = cloneSkin(src);
  c.faction = target;
  c.id = uid('s');
  // decals and paint are placed on this ACU's surface; drop them on another model
  const dropped = c.layers.filter((l) => l.type === 'decal' || l.type === 'paint').length;
  c.layers = c.layers.filter((l) => l.type !== 'decal' && l.type !== 'paint');
  if (src.preset && s.info[target]) {
    const fresh = PRESET_BY_ID.get(src.preset)?.build(target, s.info[target]!.anchors);
    if (fresh) c.layers = [...c.layers, ...fresh.layers.filter((l) => l.type === 'decal')];
  }
  setSkin(target, c);
  toast(`Copied to ${FACTIONS[target].name}${dropped ? ` (${dropped} decal/paint layer${dropped > 1 ? 's' : ''} left out: they are placed on this ACU's shape)` : ''}`);
}

// ---- skin files

export function saveSkinFile(skin: Skin) {
  const blob = new Blob([JSON.stringify(skin)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${skin.name.replace(/[^\w\- ]+/g, '').trim() || 'skin'}.acuskin`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

export async function loadSkinFile(file: File) {
  try {
    const sk = JSON.parse(await file.text()) as Skin;
    if (sk.format !== 'acuskin') throw new Error('Not an ACU skin file');
    const s = store.get();
    if (sk.faction !== s.faction) {
      toast(`This skin was made for the ${FACTIONS[sk.faction]?.name ?? sk.faction} ACU, switched to it.`);
      await selectFaction(sk.faction);
    }
    setSkin(sk.faction, sk);
    store.set({ leftTab: 'layers', selection: null });
  } catch (e) {
    toast('Could not load skin: ' + (e as Error).message, 'error');
  }
}

export async function refreshInstalled() {
  const dir = store.get().gameDir;
  // without a granted permission every read fails, which would look like a deleted skins.scd
  if (!dir || !(await hasPermission(dir))) return null;
  try { return await readInstalled(dir); } catch { return null; }
}

// ---- user presets

export async function saveAsPreset(skin: Skin) {
  const name = window.prompt('Name for your preset', skin.name);
  if (!name) return;
  const p = cloneSkin(skin);
  p.id = uid('u');
  p.name = name;
  const list = [p, ...store.get().userPresets.filter((x) => x.name !== name)];
  store.set({ userPresets: list });
  await kvSet('userPresets', list);
  toast(`Saved "${name}" to My presets`);
}

export async function deleteUserPreset(id: string) {
  const list = store.get().userPresets.filter((x) => x.id !== id);
  store.set({ userPresets: list });
  await kvSet('userPresets', list);
}

/** Puts a saved preset on the current ACU (or all). Decals and paint only carry over to the ACU they were made on. */
export function applyUserPreset(id: string, allFactions = false) {
  const s = store.get();
  const src = s.userPresets.find((x) => x.id === id);
  if (!src) return;
  const targets = allFactions ? s.available : [s.faction];
  const pack = { ...s.pack };
  let dropped = 0;
  for (const f of targets) {
    const c = cloneSkin(src);
    c.id = uid('s');
    c.faction = f;
    if (f !== src.faction) {
      dropped += c.layers.filter((l) => l.type === 'decal' || l.type === 'paint').length;
      c.layers = c.layers.filter((l) => l.type !== 'decal' && l.type !== 'paint');
    }
    pack[f] = c;
  }
  store.set({ pack, past: [...s.past.slice(-80), s.pack], future: [], selection: null, leftTab: 'layers' });
  toast(`${src.name} applied${dropped ? '. Decals and paint stay on the ACU they were made on.' : ''}`);
}
