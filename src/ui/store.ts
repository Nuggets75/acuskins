// App state: a tiny external store with undo/redo for the skin pack.
import { useSyncExternalStore } from 'react';
import type { FactionKey, UpgradeState } from '../lib/acu';
import type { Finish, Skin } from '../lib/skin';
import type { FactionInfo, BakeReply } from '../worker/protocol';

export type Pack = Record<FactionKey, Skin | null>;

export interface Brush {
  color: string;
  finish: Finish;
  glow: number;
  /** fraction of model height */
  radius: number;
  hardness: number;
  opacity: number;
  mirror: boolean;
  erase: boolean;
}

export type Tool = 'orbit' | 'paint' | 'decal';

export interface State {
  phase: 'load' | 'opening' | 'editor';
  error: string | null;
  available: FactionKey[];
  faction: FactionKey;
  info: Partial<Record<FactionKey, FactionInfo>>;
  pack: Pack;
  past: Pack[];
  future: Pack[];
  selection: { kind: 'layer' | 'part'; id: string } | null;
  leftTab: 'presets' | 'layers' | 'parts';
  teamColor: string;
  upgrades: Record<FactionKey, UpgradeState>;
  lod: 0 | 1;
  walk: boolean;
  viewMode: 0 | 1 | 2 | 3;
  tool: Tool;
  brush: Brush;
  baking: boolean;
  lastBake: BakeReply | null;
  toast: { text: string; kind: 'info' | 'error' } | null;
  exportOpen: boolean;
  gameDir: FileSystemDirectoryHandle | null;
  sourceName: string;
  /** skins the user saved as their own presets */
  userPresets: Skin[];
  /** a running G / R / S / brush operation: header text shown over the viewport */
  modal: ModalInfo | null;
  panels: { left: boolean; right: boolean };
  helpOpen: boolean;
}

export interface ModalInfo {
  title: string;
  detail: string;
  keys: string;
  /** screen line from the pivot to the mouse (rotate / scale), client pixels */
  line?: [number, number, number, number];
  /** brush size circle, client pixels */
  circle?: { x: number; y: number; r: number; fill?: number };
}

const initial: State = {
  phase: 'load', error: null, available: [], faction: 'uef', info: {},
  pack: { uef: null, aeon: null, cybran: null, seraphim: null }, past: [], future: [],
  selection: null, leftTab: 'presets', teamColor: '#e8452c',
  upgrades: { uef: {}, aeon: {}, cybran: {}, seraphim: {} }, lod: 0, walk: false, viewMode: 0,
  tool: 'orbit',
  brush: { color: '#ff3d8b', finish: 'satin', glow: 0.5, radius: 0.025, hardness: 0.6, opacity: 1, mirror: true, erase: false },
  baking: false, lastBake: null, toast: null, exportOpen: false, gameDir: null, sourceName: '', userPresets: [],
  modal: null, panels: { left: true, right: true }, helpOpen: false,
};

let state = initial;
const subs = new Set<() => void>();

export const store = {
  get: () => state,
  set(patch: Partial<State> | ((s: State) => Partial<State>)) {
    const p = typeof patch === 'function' ? patch(state) : patch;
    state = { ...state, ...p };
    subs.forEach((f) => f());
  },
  subscribe(f: () => void) { subs.add(f); return () => subs.delete(f); },
};

export function useStore<T>(sel: (s: State) => T): T {
  return useSyncExternalStore(store.subscribe, () => sel(state));
}

// ---- pack editing with history

let coalesceKey: string | null = null;
let coalesceTimer: ReturnType<typeof setTimeout> | null = null;

/** Replace the current faction's skin. Edits with the same coalesce key within 600 ms form one undo step. */
export function editSkin(fn: (s: Skin) => Skin | void, coalesce?: string) {
  const s = state;
  const cur = s.pack[s.faction];
  if (!cur) return;
  const draft: Skin = JSON.parse(JSON.stringify(cur));
  const res = fn(draft) ?? draft;
  const pack = { ...s.pack, [s.faction]: res };
  const merge = coalesce && coalesce === coalesceKey;
  if (coalesceTimer) clearTimeout(coalesceTimer);
  coalesceKey = coalesce ?? null;
  if (coalesce) coalesceTimer = setTimeout(() => { coalesceKey = null; }, 600);
  store.set({ pack, past: merge ? s.past : [...s.past.slice(-80), s.pack], future: [] });
}

/** Show a skin without touching undo history (live preview while dragging). */
export function previewSkin(skin: Skin) {
  const s = state;
  store.set({ pack: { ...s.pack, [s.faction]: skin } });
}

/** End a preview: one undo step from the snapshot, or restore it when nothing changed. */
export function commitPreview(snap: { pack: Pack; past: Pack[]; future: Pack[] }, changed: boolean) {
  coalesceKey = null;
  if (!changed) { store.set({ pack: snap.pack, past: snap.past, future: snap.future }); return; }
  store.set({ past: [...snap.past.slice(-80), snap.pack], future: [] });
}

export function setSkin(f: FactionKey, skin: Skin | null) {
  const s = state;
  coalesceKey = null;
  store.set({ pack: { ...s.pack, [f]: skin }, past: [...s.past.slice(-80), s.pack], future: [] });
}

export function undo() {
  const s = state;
  if (!s.past.length) return;
  coalesceKey = null;
  store.set({ pack: s.past[s.past.length - 1], past: s.past.slice(0, -1), future: [s.pack, ...s.future] });
}

export function redo() {
  const s = state;
  if (!s.future.length) return;
  coalesceKey = null;
  store.set({ pack: s.future[0], past: [...s.past, s.pack], future: s.future.slice(1) });
}

export function toast(text: string, kind: 'info' | 'error' = 'info') {
  store.set({ toast: { text, kind } });
  setTimeout(() => { if (state.toast?.text === text) store.set({ toast: null }); }, kind === 'error' ? 7000 : 3500);
}

export const currentSkin = (s: State) => s.pack[s.faction];
