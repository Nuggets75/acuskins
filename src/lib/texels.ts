// Texel sets: for every texel a surface covers in the output atlas we keep its
// model-space position, normal and bone. Layers (patterns, decals, paint) are
// evaluated on these, so they follow the 3D surface, not the UV layout.

export interface TexelSet {
  count: number;
  tex: Int32Array;
  pos: Float32Array;
  nrm: Float32Array;
  bone: Uint8Array;
  /** -1 = stock ACU, otherwise index into the baked part list */
  part: Int16Array;
  /** stock effective luminance (shading detail reference) */
  L0: Float32Array;
  /** stock team colour amount */
  tc0: Float32Array;
  /** stock gloss channel value (0..1) */
  g0: Float32Array;
  grid?: SpatialGrid;
}

export interface TriSource {
  /** model-space positions, normals */
  pos: Float32Array;
  nrm: Float32Array;
  /** texture pixel coordinates of each vertex (already in the output atlas) */
  px: Float32Array;
  bone: Uint8Array;
  indices: ArrayLike<number>;
  /** optional per-triangle tag (part index / slot) */
  triTag?: Int32Array;
}

/**
 * Rasterises triangles at pixel centres into an owner map (triangle index per
 * texel) inside the given texture size. Later triangles overwrite earlier ones.
 */
export function rasterOwners(src: TriSource, W: number, H: number, owner: Int32Array, triOffset = 0, onlyEmpty = false) {
  const { px, indices } = src;
  const nt = indices.length / 3;
  for (let t = 0; t < nt; t++) {
    const a = indices[t * 3], b = indices[t * 3 + 1], c = indices[t * 3 + 2];
    const x0 = px[a * 2], y0 = px[a * 2 + 1], x1 = px[b * 2], y1 = px[b * 2 + 1], x2 = px[c * 2], y2 = px[c * 2 + 1];
    const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    if (Math.abs(area) < 1e-12) continue;
    const minx = Math.max(0, Math.floor(Math.min(x0, x1, x2) - 0.5));
    const maxx = Math.min(W - 1, Math.ceil(Math.max(x0, x1, x2) + 0.5));
    const miny = Math.max(0, Math.floor(Math.min(y0, y1, y2) - 0.5));
    const maxy = Math.min(H - 1, Math.ceil(Math.max(y0, y1, y2) + 0.5));
    const inv = 1 / area;
    const eps = -1e-4;
    for (let y = miny; y <= maxy; y++) {
      const py = y + 0.5;
      for (let x = minx; x <= maxx; x++) {
        const pxx = x + 0.5;
        const w0 = ((x1 - pxx) * (y2 - py) - (x2 - pxx) * (y1 - py)) * inv;
        if (w0 < eps) continue;
        const w1 = ((x2 - pxx) * (y0 - py) - (x0 - pxx) * (y2 - py)) * inv;
        if (w1 < eps) continue;
        if (1 - w0 - w1 < eps) continue;
        const i = y * W + x;
        if (onlyEmpty && owner[i] >= 0) continue;
        owner[i] = t + triOffset;
      }
    }
  }
}

/** Builds a compact texel set from an owner map restricted to triangles [t0, t1). */
export function buildTexelSet(src: TriSource, owner: Int32Array, W: number, triOffset: number, partOfTri: (t: number) => number): TexelSet {
  const nt = src.indices.length / 3;
  let count = 0;
  for (let i = 0; i < owner.length; i++) { const t = owner[i] - triOffset; if (t >= 0 && t < nt) count++; }
  const set: TexelSet = {
    count,
    tex: new Int32Array(count), pos: new Float32Array(count * 3), nrm: new Float32Array(count * 3),
    bone: new Uint8Array(count), part: new Int16Array(count),
    L0: new Float32Array(count), tc0: new Float32Array(count), g0: new Float32Array(count),
  };
  const { px, pos, nrm, indices } = src;
  let k = 0;
  for (let i = 0; i < owner.length; i++) {
    const t = owner[i] - triOffset;
    if (t < 0 || t >= nt) continue;
    const a = indices[t * 3], b = indices[t * 3 + 1], c = indices[t * 3 + 2];
    const x0 = px[a * 2], y0 = px[a * 2 + 1], x1 = px[b * 2], y1 = px[b * 2 + 1], x2 = px[c * 2], y2 = px[c * 2 + 1];
    const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    const x = (i % W) + 0.5, y = Math.floor(i / W) + 0.5;
    let w0 = ((x1 - x) * (y2 - y) - (x2 - x) * (y1 - y)) / area;
    let w1 = ((x2 - x) * (y0 - y) - (x0 - x) * (y2 - y)) / area;
    w0 = Math.max(0, Math.min(1, w0)); w1 = Math.max(0, Math.min(1 - w0, w1));
    const w2 = 1 - w0 - w1;
    set.tex[k] = i;
    for (let c3 = 0; c3 < 3; c3++) {
      set.pos[k * 3 + c3] = pos[a * 3 + c3] * w0 + pos[b * 3 + c3] * w1 + pos[c * 3 + c3] * w2;
      set.nrm[k * 3 + c3] = nrm[a * 3 + c3] * w0 + nrm[b * 3 + c3] * w1 + nrm[c * 3 + c3] * w2;
    }
    const nl = Math.hypot(set.nrm[k * 3], set.nrm[k * 3 + 1], set.nrm[k * 3 + 2]) || 1;
    set.nrm[k * 3] /= nl; set.nrm[k * 3 + 1] /= nl; set.nrm[k * 3 + 2] /= nl;
    set.bone[k] = src.bone[a];
    set.part[k] = partOfTri(t);
    k++;
  }
  return set;
}

