// DDS decode (DXT1/3/5 and uncompressed) and encode (DXT1/DXT5/ARGB with mips).

export interface RGBAImage { width: number; height: number; data: Uint8Array }

export function makeImage(width: number, height: number): RGBAImage {
  return { width, height, data: new Uint8Array(width * height * 4) };
}

export interface DDSInfo { width: number; height: number; mips: number; format: 'DXT1' | 'DXT3' | 'DXT5' | 'RGBA' }

export function ddsInfo(buf: Uint8Array): DDSInfo {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (dv.getUint32(0, true) !== 0x20534444) throw new Error('Not a DDS file');
  const height = dv.getUint32(12, true);
  const width = dv.getUint32(16, true);
  const mips = Math.max(1, dv.getUint32(28, true));
  const pfFlags = dv.getUint32(80, true);
  const fourCC = String.fromCharCode(buf[84], buf[85], buf[86], buf[87]);
  let format: DDSInfo['format'] = 'RGBA';
  if (pfFlags & 0x4) {
    if (fourCC === 'DXT1' || fourCC === 'DXT3' || fourCC === 'DXT5') format = fourCC;
    else throw new Error('Unsupported DDS fourCC ' + fourCC);
  }
  return { width, height, mips, format };
}

function c565(c: number, out: number[], o: number) {
  const r = (c >> 11) & 31, g = (c >> 5) & 63, b = c & 31;
  out[o] = (r << 3) | (r >> 2);
  out[o + 1] = (g << 2) | (g >> 4);
  out[o + 2] = (b << 3) | (b >> 2);
}

function decodeColorBlock(src: Uint8Array, so: number, dst: Uint8Array, w: number, x0: number, y0: number, h: number, allowPunch: boolean) {
  const c0 = src[so] | (src[so + 1] << 8);
  const c1 = src[so + 2] | (src[so + 3] << 8);
  const pal: number[] = new Array(16).fill(255);
  c565(c0, pal, 0);
  c565(c1, pal, 4);
  if (c0 > c1 || !allowPunch) {
    for (let k = 0; k < 3; k++) {
      pal[8 + k] = ((2 * pal[k] + pal[4 + k]) / 3) | 0;
      pal[12 + k] = ((pal[k] + 2 * pal[4 + k]) / 3) | 0;
    }
  } else {
    for (let k = 0; k < 3; k++) {
      pal[8 + k] = ((pal[k] + pal[4 + k]) / 2) | 0;
      pal[12 + k] = 0;
    }
    pal[15] = 0;
  }
  const bits = src[so + 4] | (src[so + 5] << 8) | (src[so + 6] << 16) | (src[so + 7] << 24);
  for (let py = 0; py < 4; py++) {
    const y = y0 + py;
    if (y >= h) continue;
    for (let px = 0; px < 4; px++) {
      const x = x0 + px;
      if (x >= w) continue;
      const idx = (bits >>> (2 * (py * 4 + px))) & 3;
      const d = (y * w + x) * 4;
      dst[d] = pal[idx * 4];
      dst[d + 1] = pal[idx * 4 + 1];
      dst[d + 2] = pal[idx * 4 + 2];
      dst[d + 3] = pal[idx * 4 + 3];
    }
  }
}

function decodeAlphaDXT5(src: Uint8Array, so: number, dst: Uint8Array, w: number, x0: number, y0: number, h: number) {
  const a0 = src[so], a1 = src[so + 1];
  const pal = [a0, a1, 0, 0, 0, 0, 0, 0];
  if (a0 > a1) {
    for (let i = 1; i < 7; i++) pal[i + 1] = (((7 - i) * a0 + i * a1) / 7) | 0;
  } else {
    for (let i = 1; i < 5; i++) pal[i + 1] = (((5 - i) * a0 + i * a1) / 5) | 0;
    pal[6] = 0;
    pal[7] = 255;
  }
  // 48 bits of 3-bit indices
  let lo = src[so + 2] | (src[so + 3] << 8) | (src[so + 4] << 16);
  let hi = src[so + 5] | (src[so + 6] << 8) | (src[so + 7] << 16);
  for (let i = 0; i < 16; i++) {
    const idx = i < 8 ? (lo >> (3 * i)) & 7 : (hi >> (3 * (i - 8))) & 7;
    const x = x0 + (i & 3), y = y0 + (i >> 2);
    if (x < w && y < h) dst[(y * w + x) * 4 + 3] = pal[idx];
  }
}

