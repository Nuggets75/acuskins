// Blender-style keymap for the editor. The full list is in Shortcuts.tsx;
// keep the two in step.
import { store, undo, redo, editSkin, toast } from './store';
import { vp } from './viewportApi';
import { saveSkinFile } from './actions';
import { uid, type Part, type Layer } from '../lib/skin';

const TEXT_INPUTS = new Set(['text', 'number', 'search', 'email', 'url', 'password', 'tel']);

/** true while the user types into a field (sliders and checkboxes don't count) */
function typing(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el) return false;
  if (el.isContentEditable || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  return el.tagName === 'INPUT' && TEXT_INPUTS.has((el as HTMLInputElement).type);
}

const STEP = (15 * Math.PI) / 180;

export function installHotkeys(): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (e.defaultPrevented || typing(e.target)) return;
    const s = store.get();
    if (s.modal || s.phase !== 'editor') return;
    const key = e.key, lower = key.toLowerCase(), code = e.code;
    const ctrl = e.ctrlKey || e.metaKey, shift = e.shiftKey, alt = e.altKey;
    const run = (f: () => void) => {
      e.preventDefault();
      // a focused button would also react to Space / Enter
      if (document.activeElement instanceof HTMLButtonElement) document.activeElement.blur();
      f();
    };

    if (key === 'F1' || key === '?') return run(() => store.set({ helpOpen: !s.helpOpen }));
    if (s.helpOpen) { if (key === 'Escape') run(() => store.set({ helpOpen: false })); return; }
    if (s.exportOpen) { if (key === 'Escape') run(() => store.set({ exportOpen: false })); return; }

    if (ctrl) {
      if (lower === 'z' && !shift) return run(undo);
      if (lower === 'y' || (lower === 'z' && shift)) return run(redo);
      if (lower === 's') return run(() => { const sk = s.pack[s.faction]; if (sk) saveSkinFile(sk); else toast('Nothing to save: this ACU is stock'); });
      if (lower === 'o') return run(() => document.getElementById('open-skin-input')?.click());
      if (key === ' ') return run(() => { const any = s.panels.left || s.panels.right; store.set({ panels: { left: !any, right: !any } }); });
      // Ctrl+numpad: the opposite views (browsers keep Ctrl+number row for tab switching)
      if (code === 'Numpad1') return run(() => vp.view('back'));
      if (code === 'Numpad3') return run(() => vp.view('left'));
      if (code === 'Numpad7') return run(() => vp.view('bottom'));
      return;
    }

    // views: numpad, and the number row like Blender's "Emulate Numpad"
    if (!shift && !alt) {
      const num = /^(Numpad|Digit)(\d)$/.exec(code);
      if (num) {
        const d = +num[2];
        const act: Record<number, () => void> = {
          1: () => vp.view('front'), 3: () => vp.view('right'), 7: () => vp.view('top'), 9: () => vp.view('opposite'),
          5: () => vp.toggleOrtho(), 0: () => vp.view('home'),
          4: () => vp.orbit(STEP, 0), 6: () => vp.orbit(-STEP, 0), 8: () => vp.orbit(0, STEP), 2: () => vp.orbit(0, -STEP),
        };
        if (act[d]) return run(act[d]);
      }
      if (code === 'NumpadAdd' || code === 'Equal') return run(() => vp.zoom(1.25));
      if (code === 'NumpadSubtract' || code === 'Minus') return run(() => vp.zoom(0.8));
      if (code === 'NumpadDecimal') return run(vp.frameSelected);
      if (key === 'Home') return run(vp.frameAll);
    }
    if (shift && lower === 'c') return run(vp.frameAll);

    const sel = s.selection;
    const sk = s.pack[s.faction];
    const painting = s.tool === 'paint';

    if (key === 'Escape') return run(() => store.set({ tool: 'orbit' }));
    if (key === 'Tab') return run(() => store.set({ tool: painting ? 'orbit' : 'paint' }));
    if (key === ' ' && !shift) return run(() => store.set({ walk: !s.walk, tool: 'orbit' }));
    if (key === 'F2' && sel && sk) return run(() => rename(sel));
    if (lower === 'n' && !alt && !shift) return run(() => store.set({ panels: { ...s.panels, right: !s.panels.right } }));
    if (lower === 't' && !alt && !shift) return run(() => store.set({ panels: { ...s.panels, left: !s.panels.left } }));
    if (lower === 'z' && !alt && !shift) return run(() => store.set({ viewMode: ((s.viewMode + 1) % 4) as 0 | 1 | 2 | 3 }));
    if (lower === 'a' && shift && !alt) return run(() => {
      store.set({ leftTab: 'parts', panels: { ...s.panels, left: true }, tool: 'orbit' });
      window.dispatchEvent(new Event('acu-open-library'));
    });
    if (lower === 'a' && alt) return run(() => store.set({ selection: null }));

    if (painting) {
      if (lower === 'f') return run(() => vp.brushModal(shift ? 'strength' : 'radius'));
      if (lower === 's' && !alt) return run(vp.sampleColour);
      if (key === '[' || key === ']') return run(() => {
        const b = store.get().brush;
        store.set({ brush: { ...b, radius: Math.min(0.15, Math.max(0.004, b.radius * (key === ']' ? 1.15 : 1 / 1.15))) } });
      });
    }

    if (lower === 'h' && alt) return run(() => hide('', false, 'unhide'));
    if (!sel || !sk) return;
    const isPart = sel.kind === 'part';
    const layer = !isPart ? sk.layers.find((l) => l.id === sel.id) : undefined;
    const isDecal = layer?.type === 'decal';

    if ((lower === 'g' || lower === 'r' || lower === 's') && !painting) {
      if (alt) return run(() => clearTransform(sel.id, isPart, lower));
      if (!shift && (isPart || isDecal)) return run(() => { store.set({ tool: 'orbit' }); vp.transform(({ g: 'grab', r: 'rotate', s: 'scale' } as const)[lower as 'g' | 'r' | 's']); });
    }
    if (lower === 'd' && shift && !alt) return run(() => duplicate(sel.id, isPart, isPart || isDecal));
    if ((lower === 'x' && !shift && !alt) || key === 'Delete') return run(() => remove(sel.id, isPart));
    if (lower === 'h') return run(() => hide(sel.id, isPart, shift ? 'others' : 'this'));
  };
  window.addEventListener('keydown', onKey);
  return () => window.removeEventListener('keydown', onKey);
}

