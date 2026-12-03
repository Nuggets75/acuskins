// Unique texture layout. The stock atlases reuse texture space: left and right
// limbs share one island, upgrade parts borrow panels from the arms, etc. To
// let a skin give every surface its own texels (side-specific colours,
// unmirrored decals) the texture is doubled in height: the stock atlas stays
// in the top half, and every island that overlaps an island already claimed
// gets a copy in the bottom half. Added parts get their tiles there too.
import type { ScmMesh } from './scm';

export interface Chart {
  tris: number[];
  verts: number[];
  /** bbox in source pixels (u * W, v * H), may exceed W for wrapped UVs */
  x0: number; y0: number; x1: number; y1: number;
  area: number;
  copy: boolean;
  /** huge background islands (span most of the atlas): left shared, never copied */
  shared: boolean;
  /** placement in the new texture (pixels), only for copies */
  dx: number; dy: number;
}

export interface BaseLayout {
  W: number; H: number;
  charts: Chart[];
  vertChart: Int32Array;
}

/** Islands of the stock mesh and which of them need their own copy. */
export function analyzeCharts(mesh: ScmMesh, W: number, H: number): BaseLayout {
  const n = mesh.vertexCount;
  const parent = new Int32Array(n);
  for (let i = 0; i < n; i++) parent[i] = i;
  const find = (x: number): number => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  const idx = mesh.indices;
  // vertices that coincide in uv AND position belong together even if split
  const key = new Map<string, number>();
  for (let v = 0; v < n; v++) {
    const k = `${mesh.uv0[v * 2].toFixed(5)},${mesh.uv0[v * 2 + 1].toFixed(5)},${mesh.pos[v * 3].toFixed(3)},${mesh.pos[v * 3 + 1].toFixed(3)},${mesh.pos[v * 3 + 2].toFixed(3)}`;
    const o = key.get(k);
    if (o === undefined) key.set(k, v); else parent[find(v)] = find(o);
  }
  for (let t = 0; t < idx.length; t += 3) {
    const a = find(idx[t]), b = find(idx[t + 1]), c = find(idx[t + 2]);
    parent[b] = a; parent[find(c)] = find(a);
  }
  const chartOf = new Map<number, Chart>();
  const vertChart = new Int32Array(n).fill(-1);
  const charts: Chart[] = [];
  for (let t = 0; t < idx.length; t += 3) {
    const r = find(idx[t]);
    let c = chartOf.get(r);
    if (!c) {
      c = { tris: [], verts: [], x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9, area: 0, copy: false, shared: false, dx: 0, dy: 0 };
      chartOf.set(r, c);
      charts.push(c);
    }
    c.tris.push(t / 3);
    for (let k = 0; k < 3; k++) {
      const v = idx[t + k];
      if (vertChart[v] < 0) { vertChart[v] = charts.indexOf(c); c.verts.push(v); }
      const x = mesh.uv0[v * 2] * W, y = mesh.uv0[v * 2 + 1] * H;
      c.x0 = Math.min(c.x0, x); c.y0 = Math.min(c.y0, y); c.x1 = Math.max(c.x1, x); c.y1 = Math.max(c.y1, y);
    }
    const [a, b, cc] = [idx[t], idx[t + 1], idx[t + 2]];
    const ax = mesh.uv0[a * 2] * W, ay = mesh.uv0[a * 2 + 1] * H;
    const bx = mesh.uv0[b * 2] * W, by = mesh.uv0[b * 2 + 1] * H;
    const cx = mesh.uv0[cc * 2] * W, cy = mesh.uv0[cc * 2 + 1] * H;
    c.area += Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) / 2;
  }
  charts.forEach((c, i) => c.verts.forEach((v) => (vertChart[v] = i)));

  // ownership raster at half resolution: big islands claim first
  const R = 2;
  const rw = Math.ceil(W / R), rh = Math.ceil(H / R);
  const owner = new Int32Array(rw * rh).fill(-1);
  for (const c of charts) {
    const bw = c.x1 - c.x0, bh = c.y1 - c.y0;
    if (bw * bh > W * H * 0.25) c.shared = true;
    // islands that wrap around the texture edge must be copied out flat
    else if (c.x0 < -0.5 || c.x1 > W + 0.5 || c.y0 < -0.5 || c.y1 > H + 0.5) c.copy = true;
  }
  const order = charts.map((_, i) => i).sort((a, b) => charts[b].area - charts[a].area);
  const pix: number[] = [];
  for (const ci of order) {
    const c = charts[ci];
    if (c.shared || c.copy) continue;
    pix.length = 0;
    for (const t of c.tris) {
      rasterTri(mesh, idx, t, W / R, H / R, rw, rh, pix);
    }
    if (pix.length === 0) continue;
    let overlap = 0;
    for (const p of pix) if (owner[p] >= 0 && owner[p] !== ci) overlap++;
    if (overlap > Math.max(6, pix.length * 0.05)) {
      c.copy = true;
    } else {
      for (const p of pix) if (owner[p] < 0) owner[p] = ci;
    }
  }
  return { W, H, charts, vertChart };
}

