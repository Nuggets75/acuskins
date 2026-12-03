// Procedural 3D patterns, evaluated on the model surface so they run
// seamlessly across texture islands.
import type { PatternKind } from './skin';

function hash3(x: number, y: number, z: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647 + seed * 144269504) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

const GRAD = [1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1, 0, 1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, -1, 0, 1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1];
function grad(ix: number, iy: number, iz: number, seed: number, x: number, y: number, z: number) {
  const g = (Math.floor(hash3(ix, iy, iz, seed) * 12) % 12) * 3;
  return GRAD[g] * x + GRAD[g + 1] * y + GRAD[g + 2] * z;
}
const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

export function noise3(x: number, y: number, z: number, seed = 0): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const u = fade(fx), v = fade(fy), w = fade(fz);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  return l(
    l(l(grad(ix, iy, iz, seed, fx, fy, fz), grad(ix + 1, iy, iz, seed, fx - 1, fy, fz), u),
      l(grad(ix, iy + 1, iz, seed, fx, fy - 1, fz), grad(ix + 1, iy + 1, iz, seed, fx - 1, fy - 1, fz), u), v),
    l(l(grad(ix, iy, iz + 1, seed, fx, fy, fz - 1), grad(ix + 1, iy, iz + 1, seed, fx - 1, fy, fz - 1), u),
      l(grad(ix, iy + 1, iz + 1, seed, fx, fy - 1, fz - 1), grad(ix + 1, iy + 1, iz + 1, seed, fx - 1, fy - 1, fz - 1), u), v),
    w);
}

export function fbm(x: number, y: number, z: number, seed = 0, oct = 4): number {
  let s = 0, a = 0.5, f = 1;
  for (let i = 0; i < oct; i++) { s += a * noise3(x * f, y * f, z * f, seed + i * 17); f *= 2.03; a *= 0.5; }
  return s;
}

/** Worley F1 distance and the cell's random id */
export function worley(x: number, y: number, z: number, seed: number): [number, number] {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  let best = 9, id = 0;
  for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const cx = ix + dx, cy = iy + dy, cz = iz + dz;
    const px = cx + hash3(cx, cy, cz, seed), py = cy + hash3(cx, cy, cz, seed + 1), pz = cz + hash3(cx, cy, cz, seed + 2);
    const d = (px - x) ** 2 + (py - y) ** 2 + (pz - z) ** 2;
    if (d < best) { best = d; id = hash3(cx, cy, cz, seed + 3); }
  }
  return [Math.sqrt(best), id];
}

const smooth = (e0: number, e1: number, x: number) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

// --- 2D tile functions (u, v in pattern units), selected by code to avoid closures
const T_CHECKER = 0, T_HEX = 1, T_CARBON = 2, T_DOTS = 3, T_SCALES = 4;
function tile2(kind: number, u: number, w: number, aa: number, bal: number): number {
  switch (kind) {
    case T_CHECKER: {
      const k = 4;
      return smooth(-aa * 20, aa * 20, Math.sin(u * k * Math.PI) * Math.sin(w * k * Math.PI));
    }
    case T_HEX: {
      const k = 6;
      const qx = u * k, qy = w * k;
      const sx = qx * 1.1547, sy = qy + qx * 0.57735;
      const fx = sx - Math.floor(sx), fy = sy - Math.floor(sy);
      const d = Math.max(Math.abs(fx - 0.5), Math.abs(fy - 0.5), Math.abs(fx + fy - 1));
      const t = 0.42 - bal * 0.1;
      return smooth(t - aa * 30, t + aa * 30, d);
    }
    case T_CARBON: {
      const k = 18;
      const a1 = Math.floor(u * k), b1 = Math.floor(w * k);
      const fu = u * k - a1, fw = w * k - b1;
      const weave = ((a1 + b1) & 1) ? Math.sin(fu * Math.PI) : Math.sin(fw * Math.PI);
      return 0.15 + weave * 0.85;
    }
    case T_DOTS: {
      const k = 8;
      const fu = u * k - Math.floor(u * k) - 0.5, fw = w * k - Math.floor(w * k) - 0.5;
      const d = Math.sqrt(fu * fu + fw * fw);
      const rr = 0.15 + bal * 0.25;
      return smooth(rr + aa * 15, rr - aa * 15, d);
    }
    default: {
      const k = 10;
      const row = Math.floor(w * k);
      const uu = u * k + (row & 1 ? 0.5 : 0);
      const fu = uu - Math.floor(uu) - 0.5, fw = w * k - row;
      const d = Math.sqrt(fu * fu + fw * fw * 1.44);
      return smooth(0.42 - aa * 20, 0.48 + aa * 20, d) * (1 - smooth(0.5, 0.58, d));
    }
  }
}

/** 2D patterns are projected on the three axis planes and blended by the normal. */
function triplanar(kind: number, px: number, py: number, pz: number, nx: number, ny: number, nz: number, aa: number, bal: number): number {
  let wx = nx * nx, wy = ny * ny, wz = nz * nz;
  wx *= wx; wy *= wy; wz *= wz;
  const s = wx + wy + wz || 1;
  wx /= s; wy /= s; wz /= s;
  let r = 0;
  if (wx > 0.01) r += wx * tile2(kind, pz, py, aa, bal);
  if (wy > 0.01) r += wy * tile2(kind, px, pz, aa, bal);
  if (wz > 0.01) r += wz * tile2(kind, px, py, aa, bal);
  return r;
}

export interface PatternCtx {
  kind: PatternKind;
  colors: [number, number, number][];
  transparent: boolean[];
  scale: number;
  angle: number;
  seed: number;
  balance: number;
  /** anti-aliasing width in pattern units */
  aa: number;
}

