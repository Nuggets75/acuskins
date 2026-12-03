import { openAsBlob } from 'node:fs';
import { ZipReader } from '../src/lib/zip';
import { loadAcu, FACTION_KEYS } from '../src/lib/acu';
import { analyzeCharts, ShelfPacker } from '../src/lib/layout';
const zip = await ZipReader.open(await openAsBlob('tests/fixtures/units_subset.scd'));
for (const f of FACTION_KEYS) {
  const a = await loadAcu(zip, f);
  for (const [li, lod] of a.lods.entries()) {
    const W = lod.albedo.width, H = lod.albedo.height;
    const L = analyzeCharts(lod.mesh, W, H);
    const copies = L.charts.filter(c => c.copy);
    const pad = Math.max(2, W / 256);
    const items = copies.map(c => ({ w: Math.ceil(c.x1) - Math.floor(c.x0) + 2 * pad, h: Math.ceil(c.y1) - Math.floor(c.y0) + 2 * pad }));
    items.sort((a, b) => b.h - a.h);
    const P = new ShelfPacker([{ x: W, y: 0, w: W, h: 2 * H }, { x: 0, y: H, w: W, h: H }], 0);
    const ok = items.every(i => P.place(i));
    const free = P.free().reduce((s, b) => s + b.w * b.h, 0);
    console.log(f, 'lod' + li, W + 'x' + H, 'charts', L.charts.length, 'shared', L.charts.filter(c => c.shared).length, 'copies', copies.length, 'fits', ok, 'free after copies %', (100 * free / (W * H)).toFixed(0));
  }
}
