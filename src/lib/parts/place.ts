// Anchors on each ACU, turning a Part into model-space geometry bound to a
// bone, and an automatic box-projection unwrap for part textures.
import type { ScmMesh } from '../scm';
import { boneRestWorld } from '../scm';
import type { FactionDef } from '../acu';
import { mirrorBoneName } from '../acu';
import type { AnchorId, MeshAsset, Part } from '../skin';
import { PART_BY_ID } from './library';
import { PartMesh, transform, eulerXYZ, mm, scaleM, computeNormals } from './geo';

export interface Anchor { bone: string; pos: [number, number, number]; size: number }
export type Anchors = Record<Exclude<AnchorId, 'bone'>, Anchor>;

/** Per-faction fine tuning (model units relative to anchor size). */
const TWEAKS: Partial<Record<string, Partial<Record<AnchorId, { dy?: number; dz?: number; dx?: number; size?: number }>>>> = {};

function bonesVerts(mesh: ScmMesh, names: string[]): number[] {
  const ids = new Set(names.map((n) => mesh.bones.findIndex((b) => b.name.toLowerCase() === n.toLowerCase())).filter((i) => i >= 0));
  const out: number[] = [];
  for (let v = 0; v < mesh.vertexCount; v++) if (ids.has(mesh.boneIdx[v * 4])) out.push(v);
  return out;
}

function bbox(mesh: ScmMesh, verts: number[]) {
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const v of verts) for (let k = 0; k < 3; k++) { const x = mesh.pos[v * 3 + k]; if (x < mn[k]) mn[k] = x; if (x > mx[k]) mx[k] = x; }
  return { mn, mx };
}

/** Highest surface point straight above/below (x, z) on triangles of the given bones. */
function surfaceY(mesh: ScmMesh, bones: Set<number>, x: number, z: number): number | null {
  let best: number | null = null;
  const P = mesh.pos, I = mesh.indices;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    if (!bones.has(mesh.boneIdx[a * 4])) continue;
    const ax = P[a * 3], az = P[a * 3 + 2], bx = P[b * 3], bz = P[b * 3 + 2], cx = P[c * 3], cz = P[c * 3 + 2];
    const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(d) < 1e-9) continue;
    const w0 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d;
    const w1 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
    const w2 = 1 - w0 - w1;
    if (w0 < 0 || w1 < 0 || w2 < 0) continue;
    const y = w0 * P[a * 3 + 1] + w1 * P[b * 3 + 1] + w2 * P[c * 3 + 1];
    if (best === null || y > best) best = y;
  }
  return best;
}

/** Most rearward (or frontward) surface point along a horizontal ray at (x, y). */
function surfaceZ(mesh: ScmMesh, bones: Set<number>, x: number, y: number, front: boolean): number | null {
  let best: number | null = null;
  const P = mesh.pos, I = mesh.indices;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    if (!bones.has(mesh.boneIdx[a * 4])) continue;
    const ax = P[a * 3], ay = P[a * 3 + 1], bx = P[b * 3], by = P[b * 3 + 1], cx = P[c * 3], cy = P[c * 3 + 1];
    const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (Math.abs(d) < 1e-9) continue;
    const w0 = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d;
    const w1 = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d;
    const w2 = 1 - w0 - w1;
    if (w0 < 0 || w1 < 0 || w2 < 0) continue;
    const z = w0 * P[a * 3 + 2] + w1 * P[b * 3 + 2] + w2 * P[c * 3 + 2];
    if (best === null || (front ? z > best : z < best)) best = z;
  }
  return best;
}

const boneSet = (mesh: ScmMesh, names: string[]) => new Set(names.map((n) => mesh.bones.findIndex((b) => b.name.toLowerCase() === n.toLowerCase())).filter((i) => i >= 0));

