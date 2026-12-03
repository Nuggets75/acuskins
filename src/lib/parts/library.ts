// Built-in parts. Each generator builds a low-poly mesh in anchor space
// (1 unit = anchor size, e.g. the head's width) with up to 4 colour slots.
import type { AnchorId, PartSlot } from '../skin';
import {
  PartMesh, merge, move, scl, rot, setSlot, lathe, sphere, cone, cylinder, torus, tube, box, extrude, bumpy, mirrorX, emptyMesh, computeNormals,
} from './geo';

export interface ParamDef { id: string; name: string; min: number; max: number; step: number; value: number }

export interface PartDef {
  id: string;
  name: string;
  category: 'Hats' | 'Ears & horns' | 'Costume' | 'Accessories' | 'Shapes';
  anchor: AnchorId;
  slots: { name: string; slot: PartSlot }[];
  params: ParamDef[];
  build(p: Record<string, number>): PartMesh;
}

const S = (color: string, finish: PartSlot['finish'] = 'satin', glow = 0): PartSlot => ({ color, finish, glow });
const P = (id: string, name: string, min: number, max: number, value: number, step = 0.01): ParamDef => ({ id, name, min, max, step, value });

function ear(h: number, w: number, slotOuter = 0, slotInner = 1, pointy = 0.5): PartMesh {
  // leaf-shaped ear: lathe profile flattened in Z
  const prof: [number, number][] = [];
  const n = 12;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const r = Math.max(0.002, Math.sin(Math.PI * Math.pow(t, 0.8 + pointy * 0.4)) * w * (1 - t * 0.25));
    prof.push([r, t * h]);
  }
  const outer = scl(lathe(prof, 16, slotOuter, { capBottom: true }), 1, 1, 0.38);
  const innerProf = prof.slice(1, -1).map(([r, y]) => [r * 0.6, y * 0.92 + h * 0.04] as [number, number]);
  const inner = move(scl(lathe(innerProf, 12, slotInner, { capBottom: true, capTop: true }), 1, 1, 0.2), 0, 0, w * 0.12);
  return merge(outer, inner);
}

function hatBrim(r0: number, r1: number, y: number, thick: number, slot: number, lift = 0, lobes = 0, lobeAmt = 0): PartMesh {
  const segs = 40;
  const prof: [number, number][] = [[r0, y], [r1, y + lift], [r1, y + lift + thick], [r0, y + thick]];
  return lathe(prof, segs, slot, {
    radiusFn: lobes ? (a, i) => (i === 1 || i === 2 ? 1 + lobeAmt * Math.cos(a * lobes) : 1) : undefined,
  });
}

