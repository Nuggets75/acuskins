import { readFileSync, openAsBlob } from 'node:fs';
import { ZipReader, writeStoredZip, concatBytes } from '../src/lib/zip';
import { decodeDDS, encodeDDS, mipChain, ddsInfo } from '../src/lib/dds';
import { readScm, writeScm, boneRestWorld, invertRigid } from '../src/lib/scm';
import { readSca } from '../src/lib/sca';
import { stockSkinsScd } from '../src/lib/pack';
import { buildAcuCache, loadAcu, acuFileList, FACTION_KEYS, CACHE_MARKER } from '../src/lib/acu';
import { existsSync } from 'node:fs';

const FIX = new URL('./fixtures/', import.meta.url).pathname;

function npy(path: string): Uint8Array {
  const b = readFileSync(path);
  const hl = b.readUInt16LE(8);
  return new Uint8Array(b.buffer, b.byteOffset + 10 + hl, b.length - 10 - hl);
}

export async function libTests(check: (name: string, ok: boolean, info?: string) => void) {
  const zip = await ZipReader.open(await openAsBlob(FIX + 'units_subset.scd'));
  check('zip entries', zip.entries.length > 50, String(zip.entries.length));

  // browser cache of the ACU files: small, and loads exactly like units.scd
  {
    const parts = await buildAcuCache(zip, FACTION_KEYS);
    const bytes = concatBytes(parts);
    check('acu cache size', bytes.length < 25e6, (bytes.length / 1e6).toFixed(1) + ' MB');
    const cz = await ZipReader.open(new Blob([bytes as BlobPart]));
    check('acu cache marker', !!cz.find(CACHE_MARKER));
    let same = true, info = '';
    for (const f of FACTION_KEYS) {
      for (const path of acuFileList(f)) {
        const a = zip.find(path), b = cz.find(path);
        if (!a) continue;
        if (!b || b.name !== a.name) { same = false; info = 'missing ' + path; continue; }
        const [da, db] = [await zip.read(a), await cz.read(b)];
        if (da.length !== db.length || da.some((v, i) => v !== db[i])) { same = false; info = 'differs ' + path; }
      }
      const [x, y] = [await loadAcu(zip, f), await loadAcu(cz, f)];
      if (x.lods[0].scmName !== y.lods[0].scmName || x.lods[1].mesh.vertexCount !== y.lods[1].mesh.vertexCount || !!x.walk !== !!y.walk) { same = false; info = 'load differs ' + f; }
    }
    check('acu cache matches units.scd', same, info);
  }

  // DDS decode matches Pillow for DXT5, DXT1, DXT3
  for (const [path, ref] of [
    ['units/uel0001/uel0001_albedo.dds', 'UEL0001_Albedo.dds.npy'],
    ['units/ual0001/ual0001_lod1_albedo.dds', 'UAL0001_lod1_Albedo.dds.npy'],
    ['units/uel0001/uel0001_lod1_specteam.dds', 'UEL0001_lod1_SpecTeam.dds.npy'],
  ]) {
    const img = decodeDDS(await zip.read(path));
    const r = npy(FIX + ref);
    let maxd = 0;
    for (let i = 0; i < r.length; i++) maxd = Math.max(maxd, Math.abs(r[i] - img.data[i]));
    check('dds decode ' + path, maxd <= 2, 'max diff ' + maxd);
  }

  // DXT5 round trip quality
  const alb = decodeDDS(await zip.read('units/uel0001/uel0001_albedo.dds'));
  const t0 = performance.now();
  const enc = encodeDDS(mipChain(alb), 'DXT5');
  const dt = performance.now() - t0;
  const back = decodeDDS(enc);
  let se = 0;
  for (let i = 0; i < alb.data.length; i++) { const d = alb.data[i] - back.data[i]; se += d * d; }
  const psnr = 10 * Math.log10((255 * 255) / (se / alb.data.length));
  check('dxt5 re-encode psnr', psnr > 38, `psnr ${psnr.toFixed(1)} dB, ${dt.toFixed(0)} ms`);
  const inf = ddsInfo(enc);
  check('dxt5 header', inf.width === 1024 && inf.mips === 11 && inf.format === 'DXT5');

  // SCM round trip byte identical
  for (const u of ['uel0001', 'ual0001', 'url0001', 'xsl0001']) {
    for (const lod of ['lod0', 'lod1']) {
      const raw = await zip.read(`units/${u}/${u}_${lod}.scm`);
      const m = readScm(raw);
      const out = writeScm(m);
      const m2 = readScm(out);
      let same = m2.vertexCount === m.vertexCount && m2.bones.length === m.bones.length && m2.weightedBones === m.weightedBones
        && m2.indices.length === m.indices.length;
      const arrs: (keyof typeof m)[] = ['pos', 'normal', 'tangent', 'binormal', 'uv0', 'uv1', 'boneIdx', 'indices', 'info'];
      for (const k of arrs) {
        const a = m[k] as ArrayLike<number>, b = m2[k] as ArrayLike<number>;
        if (a.length !== b.length) { same = false; continue; }
        for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) { same = false; break; }
      }
      m.bones.forEach((b, i) => {
        const c = m2.bones[i];
        if (b.name !== c.name || b.parent !== c.parent) same = false;
        for (let k = 0; k < 16; k++) if (b.inv[k] !== c.inv[k]) same = false;
        for (let k = 0; k < 3; k++) if (b.pos[k] !== c.pos[k]) same = false;
        for (let k = 0; k < 4; k++) if (b.rot[k] !== c.rot[k]) same = false;
      });
      check(`scm roundtrip ${u} ${lod}`, same, `${raw.length} -> ${out.length} bytes`);
      // inverse matrices match our rest world
      const W = boneRestWorld(m.bones);
      let maxErr = 0;
      m.bones.forEach((b, i) => {
        const inv = invertRigid(W[i]);
        // stored row-major with translation in last row == our column-major
        for (let k = 0; k < 16; k++) maxErr = Math.max(maxErr, Math.abs(inv[k] - b.inv[k]));
      });
      check(`scm rest matrices ${u} ${lod}`, maxErr < 1e-3, 'max err ' + maxErr.toExponential(2));
    }
  }

  const sca = readSca(await zip.read('units/uel0001/uel0001_a001.sca'));
  check('sca parse', sca.boneNames[0] === 'UEL0001' && sca.frameTimes.length === 77, `${sca.boneNames.length} bones ${sca.duration}s`);

  const stock = stockSkinsScd();
  const sz = await ZipReader.open(new Blob([stock as BlobPart]));
  check('stock skins.scd rebuilds', stock.length === 271 && sz.entries.length === 1 && sz.entries[0].name === 'skins/');
  const orig = '/mnt/user-data/uploads/gamedata/skins.scd';
  if (existsSync(orig)) {
    const o = readFileSync(orig);
    check('stock skins.scd byte-identical', o.length === stock.length && o.every((b, i) => b === stock[i]));
  }

  const z = concatBytes(writeStoredZip([{ name: 'a/b.txt', data: new TextEncoder().encode('hello') }]));
  const zr = await ZipReader.open(new Blob([z as BlobPart]));
  check('zip write/read', new TextDecoder().decode(await zr.read('A/B.TXT')) === 'hello');
}
