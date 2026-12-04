// Blender-style modal transforms for parts and decals.
//
// G moves, R rotates, S scales. While one runs: X / Y / Z lock to an axis
// (press again for the part's own axis, a third time to unlock), Shift+X / Y / Z
// lock to the plane without that axis, typing a number sets an exact value,
// Ctrl snaps, Shift moves slower, G / R / S switch mode, a click or Enter
// confirms and a right-click or Esc cancels. The whole operation is one undo step.
import * as THREE from 'three';
import type { AcuViewer } from '../viewer/viewer';
import { store, previewSkin, commitPreview } from './store';
import { partLocalMesh, type Anchors } from '../lib/parts/place';
import type { Part, DecalLayer, Skin } from '../lib/skin';

export type TKind = 'grab' | 'rotate' | 'scale';
export interface TransformTarget { kind: 'part' | 'decal'; id: string; mirrored?: boolean }
export interface TransformOpts {
  anchors: Anchors;
  /** model height, for line lengths */
  height: number;
  /** client pixels where the operation starts */
  mouse: { x: number; y: number };
  /** drag mode: started by dragging a part, confirmed by releasing the button */
  drag?: boolean;
  onEnd?: () => void;
}

interface Axis { i: 0 | 1 | 2; local: boolean; plane: boolean }

const AXIS = ['X', 'Y', 'Z'];
const AXIS_COLOR = [0xff4d5e, 0x7bd23c, 0x4d8dff];
const UNIT = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
const DEG = Math.PI / 180;
const mirrorX = (p: THREE.Vector3) => new THREE.Vector3(-p.x, p.y, p.z);
// `|| 0` turns -0 into 0
const r4 = (x: number) => Math.round(x * 1e4) / 1e4 || 0;
const fmt = (x: number, d = 3) => { const v = +x.toFixed(d) || 0; return (v >= 0 ? ' ' : '') + v.toFixed(d); };

let active: Modal | null = null;
let simple = false;
export const transformActive = () => !!active || simple;

/** A minimal modal (brush size / strength): mouse moves adjust, click or Enter
 *  confirms, right-click or Esc cancels. */
export function runSimpleModal(h: { move: (x: number, y: number) => void; confirm: () => void; cancel: () => void }): boolean {
  if (active || simple) return false;
  simple = true;
  const move = (e: PointerEvent) => h.move(e.clientX, e.clientY);
  const down = (e: PointerEvent) => {
    e.preventDefault(); e.stopPropagation();
    if (e.button === 2) finish(false); else if (e.button === 0) finish(true);
  };
  const key = (e: KeyboardEvent) => {
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.key === 'Escape') finish(false);
    else if (e.key === 'Enter' || e.key === ' ') finish(true);
  };
  const blur = () => finish(false);
  const finish = (ok: boolean) => {
    window.removeEventListener('pointermove', move, true);
    window.removeEventListener('pointerdown', down, true);
    window.removeEventListener('keydown', key, true);
    window.removeEventListener('blur', blur);
    setTimeout(() => window.removeEventListener('contextmenu', blockMenu, true), 400);
    simple = false;
    if (ok) h.confirm(); else h.cancel();
    store.set({ modal: null });
  };
  window.addEventListener('pointermove', move, true);
  window.addEventListener('pointerdown', down, true);
  window.addEventListener('keydown', key, true);
  window.addEventListener('contextmenu', blockMenu, true);
  window.addEventListener('blur', blur);
  return true;
}

/** Starts a modal transform. Returns false if the target is missing. */
export function startTransform(v: AcuViewer, kind: TKind, target: TransformTarget, opts: TransformOpts): boolean {
  if (active) return false;
  const s = store.get();
  const skin = s.pack[s.faction];
  if (!skin) return false;
  const obj = target.kind === 'part' ? skin.parts.find((p) => p.id === target.id) : skin.layers.find((l) => l.id === target.id && l.type === 'decal');
  if (!obj) return false;
  active = new Modal(v, kind, target, opts, skin);
  return true;
}