function rename(sel: { kind: 'layer' | 'part'; id: string }) {
  const sk = store.get().pack[store.get().faction];
  const item = sel.kind === 'part' ? sk?.parts.find((p) => p.id === sel.id) : sk?.layers.find((l) => l.id === sel.id);
  if (!item) return;
  const name = window.prompt('Rename', item.name);
  if (!name) return;
  editSkin((x) => {
    const it = sel.kind === 'part' ? x.parts.find((p) => p.id === sel.id) : x.layers.find((l) => l.id === sel.id);
    if (it) it.name = name;
  });
}

function clearTransform(id: string, isPart: boolean, key: string) {
  editSkin((x) => {
    if (isPart) {
      const p = x.parts.find((q) => q.id === id);
      if (!p) return;
      if (key === 'g') p.offset = [0, 0, 0];
      if (key === 'r') p.rotation = [0, 0, 0];
      if (key === 's') { p.scale = 1; p.stretch = [1, 1, 1]; }
    } else {
      const l = x.layers.find((q) => q.id === id);
      if (l?.type === 'decal' && key === 'r') l.rotation = 0;
    }
  });
}

/** Blender-style copy name: Name -> Name.001 -> Name.002 */
function copyName(name: string, taken: string[]): string {
  const stem = name.replace(/\.\d{3}$/, '');
  for (let i = 1; i < 1000; i++) {
    const n = `${stem}.${String(i).padStart(3, '0')}`;
    if (!taken.includes(n)) return n;
  }
  return stem + ' copy';
}

function duplicate(id: string, isPart: boolean, grab: boolean) {
  const nid = uid(isPart ? 'p' : 'l');
  editSkin((x) => {
    if (isPart) {
      const i = x.parts.findIndex((p) => p.id === id);
      if (i < 0) return;
      const c: Part = { ...JSON.parse(JSON.stringify(x.parts[i])), id: nid, name: copyName(x.parts[i].name, x.parts.map((p) => p.name)) };
      x.parts.splice(i + 1, 0, c);
    } else {
      const i = x.layers.findIndex((l) => l.id === id);
      if (i < 0) return;
      const c: Layer = { ...JSON.parse(JSON.stringify(x.layers[i])), id: nid, name: copyName(x.layers[i].name, x.layers.map((l) => l.name)) };
      x.layers.splice(i + 1, 0, c);
    }
  });
  store.set({ selection: { kind: isPart ? 'part' : 'layer', id: nid }, tool: 'orbit' });
  if (grab) vp.transform('grab');
}

function remove(id: string, isPart: boolean) {
  const sk = store.get().pack[store.get().faction];
  const name = (isPart ? sk?.parts.find((p) => p.id === id) : sk?.layers.find((l) => l.id === id))?.name;
  editSkin((x) => {
    if (isPart) x.parts = x.parts.filter((p) => p.id !== id);
    else x.layers = x.layers.filter((l) => l.id !== id);
  });
  store.set({ selection: null, tool: 'orbit' });
  if (name) toast(`Deleted ${name}. Ctrl+Z brings it back.`);
}

function hide(id: string, isPart: boolean, mode: 'this' | 'others' | 'unhide') {
  editSkin((x) => {
    const list: { id: string; visible: boolean }[] = isPart ? x.parts : x.layers;
    if (mode === 'unhide') { x.parts.forEach((p) => { p.visible = true; }); x.layers.forEach((l) => { l.visible = true; }); return; }
    for (const it of list) {
      if (mode === 'this' && it.id === id) it.visible = !it.visible;
      if (mode === 'others' && it.id !== id) it.visible = false;
    }
  });
}
