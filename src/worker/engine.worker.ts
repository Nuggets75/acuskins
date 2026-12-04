/// <reference lib="webworker" />
// Background worker: reads units.scd, bakes skins for the preview and builds
// the skins.scd archive, so the page never freezes.
import { ZipReader } from '../lib/zip';
import { loadAcu, FACTION_KEYS, FactionKey, AcuAsset, hasAcu, buildAcuCache, CACHE_MARKER } from '../lib/acu';
import { buildLodBase, bake, prepareBake, runLayers, finishBake, LodBase, BakeResult, PreparedBake } from '../lib/bake';
import { computeAnchors, Anchors } from '../lib/parts/place';
import { buildArchive, lodFiles } from '../lib/pack';
import { applyFafFiles, fafLock } from '../lib/faf';
import type { RGBAImage } from '../lib/dds';
import type { Request, Reply, MeshPayload, FactionInfo } from './protocol';
import type { Skin } from '../lib/skin';

declare const self: DedicatedWorkerGlobalScope;

let zip: ZipReader | null = null;
/** FAF's own copies of some ACU files (see faf.ts), keyed by lower-case path */
let fafFiles = new Map<string, Uint8Array>();
const assets = new Map<FactionKey, Promise<AcuAsset>>();
const bases = new Map<string, LodBase>();
const anchorsOf = new Map<FactionKey, Anchors>();
const images = new Map<string, RGBAImage>();

// Caches: parts-only preparation, and a snapshot of the textures below the
// layer that was edited last, so dragging a slider re-runs one layer only.
interface Snap { key: string; upto: number; albedo: Uint8Array; spec: Uint8Array }
const prepared = new Map<string, { key: string; prep: PreparedBake }>();
const snaps = new Map<string, Snap>();
const lastLayers = new Map<string, string[]>();

const post = (r: Reply, transfer: Transferable[] = []) => self.postMessage(r, transfer);

async function asset(f: FactionKey) {
  if (!zip) throw new Error('No units.scd opened');
  let p = assets.get(f);
  if (!p) { p = loadAcu(zip, f).then((a) => { applyFafFiles(a, f, fafFiles); return a; }); assets.set(f, p); }
  return p;
}

const recent: FactionKey[] = [];
/** Large per-faction caches are kept for the two most recently used ACUs only. */
function touch(f: FactionKey) {
  const i = recent.indexOf(f);
  if (i >= 0) recent.splice(i, 1);
  recent.unshift(f);
  while (recent.length > 2) {
    const old = recent.pop()!;
    for (const lod of ['0', '1']) { bases.delete(old + lod); prepared.delete(old + lod); snaps.delete(old + lod); lastLayers.delete(old + lod); }
  }
}

async function base(f: FactionKey, lod: 0 | 1) {
  const key = f + lod;
  let b = bases.get(key);
  if (!b) {
    const a = await asset(f);
    b = buildLodBase(a.def, a.lods[lod], lod, fafLock(f, lod));
    bases.set(key, b);
  }
  return b;
}

async function anchors(f: FactionKey) {
  let a = anchorsOf.get(f);
  if (!a) { const as = await asset(f); a = computeAnchors(as.lods[0].mesh, as.def); anchorsOf.set(f, a); }
  return a;
}

function meshPayload(r: BakeResult, stock: number): MeshPayload {
  const m = r.mesh;
  const bone = new Float32Array(m.vertexCount);
  for (let v = 0; v < m.vertexCount; v++) bone[v] = m.boneIdx[v * 4];
  // copies: the originals stay cached here, the copies are transferred
  return {
    bones: m.bones, pos: m.pos.slice(), normal: m.normal.slice(), tangent: m.tangent.slice(), binormal: m.binormal.slice(),
    uv: m.uv0.slice(), bone, indices: Uint32Array.from(m.indices), vertexCount: m.vertexCount, stockVertexCount: stock,
  };
}

async function doBake(f: FactionKey, lod: 0 | 1, skin: Skin) {
  touch(f);
  const b = await base(f, lod);
  const a = await asset(f);
  const anc = await anchors(f);
  const ck = f + lod;
  const partsKey = JSON.stringify(skin.parts) + '|' + skin.meshes.map((m) => m.id).join(',') + '|' + skin.images.map((i) => i.id).join(',');
  let pc = prepared.get(ck);
  if (!pc || pc.key !== partsKey) {
    pc = { key: partsKey, prep: prepareBake(b, skin, { images, anchors: anc, lod0Mesh: a.lods[0].mesh }) };
    prepared.set(ck, pc);
  }
  const prep = pc.prep;
  const layerKeys = skin.layers.map((l) => JSON.stringify(l));
  const prev = lastLayers.get(ck) ?? [];
  lastLayers.set(ck, layerKeys);
  let changed = 0;
  while (changed < layerKeys.length && prev[changed] === layerKeys[changed]) changed++;
  const keyFor = (n: number) => partsKey + '#' + layerKeys.slice(0, n).join('#');
  let snap = snaps.get(ck);
  let from = 0;
  let albedo: Uint8Array, spec: Uint8Array;
  if (snap && snap.upto <= layerKeys.length && snap.key === keyFor(snap.upto) && snap.upto <= changed) {
    from = snap.upto;
    albedo = snap.albedo.slice(); spec = snap.spec.slice();
  } else {
    albedo = prep.albedo.data.slice(); spec = prep.spec.data.slice();
  }
  const target = Math.min(changed, layerKeys.length);
  if (target > from && (!snap || snap.upto !== target || snap.key !== keyFor(target))) {
    runLayers(b, skin, prep.sets, albedo, spec, images, from, target);
    snap = { key: keyFor(target), upto: target, albedo: albedo.slice(), spec: spec.slice() };
    snaps.set(ck, snap);
    from = target;
  }
  runLayers(b, skin, prep.sets, albedo, spec, images, from);
  const result = finishBake(b, prep, albedo, spec);
  return { b, a, result };
}