// running colour of the texel being evaluated (no per-texel allocation)
let R = 0, G = 0, B = 0, A = 0;
function over(c: PatternCtx, i: number, w: number) {
  if (w <= 0 || i >= c.colors.length) return;
  if (c.transparent[i]) { A *= 1 - w; return; }
  const col = c.colors[i];
  R += (col[0] - R) * w; G += (col[1] - G) * w; B += (col[2] - B) * w;
  A = A + (1 - A) * w;
}

/**
 * Writes the pattern colour into out[0..2] and coverage into out[3].
 * p is the position normalised by model height (0 = feet, 1 = top).
 */
export function evalPattern(c: PatternCtx, px: number, py: number, pz: number, nx: number, ny: number, nz: number, out: Float32Array) {
  const sc = c.scale;
  const x = px * sc, y = py * sc, z = pz * sc;
  const seed = c.seed;
  const cols = c.colors;
  const aa = c.aa * sc + 0.002;
  R = cols[0][0]; G = cols[0][1]; B = cols[0][2];
  A = c.transparent[0] ? 0 : 1;
  const bal = c.balance;
  switch (c.kind) {
    case 'camo':
    case 'digital': {
      let qx = x, qy = y, qz = z;
      if (c.kind === 'digital') {
        const cell = 0.11;
        qx = Math.floor(x / cell) * cell; qy = Math.floor(y / cell) * cell; qz = Math.floor(z / cell) * cell;
      }
      const th = 0.12 - bal * 0.24;
      for (let i = 1; i < cols.length; i++) {
        const v = fbm(qx * 2.2 + i * 7.1, qy * 2.2 - i * 3.3, qz * 2.2 + i * 5.7, seed + i * 31, 4);
        over(c, i, c.kind === 'digital' ? (v > th ? 1 : 0) : smooth(th - aa, th + aa, v));
      }
      break;
    }
    case 'tiger': {
      const w = fbm(x * 1.6, y * 1.6, z * 1.6, seed, 3);
      const ang = (c.angle * Math.PI) / 180;
      const d = y * Math.cos(ang) + x * Math.sin(ang);
      const s = Math.sin(d * 14 + w * 6) + fbm(x * 4, y * 4, z * 4, seed + 9, 2) * 0.8;
      const th = 0.55 + (0.5 - bal) * 0.8;
      over(c, 1, smooth(th - aa * 8, th + aa * 8, s));
      break;
    }
    case 'zebra': {
      const w = fbm(x * 1.3, y * 1.3, z * 1.3, seed, 3);
      const ang = (c.angle * Math.PI) / 180;
      const d = y * Math.cos(ang) + x * Math.sin(ang);
      const s = Math.sin(d * 18 + w * 9);
      const th = (0.5 - bal) * 1.2;
      over(c, 1, smooth(th - aa * 10, th + aa * 10, s));
      break;
    }
    case 'spots': {
      const [d, id] = worley(x * 3, y * 3, z * 3, seed);
      const wob = fbm(x * 6, y * 6, z * 6, seed + 5, 2) * 0.12;
      const r0 = 0.18 + bal * 0.15 + id * 0.05, r1 = r0 + 0.12;
      over(c, 1, smooth(r1 + aa * 3, r1 - aa * 3, d + wob));
      over(c, 2, smooth(r0 + aa * 3, r0 - aa * 3, d + wob));
      break;
    }
    case 'stripes':
    case 'gradient': {
      const ang = (c.angle * Math.PI) / 180;
      const d = (py - 0.5) * Math.cos(ang) + px * Math.sin(ang);
      if (c.kind === 'gradient') { over(c, 1, smooth(-0.5 / sc, 0.5 / sc, d - (bal - 0.5) / sc)); break; }
      const s = Math.sin(d * sc * 20);
      const th = (bal - 0.5) * 1.6;
      over(c, 1, smooth(th - aa * 12, th + aa * 12, s));
      break;
    }
    case 'checker': over(c, 1, triplanar(T_CHECKER, x, y, z, nx, ny, nz, aa, bal)); break;
    case 'hex': over(c, 1, triplanar(T_HEX, x, y, z, nx, ny, nz, aa, bal)); break;
    case 'carbon': over(c, 1, 1 - triplanar(T_CARBON, x, y, z, nx, ny, nz, aa, bal)); break;
    case 'dots': over(c, 1, triplanar(T_DOTS, x, y, z, nx, ny, nz, aa, bal)); break;
    case 'scales': over(c, 1, triplanar(T_SCALES, x, y, z, nx, ny, nz, aa, bal)); break;
    case 'flames': {
      const n1 = fbm(x * 2.5, y * 2.5 - seed * 0.1, z * 2.5, seed, 4);
      const top = 0.25 + bal * 0.5;
      const flame = top - py + n1 * 0.35;
      A = 0;
      const outer = smooth(-aa * 4, aa * 4, flame);
      if (outer > 0) {
        A = outer;
        const inner = smooth(0.05, 0.12, flame);
        const core = smooth(0.14, 0.22, flame);
        if (cols[1]) { R += (cols[1][0] - R) * inner; G += (cols[1][1] - G) * inner; B += (cols[1][2] - B) * inner; }
        if (cols[2]) { R += (cols[2][0] - R) * core; G += (cols[2][1] - G) * core; B += (cols[2][2] - B) * core; }
      }
      break;
    }
    case 'noise': {
      const v = fbm(x * 3, y * 3, z * 3, seed, 5) + fbm(x * 12, y * 12, z * 12, seed + 3, 3) * 0.4;
      const th = 0.25 - bal * 0.5;
      over(c, 1, smooth(th - 0.15, th + 0.15, v) * 0.9);
      break;
    }
  }
  out[0] = R; out[1] = G; out[2] = B; out[3] = A;
}
