// SupCom SCM v5 mesh reader / writer.
// Layout (verified against the stock ACU meshes): 48-byte header, then tagged
// sections NAME, SKEL, VTXL, TRIS, INFO. Each 4-byte tag is padded with 0xC5 so
// it ends on a 16-byte boundary. Bones are 108 bytes, vertices 68 bytes.

export interface ScmBone {
  name: string;
  parent: number;
  /** rest-pose inverse matrix, 16 floats row-major as stored (translation in last row) */
  inv: Float32Array;
  pos: [number, number, number];
  /** quaternion w, x, y, z */
  rot: [number, number, number, number];
}

export interface ScmMesh {
  bones: ScmBone[];
  weightedBones: number;
  vertexCount: number;
  pos: Float32Array;
  normal: Float32Array;
  tangent: Float32Array;
  binormal: Float32Array;
  uv0: Float32Array;
  uv1: Float32Array;
  boneIdx: Uint8Array; // 4 per vertex, first is the bone
  indices: Uint16Array;
  info: Uint8Array;
}

export function readScm(buf: Uint8Array): ScmMesh {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const magic = String.fromCharCode(buf[0], buf[1], buf[2], buf[3]);
  if (magic !== 'MODL') throw new Error('Not an SCM mesh');
  const ver = dv.getUint32(4, true);
  if (ver !== 5) throw new Error('Unsupported SCM version ' + ver);
  const boneOff = dv.getUint32(8, true);
  const weighted = dv.getUint32(12, true);
  const vOff = dv.getUint32(16, true);
  const vCount = dv.getUint32(24, true);
  const iOff = dv.getUint32(28, true);
  const iCount = dv.getUint32(32, true);
  const infoOff = dv.getUint32(36, true);
  const infoCount = dv.getUint32(40, true);
  const totBones = dv.getUint32(44, true);
  const bones: ScmBone[] = [];
  const dec = new TextDecoder('latin1');
  for (let b = 0; b < totBones; b++) {
    const o = boneOff + b * 108;
    const inv = new Float32Array(16);
    for (let k = 0; k < 16; k++) inv[k] = dv.getFloat32(o + k * 4, true);
    const pos: [number, number, number] = [dv.getFloat32(o + 64, true), dv.getFloat32(o + 68, true), dv.getFloat32(o + 72, true)];
    const rot: [number, number, number, number] = [dv.getFloat32(o + 76, true), dv.getFloat32(o + 80, true), dv.getFloat32(o + 84, true), dv.getFloat32(o + 88, true)];
    const nameOff = dv.getInt32(o + 92, true);
    const parent = dv.getInt32(o + 96, true);
    let e = nameOff;
    while (buf[e] !== 0) e++;
    bones.push({ name: dec.decode(buf.subarray(nameOff, e)), parent, inv, pos, rot });
  }
  const n = vCount;
  const pos = new Float32Array(n * 3), normal = new Float32Array(n * 3), tangent = new Float32Array(n * 3), binormal = new Float32Array(n * 3);
  const uv0 = new Float32Array(n * 2), uv1 = new Float32Array(n * 2), boneIdx = new Uint8Array(n * 4);
  for (let v = 0; v < n; v++) {
    const o = vOff + v * 68;
    for (let k = 0; k < 3; k++) {
      pos[v * 3 + k] = dv.getFloat32(o + k * 4, true);
      normal[v * 3 + k] = dv.getFloat32(o + 12 + k * 4, true);
      tangent[v * 3 + k] = dv.getFloat32(o + 24 + k * 4, true);
      binormal[v * 3 + k] = dv.getFloat32(o + 36 + k * 4, true);
    }
    uv0[v * 2] = dv.getFloat32(o + 48, true); uv0[v * 2 + 1] = dv.getFloat32(o + 52, true);
    uv1[v * 2] = dv.getFloat32(o + 56, true); uv1[v * 2 + 1] = dv.getFloat32(o + 60, true);
    for (let k = 0; k < 4; k++) boneIdx[v * 4 + k] = buf[o + 64 + k];
  }
  const indices = new Uint16Array(iCount);
  for (let i = 0; i < iCount; i++) indices[i] = dv.getUint16(iOff + i * 2, true);
  return {
    bones, weightedBones: weighted, vertexCount: n, pos, normal, tangent, binormal, uv0, uv1, boneIdx, indices,
    info: buf.slice(infoOff, infoOff + infoCount),
  };
}

class Out {
  buf = new Uint8Array(1 << 16);
  len = 0;
  ensure(n: number) {
    if (this.len + n <= this.buf.length) return;
    let cap = this.buf.length;
    while (cap < this.len + n) cap *= 2;
    const nb = new Uint8Array(cap);
    nb.set(this.buf.subarray(0, this.len));
    this.buf = nb;
  }
  bytes(b: Uint8Array) { this.ensure(b.length); this.buf.set(b, this.len); this.len += b.length; }
  u8(v: number) { this.ensure(1); this.buf[this.len++] = v; }
  f32(v: number) { this.ensure(4); new DataView(this.buf.buffer).setFloat32(this.len, v, true); this.len += 4; }
  i32(v: number) { this.ensure(4); new DataView(this.buf.buffer).setInt32(this.len, v, true); this.len += 4; }
  u16(v: number) { this.ensure(2); new DataView(this.buf.buffer).setUint16(this.len, v, true); this.len += 2; }
  /** pad with 0xC5 so a 4-byte tag written next ends on a 16-byte boundary */
  tag(t: string) {
    while ((this.len + 4) % 16 !== 0) this.u8(0xc5);
    for (let i = 0; i < 4; i++) this.u8(t.charCodeAt(i));
  }
  result() { return this.buf.slice(0, this.len); }
}