export function computeAnchors(mesh: ScmMesh, def: FactionDef): Anchors {
  const all = bbox(mesh, Array.from({ length: mesh.vertexCount }, (_, i) => i));
  const height = all.mx[1] - all.mn[1];
  const rootName = mesh.bones[0].name;
  const torsoName = mesh.bones.find((b) => /^torso$/i.test(b.name))?.name ?? rootName;
  const headName = mesh.bones.find((b) => b.name.toLowerCase() === def.headBone.toLowerCase())?.name ?? torsoName;

  // head: the top slice of the head bone's vertices
  const hv = bonesVerts(mesh, [headName]);
  const hb = bbox(mesh, hv);
  const topCut = hb.mx[1] - (hb.mx[1] - hb.mn[1]) * 0.35;
  const top = hv.filter((v) => mesh.pos[v * 3 + 1] >= topCut);
  const tb = bbox(mesh, top);
  let cx = 0, cz = 0;
  for (const v of top) { cx += mesh.pos[v * 3]; cz += mesh.pos[v * 3 + 2]; }
  cx /= Math.max(1, top.length); cz /= Math.max(1, top.length);
  const headW = Math.max(tb.mx[0] - tb.mn[0], (tb.mx[2] - tb.mn[2]) * 0.8);
  // narrow visor heads (UEF) and the Seraphim crest would make hats tiny
  const headSize = Math.min(Math.max(headW, height * 0.115), height * 0.3);
  // hats sit on the surface at the centre of the head, not on the highest
  // vertex (spikes and fins would leave them floating)
  const headBones = boneSet(mesh, [headName]);
  const topY = surfaceY(mesh, headBones, 0, cz) ?? hb.mx[1];
  const headTop: Anchor = { bone: headName, pos: [0, Math.min(hb.mx[1], topY), cz], size: headSize };
  void cx;
  const realHead = /^head$/i.test(headName);
  // face: middle of a real head; for a crest-head the front of its top slice
  const face: Anchor = realHead
    ? { bone: headName, pos: [0, hb.mn[1] + (hb.mx[1] - hb.mn[1]) * 0.55, hb.mx[2]], size: headSize }
    : { bone: headName, pos: [0, hb.mx[1] - height * 0.07, tb.mx[2]], size: headSize };
  const neck: Anchor = realHead
    ? { bone: torsoName, pos: [0, hb.mn[1], (hb.mn[2] + hb.mx[2]) / 2 + (hb.mx[2] - hb.mn[2]) * 0.35], size: headSize }
    : { bone: torsoName, pos: [0, hb.mx[1] - height * 0.13, tb.mx[2]], size: headSize };

  const torV = bonesVerts(mesh, [torsoName]);
  const tob = bbox(mesh, torV);
  const torsoW = tob.mx[0] - tob.mn[0];
  const torsoBones = boneSet(mesh, [torsoName]);
  // back and chest: the surface on the centre line, not the outermost vertex
  // (shoulder pads and fins stick out further than the spine)
  const backY = tob.mn[1] + (tob.mx[1] - tob.mn[1]) * 0.72;
  const backZ = surfaceZ(mesh, torsoBones, 0, backY, false) ?? tob.mn[2];
  const chestY = tob.mn[1] + (tob.mx[1] - tob.mn[1]) * 0.6;
  const chestZ = surfaceZ(mesh, torsoBones, 0, chestY, true) ?? tob.mx[2];
  const backSize = Math.min(Math.max(torsoW * 0.5, height * 0.12), height * 0.35);
  const back: Anchor = { bone: torsoName, pos: [0, backY, backZ], size: backSize };
  const chest: Anchor = { bone: torsoName, pos: [0, chestY, chestZ], size: backSize };

  // pelvis: the root bone, unless it only carries helper geometry (Seraphim)
  let pelvisName = rootName;
  let pv = bonesVerts(mesh, [rootName]);
  let pb = bbox(mesh, pv);
  if (pv.length < 10 || pb.mx[1] - pb.mn[1] < height * 0.03) {
    const body = mesh.bones.find((b) => /^(body|pelvis|hips)$/i.test(b.name));
    pelvisName = body?.name ?? torsoName;
    pv = bonesVerts(mesh, [pelvisName]);
    pb = bbox(mesh, pv);
  }
  const pelvisBack: Anchor = { bone: pelvisName, pos: [0, (pb.mn[1] + pb.mx[1]) / 2, pb.mn[2]], size: Math.min(Math.max((pb.mx[0] - pb.mn[0]) * 0.5, height * 0.08), height * 0.25) };

  const shoulder = (side: 'Left' | 'Right'): Anchor => {
    const bn = mesh.bones.find((b) => b.name === `${side}_Arm_B01`)?.name ?? torsoName;
    const v = bonesVerts(mesh, [bn]);
    const b = bbox(mesh, v);
    return { bone: bn, pos: [(b.mn[0] + b.mx[0]) / 2, b.mx[1], (b.mn[2] + b.mx[2]) / 2], size: Math.min(b.mx[0] - b.mn[0], height * 0.2) };
  };
  const hand = (side: 'Left' | 'Right'): Anchor => {
    const cands = mesh.bones.filter((b) => b.name.startsWith(side) && /(Arm_B02|Turret|Barrel)/.test(b.name) && !/Muzzle|Upgrade/.test(b.name));
    const bn = (cands.find((b) => /Arm_B02/.test(b.name)) ?? cands[0])?.name ?? torsoName;
    const v = bonesVerts(mesh, [bn]);
    const b = bbox(mesh, v);
    return { bone: bn, pos: [(b.mn[0] + b.mx[0]) / 2, b.mn[1], (b.mn[2] + b.mx[2]) / 2], size: Math.min(b.mx[0] - b.mn[0], height * 0.15) };
  };
  const anchors: Anchors = {
    headTop, face, neck, back, chest, pelvisBack,
    leftShoulder: shoulder('Left'), rightShoulder: shoulder('Right'), leftHand: hand('Left'), rightHand: hand('Right'),
  };
  const tw = TWEAKS[def.key];
  if (tw) for (const [k, t] of Object.entries(tw)) {
    const a = anchors[k as keyof Anchors];
    if (!a || !t) continue;
    a.pos = [a.pos[0] + (t.dx ?? 0) * a.size, a.pos[1] + (t.dy ?? 0) * a.size, a.pos[2] + (t.dz ?? 0) * a.size];
    a.size *= t.size ?? 1;
  }
  return anchors;
}