function planeHit(ray: THREE.Ray, p: THREE.Vector3, n: THREE.Vector3): THREE.Vector3 | null {
  const den = ray.direction.dot(n);
  if (Math.abs(den) < 1e-4) return null;
  const t = p.clone().sub(ray.origin).dot(n) / den;
  return ray.origin.clone().addScaledVector(ray.direction, t);
}

/** parameter t of the point on line p + t*a closest to the ray */
function lineParam(ray: THREE.Ray, p: THREE.Vector3, a: THREE.Vector3): number | null {
  const w0 = p.clone().sub(ray.origin);
  const b = a.dot(ray.direction);
  const den = 1 - b * b;
  if (den < 1e-4) return null;
  return (b * ray.direction.dot(w0) - a.dot(w0)) / den;
}

class Modal {
  private snap: { pack: State['pack']; past: State['past']; future: State['future'] };
  private skin0: Skin;
  private orig: Part | DecalLayer;
  private base: Part | DecalLayer;
  private cur: Part | DecalLayer;
  private axis: Axis | null = null;
  private num = '';
  private eff: THREE.Vector2;
  private last: THREE.Vector2;
  private start: THREE.Vector2;
  private shift = false;
  private ctrl = false;
  private theta = 0;
  private lastAngle: number | null = null;
  private prevDelta = new THREE.Vector3();
  private ghost: THREE.Object3D | null = null;
  private ghostParts: THREE.Object3D[] = [];
  private lines: THREE.Line[] = [];
  private lastPreview = 0;
  private previewTimer: ReturnType<typeof setTimeout> | null = null;
  private wasWalking: boolean;

  constructor(private v: AcuViewer, private kind: TKind, private target: TransformTarget, private opts: TransformOpts, skin: Skin) {
    const s = store.get();
    this.snap = { pack: s.pack, past: s.past, future: s.future };
    this.skin0 = JSON.parse(JSON.stringify(skin));
    const obj = this.find(this.skin0)!;
    this.orig = JSON.parse(JSON.stringify(obj));
    this.base = JSON.parse(JSON.stringify(obj));
    this.cur = JSON.parse(JSON.stringify(obj));
    this.eff = new THREE.Vector2(opts.mouse.x, opts.mouse.y);
    this.last = this.eff.clone();
    this.start = this.eff.clone();
    this.wasWalking = s.walk;
    if (s.walk) store.set({ walk: false });
    v.controls.enabled = false;
    if (target.kind === 'part') this.makeGhost(skin);
    window.addEventListener('pointermove', this.onMove, true);
    window.addEventListener('pointerdown', this.onDown, true);
    window.addEventListener('pointerup', this.onUp, true);
    window.addEventListener('keydown', this.onKey, true);
    window.addEventListener('keyup', this.onKeyUp, true);
    window.addEventListener('contextmenu', blockMenu, true);
    window.addEventListener('blur', this.cancel);
    this.update();
  }

  private find(skin: Skin): Part | DecalLayer | undefined {
    return this.target.kind === 'part'
      ? skin.parts.find((p) => p.id === this.target.id)
      : (skin.layers.find((l) => l.id === this.target.id) as DecalLayer | undefined);
  }

  // ------------------------------------------------------------------ geometry

  private frame(p: Part) {
    const a = this.opts.anchors[p.anchor === 'bone' ? 'headTop' : p.anchor];
    return { a, s: a.size };
  }

  private pivotOf(o: Part | DecalLayer): THREE.Vector3 {
    if (this.target.kind === 'decal') return new THREE.Vector3(...(o as DecalLayer).position);
    const p = o as Part;
    const { a, s } = this.frame(p);
    const v = new THREE.Vector3(...a.pos).addScaledVector(new THREE.Vector3(...p.offset), s);
    return this.target.mirrored ? mirrorX(v) : v;
  }

  private quatOf(p: Part) {
    return new THREE.Quaternion().setFromEuler(new THREE.Euler(p.rotation[0] * DEG, p.rotation[1] * DEG, p.rotation[2] * DEG, 'ZYX'));
  }