export const PARTS: PartDef[] = [
  {
    id: 'bunnyEars', name: 'Bunny ears', category: 'Ears & horns', anchor: 'headTop',
    slots: [{ name: 'Fur', slot: S('#f4f1ee', 'matte') }, { name: 'Inside', slot: S('#f29bb7', 'matte') }],
    params: [P('height', 'Height', 0.6, 2.4, 1.6), P('width', 'Width', 0.6, 1.8, 1.25), P('spread', 'Spread', 0, 0.6, 0.28), P('tilt', 'Tilt', -30, 40, 14, 1), P('flop', 'Floppy tip', 0, 1, 0.25)],
    build: (p) => {
      const one = (side: number) => {
        let e = ear(p.height, 0.2 * (p.width ?? 1), 0, 1, 0.2);
        // bend the upper part backwards for a floppy look
        if (p.flop > 0) {
          for (let k = 0; k < e.pos.length; k += 3) {
            const t = Math.max(0, e.pos[k + 1] / p.height - 0.55) / 0.45;
            const a = t * t * p.flop * 1.2;
            const y = e.pos[k + 1], z = e.pos[k + 2];
            e.pos[k + 1] = 0.55 * p.height + (y - 0.55 * p.height) * Math.cos(a) - z * Math.sin(a) * 0.3;
            e.pos[k + 2] = z - (y - 0.55 * p.height) * Math.sin(a) * 0.6 * (t > 0 ? 1 : 0);
          }
          e = computeNormals(e);
        }
        e = rot(e, -8, side * 8, -side * p.tilt);
        return move(e, side * p.spread, -0.05, 0);
      };
      return merge(one(1), one(-1));
    },
  },
  {
    id: 'catEars', name: 'Cat ears', category: 'Ears & horns', anchor: 'headTop',
    slots: [{ name: 'Fur', slot: S('#2b2b2b', 'matte') }, { name: 'Inside', slot: S('#e88aa6', 'matte') }],
    params: [P('size', 'Size', 0.3, 1, 0.55), P('spread', 'Spread', 0.1, 0.6, 0.3)],
    build: (p) => {
      const one = (side: number) => {
        const outer = scl(cone(0.2, 1, 4, 0), p.size * 1.4, p.size, p.size * 0.7);
        const inner = move(scl(cone(0.13, 0.8, 4, 1), p.size * 1.4, p.size, p.size * 0.35), 0, 0.03 * p.size, 0.06 * p.size);
        return move(rot(merge(rot(outer, 0, 45, 0), rot(inner, 0, 45, 0)), -5, 0, -side * 15), side * p.spread, -0.05, 0);
      };
      return merge(one(1), one(-1));
    },
  },
  {
    id: 'devilHorns', name: 'Devil horns', category: 'Ears & horns', anchor: 'headTop',
    slots: [{ name: 'Horn', slot: S('#b3121b', 'satin') }],
    params: [P('size', 'Size', 0.3, 1.5, 0.7), P('spread', 'Spread', 0.1, 0.7, 0.3), P('curl', 'Curl', 0, 1, 0.5)],
    build: (p) => {
      const one = (side: number) => {
        const path: [number, number, number][] = [];
        const r: number[] = [];
        const n = 12;
        for (let i = 0; i <= n; i++) {
          const t = i / n;
          path.push([side * (t * 0.25 + Math.sin(t * Math.PI * 0.6) * 0.1 * p.curl) * p.size, t * p.size * 0.9, -Math.sin(t * Math.PI * p.curl) * 0.25 * p.size]);
          r.push(Math.max(0.004, 0.13 * p.size * (1 - t)));
        }
        return move(tube(path, r, 12, 0), side * p.spread, -0.05, 0.05);
      };
      return merge(one(1), one(-1));
    },
  },
  {
    id: 'vikingHelmet', name: 'Viking helmet', category: 'Hats', anchor: 'headTop',
    slots: [{ name: 'Helmet', slot: S('#8c949c', 'metal') }, { name: 'Band', slot: S('#6b4a2b', 'satin') }, { name: 'Horns', slot: S('#efe6cf', 'satin') }],
    params: [P('size', 'Size', 0.6, 1.6, 1.1), P('horns', 'Horn length', 0.3, 1.6, 0.9)],
    build: (p) => {
      const dome = lathe(Array.from({ length: 9 }, (_, i) => { const t = (i / 8) * Math.PI / 2; return [Math.max(0.003, Math.cos(t) * 0.55), Math.sin(t) * 0.5] as [number, number]; }), 28, 0, { capBottom: true });
      const band = lathe([[0.57, -0.02], [0.59, 0.03], [0.59, 0.12], [0.57, 0.16]], 28, 1);
      const spike = move(cone(0.06, 0.16, 10, 0), 0, 0.48, 0);
      const horn = (side: number) => {
        const path: [number, number, number][] = [];
        const rr: number[] = [];
        for (let i = 0; i <= 12; i++) {
          const t = i / 12;
          path.push([side * (0.45 + t * 0.45 * p.horns), 0.15 + Math.sin(t * Math.PI * 0.85) * 0.55 * p.horns, 0]);
          rr.push(Math.max(0.004, 0.11 * (1 - t * 0.95)));
        }
        return tube(path, rr, 12, 2);
      };
      return scl(merge(dome, band, spike, horn(1), horn(-1)), p.size, p.size, p.size);
    },
  },
  {
    id: 'crown', name: 'Crown', category: 'Hats', anchor: 'headTop',
    slots: [{ name: 'Gold', slot: S('#e8b730', 'chrome') }, { name: 'Gems', slot: S('#c41e3a', 'glow', 0.3) }, { name: 'Velvet', slot: S('#5b1a7a', 'matte') }],
    params: [P('size', 'Size', 0.5, 1.6, 0.95), P('points', 'Points', 4, 10, 6, 1), P('height', 'Height', 0.2, 0.8, 0.4)],
    build: (p) => {
      const r = 0.42;
      const ring = lathe([[r, 0], [r * 1.05, 0.02], [r * 1.05, p.height * 0.45], [r, p.height * 0.5], [r * 0.95, p.height * 0.45], [r * 0.95, 0.02]], 36, 0);
      const parts: PartMesh[] = [ring, move(sphere(r * 0.9, 20, 8, 2), 0, p.height * 0.25, 0)];
      const n = Math.round(p.points);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const x = Math.sin(a) * r, z = Math.cos(a) * r;
        parts.push(move(rot(scl(cone(0.08, p.height * 0.7, 4, 0), 1, 1, 0.45), 0, (a * 180) / Math.PI, 0), x, p.height * 0.45, z));
        parts.push(move(sphere(0.05, 10, 6, 1), x * 1.0, p.height * 1.17, z * 1.0));
        parts.push(move(scl(sphere(0.055, 8, 6, 1), 1, 1.3, 0.6), x * 1.06, p.height * 0.22, z * 1.06));
      }
      return scl(merge(...parts), p.size, p.size, p.size);
    },
  },
  {
    id: 'santaHat', name: 'Santa hat', category: 'Hats', anchor: 'headTop',
    slots: [{ name: 'Hat', slot: S('#c8102e', 'matte') }, { name: 'Fur', slot: S('#f5f5f5', 'matte') }],
    params: [P('size', 'Size', 0.6, 1.6, 1.05), P('droop', 'Droop', 0, 1, 0.6)],
    build: (p) => {
      const path: [number, number, number][] = [];
      const rr: number[] = [];
      const n = 16;
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const bend = Math.pow(t, 2.2) * p.droop;
        path.push([0, 0.08 + t * 0.95 - bend * 0.55, -bend * 0.55]);
        rr.push(Math.max(0.01, 0.48 * Math.pow(1 - t, 1.15)));
      }
      const body = tube(path, rr, 22, 0);
      const brim = bumpy(torus(0.47, 0.11, 36, 12, 1), 0.02, 18);
      const tip = bumpy(move(sphere(0.13, 14, 10, 1), path[n][0], path[n][1], path[n][2]), 0.015, 30);
      return scl(merge(body, move(brim, 0, 0.08, 0), tip), p.size, p.size, p.size);
    },
  },
  {
    id: 'partyHat', name: 'Party hat', category: 'Hats', anchor: 'headTop',
    slots: [{ name: 'Cone', slot: S('#2ec4f1', 'satin') }, { name: 'Stripes', slot: S('#ffd23f', 'satin') }, { name: 'Pompom', slot: S('#ff3d8b', 'matte') }],
    params: [P('size', 'Size', 0.4, 1.4, 0.75), P('height', 'Height', 0.8, 2, 1.3), P('tilt', 'Tilt', -30, 30, 12, 1)],
    build: (p) => {
      const parts: PartMesh[] = [];
      const bands = 7;
      for (let i = 0; i < bands; i++) {
        const t0 = i / bands, t1 = (i + 1) / bands;
        parts.push(lathe([[0.35 * (1 - t0) + 0.003, t0 * p.height], [0.35 * (1 - t1) + 0.003, t1 * p.height]], 24, i % 2 ? 1 : 0, { capBottom: i === 0 }));
      }
      parts.push(bumpy(move(sphere(0.12, 14, 10, 2), 0, p.height + 0.05, 0), 0.02, 40));
      return rot(scl(merge(...parts), p.size, p.size, p.size), 0, 0, p.tilt);
    },
  },
  {
    id: 'topHat', name: 'Top hat', category: 'Hats', anchor: 'headTop',
    slots: [{ name: 'Hat', slot: S('#16161a', 'satin') }, { name: 'Band', slot: S('#7a1020', 'satin') }],
    params: [P('size', 'Size', 0.5, 1.5, 0.9), P('height', 'Height', 0.4, 1.4, 0.85), P('tilt', 'Tilt', -25, 25, -8, 1)],
    build: (p) => {
      const crown = lathe([[0.33, 0], [0.34, p.height * 0.5], [0.36, p.height], [0.001, p.height]], 30, 0, { capTop: false });
      const band = lathe([[0.343, 0.03], [0.35, 0.05], [0.35, 0.16], [0.343, 0.18]], 30, 1);
      const brim = hatBrim(0.3, 0.6, 0, 0.035, 0, 0.04);
      return rot(scl(merge(crown, band, brim), p.size, p.size, p.size), 0, 0, p.tilt);
    },
  },
  {
    id: 'witchHat', name: 'Witch hat', category: 'Hats', anchor: 'headTop',
    slots: [{ name: 'Hat', slot: S('#2a1a3a', 'matte') }, { name: 'Band', slot: S('#7c3aed', 'satin') }, { name: 'Buckle', slot: S('#e8b730', 'chrome') }],
    params: [P('size', 'Size', 0.6, 1.6, 1.0), P('height', 'Height', 0.8, 2.2, 1.5), P('bend', 'Bend', 0, 1, 0.6)],
    build: (p) => {
      const path: [number, number, number][] = [];
      const rr: number[] = [];
      for (let i = 0; i <= 16; i++) {
        const t = i / 16;
        const b = Math.pow(t, 2.5) * p.bend;
        path.push([0, t * p.height - b * 0.3, -b * 0.5]);
        rr.push(Math.max(0.005, 0.42 * Math.pow(1 - t, 1.3)));
      }
      const cone2 = tube(path, rr, 24, 0);
      const brim = hatBrim(0.3, 0.85, 0, 0.03, 0, -0.02, 0, 0);
      const band = lathe([[0.42, 0.02], [0.43, 0.04], [0.4, 0.17], [0.39, 0.18]], 28, 1);
      const buckle = move(box(0.16, 0.13, 0.03, 2), 0, 0.1, 0.42);
      return scl(merge(cone2, brim, band, buckle), p.size, p.size, p.size);
    },
  },
  {
    id: 'pirateHat', name: 'Pirate hat', category: 'Hats', anchor: 'headTop',
    slots: [{ name: 'Hat', slot: S('#1c1c1c', 'matte') }, { name: 'Trim', slot: S('#d4a72c', 'metal') }, { name: 'Skull', slot: S('#f2f2f2', 'satin') }],
    params: [P('size', 'Size', 0.6, 1.6, 1.05)],
    build: (p) => {
      const dome = lathe(Array.from({ length: 8 }, (_, i) => { const t = (i / 7) * Math.PI / 2; return [Math.max(0.003, Math.cos(t) * 0.42), Math.sin(t) * 0.48 - 0.04] as [number, number]; }), 30, 0, { capBottom: true });
      const brim = hatBrim(0.36, 0.74, -0.02, 0.04, 0, 0.17, 3, 0.18);
      const trim = hatBrim(0.72, 0.76, 0.15, 0.02, 1, 0.0, 3, 0.18);
      const skull = merge(move(scl(sphere(0.075, 12, 8, 2), 1, 0.9, 0.5), 0, 0.2, 0.43), move(box(0.1, 0.05, 0.03, 2), 0, 0.13, 0.44));
      return scl(merge(dome, brim, trim, skull), p.size, p.size, p.size);
    },
  },
  {
    id: 'cowboyHat', name: 'Cowboy hat', category: 'Hats', anchor: 'headTop',
    slots: [{ name: 'Hat', slot: S('#8a5a2b', 'matte') }, { name: 'Band', slot: S('#3b2412', 'satin') }],
    params: [P('size', 'Size', 0.6, 1.6, 1.05), P('curl', 'Brim curl', 0, 0.4, 0.22)],
    build: (p) => {
      const crown = lathe([[0.34, 0], [0.35, 0.25], [0.3, 0.42], [0.18, 0.47], [0.001, 0.43]], 30, 0, {
        radiusFn: (a, i) => (i >= 2 ? 1 - 0.12 * Math.max(0, Math.cos(a)) : 1),
      });
      const brim = lathe([[0.33, 0], [0.55, 0.0], [0.78, 0.12], [0.8, 0.15], [0.76, 0.13], [0.53, 0.025], [0.33, 0.03]], 40, 0, {
        radiusFn: (a, i) => (i >= 2 && i <= 4 ? 1 - 0.18 * Math.abs(Math.cos(a)) : 1),
      });
      // lift the sides of the brim
      for (let k = 0; k < brim.pos.length; k += 3) {
        const x = brim.pos[k];
        brim.pos[k + 1] += Math.pow(Math.abs(x) / 0.8, 2.2) * p.curl;
      }
      computeNormals(brim);
      const band = lathe([[0.351, 0.03], [0.355, 0.04], [0.352, 0.11], [0.348, 0.12]], 30, 1);
      return scl(merge(crown, brim, band), p.size, p.size, p.size);
    },
  },
  {
    id: 'hardHat', name: 'Hard hat', category: 'Hats', anchor: 'headTop',
    slots: [{ name: 'Shell', slot: S('#f5c400', 'satin') }, { name: 'Stripe', slot: S('#1d1d1d', 'satin') }],
    params: [P('size', 'Size', 0.6, 1.6, 1.0)],
    build: (p) => {
      const shell = lathe(Array.from({ length: 10 }, (_, i) => { const t = (i / 9) * Math.PI / 2; return [Math.max(0.003, Math.cos(t) * 0.52), Math.sin(t) * 0.46] as [number, number]; }), 30, 0, { capBottom: true });
      const ridge = move(scl(box(0.1, 0.12, 0.9, 1), 1, 1, 1), 0, 0.42, 0);
      const brim = hatBrim(0.48, 0.62, -0.02, 0.03, 0, -0.03, 1, 0.35);
      return scl(merge(shell, ridge, move(brim, 0, 0, 0.04)), p.size, p.size, p.size);
    },
  },
  {
    id: 'chefHat', name: 'Chef hat', category: 'Hats', anchor: 'headTop',
    slots: [{ name: 'Hat', slot: S('#fbfbfb', 'matte') }],
    params: [P('size', 'Size', 0.6, 1.6, 1.0), P('puff', 'Puff', 0.4, 1.2, 0.8)],
    build: (p) => {
      const band = lathe([[0.4, 0], [0.42, 0.35], [0.4, 0.36]], 28, 0, { capBottom: true });
      const puffs: PartMesh[] = [move(scl(sphere(0.38, 18, 12, 0), 1, 0.7, 1), 0, 0.5, 0)];
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        puffs.push(move(sphere(0.2 * p.puff + 0.05, 12, 8, 0), Math.sin(a) * 0.3, 0.55, Math.cos(a) * 0.3));
      }
      return scl(merge(band, bumpy(merge(...puffs), 0.015, 25)), p.size, p.size, p.size);
    },
  },
  {
    id: 'propellerHat', name: 'Propeller beanie', category: 'Hats', anchor: 'headTop',
    slots: [{ name: 'Cap', slot: S('#2563eb', 'satin') }, { name: 'Panels', slot: S('#ef4444', 'satin') }, { name: 'Propeller', slot: S('#facc15', 'satin') }],
    params: [P('size', 'Size', 0.6, 1.6, 1.0)],
    build: (p) => {
      const cap = lathe(Array.from({ length: 8 }, (_, k) => { const t = (k / 7) * Math.PI / 2; return [Math.max(0.003, Math.cos(t) * 0.5), Math.sin(t) * 0.42] as [number, number]; }), 24, 0, {});
      // color alternate panels by slot
      for (let v = 0; v < cap.slot.length; v++) {
        const x = cap.pos[v * 3], z = cap.pos[v * 3 + 2];
        const a = Math.atan2(x, z) + Math.PI;
        cap.slot[v] = Math.floor(a / (Math.PI / 3)) % 2;
      }
      const stem = move(cylinder(0.025, 0.14, 8, 2), 0, 0.4, 0);
      const blade = (deg: number) => rot(move(scl(sphere(0.12, 12, 6, 2), 2.4, 0.12, 0.6), 0.29, 0.55, 0), 8, deg, 0);
      return scl(merge(cap, stem, blade(0), blade(180), move(sphere(0.04, 8, 6, 2), 0, 0.55, 0)), p.size, p.size, p.size);
    },
  },
  {
    id: 'halo', name: 'Halo', category: 'Costume', anchor: 'headTop',
    slots: [{ name: 'Halo', slot: S('#ffe680', 'glow', 0.8) }],
    params: [P('size', 'Size', 0.4, 1.6, 0.9), P('height', 'Height', 0.1, 1.2, 0.45)],
    build: (p) => move(scl(torus(0.42, 0.045, 40, 10, 0), p.size, p.size, p.size), 0, p.height, 0),
  },
  {
    id: 'unicornHorn', name: 'Unicorn horn', category: 'Ears & horns', anchor: 'headTop',
    slots: [{ name: 'Horn', slot: S('#fdf2ff', 'chrome') }, { name: 'Spiral', slot: S('#f9a8d4', 'chrome') }],
    params: [P('size', 'Size', 0.4, 2, 1.0), P('lean', 'Lean forward', -20, 50, 25, 1)],
    build: (p) => {
      const turns = 4, n = 40;
      const prof: [number, number][] = [];
      for (let i = 0; i <= n; i++) prof.push([Math.max(0.002, 0.13 * (1 - i / n)), (i / n) * 0.9]);
      const horn = lathe(prof, 16, 0, { capBottom: true, radiusFn: (a, i) => 1 + 0.18 * Math.sin(a * 2 + (i / n) * Math.PI * 2 * turns) });
      for (let v = 0; v < horn.slot.length; v++) {
        const x = horn.pos[v * 3], y = horn.pos[v * 3 + 1], z = horn.pos[v * 3 + 2];
        const a = Math.atan2(x, z) * 2 + (y / 0.9) * Math.PI * 2 * turns;
        horn.slot[v] = Math.sin(a) > 0.2 ? 1 : 0;
      }
      return move(rot(scl(horn, p.size, p.size, p.size), p.lean, 0, 0), 0, -0.05, 0.12);
    },
  },
  {
    id: 'antlers', name: 'Reindeer antlers', category: 'Ears & horns', anchor: 'headTop',
    slots: [{ name: 'Antler', slot: S('#7a5232', 'matte') }],
    params: [P('size', 'Size', 0.4, 1.6, 1.0), P('spread', 'Spread', 0.1, 0.6, 0.3)],
    build: (p) => {
      const one = (side: number) => {
        const main: [number, number, number][] = [];
        const r: number[] = [];
        for (let i = 0; i <= 10; i++) { const t = i / 10; main.push([side * (t * 0.45), t * 0.9, -t * 0.25 + Math.sin(t * 3) * 0.05]); r.push(0.06 * (1 - t * 0.7)); }
        const tines: PartMesh[] = [tube(main, r, 10, 0)];
        for (const t of [0.35, 0.6, 0.85]) {
          const i = Math.round(t * 10);
          const b = main[i];
          const path: [number, number, number][] = [b, [b[0] + side * 0.05, b[1] + 0.2, b[2] + 0.12], [b[0] + side * 0.06, b[1] + 0.35, b[2] + 0.15]];
          tines.push(tube(path, [0.035, 0.025, 0.005], 8, 0));
        }
        return move(merge(...tines), side * p.spread, -0.03, 0);
      };
      return scl(merge(one(1), one(-1)), p.size, p.size, p.size);
    },
  },
  {
    id: 'mohawk', name: 'Mohawk', category: 'Costume', anchor: 'headTop',
    slots: [{ name: 'Hair', slot: S('#ff2d95', 'satin') }],
    params: [P('size', 'Size', 0.4, 1.6, 1.0), P('spikes', 'Spikes', 3, 9, 6, 1)],
    build: (p) => {
      const n = Math.round(p.spikes);
      const parts: PartMesh[] = [];
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1);
        const z = 0.35 - t * 0.8;
        const h = 0.35 + Math.sin(t * Math.PI) * 0.35;
        parts.push(move(rot(scl(cone(0.09, h, 6, 0), 0.6, 1, 1.6), -25 - t * 30, 0, 0), 0, 0, z));
      }
      return scl(merge(...parts), p.size, p.size, p.size);
    },
  },
  {
    id: 'bunnyTail', name: 'Bunny tail', category: 'Costume', anchor: 'pelvisBack',
    slots: [{ name: 'Fur', slot: S('#f4f1ee', 'matte') }],
    params: [P('size', 'Size', 0.2, 1.5, 0.6)],
    build: (p) => {
      const ball = bumpy(sphere(0.5, 22, 14, 0), 0.08, 9, 3);
      return move(scl(ball, p.size, p.size, p.size), 0, 0, -p.size * 0.3);
    },
  },
  {
    id: 'devilTail', name: 'Devil tail', category: 'Costume', anchor: 'pelvisBack',
    slots: [{ name: 'Tail', slot: S('#b3121b', 'satin') }],
    params: [P('size', 'Size', 0.4, 2, 1.0)],
    build: (p) => {
      const path: [number, number, number][] = [];
      const r: number[] = [];
      for (let i = 0; i <= 18; i++) {
        const t = i / 18;
        path.push([Math.sin(t * 5) * 0.15, -0.2 + Math.sin(t * Math.PI) * 0.5 - t * 0.2, -t * 1.1]);
        r.push(0.06 * (1 - t * 0.6));
      }
      const end = path[18];
      const tip = move(rot(scl(extrude([[0, 0.25], [-0.15, 0], [0, -0.05], [0.15, 0]], 0.04, 0), 1, 1, 1), 90, 0, 0), end[0], end[1], end[2] - 0.05);
      return scl(merge(tube(path, r, 10, 0), tip), p.size, p.size, p.size);
    },
  },
  {
    id: 'cape', name: 'Cape', category: 'Costume', anchor: 'back',
    slots: [{ name: 'Outside', slot: S('#b91c1c', 'satin') }, { name: 'Lining', slot: S('#111111', 'satin') }],
    params: [P('length', 'Length', 0.8, 4, 2.4), P('width', 'Width', 0.6, 2.6, 1.6), P('flare', 'Flare', 0, 1, 0.5)],
    build: (p) => {
      const m = emptyMesh();
      const cols = 14, rows = 14;
      const th = 0.03;
      for (let side = 0; side < 2; side++) {
        const base = m.pos.length / 3;
        for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
          const u = i / cols - 0.5, v = j / rows;
          const w = p.width * (0.6 + p.flare * v * 0.6);
          const x = u * w;
          // slight wrap at the shoulders, hanging back and flaring towards the hem
          const z = -0.06 - Math.cos(u * Math.PI) * 0.06 * (1 - v) - v * (0.15 + 0.3 * p.flare) - Math.sin(v * Math.PI * 3 + u * 6) * 0.03 * v - (side ? 0 : th);
          m.pos.push(x, -v * p.length, z);
          m.slot.push(side ? 1 : 0);
        }
        for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
          const a = base + j * (cols + 1) + i, b = a + 1, c = a + cols + 1, d = c + 1;
          if (side === 0) m.idx.push(a, c, b, b, c, d); else m.idx.push(a, b, c, b, d, c);
        }
      }
      return computeNormals(m);
    },
  },
  {
    id: 'angelWings', name: 'Wings', category: 'Costume', anchor: 'back',
    slots: [{ name: 'Feathers', slot: S('#fafafa', 'satin') }, { name: 'Tips', slot: S('#d9d9d9', 'satin') }],
    params: [P('size', 'Size', 0.5, 2.5, 1.4), P('spread', 'Spread', 0, 60, 25, 1)],
    build: (p) => {
      const wing = (side: number) => {
        const feathers: PartMesh[] = [];
        for (let i = 0; i < 7; i++) {
          const t = i / 6;
          const len = 0.5 + 0.7 * Math.sin(t * Math.PI * 0.8 + 0.3);
          const f = scl(sphere(0.5, 12, 8, t > 0.6 ? 1 : 0), len, 0.18, 0.04);
          feathers.push(move(rot(f, 0, 0, -side * (15 + t * 55)), side * (0.25 + t * 0.35), 0.5 - t * 0.55, -0.05 - t * 0.02));
        }
        return rot(merge(...feathers), 0, side * p.spread, 0);
      };
      return scl(merge(wing(1), wing(-1)), p.size, p.size, p.size);
    },
  },
  {
    id: 'bowTie', name: 'Bow tie', category: 'Accessories', anchor: 'neck',
    slots: [{ name: 'Tie', slot: S('#c8102e', 'satin') }],
    params: [P('size', 'Size', 0.3, 1.5, 0.8)],
    build: (p) => {
      const wingL = extrude([[0, 0], [0.38, 0.2], [0.42, 0], [0.38, -0.2]], 0.08, 0);
      const knot = scl(sphere(0.09, 12, 8, 0), 1, 1, 0.8);
      return scl(merge(wingL, mirrorX(wingL), knot), p.size, p.size, p.size);
    },
  },
  {
    id: 'shades', name: 'Sunglasses', category: 'Accessories', anchor: 'face',
    slots: [{ name: 'Lenses', slot: S('#0b0b0b', 'chrome') }, { name: 'Frame', slot: S('#1f1f1f', 'satin') }],
    params: [P('size', 'Size', 0.4, 1.6, 0.9), P('width', 'Width', 0.6, 1.6, 1.0)],
    build: (p) => {
      const lens = (side: number) => move(scl(sphere(0.16, 16, 8, 0), 1.25 * p.width, 0.8, 0.2), side * 0.2 * p.width, 0, 0.02);
      const bridge = box(0.1 * p.width, 0.03, 0.03, 1);
      const arm = (side: number) => move(box(0.03, 0.03, 0.5, 1), side * 0.4 * p.width, 0.04, -0.24);
      return scl(merge(lens(1), lens(-1), move(bridge, 0, 0.05, 0.03), arm(1), arm(-1)), p.size, p.size, p.size);
    },
  },
  {
    id: 'shoulderSpikes', name: 'Shoulder spikes', category: 'Accessories', anchor: 'leftShoulder',
    slots: [{ name: 'Spikes', slot: S('#d7d7d7', 'chrome') }, { name: 'Base', slot: S('#2b2b2b', 'metal') }],
    params: [P('size', 'Size', 0.3, 1.6, 0.8), P('count', 'Spikes', 1, 5, 3, 1)],
    build: (p) => {
      const n = Math.round(p.count);
      const parts: PartMesh[] = [move(scl(sphere(0.35, 16, 8, 1), 1, 0.35, 1), 0, 0, 0)];
      for (let i = 0; i < n; i++) {
        const t = n === 1 ? 0.5 : i / (n - 1);
        parts.push(move(rot(cone(0.1, 0.55, 10, 0), (t - 0.5) * 50, 0, 15), 0, 0.05, (t - 0.5) * 0.4));
      }
      return scl(merge(...parts), p.size, p.size, p.size);
    },
  },
  {
    id: 'pompom', name: 'Pompom', category: 'Shapes', anchor: 'headTop',
    slots: [{ name: 'Fur', slot: S('#ffffff', 'matte') }],
    params: [P('size', 'Size', 0.1, 2, 0.5)],
    build: (p) => scl(bumpy(sphere(0.5, 20, 12, 0), 0.07, 10, 2), p.size, p.size, p.size),
  },
  {
    id: 'sphere', name: 'Sphere', category: 'Shapes', anchor: 'headTop',
    slots: [{ name: 'Colour', slot: S('#e5e7eb', 'satin') }],
    params: [P('size', 'Size', 0.05, 3, 0.5)],
    build: (p) => scl(sphere(0.5, 24, 14, 0), p.size, p.size, p.size),
  },
  {
    id: 'cube', name: 'Box', category: 'Shapes', anchor: 'headTop',
    slots: [{ name: 'Colour', slot: S('#e5e7eb', 'satin') }],
    params: [P('size', 'Size', 0.05, 3, 0.5)],
    build: (p) => move(box(p.size, p.size, p.size, 0), 0, p.size / 2, 0),
  },
  {
    id: 'cone', name: 'Cone / spike', category: 'Shapes', anchor: 'headTop',
    slots: [{ name: 'Colour', slot: S('#e5e7eb', 'satin') }],
    params: [P('size', 'Size', 0.05, 3, 0.4), P('height', 'Height', 0.2, 4, 1.5)],
    build: (p) => scl(cone(0.5, p.height, 20, 0), p.size, p.size, p.size),
  },
  {
    id: 'cylinder', name: 'Cylinder', category: 'Shapes', anchor: 'headTop',
    slots: [{ name: 'Colour', slot: S('#e5e7eb', 'satin') }],
    params: [P('size', 'Size', 0.05, 3, 0.4), P('height', 'Height', 0.1, 4, 1)],
    build: (p) => scl(cylinder(0.5, p.height, 24, 0), p.size, p.size, p.size),
  },
  {
    id: 'ring', name: 'Ring', category: 'Shapes', anchor: 'headTop',
    slots: [{ name: 'Colour', slot: S('#e5e7eb', 'metal') }],
    params: [P('size', 'Size', 0.1, 3, 0.8), P('thickness', 'Thickness', 0.02, 0.4, 0.08)],
    build: (p) => scl(torus(0.5, p.thickness, 36, 12, 0), p.size, p.size, p.size),
  },
];

export const PART_BY_ID = new Map(PARTS.map((p) => [p.id, p]));

export function defaultParams(def: PartDef): Record<string, number> {
  return Object.fromEntries(def.params.map((x) => [x.id, x.value]));
}