// ---------------------------------------------------------------------------

export interface PlacedPart {
  partIndex: number;
  /** model-space geometry */
  pos: Float32Array;
  nrm: Float32Array;
  slot: Uint8Array;
  /** imported mesh's own uvs (for its texture) */
  srcUv?: Float32Array;
  idx: Uint32Array;
  bone: string;
  mirrored: boolean;
}

function meshFromAsset(m: MeshAsset): PartMesh {
  const pm: PartMesh = { pos: [...m.positions], nrm: [...m.normals], slot: new Array(m.positions.length / 3).fill(0), idx: [...m.indices] };
  if (pm.nrm.length !== pm.pos.length) computeNormals(pm);
  return pm;
}

/** Local part geometry (anchor space) before placement. */
export function partLocalMesh(part: Part, meshes: MeshAsset[]): { mesh: PartMesh; srcUv?: number[] } | null {
  if (part.shape === 'mesh') {
    const asset = meshes.find((m) => m.id === part.meshId);
    if (!asset) return null;
    return { mesh: meshFromAsset(asset), srcUv: asset.uvs.length ? asset.uvs : undefined };
  }
  const def = PART_BY_ID.get(part.shape);
  if (!def) return null;
  return { mesh: def.build({ ...Object.fromEntries(def.params.map((p) => [p.id, p.value])), ...part.params }) };
}

export function placePart(part: Part, partIndex: number, anchors: Anchors, meshes: MeshAsset[], globalScale = 1): PlacedPart[] {
  const local = partLocalMesh(part, meshes);
  if (!local) return [];
  const anchorKey = part.anchor === 'bone' ? 'headTop' : part.anchor;
  const a = anchors[anchorKey];
  const bone = part.bone || a.bone;
  const s = a.size;
  // model = T(anchor) * S(size) * T(offset) * R * S(scale*stretch)
  const k = part.scale * globalScale;
  const userLin = mm(eulerXYZ(part.rotation[0], part.rotation[1], part.rotation[2]),
    scaleM(k * part.stretch[0], k * part.stretch[1], k * part.stretch[2]));
  const lin = mm(scaleM(s, s, s), userLin);
  const t: [number, number, number] = [a.pos[0] + part.offset[0] * s, a.pos[1] + part.offset[1] * s, a.pos[2] + part.offset[2] * s];
  const placed = transform(local.mesh, lin, t);
  const out: PlacedPart[] = [];
  const mk = (m: PartMesh, b: string, mirrored: boolean): PlacedPart => ({
    partIndex, pos: Float32Array.from(m.pos), nrm: Float32Array.from(m.nrm), slot: Uint8Array.from(m.slot),
    srcUv: local.srcUv ? Float32Array.from(local.srcUv) : undefined, idx: Uint32Array.from(m.idx), bone: b, mirrored,
  });
  out.push(mk(placed, bone, false));
  if (part.mirror) out.push(mk(transform(placed, scaleM(-1, 1, 1)), mirrorBoneName(bone), true));
  return out;
}

// ---------------------------------------------------------------------------
// Box-projection unwrap: splits vertices per projection axis and packs the
// resulting islands into a unit square.

export interface Unwrapped {
  pos: Float32Array; nrm: Float32Array; slot: Uint8Array; srcUv?: Float32Array;
  uv: Float32Array; // 0..1 inside the part tile
  idx: Uint32Array;
  /** surface area in model units^2 */
  area: number;
  /** side length of the square tile in model units */
  side: number;
}