function decodeAlphaDXT3(src: Uint8Array, so: number, dst: Uint8Array, w: number, x0: number, y0: number, h: number) {
  for (let i = 0; i < 16; i++) {
    const byte = src[so + (i >> 1)];
    const a = i & 1 ? byte >> 4 : byte & 15;
    const x = x0 + (i & 3), y = y0 + (i >> 2);
    if (x < w && y < h) dst[(y * w + x) * 4 + 3] = a * 17;
  }
}

function maskShift(mask: number) {
  if (!mask) return { shift: 0, bits: 0 };
  let shift = 0;
  while (((mask >>> shift) & 1) === 0) shift++;
  let bits = 0;
  while (((mask >>> (shift + bits)) & 1) === 1) bits++;
  return { shift, bits };
}

/** Decodes the top mip level to RGBA8. */
export function decodeDDS(buf: Uint8Array): RGBAImage {
  const info = ddsInfo(buf);
  const { width: w, height: h } = info;
  const img = makeImage(w, h);
  const dst = img.data;
  let p = 128;
  const bw = Math.max(1, (w + 3) >> 2), bh = Math.max(1, (h + 3) >> 2);
  if (info.format === 'DXT1') {
    for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
      decodeColorBlock(buf, p, dst, w, bx * 4, by * 4, h, true);
      p += 8;
    }
  } else if (info.format === 'DXT3' || info.format === 'DXT5') {
    for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
      decodeColorBlock(buf, p + 8, dst, w, bx * 4, by * 4, h, false);
      if (info.format === 'DXT5') decodeAlphaDXT5(buf, p, dst, w, bx * 4, by * 4, h);
      else decodeAlphaDXT3(buf, p, dst, w, bx * 4, by * 4, h);
      p += 16;
    }
  } else {
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    const bpp = dv.getUint32(88, true);
    const masks = [dv.getUint32(92, true), dv.getUint32(96, true), dv.getUint32(100, true), dv.getUint32(104, true)];
    const hasAlpha = (dv.getUint32(80, true) & 0x1) !== 0;
    const ms = masks.map(maskShift);
    const bytes = bpp >> 3;
    for (let i = 0; i < w * h; i++) {
      let v = 0;
      for (let k = 0; k < bytes; k++) v |= buf[p + k] << (8 * k);
      v >>>= 0;
      for (let c = 0; c < 4; c++) {
        const m = ms[c];
        if (m.bits === 0 || (c === 3 && !hasAlpha)) { dst[i * 4 + c] = c === 3 ? 255 : 0; continue; }
        const raw = (v >>> m.shift) & ((1 << m.bits) - 1);
        dst[i * 4 + c] = Math.round((raw * 255) / ((1 << m.bits) - 1));
      }
      p += bytes;
    }
  }
  return img;
}

// ---------------------------------------------------------------------------
// Mipmaps

export function downsample(img: RGBAImage): RGBAImage {
  const w = Math.max(1, img.width >> 1), h = Math.max(1, img.height >> 1);
  const out = makeImage(w, h);
  const s = img.data, d = out.data, sw = img.width, sh = img.height;
  for (let y = 0; y < h; y++) {
    const y0 = Math.min(sh - 1, y * 2), y1 = Math.min(sh - 1, y * 2 + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.min(sw - 1, x * 2), x1 = Math.min(sw - 1, x * 2 + 1);
      const a = (y0 * sw + x0) * 4, b = (y0 * sw + x1) * 4, c = (y1 * sw + x0) * 4, e = (y1 * sw + x1) * 4;
      const o = (y * w + x) * 4;
      for (let k = 0; k < 4; k++) d[o + k] = (s[a + k] + s[b + k] + s[c + k] + s[e + k] + 2) >> 2;
    }
  }
  return out;
}