self.onmessage = async (ev: MessageEvent<Request>) => {
  const msg = ev.data;
  try {
    switch (msg.type) {
      case 'open': {
        zip = await ZipReader.open(msg.file);
        fafFiles = new Map(Object.entries(msg.faf ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
        assets.clear(); bases.clear(); anchorsOf.clear(); prepared.clear(); snaps.clear(); lastLayers.clear();
        const ok = FACTION_KEYS.filter((f) => hasAcu(zip!, f));
        if (!ok.length) throw new Error('This file does not contain the ACU models. Pick units.scd from the gamedata folder of Forged Alliance.');
        // a full units.scd: hand back the few MB we need so the page can keep them
        const cache = zip.find(CACHE_MARKER) ? undefined : new Blob((await buildAcuCache(zip, ok)) as BlobPart[]);
        post({ type: 'opened', factions: ok, cache });
        break;
      }
      case 'load': {
        const a = await asset(msg.faction);
        const b = await base(msg.faction, 0);
        const anc = await anchors(msg.faction);
        const m0 = a.lods[0].mesh;
        const counts = new Array(m0.bones.length).fill(0);
        for (let v = 0; v < m0.vertexCount; v++) counts[m0.boneIdx[v * 4]]++;
        const info: FactionInfo = {
          faction: msg.faction, anchors: anc, height: b.height,
          bonesLod0: m0.bones.map((bn, i) => ({ name: bn.name, parent: bn.parent, vertexCount: counts[i] })),
          bonesLod1: a.lods[1].mesh.bones.map((bn) => bn.name),
          locks: [fafLock(msg.faction, 0), fafLock(msg.faction, 1)],
          walk: a.walk,
        };
        post({ type: 'loaded', info });
        break;
      }
      case 'images': {
        for (const i of msg.images) images.set(i.id, i.image);
        prepared.clear(); snaps.clear(); lastLayers.clear();
        break;
      }
      case 'bake': {
        const t = performance.now();
        const { a, result } = await doBake(msg.faction, msg.lod, msg.skin);
        const mesh = meshPayload(result, a.lods[msg.lod].mesh.vertexCount);
        const albedo = { ...result.albedo, data: result.albedo.data.slice() };
        const spec = { ...result.spec, data: result.spec.data.slice() };
        const normals = { ...result.normals, data: result.normals.data.slice() };
        post({
          type: 'baked',
          result: { faction: msg.faction, lod: msg.lod, mesh, albedo, spec, normals, partBones: result.partBones, partRanges: result.partRanges, warnings: result.warnings, ms: performance.now() - t, seq: msg.seq },
        }, [albedo.data.buffer, spec.data.buffer, normals.data.buffer, mesh.pos.buffer, mesh.normal.buffer, mesh.tangent.buffer, mesh.binormal.buffer, mesh.uv.buffer, mesh.bone.buffer, mesh.indices.buffer].filter((x, i, arr) => arr.indexOf(x) === i) as Transferable[]);
        break;
      }
      case 'export': {
        const files = [];
        const n = msg.entries.length;
        const manifest = { app: 'acuskins' as const, version: 1 as const, created: new Date().toISOString(), factions: {} as Record<string, { name: string; preset?: string }> };
        let step = 0;
        for (const e of msg.entries) {
          const a = await asset(e.faction);
          const anc = await anchors(e.faction);
          const lods = a.def.lods === 2 ? ([0, 1] as const) : ([0] as const);
          for (const lod of lods) {
            post({ type: 'progress', label: `${a.def.name}: ${lod === 0 ? 'close-up' : 'distance'} model`, value: step / (n * 2) });
            const b = await base(e.faction, lod);
            const r = bake(b, e.skin, { images, anchors: anc, lod0Mesh: a.lods[0].mesh });
            files.push(...lodFiles(b, r));
            step += 2 / lods.length;
          }
          if (!recent.includes(e.faction)) { bases.delete(e.faction + '0'); bases.delete(e.faction + '1'); }
          manifest.factions[e.faction] = { name: e.skin.name, preset: e.skin.preset };
        }
        post({ type: 'progress', label: 'Packing skins.scd', value: 1 });
        const parts = buildArchive(files, manifest);
        const size = parts.reduce((s, p) => s + p.length, 0);
        post({ type: 'exported', parts, size }, parts.map((p) => p.buffer).filter((x, i, arr) => arr.indexOf(x) === i) as Transferable[]);
        break;
      }
    }
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err), context: msg.type });
  }
};