export function boxUnwrap(p: PlacedPart): Unwrapped {
  const nt = p.idx.length / 3;
  const axisOf = new Uint8Array(nt);
  let area = 0;
  for (let t = 0; t < nt; t++) {
    const a = p.idx[t * 3] * 3, b = p.idx[t * 3 + 1] * 3, c = p.idx[t * 3 + 2] * 3;
    const ux = p.pos[b] - p.pos[a], uy = p.pos[b + 1] - p.pos[a + 1], uz = p.pos[b + 2] - p.pos[a + 2];
    const vx = p.pos[c] - p.pos[a], vy = p.pos[c + 1] - p.pos[a + 1], vz = p.pos[c + 2] - p.pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    area += Math.hypot(nx, ny, nz) / 2;
    const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
    axisOf[t] = ax >= ay && ax >= az ? (nx > 0 ? 0 : 1) : ay >= az ? (ny > 0 ? 2 : 3) : (nz > 0 ? 4 : 5);
  }
  // split vertices per axis
  const remap = new Map<number, number>();
  const pos: number[] = [], nrm: number[] = [], slot: number[] = [], suv: number[] = [], p2: number[] = [];
  const idx: number[] = [];
  const triAxis: number[] = [];
  for (let t = 0; t < nt; t++) {
    const ax = axisOf[t];
    for (let k = 0; k < 3; k++) {
      const v = p.idx[t * 3 + k];
      const key = v * 6 + ax;
      let nv = remap.get(key);
      if (nv === undefined) {
        nv = pos.length / 3;
        remap.set(key, nv);
        const x = p.pos[v * 3], y = p.pos[v * 3 + 1], z = p.pos[v * 3 + 2];
        pos.push(x, y, z);
        nrm.push(p.nrm[v * 3], p.nrm[v * 3 + 1], p.nrm[v * 3 + 2]);
        slot.push(p.slot[v]);
        if (p.srcUv) suv.push(p.srcUv[v * 2], p.srcUv[v * 2 + 1]);
        // projection (keep image upright: +Y up -> v down)
        switch (ax) {
          case 0: p2.push(-z, -y); break;
          case 1: p2.push(z, -y); break;
          case 2: p2.push(x, z); break;
          case 3: p2.push(x, -z); break;
          case 4: p2.push(x, -y); break;
          default: p2.push(-x, -y);
        }
      }
      idx.push(nv);
    }
    triAxis.push(ax);
  }
  // islands = connected components over the split vertices
  const n = pos.length / 3;
  const par = new Int32Array(n);
  for (let i = 0; i < n; i++) par[i] = i;
  const find = (x: number): number => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  for (let t = 0; t < idx.length; t += 3) { const a = find(idx[t]); par[find(idx[t + 1])] = a; par[find(idx[t + 2])] = find(a); }
  const isl = new Map<number, { verts: number[]; x0: number; y0: number; x1: number; y1: number; x?: number; y?: number }>();
  for (let v = 0; v < n; v++) {
    const r = find(v);
    let I = isl.get(r);
    if (!I) { I = { verts: [], x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }; isl.set(r, I); }
    I.verts.push(v);
    I.x0 = Math.min(I.x0, p2[v * 2]); I.x1 = Math.max(I.x1, p2[v * 2]);
    I.y0 = Math.min(I.y0, p2[v * 2 + 1]); I.y1 = Math.max(I.y1, p2[v * 2 + 1]);
  }
  const islands = [...isl.values()];
  let total = 0;
  for (const I of islands) total += (I.x1 - I.x0) * (I.y1 - I.y0);
  // pack into a square with padding, grow until it fits
  let side = Math.sqrt(Math.max(total, 1e-6)) * 1.1;
  const pad = () => side * 0.02;
  islands.sort((a, b) => (b.y1 - b.y0) - (a.y1 - a.y0));
  for (let attempt = 0; attempt < 40; attempt++) {
    let x = pad(), y = pad(), shelf = 0, ok = true;
    for (const I of islands) {
      const w = I.x1 - I.x0, h = I.y1 - I.y0;
      if (x + w + pad() > side) { x = pad(); y += shelf + pad(); shelf = 0; }
      if (y + h + pad() > side || w + 2 * pad() > side) { ok = false; break; }
      I.x = x; I.y = y; x += w + pad(); shelf = Math.max(shelf, h);
    }
    if (ok) break;
    side *= 1.08;
  }
  const uv = new Float32Array(n * 2);
  for (const I of islands) for (const v of I.verts) {
    uv[v * 2] = (p2[v * 2] - I.x0 + (I.x ?? 0)) / side;
    uv[v * 2 + 1] = (p2[v * 2 + 1] - I.y0 + (I.y ?? 0)) / side;
  }
  return {
    pos: Float32Array.from(pos), nrm: Float32Array.from(nrm), slot: Uint8Array.from(slot),
    srcUv: p.srcUv ? Float32Array.from(suv) : undefined, uv, idx: Uint32Array.from(idx), area, side,
  };
}

/** Rest-pose world position of a bone (for gizmos). */
export function boneWorldPos(mesh: ScmMesh, name: string): [number, number, number] | null {
  const i = mesh.bones.findIndex((b) => b.name === name);
  if (i < 0) return null;
  const W = boneRestWorld(mesh.bones)[i];
  return [W[12], W[13], W[14]];
}