export function mipChain(img: RGBAImage): RGBAImage[] {
  const levels = [img];
  while (levels[levels.length - 1].width > 1 || levels[levels.length - 1].height > 1) {
    levels.push(downsample(levels[levels.length - 1]));
  }
  return levels;
}

// ---------------------------------------------------------------------------
// Block compression

function to565(r: number, g: number, b: number) {
  const R = Math.max(0, Math.min(31, Math.round((r * 31) / 255)));
  const G = Math.max(0, Math.min(63, Math.round((g * 63) / 255)));
  const B = Math.max(0, Math.min(31, Math.round((b * 31) / 255)));
  return (R << 11) | (G << 5) | B;
}

const blockPix = new Float32Array(48);
const palette = new Float32Array(12);
const tmpIdx = new Uint8Array(16);
const bestIdx = new Uint8Array(16);

function evalEndpoints(c0: number, c1: number, idxOut: Uint8Array): number {
  // 4-color palette from quantized endpoints (decoder rounding matched)
  const r0 = (((c0 >> 11) & 31) << 3) | (((c0 >> 11) & 31) >> 2);
  const g0 = (((c0 >> 5) & 63) << 2) | (((c0 >> 5) & 63) >> 4);
  const b0 = ((c0 & 31) << 3) | ((c0 & 31) >> 2);
  const r1 = (((c1 >> 11) & 31) << 3) | (((c1 >> 11) & 31) >> 2);
  const g1 = (((c1 >> 5) & 63) << 2) | (((c1 >> 5) & 63) >> 4);
  const b1 = ((c1 & 31) << 3) | ((c1 & 31) >> 2);
  palette[0] = r0; palette[1] = g0; palette[2] = b0;
  palette[3] = r1; palette[4] = g1; palette[5] = b1;
  palette[6] = ((2 * r0 + r1) / 3) | 0; palette[7] = ((2 * g0 + g1) / 3) | 0; palette[8] = ((2 * b0 + b1) / 3) | 0;
  palette[9] = ((r0 + 2 * r1) / 3) | 0; palette[10] = ((g0 + 2 * g1) / 3) | 0; palette[11] = ((b0 + 2 * b1) / 3) | 0;
  let err = 0;
  for (let i = 0; i < 16; i++) {
    const pr = blockPix[i * 3], pg = blockPix[i * 3 + 1], pb = blockPix[i * 3 + 2];
    let best = 1e30, bi = 0;
    for (let k = 0; k < 4; k++) {
      const dr = pr - palette[k * 3], dg = pg - palette[k * 3 + 1], db = pb - palette[k * 3 + 2];
      const e = dr * dr + dg * dg + db * db;
      if (e < best) { best = e; bi = k; }
    }
    idxOut[i] = bi;
    err += best;
  }
  return err;
}

