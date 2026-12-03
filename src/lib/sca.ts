// SupCom SCA v5 animation reader. Frames hold parent-relative position and
// rotation (w, x, y, z) per animated bone; bones are matched to the mesh by name.

export interface ScaAnim {
  duration: number;
  boneNames: string[];
  parents: number[];
  frameTimes: Float32Array;
  /** frames * bones * 7 floats: px py pz qw qx qy qz */
  data: Float32Array;
}

export function readSca(buf: Uint8Array): ScaAnim {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (String.fromCharCode(buf[0], buf[1], buf[2], buf[3]) !== 'ANIM') throw new Error('Not an SCA animation');
  const frames = dv.getUint32(8, true);
  const duration = dv.getFloat32(12, true);
  const nBones = dv.getUint32(16, true);
  const namesOff = dv.getUint32(20, true);
  const linksOff = dv.getUint32(24, true);
  const firstFrame = dv.getUint32(28, true);
  const frameSize = dv.getUint32(32, true);
  const dec = new TextDecoder('latin1');
  const boneNames: string[] = [];
  let o = namesOff;
  while (boneNames.length < nBones) {
    let e = o;
    while (buf[e] !== 0) e++;
    boneNames.push(dec.decode(buf.subarray(o, e)));
    o = e + 1;
  }
  const parents: number[] = [];
  for (let i = 0; i < nBones; i++) parents.push(dv.getInt32(linksOff + i * 4, true));
  const frameTimes = new Float32Array(frames);
  const data = new Float32Array(frames * nBones * 7);
  // root delta position + rotation precede the frames
  let p = firstFrame + 28;
  for (let f = 0; f < frames; f++) {
    frameTimes[f] = dv.getFloat32(p, true);
    for (let b = 0; b < nBones; b++) {
      const q = p + 8 + b * 28;
      for (let k = 0; k < 7; k++) data[(f * nBones + b) * 7 + k] = dv.getFloat32(q + k * 4, true);
    }
    p += frameSize;
  }
  return { duration, boneNames, parents, frameTimes, data };
}
