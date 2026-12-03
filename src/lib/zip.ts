// Minimal random-access zip reader and a stored-entry writer.
// The reader only reads the central directory up front and then pulls single
// entries out of the Blob with slice(), so a 1.1 GB units.scd is never loaded
// into memory as a whole.
import { inflateSync } from 'fflate';

export interface ZipEntry {
  name: string;
  lower: string;
  method: number;
  compSize: number;
  size: number;
  localOffset: number;
  crc: number;
}

const u16 = (d: DataView, o: number) => d.getUint16(o, true);
const u32 = (d: DataView, o: number) => d.getUint32(o, true);

async function sliceBytes(blob: Blob, start: number, end: number): Promise<Uint8Array> {
  return new Uint8Array(await blob.slice(start, end).arrayBuffer());
}

export class ZipReader {
  entries: ZipEntry[] = [];
  private byLower = new Map<string, ZipEntry>();
  constructor(public blob: Blob) {}

  static async open(blob: Blob): Promise<ZipReader> {
    const z = new ZipReader(blob);
    await z.readDirectory();
    return z;
  }

  private async readDirectory() {
    const size = this.blob.size;
    const tailLen = Math.min(size, 65536 + 22);
    const tail = await sliceBytes(this.blob, size - tailLen, size);
    const dv = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
    let eocd = -1;
    for (let i = tail.length - 22; i >= 0; i--) {
      if (u32(dv, i) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('Not a zip / scd archive (no end of central directory found)');
    let count = u16(dv, eocd + 10);
    let cdSize = u32(dv, eocd + 12);
    let cdOffset = u32(dv, eocd + 16);
    // zip64 locator directly before the EOCD record
    if ((cdOffset === 0xffffffff || count === 0xffff) && eocd >= 20 && u32(dv, eocd - 20) === 0x07064b50) {
      const rec64Off = Number(dv.getBigUint64(eocd - 20 + 8, true));
      const rec = await sliceBytes(this.blob, rec64Off, rec64Off + 56);
      const rv = new DataView(rec.buffer);
      count = Number(rv.getBigUint64(32, true));
      cdSize = Number(rv.getBigUint64(40, true));
      cdOffset = Number(rv.getBigUint64(48, true));
    }
    const cd = await sliceBytes(this.blob, cdOffset, cdOffset + cdSize);
    const cv = new DataView(cd.buffer, cd.byteOffset, cd.byteLength);
    const dec = new TextDecoder('latin1');
    let p = 0;
    for (let i = 0; i < count; i++) {
      if (u32(cv, p) !== 0x02014b50) throw new Error('Corrupt central directory');
      const method = u16(cv, p + 10);
      const crc = u32(cv, p + 16);
      let compSize = u32(cv, p + 20);
      let usize = u32(cv, p + 24);
      const nameLen = u16(cv, p + 28);
      const extraLen = u16(cv, p + 30);
      const commentLen = u16(cv, p + 32);
      let localOffset = u32(cv, p + 42);
      const name = dec.decode(cd.subarray(p + 46, p + 46 + nameLen)).replace(/\\/g, '/');
      // zip64 extra field
      let e = p + 46 + nameLen;
      const eEnd = e + extraLen;
      while (e + 4 <= eEnd) {
        const id = u16(cv, e), len = u16(cv, e + 2);
        if (id === 1) {
          let q = e + 4;
          if (usize === 0xffffffff) { usize = Number(cv.getBigUint64(q, true)); q += 8; }
          if (compSize === 0xffffffff) { compSize = Number(cv.getBigUint64(q, true)); q += 8; }
          if (localOffset === 0xffffffff) { localOffset = Number(cv.getBigUint64(q, true)); q += 8; }
        }
        e += 4 + len;
      }
      const entry: ZipEntry = { name, lower: name.toLowerCase(), method, compSize, size: usize, localOffset, crc };
      this.entries.push(entry);
      this.byLower.set(entry.lower, entry);
      p += 46 + nameLen + extraLen + commentLen;
    }
  }

  find(path: string): ZipEntry | undefined {
    return this.byLower.get(path.toLowerCase().replace(/^\//, ''));
  }

  async read(entry: ZipEntry | string): Promise<Uint8Array> {
    const e = typeof entry === 'string' ? this.find(entry) : entry;
    if (!e) throw new Error('Missing file in archive: ' + entry);
    const lh = await sliceBytes(this.blob, e.localOffset, e.localOffset + 30);
    const lv = new DataView(lh.buffer);
    if (u32(lv, 0) !== 0x04034b50) throw new Error('Corrupt local header: ' + e.name);
    const start = e.localOffset + 30 + u16(lv, 26) + u16(lv, 28);
    const raw = await sliceBytes(this.blob, start, start + e.compSize);
    if (e.method === 0) return raw;
    if (e.method === 8) return inflateSync(raw, { out: new Uint8Array(e.size) });
    throw new Error(`Unsupported compression method ${e.method} for ${e.name}`);
  }
}

// ---------------------------------------------------------------------------
// Writer: stored entries only. FA's own .scd archives are stored, so this is
// the format we know the engine reads.

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export interface ZipInput { name: string; data: Uint8Array }

/** Builds a stored zip. Returns the parts as a list so large archives can be
 *  turned into a Blob without one big copy. */
export function writeStoredZip(files: ZipInput[]): Uint8Array[] {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  // DOS date/time: 2026-01-01 00:00
  const dosTime = 0, dosDate = ((2026 - 1980) << 9) | (1 << 5) | 1;
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.data);
    const lh = new Uint8Array(30 + name.length);
    const lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 10, true);
    lv.setUint16(6, 0, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, f.data.length, true);
    lv.setUint32(22, f.data.length, true);
    lv.setUint16(26, name.length, true);
    lv.setUint16(28, 0, true);
    lh.set(name, 30);
    const ch = new Uint8Array(46 + name.length);
    const cv = new DataView(ch.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 10, true);
    cv.setUint16(8, 0, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, f.data.length, true);
    cv.setUint32(24, f.data.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(38, f.name.endsWith('/') ? 0x10 : 0, true);
    cv.setUint32(42, offset, true);
    ch.set(name, 46);
    parts.push(lh, f.data);
    central.push(ch);
    offset += lh.length + f.data.length;
  }
  const cdSize = central.reduce((s, c) => s + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  return [...parts, ...central, eocd];
}

export function concatBytes(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