function encodeColorBlock(out: Uint8Array, o: number) {
  // mean + principal axis
  let mr = 0, mg = 0, mb = 0;
  for (let i = 0; i < 16; i++) { mr += blockPix[i * 3]; mg += blockPix[i * 3 + 1]; mb += blockPix[i * 3 + 2]; }
  mr /= 16; mg /= 16; mb /= 16;
  let crr = 0, crg = 0, crb = 0, cgg = 0, cgb = 0, cbb = 0;
  for (let i = 0; i < 16; i++) {
    const r = blockPix[i * 3] - mr, g = blockPix[i * 3 + 1] - mg, b = blockPix[i * 3 + 2] - mb;
    crr += r * r; crg += r * g; crb += r * b; cgg += g * g; cgb += g * b; cbb += b * b;
  }
  let ar = 1, ag = 1, ab = 1;
  for (let it = 0; it < 6; it++) {
    const nr = crr * ar + crg * ag + crb * ab;
    const ng = crg * ar + cgg * ag + cgb * ab;
    const nb = crb * ar + cgb * ag + cbb * ab;
    const len = Math.sqrt(nr * nr + ng * ng + nb * nb);
    if (len < 1e-6) break;
    ar = nr / len; ag = ng / len; ab = nb / len;
  }
  let minT = 1e30, maxT = -1e30;
  for (let i = 0; i < 16; i++) {
    const t = (blockPix[i * 3] - mr) * ar + (blockPix[i * 3 + 1] - mg) * ag + (blockPix[i * 3 + 2] - mb) * ab;
    if (t < minT) minT = t;
    if (t > maxT) maxT = t;
  }
  let er0 = mr + ar * maxT, eg0 = mg + ag * maxT, eb0 = mb + ab * maxT;
  let er1 = mr + ar * minT, eg1 = mg + ag * minT, eb1 = mb + ab * minT;
  let c0 = to565(er0, eg0, eb0), c1 = to565(er1, eg1, eb1);
  let bestErr = evalEndpoints(c0, c1, bestIdx);
  let bc0 = c0, bc1 = c1;
  // least-squares refinement on the index assignment
  const W = [1, 0, 2 / 3, 1 / 3];
  for (let iter = 0; iter < 2 && bestErr > 0; iter++) {
    let aa = 0, bb = 0, ab2 = 0;
    let axr = 0, axg = 0, axb = 0, bxr = 0, bxg = 0, bxb = 0;
    for (let i = 0; i < 16; i++) {
      const a = W[bestIdx[i]], b = 1 - a;
      aa += a * a; bb += b * b; ab2 += a * b;
      axr += a * blockPix[i * 3]; axg += a * blockPix[i * 3 + 1]; axb += a * blockPix[i * 3 + 2];
      bxr += b * blockPix[i * 3]; bxg += b * blockPix[i * 3 + 1]; bxb += b * blockPix[i * 3 + 2];
    }
    const det = aa * bb - ab2 * ab2;
    if (Math.abs(det) < 1e-6) break;
    const f = 1 / det;
    er0 = (axr * bb - bxr * ab2) * f; eg0 = (axg * bb - bxg * ab2) * f; eb0 = (axb * bb - bxb * ab2) * f;
    er1 = (bxr * aa - axr * ab2) * f; eg1 = (bxg * aa - axg * ab2) * f; eb1 = (bxb * aa - axb * ab2) * f;
    c0 = to565(er0, eg0, eb0); c1 = to565(er1, eg1, eb1);
    const err = evalEndpoints(c0, c1, tmpIdx);
    if (err < bestErr) { bestErr = err; bc0 = c0; bc1 = c1; bestIdx.set(tmpIdx); } else break;
  }
  // 4-color mode needs c0 > c1
  if (bc0 < bc1) {
    const t = bc0; bc0 = bc1; bc1 = t;
    for (let i = 0; i < 16; i++) bestIdx[i] = [1, 0, 3, 2][bestIdx[i]];
  }
  if (bc0 === bc1) bestIdx.fill(0);
  out[o] = bc0 & 255; out[o + 1] = bc0 >> 8; out[o + 2] = bc1 & 255; out[o + 3] = bc1 >> 8;
  let bits = 0;
  for (let i = 0; i < 16; i++) bits |= bestIdx[i] << (2 * i);
  out[o + 4] = bits & 255; out[o + 5] = (bits >>> 8) & 255; out[o + 6] = (bits >>> 16) & 255; out[o + 7] = (bits >>> 24) & 255;
}

const blockAlpha = new Uint8Array(16);

