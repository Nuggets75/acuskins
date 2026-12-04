// Turns a skin recipe into the files the game loads: a mesh (stock ACU plus
// added parts, same skeleton) and albedo / SpecTeam / normal textures.
//
// Two texture layouts:
//   unique: 2x size, the stock atlas in one quadrant, islands the stock atlas
//           shares (left/right) copied into the free space, part tiles after.
//   stock:  the stock UVs stay as they are. Used where FAF ships its own mesh
//           or SpecTeam for an ACU (see faf.ts): FAF's file only lines up with
//           the stock layout. Shared islands stay shared, part tiles go into
//           the gaps of the stock atlas.
import { FactionDef, LodAsset, BONE_GROUPS, boneGroup, boneSide, hideableBones } from './acu';
import { makeImage, RGBAImage } from './dds';
import { ScmMesh, boneRestWorld } from './scm';
import { analyzeCharts, ShelfPacker, Bin } from './layout';
import { TexelSet, rasterOwners, buildTexelSet, computeRing, Ring, buildGrid, queryBox } from './texels';
import { SHADING, FactionShading, luminance } from './shading';
import { evalPattern, PatternCtx } from './patterns';
import type { Skin, Layer, Finish, MaskSpec } from './skin';
import { hexToRgb } from './skin';
import { Anchors, placePart, boxUnwrap, PlacedPart } from './parts/place';
import type { FafLock } from './faf';

const FINISH_IDS: Finish[] = ['keep', 'matte', 'satin', 'metal', 'chrome', 'glow', 'team'];

export interface LodBase {
  def: FactionDef;
  lod: 0 | 1;
  src: LodAsset;
  W: number; H: number; W2: number; H2: number;
  px: Float32Array;
  albedo: RGBAImage; spec: RGBAImage; normals: RGBAImage;
  extra: { name: string; format: 'DXT1' | 'DXT5'; image: RGBAImage }[];
  acu: TexelSet;
  covered: Uint8Array;
  ring: Ring;
  freeBins: Bin[];
  density: number;
  height: number;
  boneGroupIdx: Uint8Array;
  boneSideIdx: Int8Array;
  medL: number;
  medG: number;
  shading: FactionShading;
  /** names of bones that upgrades can hide (subtree) */
  hideable: Set<string>;
  /** files FAF replaces for this LOD (they are not exported) */
  lock: FafLock;
  /** stock UV layout instead of the unique 2x one */
  stock: boolean;
}

function mergeSets(a: TexelSet, b: TexelSet): TexelSet {
  if (!b.count) return a;
  const cat = <T extends Int32Array | Float32Array | Uint8Array | Int16Array>(x: T, y: T): T => { const o = new (x.constructor as new (n: number) => T)(x.length + y.length); o.set(x); o.set(y, x.length); return o; };
  return {
    count: a.count + b.count, tex: cat(a.tex, b.tex), pos: cat(a.pos, b.pos), nrm: cat(a.nrm, b.nrm), bone: cat(a.bone, b.bone),
    part: cat(a.part, b.part), L0: cat(a.L0, b.L0), tc0: cat(a.tc0, b.tc0), g0: cat(a.g0, b.g0),
  };
}

/** Free rectangles of a texture, on a grid of cells clear of covered (or blocked) texels by margin. */
function freeRects(covered: Uint8Array, W: number, H: number, cell: number, margin: number, blocked?: (i: number) => boolean): Bin[] {
  const cw = Math.floor(W / cell), ch = Math.floor(H / cell);
  const free = new Uint8Array(cw * ch);
  for (let cy = 0; cy < ch; cy++) for (let cx = 0; cx < cw; cx++) {
    let ok = 1;
    const x0 = Math.max(0, cx * cell - margin), x1 = Math.min(W, (cx + 1) * cell + margin);
    const y0 = Math.max(0, cy * cell - margin), y1 = Math.min(H, (cy + 1) * cell + margin);
    for (let y = y0; y < y1 && ok; y++) for (let x = x0; x < x1; x++) {
      const i = y * W + x;
      if (covered[i] || (blocked && blocked(i))) { ok = 0; break; }
    }
    free[cy * cw + cx] = ok;
  }
  // repeatedly take the largest all-free rectangle (histogram method)
  const bins: Bin[] = [];
  const heights = new Int32Array(cw);
  for (let iter = 0; iter < 160; iter++) {
    let best = { area: 0, x: 0, y: 0, w: 0, h: 0 };
    heights.fill(0);
    for (let cy = 0; cy < ch; cy++) {
      for (let cx = 0; cx < cw; cx++) heights[cx] = free[cy * cw + cx] ? heights[cx] + 1 : 0;
      const stack: number[] = [];
      for (let cx = 0; cx <= cw; cx++) {
        const h = cx < cw ? heights[cx] : 0;
        while (stack.length && heights[stack[stack.length - 1]] >= h) {
          const top = stack.pop()!;
          const hh = heights[top], left = stack.length ? stack[stack.length - 1] + 1 : 0, w = cx - left;
          // at least 2x2 cells; thinner gaps are useless for square tiles
          if (hh >= 2 && w >= 2 && hh * w > best.area) best = { area: hh * w, x: left, y: cy - hh + 1, w, h: hh };
        }
        stack.push(cx);
      }
    }
    if (!best.area) break;
    bins.push({ x: best.x * cell, y: best.y * cell, w: best.w * cell, h: best.h * cell });
    for (let y = best.y; y < best.y + best.h; y++) for (let x = best.x; x < best.x + best.w; x++) free[y * cw + x] = 0;
  }
  return bins;
}

function blitRect(src: RGBAImage, dst: RGBAImage, sx: number, sy: number, w: number, h: number, dx: number, dy: number) {
  const S = src.data, D = dst.data, SW = src.width, SH = src.height, DW = dst.width;
  for (let y = 0; y < h; y++) {
    const yy = Math.min(SH - 1, Math.max(0, sy + y));
    for (let x = 0; x < w; x++) {
      const xx = (((sx + x) % SW) + SW) % SW;
      const s = (yy * SW + xx) * 4, d = ((dy + y) * DW + dx + x) * 4;
      D[d] = S[s]; D[d + 1] = S[s + 1]; D[d + 2] = S[s + 2]; D[d + 3] = S[s + 3];
    }
  }
}

function fillImage(img: RGBAImage, c: [number, number, number, number]) {
  for (let i = 0; i < img.data.length; i += 4) { img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2]; img.data[i + 3] = c[3]; }
}

function meanColor(img: RGBAImage): [number, number, number, number] {
  const s = [0, 0, 0, 0];
  const n = img.width * img.height;
  for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) s[k] += img.data[i * 4 + k];
  return s.map((x) => Math.round(x / n)) as [number, number, number, number];
}