// ---------------------------------------------------------------------------
// Edge padding: uncovered texels next to covered ones copy their colour, so
// mipmaps and filtering never pull in stale colours across island edges.

export interface Ring { dst: Int32Array; src: Int32Array }

export function computeRing(covered: Uint8Array, W: number, H: number, steps: number): Ring {
  const src = new Int32Array(W * H).fill(-1);
  let frontier: number[] = [];
  for (let i = 0; i < covered.length; i++) if (covered[i]) { src[i] = i; frontier.push(i); }
  const dst: number[] = [], srcs: number[] = [];
  for (let s = 0; s < steps; s++) {
    const next: number[] = [];
    for (const i of frontier) {
      const x = i % W, y = (i - x) / W;
      const s0 = src[i];
      if (x > 0 && src[i - 1] < 0) { src[i - 1] = s0; next.push(i - 1); }
      if (x < W - 1 && src[i + 1] < 0) { src[i + 1] = s0; next.push(i + 1); }
      if (y > 0 && src[i - W] < 0) { src[i - W] = s0; next.push(i - W); }
      if (y < H - 1 && src[i + W] < 0) { src[i + W] = s0; next.push(i + W); }
    }
    for (const i of next) { dst.push(i); srcs.push(src[i]); }
    frontier = next;
  }
  return { dst: Int32Array.from(dst), src: Int32Array.from(srcs) };
}

// ---------------------------------------------------------------------------
// Spatial grid over texel positions (for brushes and decals)

export interface SpatialGrid {
  min: [number, number, number];
  cell: number;
  nx: number; ny: number; nz: number;
  start: Int32Array;
  items: Int32Array;
}

export function buildGrid(set: TexelSet, cell: number): SpatialGrid {
  let mnx = Infinity, mny = Infinity, mnz = Infinity, mxx = -Infinity, mxy = -Infinity, mxz = -Infinity;
  for (let k = 0; k < set.count; k++) {
    const x = set.pos[k * 3], y = set.pos[k * 3 + 1], z = set.pos[k * 3 + 2];
    if (x < mnx) mnx = x; if (y < mny) mny = y; if (z < mnz) mnz = z;
    if (x > mxx) mxx = x; if (y > mxy) mxy = y; if (z > mxz) mxz = z;
  }
  if (!set.count) { mnx = mny = mnz = 0; mxx = mxy = mxz = 1; }
  const nx = Math.max(1, Math.ceil((mxx - mnx) / cell) + 1);
  const ny = Math.max(1, Math.ceil((mxy - mny) / cell) + 1);
  const nz = Math.max(1, Math.ceil((mxz - mnz) / cell) + 1);
  const cellOf = new Int32Array(set.count);
  const counts = new Int32Array(nx * ny * nz + 1);
  for (let k = 0; k < set.count; k++) {
    const cx = Math.floor((set.pos[k * 3] - mnx) / cell);
    const cy = Math.floor((set.pos[k * 3 + 1] - mny) / cell);
    const cz = Math.floor((set.pos[k * 3 + 2] - mnz) / cell);
    const c = (cz * ny + cy) * nx + cx;
    cellOf[k] = c;
    counts[c + 1]++;
  }
  for (let i = 1; i < counts.length; i++) counts[i] += counts[i - 1];
  const fill = counts.slice(0, -1);
  const items = new Int32Array(set.count);
  for (let k = 0; k < set.count; k++) items[fill[cellOf[k]]++] = k;
  return { min: [mnx, mny, mnz], cell, nx, ny, nz, start: counts, items };
}

/** Calls fn(k) for every texel whose grid cell overlaps the box. */
export function queryBox(g: SpatialGrid, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, fn: (k: number) => void) {
  const cx0 = Math.max(0, Math.floor((x0 - g.min[0]) / g.cell)), cx1 = Math.min(g.nx - 1, Math.floor((x1 - g.min[0]) / g.cell));
  const cy0 = Math.max(0, Math.floor((y0 - g.min[1]) / g.cell)), cy1 = Math.min(g.ny - 1, Math.floor((y1 - g.min[1]) / g.cell));
  const cz0 = Math.max(0, Math.floor((z0 - g.min[2]) / g.cell)), cz1 = Math.min(g.nz - 1, Math.floor((z1 - g.min[2]) / g.cell));
  for (let z = cz0; z <= cz1; z++) for (let y = cy0; y <= cy1; y++) for (let x = cx0; x <= cx1; x++) {
    const c = (z * g.ny + y) * g.nx + x;
    for (let i = g.start[c]; i < g.start[c + 1]; i++) fn(g.items[i]);
  }
}
