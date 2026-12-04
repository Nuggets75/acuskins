// ACU files that FAF ships itself.
//
// FAF's init_faf.lua mounts its own units.nx2 before the game's .scd archives
// and the first mounted file wins, so skins.scd can never replace these. A
// skin has to work with FAF's copy instead:
//   - FAF's mesh: the game shows FAF's model, so only textures can change, in
//     that model's UV layout (no parts).
//   - FAF's SpecTeam: gloss, metal and team colour come from FAF's texture, so
//     the stock UVs must stay where they are for it to line up.
// List checked against the deploy/faf branch of github.com/FAForever/fa
// (units/{UEL,UAL,URL,XSL}0001) in December 2026.
import type { FactionKey, AcuAsset } from './acu';
import { readScm } from './scm';
import { decodeDDS, makeImage, type RGBAImage } from './dds';

export interface FafFile { faction: FactionKey; lod: 0 | 1; kind: 'mesh' | 'spec'; path: string }

export const FAF_FILES: FafFile[] = [
  { faction: 'seraphim', lod: 0, kind: 'mesh', path: 'units/XSL0001/XSL0001_lod0.scm' },
  { faction: 'cybran', lod: 0, kind: 'spec', path: 'units/URL0001/URL0001_SpecTeam.dds' },
  { faction: 'aeon', lod: 1, kind: 'spec', path: 'units/UAL0001/UAL0001_lod1_SpecTeam.dds' },
];

/** where the page downloads FAF's copies from, for an exact preview */
export const FAF_RAW = 'https://raw.githubusercontent.com/FAForever/fa/deploy/faf/';

export interface FafLock { mesh: boolean; spec: boolean }

export function fafLock(f: FactionKey, lod: 0 | 1): FafLock {
  const hit = FAF_FILES.filter((x) => x.faction === f && x.lod === lod);
  return { mesh: hit.some((x) => x.kind === 'mesh'), spec: hit.some((x) => x.kind === 'spec') };
}

/** Swaps FAF's copies into a loaded ACU (files keyed by lower-case path). Missing files keep the stock data. */
export function applyFafFiles(a: AcuAsset, f: FactionKey, files: Map<string, Uint8Array>) {
  for (const x of FAF_FILES) {
    if (x.faction !== f) continue;
    const data = files.get(x.path.toLowerCase());
    const lod = a.lods[x.lod];
    if (!data || !lod) continue;
    if (x.kind === 'mesh') lod.mesh = readScm(data);
    else lod.spec = fit(decodeDDS(data), lod.albedo.width, lod.albedo.height);
  }
}

/** the bake indexes albedo and SpecTeam with the same texel index, so sizes must match */
function fit(img: RGBAImage, w: number, h: number): RGBAImage {
  if (img.width === w && img.height === h) return img;
  const out = makeImage(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const s = (Math.floor((y * img.height) / h) * img.width + Math.floor((x * img.width) / w)) * 4, d = (y * w + x) * 4;
    for (let k = 0; k < 4; k++) out.data[d + k] = img.data[s + k];
  }
  return out;
}
