import { openAsBlob } from 'node:fs';
import { ZipReader } from '../src/lib/zip';
import { loadAcu, FACTION_KEYS } from '../src/lib/acu';
import { computeAnchors } from '../src/lib/parts/place';
const zip = await ZipReader.open(await openAsBlob('tests/fixtures/units_subset.scd'));
for (const f of FACTION_KEYS) {
  const a = await loadAcu(zip, f);
  const m = a.lods[0].mesh;
  let ymax = -1e9, ymin = 1e9, xmax = -1e9, xmin = 1e9;
  for (let v = 0; v < m.vertexCount; v++) { ymax = Math.max(ymax, m.pos[v*3+1]); ymin = Math.min(ymin, m.pos[v*3+1]); xmax = Math.max(xmax, m.pos[v*3]); xmin = Math.min(xmin, m.pos[v*3]); }
  const an = computeAnchors(m, a.def);
  const H = ymax - ymin;
  console.log(f, 'height', H.toFixed(2), 'width', (xmax-xmin).toFixed(2));
  for (const [k, v] of Object.entries(an)) console.log('   ', k.padEnd(14), v.bone.padEnd(16), 'pos', v.pos.map((x) => (x / H).toFixed(3)).join(','), 'size/H', (v.size / H).toFixed(3));
}