function encodeAlphaBlock(out: Uint8Array, o: number) {
  let mn = 255, mx = 0;
  for (let i = 0; i < 16; i++) { mn = Math.min(mn, blockAlpha[i]); mx = Math.max(mx, blockAlpha[i]); }
  out[o] = mx; out[o + 1] = mn;
  const pal = [mx, mn, 0, 0, 0, 0, 0, 0];
  if (mx > mn) for (let i = 1; i < 7; i++) pal[i + 1] = (((7 - i) * mx + i * mn) / 7) | 0;
  else for (let i = 2; i < 8; i++) pal[i] = mx;
  let lo = 0, hi = 0;
  for (let i = 0; i < 16; i++) {
    let best = 1e9, bi = 0;
    for (let k = 0; k < 8; k++) {
      const e = Math.abs(blockAlpha[i] - pal[k]);
      if (e < best) { best = e; bi = k; }
    }
    if (mx === mn) bi = 0;
    if (i < 8) lo |= bi << (3 * i); else hi |= bi << (3 * (i - 8));
  }
  out[o + 2] = lo & 255; out[o + 3] = (lo >> 8) & 255; out[o + 4] = (lo >> 16) & 255;
  out[o + 5] = hi & 255; out[o + 6] = (hi >> 8) & 255; out[o + 7] = (hi >> 16) & 255;
}

function loadBlock(img: RGBAImage, bx: number, by: number) {
  const { width: w, height: h, data } = img;
  for (let py = 0; py < 4; py++) for (let px = 0; px < 4; px++) {
    const x = Math.min(w - 1, bx * 4 + px), y = Math.min(h - 1, by * 4 + py);
    const s = (y * w + x) * 4, i = py * 4 + px;
    blockPix[i * 3] = data[s]; blockPix[i * 3 + 1] = data[s + 1]; blockPix[i * 3 + 2] = data[s + 2];
    blockAlpha[i] = data[s + 3];
  }
}

export function compressLevel(img: RGBAImage, format: 'DXT1' | 'DXT5'): Uint8Array {
  const bw = Math.max(1, (img.width + 3) >> 2), bh = Math.max(1, (img.height + 3) >> 2);
  const bs = format === 'DXT1' ? 8 : 16;
  const out = new Uint8Array(bw * bh * bs);
  let o = 0;
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    loadBlock(img, bx, by);
    if (format === 'DXT5') { encodeAlphaBlock(out, o); encodeColorBlock(out, o + 8); }
    else encodeColorBlock(out, o);
    o += bs;
  }
  return out;
}

export function encodeDDS(levels: RGBAImage[], format: 'DXT1' | 'DXT5' | 'RGBA'): Uint8Array {
  const w = levels[0].width, h = levels[0].height;
  const bodies = levels.map((l) => {
    if (format === 'RGBA') {
      const b = new Uint8Array(l.width * l.height * 4);
      for (let i = 0; i < l.width * l.height; i++) {
        b[i * 4] = l.data[i * 4 + 2]; b[i * 4 + 1] = l.data[i * 4 + 1]; b[i * 4 + 2] = l.data[i * 4]; b[i * 4 + 3] = l.data[i * 4 + 3];
      }
      return b;
    }
    return compressLevel(l, format);
  });
  const hdr = new Uint8Array(128);
  const dv = new DataView(hdr.buffer);
  dv.setUint32(0, 0x20534444, true);
  dv.setUint32(4, 124, true);
  const compressed = format !== 'RGBA';
  dv.setUint32(8, 0x1 | 0x2 | 0x4 | 0x1000 | 0x20000 | (compressed ? 0x80000 : 0x8), true);
  dv.setUint32(12, h, true);
  dv.setUint32(16, w, true);
  dv.setUint32(20, compressed ? bodies[0].length : w * 4, true);
  dv.setUint32(28, levels.length, true);
  dv.setUint32(76, 32, true);
  if (compressed) {
    dv.setUint32(80, 0x4, true);
    for (let i = 0; i < 4; i++) hdr[84 + i] = format.charCodeAt(i);
  } else {
    dv.setUint32(80, 0x41, true);
    dv.setUint32(88, 32, true);
    dv.setUint32(92, 0x00ff0000, true);
    dv.setUint32(96, 0x0000ff00, true);
    dv.setUint32(100, 0x000000ff, true);
    dv.setUint32(104, 0xff000000, true);
  }
  dv.setUint32(108, 0x1000 | 0x8 | 0x400000, true);
  const total = 128 + bodies.reduce((s, b) => s + b.length, 0);
  const out = new Uint8Array(total);
  out.set(hdr, 0);
  let p = 128;
  for (const b of bodies) { out.set(b, p); p += b.length; }
  return out;
}