  private axisVec(ax: Axis): THREE.Vector3 {
    const e = UNIT[ax.i].clone();
    if (ax.local && this.target.kind === 'part') {
      e.applyQuaternion(this.quatOf(this.base as Part));
      if (this.target.mirrored) e.x = -e.x;
    }
    return e.normalize();
  }

  private numValue(): number | null {
    if (!this.num) return null;
    const x = parseFloat(this.num);
    return Number.isFinite(x) ? x : 0;
  }

  // ------------------------------------------------------------------ update

  private update() {
    const isPart = this.target.kind === 'part';
    const P0 = this.pivotOf(this.base);
    const C = this.v.toClient(P0);
    const val = this.numValue();
    let title = '', detail = '';
    let line: [number, number, number, number] | undefined;
    const cur: Part | DecalLayer = JSON.parse(JSON.stringify(this.base));

    if (this.kind === 'grab') {
      if (isPart) {
        const p = cur as Part, b = this.base as Part;
        const s = this.frame(b).s;
        let d = this.prevDelta.clone();
        const ax = this.axis;
        if (val !== null) {
          const free = ax && ax.plane ? ({ ...ax, i: ((ax.i + 1) % 3) as 0 | 1 | 2, plane: false }) : ax;
          d = this.axisVec(free ?? { i: 0, local: false, plane: false }).multiplyScalar(val * s);
        } else {
          const r0 = this.v.rayAt(this.start.x, this.start.y), r1 = this.v.rayAt(this.eff.x, this.eff.y);
          if (!ax) {
            const n = this.v.camera.getWorldDirection(new THREE.Vector3());
            const h0 = planeHit(r0, P0, n), h1 = planeHit(r1, P0, n);
            if (h0 && h1) d = h1.sub(h0);
          } else if (!ax.plane) {
            const a = this.axisVec(ax);
            const t0 = lineParam(r0, P0, a), t1 = lineParam(r1, P0, a);
            if (t0 !== null && t1 !== null) {
              let t = (t1 - t0) / s;
              if (this.ctrl) t = Math.round(t / 0.05) * 0.05;
              d = a.multiplyScalar(t * s);
            }
          } else {
            const n = this.axisVec(ax);
            const h0 = planeHit(r0, P0, n), h1 = planeHit(r1, P0, n);
            if (h0 && h1) d = h1.sub(h0);
          }
          if (this.ctrl && (!ax || ax.plane)) d.set(Math.round(d.x / s / 0.05) * 0.05 * s, Math.round(d.y / s / 0.05) * 0.05 * s, Math.round(d.z / s / 0.05) * 0.05 * s);
        }
        this.prevDelta.copy(d);
        const dOrig = this.target.mirrored ? mirrorX(d) : d;
        p.offset = [r4(b.offset[0] + dOrig.x / s), r4(b.offset[1] + dOrig.y / s), r4(b.offset[2] + dOrig.z / s)];
        title = 'Move';
        detail = `X${fmt(dOrig.x / s)}  Y${fmt(dOrig.y / s)}  Z${fmt(dOrig.z / s)}`;
      } else {
        const l = cur as DecalLayer;
        const C0 = this.v.toClient(new THREE.Vector3(...(this.base as DecalLayer).position));
        const tx = C0.x + this.eff.x - this.start.x, ty = C0.y + this.eff.y - this.start.y;
        const hit = this.v.pick(tx, ty);
        if (hit) {
          const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.v.camera.quaternion);
          l.position = [hit.point.x, hit.point.y, hit.point.z];
          l.normal = [hit.normal.x, hit.normal.y, hit.normal.z];
          l.up = [up.x, up.y, up.z];
        } else if (this.cur) {
          const c = this.cur as DecalLayer;
          l.position = c.position; l.normal = c.normal; l.up = c.up;
        }
        title = 'Move decal';
        detail = hit ? 'along the surface' : 'off the model';
      }
    } else if (this.kind === 'rotate') {
      if (this.eff.distanceTo(C) > 3) {
        const ang = Math.atan2(-(this.eff.y - C.y), this.eff.x - C.x);
        if (this.lastAngle !== null) {
          let da = ang - this.lastAngle;
          while (da > Math.PI) da -= 2 * Math.PI;
          while (da < -Math.PI) da += 2 * Math.PI;
          this.theta += da;
        }
        this.lastAngle = ang;
      }
      let ang = this.theta;
      if (isPart) {
        const p = cur as Part, b = this.base as Part;
        const toCam = this.v.cameraModel().sub(P0).normalize();
        const a = this.axis ? this.axisVec(this.axis) : toCam;
        if (this.axis) ang *= Math.sign(a.dot(toCam)) || 1;
        if (val !== null) ang = val * DEG;
        else if (this.ctrl) ang = Math.round(ang / (5 * DEG)) * 5 * DEG;
        const q = new THREE.Quaternion().setFromAxisAngle(a, ang).multiply(this.quatOf(b));
        const e = new THREE.Euler().setFromQuaternion(q, 'ZYX');
        p.rotation = [e.x, e.y, e.z].map((x) => Math.round((x / DEG) * 100) / 100 || 0) as [number, number, number];
      } else {
        if (val !== null) ang = val * DEG;
        else if (this.ctrl) ang = Math.round(ang / (5 * DEG)) * 5 * DEG;
        const l = cur as DecalLayer;
        l.rotation = Math.round(((this.base as DecalLayer).rotation + ang / DEG) * 10) / 10;
      }
      title = 'Rotate';
      detail = `${(ang / DEG).toFixed(1)}°`;
      line = [C.x, C.y, this.eff.x, this.eff.y];
    } else {
      const d0 = this.start.distanceTo(C);
      let f = 1 + (this.eff.distanceTo(C) - d0) / Math.max(d0, 40);
      if (val !== null) f = val;
      else if (this.ctrl) f = Math.round(f * 10) / 10;
      if (isPart) {
        const p = cur as Part, b = this.base as Part;
        const ax = this.axis;
        if (!ax) p.scale = Math.round(Math.max(0.02, b.scale * f) * 1000) / 1000;
        else for (let i = 0; i < 3; i++) {
          if (ax.plane ? i !== ax.i : i === ax.i) p.stretch[i] = Math.round(Math.max(0.05, b.stretch[i] * f) * 1000) / 1000;
        }
      } else {
        const l = cur as DecalLayer;
        l.size = r4(Math.max(0.01, (this.base as DecalLayer).size * f));
      }
      title = 'Resize';
      detail = f.toFixed(3);
      line = [C.x, C.y, this.eff.x, this.eff.y];
    }