export function writeScm(m: ScmMesh): Uint8Array {
  const o = new Out();
  o.ensure(48);
  o.len = 48;
  o.tag('NAME');
  const enc = new TextEncoder();
  const nameOffsets: number[] = [];
  for (const b of m.bones) {
    nameOffsets.push(o.len);
    o.bytes(enc.encode(b.name));
    o.u8(0);
  }
  o.tag('SKEL');
  const boneOff = o.len;
  m.bones.forEach((b, i) => {
    for (let k = 0; k < 16; k++) o.f32(b.inv[k]);
    for (let k = 0; k < 3; k++) o.f32(b.pos[k]);
    for (let k = 0; k < 4; k++) o.f32(b.rot[k]);
    o.i32(nameOffsets[i]);
    o.i32(b.parent);
    o.i32(0);
    o.i32(0);
  });
  o.tag('VTXL');
  const vOff = o.len;
  const n = m.vertexCount;
  for (let v = 0; v < n; v++) {
    for (let k = 0; k < 3; k++) o.f32(m.pos[v * 3 + k]);
    for (let k = 0; k < 3; k++) o.f32(m.normal[v * 3 + k]);
    for (let k = 0; k < 3; k++) o.f32(m.tangent[v * 3 + k]);
    for (let k = 0; k < 3; k++) o.f32(m.binormal[v * 3 + k]);
    o.f32(m.uv0[v * 2]); o.f32(m.uv0[v * 2 + 1]);
    o.f32(m.uv1[v * 2]); o.f32(m.uv1[v * 2 + 1]);
    for (let k = 0; k < 4; k++) o.u8(m.boneIdx[v * 4 + k]);
  }
  o.tag('TRIS');
  const iOff = o.len;
  for (let i = 0; i < m.indices.length; i++) o.u16(m.indices[i]);
  o.tag('INFO');
  const infoOff = o.len;
  o.bytes(m.info);
  const out = o.result();
  const dv = new DataView(out.buffer);
  out[0] = 77; out[1] = 79; out[2] = 68; out[3] = 76; // MODL
  dv.setUint32(4, 5, true);
  dv.setUint32(8, boneOff, true);
  dv.setUint32(12, m.weightedBones, true);
  dv.setUint32(16, vOff, true);
  dv.setUint32(20, 0, true);
  dv.setUint32(24, n, true);
  dv.setUint32(28, iOff, true);
  dv.setUint32(32, m.indices.length, true);
  dv.setUint32(36, infoOff, true);
  dv.setUint32(40, m.info.length, true);
  dv.setUint32(44, m.bones.length, true);
  return out;
}

/** World (model-space) rest matrices per bone, column-major 4x4 (three.js style). */
export function boneRestWorld(bones: ScmBone[]): Float32Array[] {
  const out: Float32Array[] = [];
  for (let i = 0; i < bones.length; i++) {
    const b = bones[i];
    const local = composeTR(b.pos, b.rot);
    out.push(b.parent < 0 ? local : mul4(out[b.parent], local));
  }
  return out;
}

export function composeTR(p: ArrayLike<number>, q: ArrayLike<number>): Float32Array {
  const [w, x, y, z] = [q[0], q[1], q[2], q[3]];
  const m = new Float32Array(16);
  m[0] = 1 - 2 * (y * y + z * z); m[4] = 2 * (x * y - z * w); m[8] = 2 * (x * z + y * w);
  m[1] = 2 * (x * y + z * w); m[5] = 1 - 2 * (x * x + z * z); m[9] = 2 * (y * z - x * w);
  m[2] = 2 * (x * z - y * w); m[6] = 2 * (y * z + x * w); m[10] = 1 - 2 * (x * x + y * y);
  m[12] = p[0]; m[13] = p[1]; m[14] = p[2]; m[15] = 1;
  return m;
}

export function mul4(a: Float32Array, b: Float32Array): Float32Array {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  }
  return o;
}

export function invertRigid(m: Float32Array): Float32Array {
  // rotation transpose, translation -R^T t
  const o = new Float32Array(16);
  o[0] = m[0]; o[1] = m[4]; o[2] = m[8];
  o[4] = m[1]; o[5] = m[5]; o[6] = m[9];
  o[8] = m[2]; o[9] = m[6]; o[10] = m[10];
  o[12] = -(m[0] * m[12] + m[1] * m[13] + m[2] * m[14]);
  o[13] = -(m[4] * m[12] + m[5] * m[13] + m[6] * m[14]);
  o[14] = -(m[8] * m[12] + m[9] * m[13] + m[10] * m[14]);
  o[15] = 1;
  return o;
}

export function transformPoint(m: Float32Array, x: number, y: number, z: number): [number, number, number] {
  return [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
}

export function transformDir(m: Float32Array, x: number, y: number, z: number): [number, number, number] {
  return [m[0] * x + m[4] * y + m[8] * z, m[1] * x + m[5] * y + m[9] * z, m[2] * x + m[6] * y + m[10] * z];
}