function rasterTri(mesh: ScmMesh, idx: Uint16Array, t: number, sx: number, sy: number, rw: number, rh: number, out: number[]) {
  const a = idx[t * 3], b = idx[t * 3 + 1], c = idx[t * 3 + 2];
  const x0 = mesh.uv0[a * 2] * sx, y0 = mesh.uv0[a * 2 + 1] * sy;
  const x1 = mesh.uv0[b * 2] * sx, y1 = mesh.uv0[b * 2 + 1] * sy;
  const x2 = mesh.uv0[c * 2] * sx, y2 = mesh.uv0[c * 2 + 1] * sy;
  const minx = Math.floor(Math.min(x0, x1, x2)), maxx = Math.ceil(Math.max(x0, x1, x2));
  const miny = Math.floor(Math.min(y0, y1, y2)), maxy = Math.ceil(Math.max(y0, y1, y2));
  const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
  if (Math.abs(area) < 1e-9) return;
  for (let y = miny; y < maxy; y++) for (let x = minx; x < maxx; x++) {
    const px = x + 0.5, py = y + 0.5;
    const w0 = ((x1 - px) * (y2 - py) - (x2 - px) * (y1 - py)) / area;
    const w1 = ((x2 - px) * (y0 - py) - (x0 - px) * (y2 - py)) / area;
    const w2 = 1 - w0 - w1;
    if (w0 < -0.02 || w1 < -0.02 || w2 < -0.02) continue;
    const xx = ((x % rw) + rw) % rw;
    if (y < 0 || y >= rh) continue;
    out.push(y * rw + xx);
  }
}

// ---------------------------------------------------------------------------
// Packing into the bottom half

export interface PackItem { w: number; h: number; x?: number; y?: number; }
export interface Bin { x: number; y: number; w: number; h: number; }

/** Shelf packing over several free rectangles. Placed items get absolute x/y. */
export class ShelfPacker {
  private bin = 0;
  private cx = 0;
  private cy = 0;
  private shelf = 0;
  constructor(public bins: Bin[], public pad: number) {
    this.cx = pad; this.cy = pad;
  }
  place(it: PackItem): boolean {
    const p = this.pad;
    while (this.bin < this.bins.length) {
      const b = this.bins[this.bin];
      if (it.w + 2 * p <= b.w && it.h + 2 * p <= b.h) {
        if (this.cx + it.w + p > b.w) { this.cx = p; this.cy += this.shelf + p; this.shelf = 0; }
        if (this.cy + it.h + p <= b.h) {
          it.x = b.x + this.cx; it.y = b.y + this.cy;
          this.cx += it.w + p;
          this.shelf = Math.max(this.shelf, it.h);
          return true;
        }
      }
      this.bin++; this.cx = p; this.cy = p; this.shelf = 0;
    }
    return false;
  }
  /** remaining free rectangles (current shelf remainder + rest of the bins) */
  free(): Bin[] {
    const out: Bin[] = [];
    if (this.bin >= this.bins.length) return out;
    const b = this.bins[this.bin];
    const top = this.cy + this.shelf + this.pad;
    if (b.w - this.cx > 8 && this.shelf > 0) out.push({ x: b.x + this.cx, y: b.y + this.cy, w: b.w - this.cx, h: this.shelf + this.pad });
    if (b.h - top > 8) out.push({ x: b.x, y: b.y + top, w: b.w, h: b.h - top });
    for (let i = this.bin + 1; i < this.bins.length; i++) out.push(this.bins[i]);
    return out;
  }
}

/** Shelf packer. Returns false if the items do not fit. */
export function shelfPack(items: PackItem[], W: number, H: number, pad: number): boolean {
  const order = items.map((_, i) => i).sort((a, b) => items[b].h - items[a].h || items[b].w - items[a].w);
  let x = pad, y = pad, shelf = 0;
  for (const i of order) {
    const it = items[i];
    if (it.w + 2 * pad > W) return false;
    if (x + it.w + pad > W) { x = pad; y += shelf + pad; shelf = 0; }
    if (y + it.h + pad > H) return false;
    it.x = x; it.y = y;
    x += it.w + pad;
    shelf = Math.max(shelf, it.h);
  }
  return true;
}