export function buildLodBase(def: FactionDef, src: LodAsset, lod: 0 | 1, lock: FafLock = { mesh: false, spec: false }): LodBase {
  const mesh = src.mesh;
  const stock = lock.mesh || lock.spec;
  const W = src.albedo.width, H = src.albedo.height;
  const W2 = stock ? W : W * 2, H2 = stock ? H : H * 2;
  const L = analyzeCharts(mesh, W, H);
  const pad = Math.max(2, Math.round(W / 256));
  const packer = new ShelfPacker([{ x: W, y: 0, w: W, h: H2 }, { x: 0, y: H, w: W, h: H }], 2);
  interface CopyOp { chart: number; sx: number; sy: number; w: number; h: number; dx: number; dy: number }
  const ops: CopyOp[] = [];
  const copies = stock ? [] : L.charts.map((c, i) => ({ c, i })).filter((x) => x.c.copy);
  copies.sort((a, b) => (b.c.y1 - b.c.y0) - (a.c.y1 - a.c.y0));
  for (const { c, i } of copies) {
    const sx = Math.floor(c.x0) - pad, sy = Math.floor(c.y0) - pad;
    const item = { w: Math.ceil(c.x1) - Math.floor(c.x0) + 2 * pad, h: Math.ceil(c.y1) - Math.floor(c.y0) + 2 * pad, x: 0, y: 0 };
    if (!packer.place(item)) throw new Error('texture layout does not fit');
    ops.push({ chart: i, sx, sy, w: item.w, h: item.h, dx: item.x!, dy: item.y! });
  }
  const opOfChart = new Map(ops.map((o) => [o.chart, o]));
  const n = mesh.vertexCount;
  const px = new Float32Array(n * 2);
  for (let v = 0; v < n; v++) {
    const u = mesh.uv0[v * 2] * W, vv = mesh.uv0[v * 2 + 1] * H;
    const op = opOfChart.get(L.vertChart[v]);
    if (op) { px[v * 2] = u - op.sx + op.dx; px[v * 2 + 1] = vv - op.sy + op.dy; }
    else { px[v * 2] = u; px[v * 2 + 1] = vv; }
  }
  // base textures
  const relayout = (img: RGBAImage, f: number, fill: [number, number, number, number]) => {
    if (stock) return { width: img.width, height: img.height, data: img.data.slice() };
    const out = makeImage(img.width * 2, img.height * 2);
    fillImage(out, fill);
    blitRect(img, out, 0, 0, img.width, img.height, 0, 0);
    for (const o of ops) blitRect(img, out, Math.floor(o.sx * f), Math.floor(o.sy * f), Math.ceil(o.w * f), Math.ceil(o.h * f), Math.floor(o.dx * f), Math.floor(o.dy * f));
    return out;
  };
  const albedo = relayout(src.albedo, 1, meanColor(src.albedo));
  const spec = relayout(src.spec, 1, meanColor(src.spec));
  const normals = relayout(src.normals, 1, [128, 128, 128, 128]);
  const extra = src.extra.map((e) => ({ name: e.name, format: e.format, image: relayout(e.image, e.image.width / W, [128, 128, 255, 255]) }));

  // texels of the stock surface
  const owner = new Int32Array(W2 * H2).fill(-1);
  const bone = new Uint8Array(n);
  for (let v = 0; v < n; v++) bone[v] = mesh.boneIdx[v * 4];
  let ymin = Infinity, ymax = -Infinity;
  for (let v = 0; v < n; v++) { ymin = Math.min(ymin, mesh.pos[v * 3 + 1]); ymax = Math.max(ymax, mesh.pos[v * 3 + 1]); }
  const height = ymax - ymin;
  let acu: TexelSet;
  if (!stock) {
    const shared = new Set<number>();
    L.charts.forEach((c) => { if (c.shared) c.tris.forEach((t) => shared.add(t)); });
    const idxShared: number[] = [], idxRest: number[] = [];
    for (let t = 0; t < mesh.indices.length / 3; t++) {
      const tgt = shared.has(t) ? idxShared : idxRest;
      tgt.push(mesh.indices[t * 3], mesh.indices[t * 3 + 1], mesh.indices[t * 3 + 2]);
    }
    const allIdx = new Uint32Array([...idxShared, ...idxRest]);
    const tri = { pos: mesh.pos, nrm: mesh.normal, px, bone, indices: allIdx };
    rasterOwners(tri, W2, H2, owner);
    acu = buildTexelSet(tri, owner, W2, 0, () => -1);
  } else {
    // UVs past the texture edge wrap around (Cybran goes to u = 1.27): add shifted copies of those triangles
    const P = Array.from(px), POS = Array.from(mesh.pos), NRM = Array.from(mesh.normal), B = Array.from(bone), IDX = Array.from(mesh.indices);
    const nt = mesh.indices.length / 3;
    for (let t = 0; t < nt; t++) {
      const vs = [mesh.indices[t * 3], mesh.indices[t * 3 + 1], mesh.indices[t * 3 + 2]];
      const xs = vs.map((v) => px[v * 2]), ys = vs.map((v) => px[v * 2 + 1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      if (x0 >= 0 && x1 <= W && y0 >= 0 && y1 <= H) continue;
      for (const dx of [-W, 0, W]) for (const dy of [-H, 0, H]) {
        if (!dx && !dy) continue;
        if (x1 + dx < 0 || x0 + dx > W || y1 + dy < 0 || y0 + dy > H) continue;
        for (const v of vs) {
          IDX.push(B.length);
          P.push(px[v * 2] + dx, px[v * 2 + 1] + dy);
          POS.push(mesh.pos[v * 3], mesh.pos[v * 3 + 1], mesh.pos[v * 3 + 2]);
          NRM.push(mesh.normal[v * 3], mesh.normal[v * 3 + 1], mesh.normal[v * 3 + 2]);
          B.push(bone[v]);
        }
      }
    }
    const tri = { pos: Float32Array.from(POS), nrm: Float32Array.from(NRM), px: Float32Array.from(P), bone: Uint8Array.from(B), indices: Uint32Array.from(IDX) };
    // Islands the stock atlas shares (left and right sides) own the same texels. Keep an owner from
    // each side, so a brush stroke on either side reaches them.
    rasterOwners(tri, W2, H2, owner);
    const first = new Int32Array(W2 * H2).fill(-1);
    rasterOwners(tri, W2, H2, first, 0, true);
    const cen = (t: number, k: number) => (tri.pos[tri.indices[t * 3] * 3 + k] + tri.pos[tri.indices[t * 3 + 1] * 3 + k] + tri.pos[tri.indices[t * 3 + 2] * 3 + k]) / 3;
    const far = (height * 0.03) ** 2;
    for (let i = 0; i < first.length; i++) {
      const a = owner[i], b = first[i];
      if (b < 0 || a === b) { first[i] = -1; continue; }
      const d = (cen(a, 0) - cen(b, 0)) ** 2 + (cen(a, 1) - cen(b, 1)) ** 2 + (cen(a, 2) - cen(b, 2)) ** 2;
      if (d < far) first[i] = -1;
    }
    acu = mergeSets(buildTexelSet(tri, owner, W2, 0, () => -1), buildTexelSet(tri, first, W2, 0, () => -1));
  }
  const covered = new Uint8Array(W2 * H2);
  for (let k = 0; k < acu.count; k++) covered[acu.tex[k]] = 1;
  const ring = computeRing(covered, W2, H2, pad + 1);
  // FAF's SpecTeam is what the game shows: every finish keeps the texture as it is
  const shading: FactionShading = lock.spec ? { ...SHADING[def.shader], finish: () => null } : SHADING[def.shader];
  const eff = new Float32Array(3);
  const gHist = new Uint32Array(256), lHist = new Uint32Array(256);
  for (let k = 0; k < acu.count; k++) {
    const i = acu.tex[k] * 4;
    shading.effective(albedo.data, i, spec.data, i, eff);
    const l = luminance(eff[0], eff[1], eff[2]);
    acu.L0[k] = l;
    acu.tc0[k] = shading.tcAmount(albedo.data, i, spec.data, i);
    acu.g0[k] = spec.data[i + 1] / 255;
    gHist[spec.data[i + 1]]++;
    lHist[Math.min(255, Math.round(l * 255))]++;
  }
  const median = (h: Uint32Array) => { let tot = 0; h.forEach((x) => (tot += x)); let acc = 0; for (let i = 0; i < 256; i++) { acc += h[i]; if (acc >= tot / 2) return i / 255; } return 0.5; };
  // density: texels per model unit (linear)
  const ratios: number[] = [];
  for (let t = 0; t < mesh.indices.length; t += 3) {
    const a = mesh.indices[t], b = mesh.indices[t + 1], c = mesh.indices[t + 2];
    const ux = mesh.pos[b * 3] - mesh.pos[a * 3], uy = mesh.pos[b * 3 + 1] - mesh.pos[a * 3 + 1], uz = mesh.pos[b * 3 + 2] - mesh.pos[a * 3 + 2];
    const vx = mesh.pos[c * 3] - mesh.pos[a * 3], vy = mesh.pos[c * 3 + 1] - mesh.pos[a * 3 + 1], vz = mesh.pos[c * 3 + 2] - mesh.pos[a * 3 + 2];
    const a3 = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
    const a2 = Math.abs((px[b * 2] - px[a * 2]) * (px[c * 2 + 1] - px[a * 2 + 1]) - (px[c * 2] - px[a * 2]) * (px[b * 2 + 1] - px[a * 2 + 1])) / 2;
    if (a3 > 1e-6 && a2 > 0.5) ratios.push(a2 / a3);
  }
  ratios.sort((x, y) => x - y);
  const density = Math.sqrt(ratios[Math.floor(ratios.length / 2)] || 1);
  acu.grid = buildGrid(acu, height / 40);
  const groupIds = BONE_GROUPS.map((g) => g.id);
  const boneGroupIdx = Uint8Array.from(mesh.bones.map((b) => groupIds.indexOf(boneGroup(b.name, def))));
  const boneSideIdx = Int8Array.from(mesh.bones.map((b) => { const s = boneSide(b.name); return s === 'left' ? 1 : s === 'right' ? -1 : 0; }));
  const hideIdx = hideableBones(def, mesh);
  const hideable = new Set([...hideIdx].map((i) => mesh.bones[i].name.toLowerCase()));
  // part tiles: free quadrants, or the gaps of the stock atlas. With FAF's SpecTeam the
  // tiles must avoid its team colour and glow, which parts would otherwise pick up.
  const sd = spec.data;
  const freeBins = !stock ? packer.free()
    : lock.mesh ? []
    : freeRects(covered, W, H, Math.max(4, W >> 7), 2, lock.spec ? (i) => sd[i * 4 + 3] > 24 || sd[i * 4 + 2] > 30 : undefined);
  return {
    def, lod, src, W, H, W2, H2, px, albedo, spec, normals, extra, acu, covered, ring,
    freeBins, density, height, boneGroupIdx, boneSideIdx,
    medL: median(lHist), medG: median(gHist), shading, hideable, lock, stock,
  };
}

// ---------------------------------------------------------------------------

export interface PartTexelSet extends TexelSet {
  slot: Uint8Array;
  suv?: Float32Array;
  hasSuv: Uint8Array;
}

export interface BakeResult {
  mesh: ScmMesh;
  albedo: RGBAImage;
  spec: RGBAImage;
  normals: RGBAImage;
  extra: { name: string; format: 'DXT1' | 'DXT5'; image: RGBAImage }[];
  /** per part index: bone used (or null if dropped on this LOD) */
  partBones: (string | null)[];
  /** which merged-mesh vertices belong to which part: [partIndex, start, end, mirrored 0/1] per placed copy */
  partRanges: number[];
  warnings: string[];
}

export interface PreparedBake {
  mesh: ScmMesh;
  /** textures after part bases, before layers */
  albedo: RGBAImage; spec: RGBAImage; normals: RGBAImage;
  extra: BakeResult['extra'];
  partBones: (string | null)[];
  partRanges: number[];
  warnings: string[];
  sets: TexelSet[];
  partRing: Ring | null;
}

export interface BakeOptions {
  images: Map<string, RGBAImage>;
  anchors: Anchors;
  /** LOD0 mesh: bone hierarchy used to remap part bones on LOD1 */
  lod0Mesh: ScmMesh;
}

function findBone(mesh: ScmMesh, name: string): number {
  const ln = name.toLowerCase();
  return mesh.bones.findIndex((b) => b.name.toLowerCase().replace(/^lod1_/, '') === ln);
}

/** bone index on this LOD for a LOD0 bone name, walking up the hierarchy; -1 = drop */
function resolveBone(base: LodBase, lod0: ScmMesh, name: string): number {
  const mesh = base.src.mesh;
  let cur = lod0.bones.findIndex((b) => b.name === name);
  if (cur < 0) cur = lod0.bones.findIndex((b) => b.name.toLowerCase() === name.toLowerCase());
  let i = findBone(mesh, name);
  if (i < 0) {
    if (cur < 0) return 0;
    // walk up; dropping the part if we would leave an upgrade subtree
    while (cur >= 0) {
      const bn = lod0.bones[cur].name;
      i = findBone(mesh, bn);
      if (i >= 0) break;
      if (base.hideable.has(bn.toLowerCase())) return -1;
      cur = lod0.bones[cur].parent;
    }
    if (i < 0) i = 0;
  }
  // bones that carry vertices must come first in the skeleton
  while (i >= base.src.mesh.weightedBones && mesh.bones[i].parent >= 0) i = mesh.bones[i].parent;
  return i;
}

export function prepareBake(base: LodBase, skin: Skin, opts: BakeOptions): PreparedBake {
  const { W2, H2, shading } = base;
  const warnings: string[] = [];
  const mesh = base.src.mesh;
  // ---- parts geometry
  const placed: PlacedPart[] = [];
  // on FAF's own mesh the game never sees our geometry, so parts are left out
  if (!base.lock.mesh) skin.parts.forEach((p, i) => { if (p.visible) placed.push(...placePart(p, i, opts.anchors, skin.meshes, skin.partScale ?? 1)); });
  const partBones: (string | null)[] = skin.parts.map(() => null);
  const unwrapped = placed.map((p) => ({ p, u: boxUnwrap(p), bone: resolveBone(base, opts.lod0Mesh, p.bone) }));
  const live = unwrapped.filter((x) => x.bone >= 0);
  live.forEach((x) => { partBones[x.p.partIndex] = mesh.bones[x.bone].name; });
  // tiles
  let scale = 1;
  const maxTile = Math.max(32, Math.round(base.W / 2));
  let tiles: { w: number; x: number; y: number }[] = [];
  for (let attempt = 0; attempt < 12; attempt++) {
    const packer = new ShelfPacker(base.freeBins, 2);
    tiles = live.map((x) => ({ w: Math.max(8, Math.min(maxTile, Math.round(x.u.side * base.density * scale))), x: 0, y: 0 }));
    const order = tiles.map((_, i) => i).sort((a, b) => tiles[b].w - tiles[a].w);
    let ok = true;
    for (const i of order) {
      const it = { w: tiles[i].w, h: tiles[i].w, x: 0, y: 0 };
      if (!packer.place(it)) { ok = false; break; }
      tiles[i].x = it.x!; tiles[i].y = it.y!;
    }
    if (ok) break;
    scale *= 0.8;
    // the stock layout has little room by design (the notice in the editor says so)
    if (attempt === 11 && !base.stock) warnings.push('Parts use too much texture space; some textures are lower resolution.');
  }
  // ---- merged vertex arrays
  const nAcu = mesh.vertexCount;
  let nPart = 0, iPart = 0;
  live.forEach((x) => { nPart += x.u.pos.length / 3; iPart += x.u.idx.length; });
  const total = nAcu + nPart;
  if (total > 65535) throw new Error('Too many vertices: remove or simplify some parts.');
  const out: ScmMesh = {
    bones: mesh.bones, weightedBones: mesh.weightedBones, vertexCount: total,
    pos: new Float32Array(total * 3), normal: new Float32Array(total * 3), tangent: new Float32Array(total * 3), binormal: new Float32Array(total * 3),
    uv0: new Float32Array(total * 2), uv1: new Float32Array(total * 2), boneIdx: new Uint8Array(total * 4),
    indices: new Uint16Array(mesh.indices.length + iPart), info: mesh.info,
  };
  out.pos.set(mesh.pos); out.normal.set(mesh.normal); out.tangent.set(mesh.tangent); out.binormal.set(mesh.binormal);
  out.boneIdx.set(mesh.boneIdx);
  for (let v = 0; v < nAcu; v++) {
    out.uv0[v * 2] = base.px[v * 2] / W2; out.uv0[v * 2 + 1] = base.px[v * 2 + 1] / H2;
  }
  out.indices.set(mesh.indices);
  // parts
  const partPx = new Float32Array(nPart * 2);
  const partPos = new Float32Array(nPart * 3), partNrm = new Float32Array(nPart * 3);
  const partBone = new Uint8Array(nPart), partSlotV = new Uint8Array(nPart);
  const partSuv = new Float32Array(nPart * 2), partHasSuv = new Uint8Array(nPart), partIdxOf = new Int16Array(nPart);
  const partIdx: number[] = [];
  let vo = 0, io = mesh.indices.length;
  const partRanges: number[] = [];
  live.forEach((x, li) => {
    const u = x.u, t = tiles[li];
    const nv = u.pos.length / 3;
    partRanges.push(x.p.partIndex, nAcu + vo, nAcu + vo + nv, x.p.mirrored ? 1 : 0);
    for (let v = 0; v < nv; v++) {
      const gv = nAcu + vo + v;
      for (let k = 0; k < 3; k++) { out.pos[gv * 3 + k] = u.pos[v * 3 + k]; out.normal[gv * 3 + k] = u.nrm[v * 3 + k]; }
      const pxx = t.x + 1 + u.uv[v * 2] * (t.w - 2), pyy = t.y + 1 + u.uv[v * 2 + 1] * (t.w - 2);
      out.uv0[gv * 2] = pxx / W2; out.uv0[gv * 2 + 1] = pyy / H2;
      out.boneIdx[gv * 4] = x.bone;
      partPx[(vo + v) * 2] = pxx; partPx[(vo + v) * 2 + 1] = pyy;
      partPos.set(u.pos.subarray(v * 3, v * 3 + 3), (vo + v) * 3);
      partNrm.set(u.nrm.subarray(v * 3, v * 3 + 3), (vo + v) * 3);
      partBone[vo + v] = x.bone;
      partSlotV[vo + v] = u.slot[v];
      partIdxOf[vo + v] = x.p.partIndex;
      if (u.srcUv) { partSuv[(vo + v) * 2] = u.srcUv[v * 2]; partSuv[(vo + v) * 2 + 1] = u.srcUv[v * 2 + 1]; partHasSuv[vo + v] = 1; }
    }
    for (let k = 0; k < u.idx.length; k++) { out.indices[io + k] = nAcu + vo + u.idx[k]; partIdx.push(vo + u.idx[k]); }
    io += u.idx.length;
    vo += nv;
  });
  computeTangents(out, nAcu, W2, H2);
  out.uv1.set(out.uv0);

  // ---- textures
  const albedo = { width: W2, height: H2, data: base.albedo.data.slice() };
  const spec = { width: W2, height: H2, data: base.spec.data.slice() };
  const normals = { width: W2, height: H2, data: base.normals.data.slice() };
  let parts: PartTexelSet | null = null;
  let partRing: Ring | null = null;
  if (partIdx.length) {
    const owner = new Int32Array(W2 * H2).fill(-1);
    const src = { pos: partPos, nrm: partNrm, px: partPx, bone: partBone, indices: partIdx };
    rasterOwners(src, W2, H2, owner);
    const triPart = (t: number) => partIdxOf[partIdx[t * 3]];
    const set = buildTexelSet(src, owner, W2, 0, triPart) as PartTexelSet;
    set.slot = new Uint8Array(set.count);
    set.hasSuv = new Uint8Array(set.count);
    set.suv = new Float32Array(set.count * 2);
    // per texel: slot of its triangle, interpolated source uv
    for (let k = 0; k < set.count; k++) {
      const t = owner[set.tex[k]];
      const a = partIdx[t * 3], b = partIdx[t * 3 + 1], c = partIdx[t * 3 + 2];
      const sa = partSlotV[a], sb = partSlotV[b], sc = partSlotV[c];
      set.slot[k] = sa === sb || sa === sc ? sa : sb === sc ? sb : sa;
      if (partHasSuv[a]) {
        const i = set.tex[k], x = (i % W2) + 0.5, y = Math.floor(i / W2) + 0.5;
        const x0 = partPx[a * 2], y0 = partPx[a * 2 + 1], x1 = partPx[b * 2], y1 = partPx[b * 2 + 1], x2 = partPx[c * 2], y2 = partPx[c * 2 + 1];
        const ar = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0) || 1;
        const w0 = ((x1 - x) * (y2 - y) - (x2 - x) * (y1 - y)) / ar, w1 = ((x2 - x) * (y0 - y) - (x0 - x) * (y2 - y)) / ar, w2 = 1 - w0 - w1;
        set.suv[k * 2] = partSuv[a * 2] * w0 + partSuv[b * 2] * w1 + partSuv[c * 2] * w2;
        set.suv[k * 2 + 1] = partSuv[a * 2 + 1] * w0 + partSuv[b * 2 + 1] * w1 + partSuv[c * 2 + 1] * w2;
        set.hasSuv[k] = 1;
      }
    }
    set.grid = buildGrid(set, base.height / 40);
    parts = set;
    paintPartBase(base, skin, set, albedo.data, spec.data, normals.data, opts.images);
    const cov = new Uint8Array(W2 * H2);
    for (let k = 0; k < set.count; k++) cov[set.tex[k]] = 1;
    for (let k = 0; k < base.acu.count; k++) cov[base.acu.tex[k]] = 2;
    const r = computeRing(cov, W2, H2, 2);
    // only keep ring texels fed by part texels
    const dst: number[] = [], srcs: number[] = [];
    for (let i = 0; i < r.dst.length; i++) if (cov[r.src[i]] === 1 && !base.covered[r.dst[i]]) { dst.push(r.dst[i]); srcs.push(r.src[i]); }
    partRing = { dst: Int32Array.from(dst), src: Int32Array.from(srcs) };
  }

  return {
    mesh: out, albedo, spec, normals, extra: base.extra, partBones, partRanges, warnings,
    sets: [base.acu, parts].filter(Boolean) as TexelSet[], partRing,
  };
}

/** Applies layers [from, to) onto the given textures. */
export function runLayers(base: LodBase, skin: Skin, sets: TexelSet[], albedo: Uint8Array, spec: Uint8Array, images: Map<string, RGBAImage>, from = 0, to = skin.layers.length) {
  applyLayers(base, skin, skin.layers.slice(from, to), sets, albedo, spec, images);
}

/** Edge padding after layers. */
export function finishBake(base: LodBase, prep: PreparedBake, albedo: Uint8Array, spec: Uint8Array): BakeResult {
  const W2 = base.W2, H2 = base.H2;
  const normals = prep.normals;
  for (const ring of [base.ring, prep.partRing]) {
    if (!ring) continue;
    for (let i = 0; i < ring.dst.length; i++) {
      const d = ring.dst[i] * 4, s = ring.src[i] * 4;
      for (let k = 0; k < 4; k++) { albedo[d + k] = albedo[s + k]; spec[d + k] = spec[s + k]; }
      if (ring === prep.partRing) for (let k = 0; k < 4; k++) normals.data[d + k] = normals.data[s + k];
    }
  }
  return {
    mesh: prep.mesh, albedo: { width: W2, height: H2, data: albedo }, spec: { width: W2, height: H2, data: spec },
    normals, extra: prep.extra, partBones: prep.partBones, partRanges: prep.partRanges, warnings: prep.warnings,
  };
}

export function bake(base: LodBase, skin: Skin, opts: BakeOptions): BakeResult {
  const prep = prepareBake(base, skin, opts);
  const albedo = prep.albedo.data.slice(), spec = prep.spec.data.slice();
  runLayers(base, skin, prep.sets, albedo, spec, opts.images);
  return finishBake(base, prep, albedo, spec);
}

function computeTangents(m: ScmMesh, from: number, W2: number, H2: number) {
  const n = m.vertexCount;
  const tan = new Float64Array(n * 3), bin = new Float64Array(n * 3);
  for (let t = 0; t < m.indices.length; t += 3) {
    const a = m.indices[t], b = m.indices[t + 1], c = m.indices[t + 2];
    if (a < from) continue;
    const e1 = [m.pos[b * 3] - m.pos[a * 3], m.pos[b * 3 + 1] - m.pos[a * 3 + 1], m.pos[b * 3 + 2] - m.pos[a * 3 + 2]];
    const e2 = [m.pos[c * 3] - m.pos[a * 3], m.pos[c * 3 + 1] - m.pos[a * 3 + 1], m.pos[c * 3 + 2] - m.pos[a * 3 + 2]];
    const du1 = (m.uv0[b * 2] - m.uv0[a * 2]) * W2, dv1 = (m.uv0[b * 2 + 1] - m.uv0[a * 2 + 1]) * H2;
    const du2 = (m.uv0[c * 2] - m.uv0[a * 2]) * W2, dv2 = (m.uv0[c * 2 + 1] - m.uv0[a * 2 + 1]) * H2;
    const r = du1 * dv2 - du2 * dv1;
    if (Math.abs(r) < 1e-12) continue;
    const f = 1 / r;
    for (let k = 0; k < 3; k++) {
      const tk = (e1[k] * dv2 - e2[k] * dv1) * f;
      const bk = (e2[k] * du1 - e1[k] * du2) * f;
      for (const v of [a, b, c]) { tan[v * 3 + k] += tk; bin[v * 3 + k] += bk; }
    }
  }
  for (let v = from; v < n; v++) {
    const nx = m.normal[v * 3], ny = m.normal[v * 3 + 1], nz = m.normal[v * 3 + 2];
    let tx = tan[v * 3], ty = tan[v * 3 + 1], tz = tan[v * 3 + 2];
    let d = tx * nx + ty * ny + tz * nz;
    tx -= nx * d; ty -= ny * d; tz -= nz * d;
    let l = Math.hypot(tx, ty, tz);
    if (l < 1e-8) { const up = Math.abs(ny) < 0.9 ? [0, 1, 0] : [1, 0, 0]; tx = up[1] * nz - up[2] * ny; ty = up[2] * nx - up[0] * nz; tz = up[0] * ny - up[1] * nx; l = Math.hypot(tx, ty, tz) || 1; }
    tx /= l; ty /= l; tz /= l;
    let bx = bin[v * 3], by = bin[v * 3 + 1], bz = bin[v * 3 + 2];
    d = bx * nx + by * ny + bz * nz;
    bx -= nx * d; by -= ny * d; bz -= nz * d;
    d = bx * tx + by * ty + bz * tz;
    bx -= tx * d; by -= ty * d; bz -= tz * d;
    l = Math.hypot(bx, by, bz);
    if (l < 1e-8) { bx = ny * tz - nz * ty; by = nz * tx - nx * tz; bz = nx * ty - ny * tx; l = Math.hypot(bx, by, bz) || 1; }
    m.tangent[v * 3] = tx; m.tangent[v * 3 + 1] = ty; m.tangent[v * 3 + 2] = tz;
    m.binormal[v * 3] = bx / l; m.binormal[v * 3 + 1] = by / l; m.binormal[v * 3 + 2] = bz / l;
  }
}

function sampleImage(img: RGBAImage, u: number, v: number, out: Float32Array) {
  const W = img.width, H = img.height;
  const x = (((u % 1) + 1) % 1) * W - 0.5, y = (((v % 1) + 1) % 1) * H - 0.5;
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const xa = ((x0 % W) + W) % W, xb = (xa + 1) % W, ya = Math.max(0, Math.min(H - 1, y0)), yb = Math.max(0, Math.min(H - 1, y0 + 1));
  const d = img.data;
  for (let k = 0; k < 4; k++) {
    const a = d[(ya * W + xa) * 4 + k], b = d[(ya * W + xb) * 4 + k], c = d[(yb * W + xa) * 4 + k], e = d[(yb * W + xb) * 4 + k];
    out[k] = ((a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + e * fx) * fy) / 255;
  }
}

function sampleClamp(img: RGBAImage, u: number, v: number, out: Float32Array) {
  if (u < 0 || u > 1 || v < 0 || v > 1) { out[3] = 0; return; }
  const W = img.width, H = img.height;
  const x = u * W - 0.5, y = v * H - 0.5;
  const x0 = Math.max(0, Math.floor(x)), y0 = Math.max(0, Math.floor(y));
  const x1 = Math.min(W - 1, x0 + 1), y1 = Math.min(H - 1, y0 + 1);
  const fx = Math.max(0, Math.min(1, x - x0)), fy = Math.max(0, Math.min(1, y - y0));
  const d = img.data;
  for (let k = 0; k < 4; k++) {
    const a = d[(y0 * W + x0) * 4 + k], b = d[(y0 * W + x1) * 4 + k], c = d[(y1 * W + x0) * 4 + k], e = d[(y1 * W + x1) * 4 + k];
    out[k] = ((a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + e * fx) * fy) / 255;
  }
}

/** Writes the solved albedo/spec for colour (r,g,b) with a finish at texel i (byte offset), blended by w. */
function writeTexel(sh: FactionShading, alb: Uint8Array, spec: Uint8Array, i: number, r: number, g: number, b: number,
  fs: { r: number; g: number; b: number; tc: number } | null, w: number, glossDetail: number, g0: number, medG: number, tmp: Float32Array) {
  let sr: number, sg: number, sb: number, sa: number;
  if (fs) {
    sr = fs.r; sg = Math.max(0, Math.min(1, fs.g + (g0 - medG) * glossDetail)); sb = fs.b;
    sa = sh.tcInAlbedoAlpha ? spec[i + 3] / 255 : fs.tc;
  } else {
    sr = spec[i] / 255; sg = spec[i + 1] / 255; sb = spec[i + 2] / 255; sa = spec[i + 3] / 255;
  }
  sh.solve(r, g, b, sr, sg, sb, sa, tmp, !!fs && fs.b > 0.05);
  const iw = 1 - w;
  alb[i] = alb[i] * iw + tmp[0] * 255 * w + 0.5;
  alb[i + 1] = alb[i + 1] * iw + tmp[1] * 255 * w + 0.5;
  alb[i + 2] = alb[i + 2] * iw + tmp[2] * 255 * w + 0.5;
  if (fs) {
    spec[i] = spec[i] * iw + sr * 255 * w + 0.5;
    spec[i + 1] = spec[i + 1] * iw + sg * 255 * w + 0.5;
    spec[i + 2] = spec[i + 2] * iw + sb * 255 * w + 0.5;
    if (sh.tcInAlbedoAlpha) alb[i + 3] = alb[i + 3] * iw + fs.tc * 255 * w + 0.5;
    else spec[i + 3] = spec[i + 3] * iw + fs.tc * 255 * w + 0.5;
  }
}

function paintPartBase(base: LodBase, skin: Skin, set: PartTexelSet, alb: Uint8Array, spec: Uint8Array, nrm: Uint8Array, images: Map<string, RGBAImage>) {
  const sh = base.shading;
  const tmp = new Float32Array(4), smp = new Float32Array(4), eff = new Float32Array(3);
  const cache = new Map<string, { rgb: [number, number, number]; fs: ReturnType<FactionShading['finish']> }>();
  for (let k = 0; k < set.count; k++) {
    const part = skin.parts[set.part[k]];
    const i = set.tex[k] * 4;
    // flat normal (.gaa = 0.5)
    nrm[i] = 128; nrm[i + 1] = 128; nrm[i + 2] = 128; nrm[i + 3] = 128;
    const slot = part.slots[Math.min(set.slot[k], part.slots.length - 1)] ?? { color: '#cccccc', finish: 'satin' as Finish, glow: 0 };
    const key = set.part[k] + ':' + set.slot[k];
    let c = cache.get(key);
    if (!c) {
      const finish = slot.finish === 'keep' ? 'satin' : slot.finish;
      c = { rgb: hexToRgb(slot.color), fs: sh.finish(finish, slot.glow) };
      cache.set(key, c);
    }
    let [r, g, b] = c.rgb;
    const mesh = part.shape === 'mesh' ? skin.meshes.find((m) => m.id === part.meshId) : undefined;
    if (part.useTexture && mesh?.textureId && set.hasSuv[k]) {
      const img = images.get(mesh.textureId);
      if (img) { sampleImage(img, set.suv![k * 2], set.suv![k * 2 + 1], smp); r = smp[0]; g = smp[1]; b = smp[2]; }
    }
    // neutral base spec so 'keep'-finish layers have something sane
    spec[i] = 0; spec[i + 1] = 0; spec[i + 2] = 0; spec[i + 3] = 0;
    alb[i + 3] = 0;
    writeTexel(sh, alb, spec, i, r, g, b, c.fs, 1, 0, 0, 0, tmp);
    sh.effective(alb, i, spec, i, eff);
    set.L0[k] = luminance(eff[0], eff[1], eff[2]);
    set.tc0[k] = sh.tcAmount(alb, i, spec, i);
    set.g0[k] = spec[i + 1] / 255;
  }
}

// ---------------------------------------------------------------------------
// Layers

const smooth = (e0: number, e1: number, x: number) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

function maskBoneWeights(base: LodBase, mask: MaskSpec): Float32Array {
  const bones = base.src.mesh.bones;
  const w = new Float32Array(bones.length);
  const groupIds = BONE_GROUPS.map((g) => g.id);
  const explicit = new Set(mask.bones.map((b) => b.toLowerCase()));
  bones.forEach((b, i) => {
    let inc = mask.groups.length === 0 && explicit.size === 0;
    if (mask.groups.length && mask.groups.includes(groupIds[base.boneGroupIdx[i]])) inc = true;
    if (explicit.has(b.name.toLowerCase().replace(/^lod1_/, ''))) inc = true;
    w[i] = inc ? 1 : 0;
  });
  return w;
}

interface LayerSource {
  /** returns coverage 0..1 and writes rgb into out; k = texel index in set */
  at(set: TexelSet, k: number, out: Float32Array): number;
  /** optional restriction of texels to visit */
  visit?: (set: TexelSet, fn: (k: number) => void) => void;
  finishAt?: (set: TexelSet, k: number) => { fs: ReturnType<FactionShading['finish']>; } | null;
}

export function applyLayers(base: LodBase, skin: Skin, layers: Layer[], sets: TexelSet[], alb: Uint8Array, spec: Uint8Array, images: Map<string, RGBAImage>) {
  const sh = base.shading;
  const tmp = new Float32Array(4), col = new Float32Array(4);
  const H = base.height;
  for (const layer of layers) {
    if (!layer.visible || layer.opacity <= 0) continue;
    const boneW = maskBoneWeights(base, layer.mask);
    const m = layer.mask;
    const fsLayer = sh.finish(layer.finish, layer.glow);
    const src = makeSource(base, layer, images);
    if (!src) continue;
    const detail = 'detail' in layer ? layer.detail : 0;
    const glossDetail = 0.6 * Math.max(detail, 0.35);
    // weight of a texel from the mask
    const maskW = (set: TexelSet, k: number) => {
      const isPart = set.part[k] >= 0;
      if (isPart ? !m.includeParts : !m.includeAcu) return 0;
      let w = 1;
      if (!isPart) {
        w = boneW[set.bone[k]];
        if (w <= 0) return 0;
        if (m.material !== 'all') {
          const l = set.L0[k] / (base.medL || 0.1);
          const s = smooth(0.8, 1.2, l);
          w *= m.material === 'light' ? s : 1 - s;
        }
      }
      if (m.side !== 'both') {
        const bs = isPart ? 0 : base.boneSideIdx[set.bone[k]];
        const side = bs !== 0 ? bs : set.pos[k * 3] >= 0 ? 1 : -1;
        if ((m.side === 'left') !== (side > 0)) return 0;
      }
      if (!m.includeTeamColour) w *= 1 - Math.min(1, set.tc0[k] * 1.6);
      return w;
    };
    // reference luminance for detail
    let lsum = 0, lcount = 0;
    for (const set of sets) {
      const visit = src.visit ?? ((s: TexelSet, fn: (k: number) => void) => { for (let k = 0; k < s.count; k++) fn(k); });
      visit(set, (k) => { if (maskW(set, k) > 0.5) { lsum += set.L0[k]; lcount++; } });
    }
    const Lref = lcount ? lsum / lcount : base.medL || 0.2;
    for (const set of sets) {
      const visit = src.visit ?? ((s: TexelSet, fn: (k: number) => void) => { for (let k = 0; k < s.count; k++) fn(k); });
      visit(set, (k) => {
        let w = maskW(set, k);
        if (w <= 0) return;
        const a = src.at(set, k, col);
        w *= a * layer.opacity;
        if (w <= 0.002) return;
        const df = detail > 0 ? 1 + (Math.max(0.2, Math.min(3, set.L0[k] / Lref)) - 1) * detail : 1;
        const per = src.finishAt?.(set, k);
        const fs = per ? per.fs : fsLayer;
        writeTexel(sh, alb, spec, set.tex[k] * 4, col[0] * df, col[1] * df, col[2] * df, fs, Math.min(1, w), fs ? glossDetail : 0, set.g0[k], base.medG, tmp);
      });
    }
    void H;
  }
}

function makeSource(base: LodBase, layer: Layer, images: Map<string, RGBAImage>): LayerSource | null {
  const H = base.height;
  switch (layer.type) {
    case 'fill': {
      const [r, g, b] = hexToRgb(layer.color);
      return { at: (_s, _k, out) => { out[0] = r; out[1] = g; out[2] = b; return 1; } };
    }
    case 'pattern': {
      const ctx: PatternCtx = {
        kind: layer.pattern, colors: layer.colors.map(hexToRgb), transparent: layer.colors.map((_, i) => layer.transparent.includes(i)),
        scale: layer.scale, angle: layer.angle, seed: layer.seed, balance: layer.balance, aa: 1 / (base.density * H),
      };
      return {
        at: (s, k, out) => {
          evalPattern(ctx, s.pos[k * 3] / H, s.pos[k * 3 + 1] / H, s.pos[k * 3 + 2] / H, s.nrm[k * 3], s.nrm[k * 3 + 1], s.nrm[k * 3 + 2], out);
          return out[3];
        },
      };
    }
    case 'decal': {
      const img = images.get(layer.imageId);
      if (!img) return null;
      const tint = layer.tint ? hexToRgb(layer.tint) : null;
      const frames: { c: number[]; n: number[]; up: number[]; right: number[] }[] = [];
      const mk = (c: number[], n0: number[], up0: number[]) => {
        const nl = Math.hypot(n0[0], n0[1], n0[2]) || 1;
        const n = [n0[0] / nl, n0[1] / nl, n0[2] / nl];
        const d = up0[0] * n[0] + up0[1] * n[1] + up0[2] * n[2];
        let up = [up0[0] - n[0] * d, up0[1] - n[1] * d, up0[2] - n[2] * d];
        let ul = Math.hypot(up[0], up[1], up[2]);
        if (ul < 1e-5) { up = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [0, 0, 1]; const dd = up[0] * n[0] + up[1] * n[1] + up[2] * n[2]; up = [up[0] - n[0] * dd, up[1] - n[1] * dd, up[2] - n[2] * dd]; ul = Math.hypot(up[0], up[1], up[2]); }
        up = up.map((x) => x / ul);
        let right = [up[1] * n[2] - up[2] * n[1], up[2] * n[0] - up[0] * n[2], up[0] * n[1] - up[1] * n[0]];
        const a = (layer.rotation * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
        const r2 = right.map((x, i) => x * ca + up[i] * sa);
        const u2 = up.map((x, i) => x * ca - right[i] * sa);
        right = r2; up = u2;
        frames.push({ c, n, up, right });
      };
      mk(layer.position, layer.normal, layer.up);
      if (layer.mirror) mk([-layer.position[0], layer.position[1], layer.position[2]], [-layer.normal[0], layer.normal[1], layer.normal[2]], [-layer.up[0], layer.up[1], layer.up[2]]);
      const w = layer.size, h = layer.size / (layer.aspect || 1);
      const depth = Math.max(w, h) * 0.6;
      const smp = new Float32Array(4);
      return {
        visit: (set, fn) => {
          if (!set.grid) return;
          const seen = new Set<number>();
          for (const f of frames) {
            const r = Math.hypot(w, h) * 0.55 + depth;
            queryBox(set.grid, f.c[0] - r, f.c[1] - r, f.c[2] - r, f.c[0] + r, f.c[1] + r, f.c[2] + r, (k) => { if (!seen.has(k)) { seen.add(k); fn(k); } });
          }
        },
        at: (s, k, out) => {
          let best = 0;
          for (const f of frames) {
            const dx = s.pos[k * 3] - f.c[0], dy = s.pos[k * 3 + 1] - f.c[1], dz = s.pos[k * 3 + 2] - f.c[2];
            const lz = dx * f.n[0] + dy * f.n[1] + dz * f.n[2];
            if (lz < -depth || lz > depth) continue;
            const facing = s.nrm[k * 3] * f.n[0] + s.nrm[k * 3 + 1] * f.n[1] + s.nrm[k * 3 + 2] * f.n[2];
            if (facing < 0.1) continue;
            const lx = dx * f.right[0] + dy * f.right[1] + dz * f.right[2];
            const ly = dx * f.up[0] + dy * f.up[1] + dz * f.up[2];
            const u = lx / w + 0.5, v = 0.5 - ly / h;
            if (u < 0 || u > 1 || v < 0 || v > 1) continue;
            sampleClamp(img, u, v, smp);
            const a = smp[3] * smooth(0.1, 0.35, facing);
            if (a > best) {
              best = a;
              if (tint) { const l = luminance(smp[0], smp[1], smp[2]); out[0] = tint[0] * (0.35 + l * 0.65); out[1] = tint[1] * (0.35 + l * 0.65); out[2] = tint[2] * (0.35 + l * 0.65); }
              else { out[0] = smp[0]; out[1] = smp[1]; out[2] = smp[2]; }
            }
          }
          return best;
        },
      };
    }
    case 'paint': {
      return paintSource(base, layer);
    }
  }
}

function paintSource(base: LodBase, layer: Extract<Layer, { type: 'paint' }>): LayerSource {
  const sh = base.shading;
  // per set raster of the strokes, built lazily
  const cache = new Map<TexelSet, { a: Float32Array; c: Float32Array; f: Uint8Array; g: Float32Array; touched: number[] }>();
  const build = (set: TexelSet) => {
    let r = cache.get(set);
    if (r) return r;
    r = { a: new Float32Array(set.count), c: new Float32Array(set.count * 3), f: new Uint8Array(set.count), g: new Float32Array(set.count), touched: [] };
    const touchedSet = new Uint8Array(set.count);
    const strokeA = new Map<number, number>();
    for (const st of layer.strokes) {
      const variants = [st.points];
      if (st.mirror) {
        const mp = st.points.slice();
        for (let i = 0; i < mp.length; i += 6) { mp[i] = -mp[i]; mp[i + 3] = -mp[i + 3]; }
        variants.push(mp);
      }
      const [cr, cg, cb] = hexToRgb(st.color);
      const fi = FINISH_IDS.indexOf(st.finish);
      for (const pts of variants) {
        strokeA.clear();
        const np = pts.length / 6;
        const R = st.radius;
        for (let i = 0; i < Math.max(1, np - 1); i++) {
          const a0 = i * 6, a1 = Math.min(np - 1, i + 1) * 6;
          const ax = pts[a0], ay = pts[a0 + 1], az = pts[a0 + 2], bx = pts[a1], by = pts[a1 + 1], bz = pts[a1 + 2];
          const nx = pts[a0 + 3], ny = pts[a0 + 4], nz = pts[a0 + 5];
          if (!set.grid) continue;
          queryBox(set.grid, Math.min(ax, bx) - R, Math.min(ay, by) - R, Math.min(az, bz) - R, Math.max(ax, bx) + R, Math.max(ay, by) + R, Math.max(az, bz) + R, (k) => {
            const px = set.pos[k * 3], py = set.pos[k * 3 + 1], pz = set.pos[k * 3 + 2];
            const ex = bx - ax, ey = by - ay, ez = bz - az;
            const L2 = ex * ex + ey * ey + ez * ez;
            let t = L2 > 0 ? ((px - ax) * ex + (py - ay) * ey + (pz - az) * ez) / L2 : 0;
            t = Math.max(0, Math.min(1, t));
            const dx = px - (ax + ex * t), dy = py - (ay + ey * t), dz = pz - (az + ez * t);
            const d = Math.sqrt(dx * dx + dy * dy + dz * dz) / R;
            if (d >= 1) return;
            const facing = set.nrm[k * 3] * nx + set.nrm[k * 3 + 1] * ny + set.nrm[k * 3 + 2] * nz;
            if (facing < -0.2) return;
            const hard = st.hardness;
            const fall = d <= hard ? 1 : 1 - smooth(hard, 1, d);
            const v = fall * st.opacity;
            const prev = strokeA.get(k) ?? 0;
            if (v > prev) strokeA.set(k, v);
          });
        }
        for (const [k, a] of strokeA) {
          if (!touchedSet[k]) { touchedSet[k] = 1; r!.touched.push(k); }
          if (st.erase) { r!.a[k] *= 1 - a; continue; }
          const A = r!.a[k];
          const na = a + A * (1 - a);
          const wNew = a / (na || 1);
          r!.c[k * 3] = r!.c[k * 3] * (1 - wNew) + cr * wNew;
          r!.c[k * 3 + 1] = r!.c[k * 3 + 1] * (1 - wNew) + cg * wNew;
          r!.c[k * 3 + 2] = r!.c[k * 3 + 2] * (1 - wNew) + cb * wNew;
          r!.a[k] = na;
          if (a > 0.3) { r!.f[k] = fi; r!.g[k] = st.glow; }
        }
      }
    }
    cache.set(set, r);
    return r;
  };
  const finishCache = new Map<string, ReturnType<FactionShading['finish']>>();
  return {
    visit: (set, fn) => { const r = build(set); for (const k of r.touched) fn(k); },
    at: (set, k, out) => {
      const r = build(set);
      out[0] = r.c[k * 3]; out[1] = r.c[k * 3 + 1]; out[2] = r.c[k * 3 + 2];
      return r.a[k];
    },
    finishAt: (set, k) => {
      const r = build(set);
      const f = FINISH_IDS[r.f[k]] ?? 'keep';
      const key = f + ':' + r.g[k].toFixed(2);
      let fs = finishCache.get(key);
      if (fs === undefined) { fs = sh.finish(f, r.g[k]); finishCache.set(key, fs); }
      return { fs };
    },
  };
}

/** Rest-pose bone world positions (for UI). */
export function restBoneWorld(mesh: ScmMesh) { return boneRestWorld(mesh.bones); }