    if (this.axis) {
      const ax = this.axis;
      const names = ax.plane ? AXIS.filter((_, i) => i !== ax.i).join('') : AXIS[ax.i];
      const space = this.kind === 'scale' || ax.local ? 'own' : 'global';
      detail += ax.plane ? `   on the ${space} ${names} plane` : `   along ${space} ${names}`;
    } else if (this.kind === 'rotate' && isPart) detail += '   around the view';
    if (this.num) detail += `   [${this.num}]`;
    if (this.ctrl) detail += '   snap';
    if (this.shift && !this.num) detail += '   precise';

    this.cur = cur;
    this.drawGhost();
    this.drawAxes(P0);
    const keys = isPart
      ? `${this.opts.drag ? 'Release to drop' : 'Click or Enter to confirm'} · Right-click or Esc to cancel · X Y Z lock an axis (twice: the part's own) · Shift+X Y Z lock a plane · type a number · Ctrl snap · Shift slow · G R S switch`
      : `${this.opts.drag ? 'Release to drop' : 'Click or Enter to confirm'} · Right-click or Esc to cancel · type a number · Ctrl snap · Shift slow · G R S switch`;
    store.set({ modal: { title, detail, keys, line } });
    this.schedulePreview();
  }

  private schedulePreview() {
    const now = performance.now();
    const wait = 90 - (now - this.lastPreview);
    if (this.previewTimer) return;
    if (wait <= 0) this.applyPreview();
    else this.previewTimer = setTimeout(() => { this.previewTimer = null; this.applyPreview(); }, wait);
  }

  private applyPreview() {
    this.lastPreview = performance.now();
    previewSkin(this.withCur());
  }

  private withCur(): Skin {
    const sk: Skin = JSON.parse(JSON.stringify(this.skin0));
    if (this.target.kind === 'part') sk.parts = sk.parts.map((p) => (p.id === this.target.id ? (this.cur as Part) : p));
    else sk.layers = sk.layers.map((l) => (l.id === this.target.id ? (this.cur as DecalLayer) : l));
    return sk;
  }

  // ------------------------------------------------------------------ visuals

  private makeGhost(skin: Skin) {
    const p = this.base as Part;
    const local = partLocalMesh(p, skin.meshes);
    if (!local) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(local.mesh.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(local.mesh.nrm, 3));
    g.setIndex(local.mesh.idx);
    const mat = new THREE.MeshNormalMaterial({ transparent: true, opacity: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const root = new THREE.Group();
    const copies = p.mirror ? [false, true] : [false];
    for (const m of copies) {
      const holder = new THREE.Group();
      if (m) holder.scale.set(-1, 1, 1);
      const h = new THREE.Object3D();
      h.rotation.order = 'ZYX';
      h.add(new THREE.Mesh(g, mat));
      holder.add(h);
      root.add(holder);
      this.ghostParts.push(h);
    }
    root.renderOrder = 9;
    this.v.overlay.add(root);
    this.ghost = root;
  }

  private drawGhost() {
    if (!this.ghost || this.target.kind !== 'part') return;
    const p = this.cur as Part;
    const { a, s } = this.frame(p);
    const gs = p.scale * (store.get().pack[store.get().faction]?.partScale ?? 1) * s;
    for (const h of this.ghostParts) {
      h.position.set(a.pos[0] + p.offset[0] * s, a.pos[1] + p.offset[1] * s, a.pos[2] + p.offset[2] * s);
      h.rotation.set(p.rotation[0] * DEG, p.rotation[1] * DEG, p.rotation[2] * DEG);
      h.scale.set(gs * p.stretch[0], gs * p.stretch[1], gs * p.stretch[2]);
    }
  }

  private drawAxes(p0: THREE.Vector3) {
    for (const l of this.lines) { this.v.overlay.remove(l); l.geometry.dispose(); }
    this.lines = [];
    const ax = this.axis;
    if (!ax || this.target.kind !== 'part') return;
    const L = this.opts.height * 2;
    const idx = ax.plane ? [0, 1, 2].filter((i) => i !== ax.i) : [ax.i];
    for (const i of idx) {
      const a = this.axisVec({ ...ax, i: i as 0 | 1 | 2, plane: false });
      const g = new THREE.BufferGeometry().setFromPoints([p0.clone().addScaledVector(a, -L), p0.clone().addScaledVector(a, L)]);
      const line = new THREE.Line(g, new THREE.LineBasicMaterial({ color: AXIS_COLOR[i], transparent: true, opacity: 0.9, depthTest: false }));
      line.renderOrder = 12;
      this.v.overlay.add(line);
      this.lines.push(line);
    }
  }

  // ------------------------------------------------------------------ input

  private onMove = (e: PointerEvent) => {
    const raw = new THREE.Vector2(e.clientX, e.clientY);
    this.shift = e.shiftKey;
    this.ctrl = e.ctrlKey || e.metaKey;
    this.eff.addScaledVector(raw.clone().sub(this.last), this.shift ? 0.1 : 1);
    this.last = raw;
    this.update();
  };

  private onDown = (e: PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.button === 2) this.cancel();
    else if (e.button === 0 && !this.opts.drag) this.confirm();
  };

  private onUp = (e: PointerEvent) => {
    if (this.opts.drag && e.button === 0) { e.stopPropagation(); this.confirm(); }
  };

  private onKey = (e: KeyboardEvent) => {
    const k = e.key;
    const lower = k.toLowerCase();
    let handled = true;
    if (k === 'Escape') this.cancel();
    else if (k === 'Enter' || k === ' ') this.confirm();
    else if (k === 'Shift' || k === 'Control' || k === 'Meta') { this.shift = e.shiftKey; this.ctrl = e.ctrlKey || e.metaKey; this.update(); }
    else if ((lower === 'x' || lower === 'y' || lower === 'z') && !e.ctrlKey && !e.metaKey) {
      if (this.target.kind === 'part') this.toggleAxis(({ x: 0, y: 1, z: 2 } as const)[lower], e.shiftKey);
    } else if ((lower === 'g' || lower === 'r' || lower === 's') && !e.ctrlKey && !e.metaKey) {
      const k2 = ({ g: 'grab', r: 'rotate', s: 'scale' } as const)[lower];
      if (k2 !== this.kind) this.switchMode(k2);
    } else if (/^[0-9.]$/.test(k)) { this.num += k; this.update(); }
    else if (k === '-') { this.num = this.num.startsWith('-') ? this.num.slice(1) : '-' + this.num; this.update(); }
    else if (k === 'Backspace') { this.num = this.num.slice(0, -1); this.update(); }
    else if (e.ctrlKey || e.metaKey || e.altKey || k === 'Tab') { /* swallow shortcuts while transforming */ }
    else handled = false;
    if (handled) { e.preventDefault(); e.stopImmediatePropagation(); }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    if (e.key === 'Shift' || e.key === 'Control' || e.key === 'Meta') {
      this.shift = e.shiftKey; this.ctrl = e.ctrlKey || e.metaKey;
      this.update();
    }
  };

  private toggleAxis(i: 0 | 1 | 2, plane: boolean) {
    const ax = this.axis;
    // scale always works on the part's own axes, so there is no global/own cycle for it
    const twoStep = this.kind === 'scale';
    // rotating around a plane means nothing; Shift+axis rotates around the axis
    if (this.kind === 'rotate') plane = false;
    if (!ax || ax.i !== i || ax.plane !== plane) this.axis = { i, local: twoStep, plane };
    else if (!ax.local) this.axis = { i, local: true, plane };
    else this.axis = null;
    this.prevDelta.set(0, 0, 0);
    this.update();
  }

  private switchMode(k: TKind) {
    this.base = JSON.parse(JSON.stringify(this.cur));
    this.start = this.eff.clone();
    this.kind = k;
    this.axis = null;
    this.num = '';
    this.theta = 0;
    this.lastAngle = null;
    this.prevDelta.set(0, 0, 0);
    this.update();
  }

  // ------------------------------------------------------------------ end

  private confirm = () => {
    if (this.previewTimer) { clearTimeout(this.previewTimer); this.previewTimer = null; }
    const changed = JSON.stringify(this.cur) !== JSON.stringify(this.orig);
    if (changed) previewSkin(this.withCur());
    commitPreview(this.snap, changed);
    this.end();
  };

  private cancel = () => {
    if (this.previewTimer) { clearTimeout(this.previewTimer); this.previewTimer = null; }
    commitPreview(this.snap, false);
    this.end();
  };

  private end() {
    window.removeEventListener('pointermove', this.onMove, true);
    window.removeEventListener('pointerdown', this.onDown, true);
    window.removeEventListener('pointerup', this.onUp, true);
    window.removeEventListener('keydown', this.onKey, true);
    window.removeEventListener('keyup', this.onKeyUp, true);
    window.removeEventListener('blur', this.cancel);
    // the context menu event of a cancelling right-click arrives after the button is released
    setTimeout(() => window.removeEventListener('contextmenu', blockMenu, true), 400);
    if (this.ghost) this.v.overlay.remove(this.ghost);
    for (const l of this.lines) this.v.overlay.remove(l);
    this.v.controls.enabled = true;
    if (this.wasWalking) store.set({ walk: true });
    store.set({ modal: null });
    active = null;
    this.opts.onEnd?.();
  }
}

function blockMenu(e: Event) { e.preventDefault(); }

type State = ReturnType<typeof store.get>;
