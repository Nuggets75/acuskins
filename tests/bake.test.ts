import { openAsBlob, writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { ZipReader, concatBytes } from '../src/lib/zip';
import { loadAcu, FACTION_KEYS, FactionKey } from '../src/lib/acu';
import { buildLodBase, bake } from '../src/lib/bake';
import { computeAnchors } from '../src/lib/parts/place';
import { PRESETS, PRESET_BY_ID } from '../src/lib/presets';
import { buildArchive, lodFiles } from '../src/lib/pack';
import { readScm } from '../src/lib/scm';
import type { RGBAImage } from '../src/lib/dds';
import { FAF_FILES, applyFafFiles, fafLock } from '../src/lib/faf';
import { fill } from '../src/lib/factory';

const OUT = new URL('./out/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

function crcTable() { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; }
const CT = crcTable();
function crc(b: Uint8Array) { let c = 0xffffffff; for (const x of b) c = CT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
export function writePng(path: string, img: RGBAImage, step = 1, rgbOnly = true) {
  const w = Math.floor(img.width / step), h = Math.floor(img.height / step);
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const s = ((y * step) * img.width + x * step) * 4, d = y * (w * 4 + 1) + 1 + x * 4;
      raw[d] = img.data[s]; raw[d + 1] = img.data[s + 1]; raw[d + 2] = img.data[s + 2]; raw[d + 3] = rgbOnly ? 255 : img.data[s + 3];
    }
  }
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  writeFileSync(path, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}

export async function bakeTests(check: (name: string, ok: boolean, info?: string) => void) {
  const zip = await ZipReader.open(await openAsBlob(new URL('./fixtures/units_subset.scd', import.meta.url).pathname));
  const files = [];
  for (const f of FACTION_KEYS as FactionKey[]) {
    const asset = await loadAcu(zip, f);
    let t = performance.now();
    const b0 = buildLodBase(asset.def, asset.lods[0], 0);
    const b1 = buildLodBase(asset.def, asset.lods[1], 1);
    const tBase = performance.now() - t;
    const anchors = computeAnchors(asset.lods[0].mesh, asset.def);
    check(`${f} base`, b0.acu.count > 100000, `${b0.acu.count} texels, density ${b0.density.toFixed(1)}, base ${tBase.toFixed(0)} ms`);
    for (const pid of ['bunny', 'royal', 'party']) {
      const skin = PRESET_BY_ID.get(pid)!.build(f, anchors);
      t = performance.now();
      const r0 = bake(b0, skin, { images: new Map(), anchors, lod0Mesh: asset.lods[0].mesh });
      const r1 = bake(b1, skin, { images: new Map(), anchors, lod0Mesh: asset.lods[0].mesh });
      const dt = performance.now() - t;
      const added = r0.mesh.vertexCount - asset.lods[0].mesh.vertexCount;
      check(`${f} ${pid} bake`, (skin.parts.length === 0 || added > 0) && r0.warnings.length === 0, `+${added} verts, lod1 +${r1.mesh.vertexCount - asset.lods[1].mesh.vertexCount}, ${dt.toFixed(0)} ms ${r0.warnings.join(';')}`);
      if (pid === 'bunny') {
        writePng(`${OUT}${f}_${pid}_albedo.png`, r0.albedo, 4);
        writePng(`${OUT}${f}_${pid}_spec.png`, r0.spec, 4);
        t = performance.now();
        const fl = [...lodFiles(b0, r0), ...lodFiles(b1, r1)];
        const dtEnc = performance.now() - t;
        // the written mesh must keep the stock skeleton exactly
        const m2 = readScm(fl[0].data);
        let same = m2.bones.length === asset.lods[0].mesh.bones.length && m2.weightedBones === asset.lods[0].mesh.weightedBones;
        m2.bones.forEach((b, i) => {
          const o = asset.lods[0].mesh.bones[i];
          if (b.name !== o.name || b.parent !== o.parent) same = false;
          for (let k = 0; k < 16; k++) if (b.inv[k] !== o.inv[k]) same = false;
        });
        check(`${f} skeleton unchanged`, same, `encode ${dtEnc.toFixed(0)} ms`);
        // stock vertices keep their positions and bones
        let vsame = true;
        for (let i = 0; i < asset.lods[0].mesh.vertexCount * 3; i++) if (m2.pos[i] !== asset.lods[0].mesh.pos[i]) { vsame = false; break; }
        check(`${f} stock vertices unchanged`, vsame);
        files.push(...fl);
      }
    }
  }
  // ---- FAF ships its own copies of a few ACU files (faf.ts)
  const fafDir = new URL('./fixtures/faf/', import.meta.url).pathname;
  const faf = new Map<string, Uint8Array>();
  for (const x of FAF_FILES) { const p = fafDir + x.path.split('/').pop(); if (existsSync(p)) faf.set(x.path.toLowerCase(), new Uint8Array(readFileSync(p))); }
  check('faf fixtures', faf.size === FAF_FILES.length, `${faf.size} of ${FAF_FILES.length}`);
  {
    // Cybran close-up: stock UVs so FAF's SpecTeam lines up, spec untouched, parts away from team colour
    const a = await loadAcu(zip, 'cybran');
    applyFafFiles(a, 'cybran', faf);
    const anchors = computeAnchors(a.lods[0].mesh, a.def);
    const b = buildLodBase(a.def, a.lods[0], 0, fafLock('cybran', 0));
    const skin = PRESET_BY_ID.get('bunny')!.build('cybran', anchors);
    skin.layers.push(fill('Chrome', '#ff2020', 'chrome'), fill('Team', '#ffffff', 'team'));
    const r = bake(b, skin, { images: new Map(), anchors, lod0Mesh: a.lods[0].mesh });
    const m = a.lods[0].mesh;
    let uvSame = true;
    for (let i = 0; i < m.vertexCount * 2; i++) if (Math.abs(r.mesh.uv0[i] - m.uv0[i]) > 1e-6) { uvSame = false; break; }
    check('cybran lod0 keeps stock UVs', uvSame && b.W2 === b.W, `${b.W2}x${b.H2}`);
    check('cybran lod0 parts still added', r.mesh.vertexCount > m.vertexCount, `+${r.mesh.vertexCount - m.vertexCount}`);
    let specSame = true;
    for (let k = 0; k < b.acu.count && specSame; k++) { const i = b.acu.tex[k] * 4; for (let c = 0; c < 4; c++) if (r.spec.data[i + c] !== a.lods[0].spec.data[i + c]) specSame = false; }
    check('cybran lod0 finishes keep FAF spec', specSame);
    let tcHits = 0;
    const sp = a.lods[0].spec;
    for (let v = m.vertexCount; v < r.mesh.vertexCount; v++) {
      const x = Math.floor(r.mesh.uv0[v * 2] * sp.width), y = Math.floor(r.mesh.uv0[v * 2 + 1] * sp.height);
      if (sp.data[(y * sp.width + x) * 4 + 3] > 24) tcHits++;
    }
    check('cybran part tiles avoid team colour', tcHits === 0, `${tcHits} part vertices on team colour`);
    const names = lodFiles(b, r).map((f) => f.name.toLowerCase());
    check('cybran lod0 export has no spec', !names.some((n) => n.endsWith('url0001_specteam.dds')) && names.some((n) => n.endsWith('url0001_lod0.scm')), names.join(', '));
    const covered = new Set(Array.from(b.acu.tex)).size;
    check('cybran shared texels have both owners', b.acu.count > covered, `${b.acu.count} entries over ${covered} texels`);
  }
  {
    // Seraphim: FAF's mesh is what the game shows; textures only, no parts, no mesh exported
    const a = await loadAcu(zip, 'seraphim');
    applyFafFiles(a, 'seraphim', faf);
    check('seraphim uses FAF mesh', a.lods[0].mesh.vertexCount === 10090 && a.lods[0].mesh.bones.some((x) => x.name === 'Left_Upgrade_Amplifier'), `${a.lods[0].mesh.vertexCount} verts`);
    const anchors = computeAnchors(a.lods[0].mesh, a.def);
    const b = buildLodBase(a.def, a.lods[0], 0, fafLock('seraphim', 0));
    const skin = PRESET_BY_ID.get('bunny')!.build('seraphim', anchors);
    const r = bake(b, skin, { images: new Map(), anchors, lod0Mesh: a.lods[0].mesh });
    check('seraphim adds no geometry', r.mesh.vertexCount === a.lods[0].mesh.vertexCount && r.albedo.width === a.lods[0].albedo.width);
    const names = lodFiles(b, r).map((f) => f.name.toLowerCase());
    check('seraphim export is textures only', !names.some((n) => n.endsWith('.scm')) && names.some((n) => n.endsWith('xsl0001_albedo.dds')) && names.some((n) => n.endsWith('xsl0001_specteam.dds')), names.join(', '));
    writePng(`${OUT}seraphim_faf_albedo.png`, r.albedo, 2);
  }
  {
    // Aeon: close-up unchanged, far model keeps FAF's SpecTeam
    const a = await loadAcu(zip, 'aeon');
    applyFafFiles(a, 'aeon', faf);
    const b0 = buildLodBase(a.def, a.lods[0], 0, fafLock('aeon', 0));
    const b1 = buildLodBase(a.def, a.lods[1], 1, fafLock('aeon', 1));
    const anchors = computeAnchors(a.lods[0].mesh, a.def);
    const skin = PRESET_BY_ID.get('royal')!.build('aeon', anchors);
    const r1 = bake(b1, skin, { images: new Map(), anchors, lod0Mesh: a.lods[0].mesh });
    const names = lodFiles(b1, r1).map((f) => f.name.toLowerCase());
    check('aeon lod0 unique layout, lod1 stock layout', b0.W2 === b0.W * 2 && b1.W2 === b1.W, `${b0.W2} / ${b1.W2}`);
    check('aeon lod1 export has no spec', !names.some((n) => n.endsWith('ual0001_lod1_specteam.dds')), names.join(', '));
  }

  const scd = concatBytes(buildArchive(files, { app: 'acuskins', version: 1, created: new Date().toISOString(), factions: {} }));
  writeFileSync(OUT + 'skins_bunny.scd', scd);
  check('archive', scd.length > 1e6, `${(scd.length / 1e6).toFixed(1)} MB`);
  void PRESETS;
}
