// Tiny procedural geometry toolkit for the built-in parts. Everything is in a
// local "anchor space": origin at the anchor, +Y up, +Z towards the unit's
// front, +X towards the unit's left, 1 unit = anchor size (e.g. head width).

export interface PartMesh {
  pos: number[];
  nrm: number[];
  slot: number[];
  idx: number[];
}

export const emptyMesh = (): PartMesh => ({ pos: [], nrm: [], slot: [], idx: [] });

export function merge(...ms: PartMesh[]): PartMesh {
  const o = emptyMesh();
  for (const m of ms) {
    const base = o.pos.length / 3;
    o.pos.push(...m.pos); o.nrm.push(...m.nrm); o.slot.push(...m.slot);
    for (const i of m.idx) o.idx.push(i + base);
  }
  return o;
}

export function computeNormals(m: PartMesh): PartMesh {
  const n = new Float64Array(m.pos.length);
  for (let t = 0; t < m.idx.length; t += 3) {
    const a = m.idx[t] * 3, b = m.idx[t + 1] * 3, c = m.idx[t + 2] * 3;
    const ux = m.pos[b] - m.pos[a], uy = m.pos[b + 1] - m.pos[a + 1], uz = m.pos[b + 2] - m.pos[a + 2];
    const vx = m.pos[c] - m.pos[a], vy = m.pos[c + 1] - m.pos[a + 1], vz = m.pos[c + 2] - m.pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const v of [a, b, c]) { n[v] += nx; n[v + 1] += ny; n[v + 2] += nz; }
  }
  m.nrm = [];
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
    m.nrm.push(n[i] / l, n[i + 1] / l, n[i + 2] / l);
  }
  return m;
}

/** Applies an affine transform (3x3 linear + translation) and fixes normals. */
export function transform(m: PartMesh, lin: number[], t: [number, number, number] = [0, 0, 0]): PartMesh {
  const o: PartMesh = { pos: [], nrm: [], slot: [...m.slot], idx: [...m.idx] };
  // normal matrix = inverse transpose of lin
  const [a, b, c, d, e, f, g, h, i] = lin;
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  const inv = [
    (e * i - f * h) / det, (c * h - b * i) / det, (b * f - c * e) / det,
    (f * g - d * i) / det, (a * i - c * g) / det, (c * d - a * f) / det,
    (d * h - e * g) / det, (b * g - a * h) / det, (a * e - b * d) / det,
  ];
  for (let k = 0; k < m.pos.length; k += 3) {
    const x = m.pos[k], y = m.pos[k + 1], z = m.pos[k + 2];
    o.pos.push(a * x + b * y + c * z + t[0], d * x + e * y + f * z + t[1], g * x + h * y + i * z + t[2]);
    const nx = m.nrm[k], ny = m.nrm[k + 1], nz = m.nrm[k + 2];
    // transpose of inverse
    const rx = inv[0] * nx + inv[3] * ny + inv[6] * nz;
    const ry = inv[1] * nx + inv[4] * ny + inv[7] * nz;
    const rz = inv[2] * nx + inv[5] * ny + inv[8] * nz;
    const l = Math.hypot(rx, ry, rz) || 1;
    o.nrm.push(rx / l, ry / l, rz / l);
  }
  if (det < 0) for (let k = 0; k < o.idx.length; k += 3) { const tmp = o.idx[k + 1]; o.idx[k + 1] = o.idx[k + 2]; o.idx[k + 2] = tmp; }
  return o;
}

export const I3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
export function scaleM(x: number, y = x, z = x) { return [x, 0, 0, 0, y, 0, 0, 0, z]; }
export function rotX(deg: number) { const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r); return [1, 0, 0, 0, c, -s, 0, s, c]; }
export function rotY(deg: number) { const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r); return [c, 0, s, 0, 1, 0, -s, 0, c]; }
export function rotZ(deg: number) { const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r); return [c, -s, 0, s, c, 0, 0, 0, 1]; }
export function mm(a: number[], b: number[]): number[] {
  const o = new Array(9).fill(0);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) for (let k = 0; k < 3; k++) o[r * 3 + c] += a[r * 3 + k] * b[k * 3 + c];
  return o;
}
export function eulerXYZ(rx: number, ry: number, rz: number) { return mm(rotZ(rz), mm(rotY(ry), rotX(rx))); }

export const move = (m: PartMesh, x: number, y: number, z: number) => transform(m, I3, [x, y, z]);
export const scl = (m: PartMesh, x: number, y = x, z = x) => transform(m, scaleM(x, y, z));
export const rot = (m: PartMesh, rx: number, ry = 0, rz = 0) => transform(m, eulerXYZ(rx, ry, rz));
export const setSlot = (m: PartMesh, s: number) => { m.slot = m.slot.map(() => s); return m; };

/** Surface of revolution around +Y. profile: [radius, y] from bottom to top. */
export function lathe(profile: [number, number][], segments = 24, slot = 0, opts: { capBottom?: boolean; capTop?: boolean; radiusFn?: (angle: number, i: number) => number } = {}): PartMesh {
  const m = emptyMesh();
  const rows = profile.length;
  for (let i = 0; i < rows; i++) {
    for (let s = 0; s < segments; s++) {
      const a = (s / segments) * Math.PI * 2;
      const rf = opts.radiusFn ? opts.radiusFn(a, i) : 1;
      const r = profile[i][0] * rf;
      m.pos.push(Math.sin(a) * r, profile[i][1], Math.cos(a) * r);
      m.slot.push(slot);
    }
  }
  for (let i = 0; i < rows - 1; i++) for (let s = 0; s < segments; s++) {
    const a = i * segments + s, b = i * segments + ((s + 1) % segments);
    const c = (i + 1) * segments + s, d = (i + 1) * segments + ((s + 1) % segments);
    m.idx.push(a, b, c, b, d, c);
  }
  const cap = (row: number, top: boolean) => {
    const y = profile[row][1];
    const ci = m.pos.length / 3;
    m.pos.push(0, y, 0); m.slot.push(slot);
    for (let s = 0; s < segments; s++) {
      const a = row * segments + s, b = row * segments + ((s + 1) % segments);
      if (top) m.idx.push(a, b, ci); else m.idx.push(b, a, ci);
    }
  };
  if (opts.capBottom && profile[0][0] > 0) cap(0, false);
  if (opts.capTop && profile[rows - 1][0] > 0) cap(rows - 1, true);
  return computeNormals(m);
}

export function sphere(r = 1, seg = 20, rings = 12, slot = 0): PartMesh {
  const prof: [number, number][] = [];
  for (let i = 0; i <= rings; i++) {
    const t = -Math.PI / 2 + (i / rings) * Math.PI;
    prof.push([Math.max(1e-4, Math.cos(t) * r), Math.sin(t) * r]);
  }
  return lathe(prof, seg, slot, { capBottom: true, capTop: true });
}

export function cone(r: number, h: number, seg = 20, slot = 0, rTop = 0): PartMesh {
  return lathe([[r, 0], [rTop || 1e-4, h]], seg, slot, { capBottom: true, capTop: rTop > 0 });
}

export function cylinder(r: number, h: number, seg = 20, slot = 0): PartMesh {
  return lathe([[r, 0], [r, h]], seg, slot, { capBottom: true, capTop: true });
}

export function torus(R: number, r: number, seg = 32, sides = 12, slot = 0): PartMesh {
  const m = emptyMesh();
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    for (let j = 0; j < sides; j++) {
      const b = (j / sides) * Math.PI * 2;
      const rr = R + Math.cos(b) * r;
      m.pos.push(Math.sin(a) * rr, Math.sin(b) * r, Math.cos(a) * rr);
      m.slot.push(slot);
    }
  }
  for (let i = 0; i < seg; i++) for (let j = 0; j < sides; j++) {
    const a = i * sides + j, b = ((i + 1) % seg) * sides + j;
    const c = i * sides + ((j + 1) % sides), d = ((i + 1) % seg) * sides + ((j + 1) % sides);
    m.idx.push(a, b, c, b, d, c);
  }
  return computeNormals(m);
}

/** Tube along a path with per-point radius; closed ends. */
export function tube(path: [number, number, number][], radii: number[], sides = 12, slot = 0): PartMesh {
  const m = emptyMesh();
  const n = path.length;
  let prevN: number[] | null = null;
  for (let i = 0; i < n; i++) {
    const p = path[i];
    const q = path[Math.min(n - 1, i + 1)], o = path[Math.max(0, i - 1)];
    let tx = q[0] - o[0], ty = q[1] - o[1], tz = q[2] - o[2];
    const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
    // parallel transport a normal
    let nx: number, ny: number, nz: number;
    if (!prevN) {
      const up = Math.abs(ty) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      nx = up[1] * tz - up[2] * ty; ny = up[2] * tx - up[0] * tz; nz = up[0] * ty - up[1] * tx;
    } else {
      const d = prevN[0] * tx + prevN[1] * ty + prevN[2] * tz;
      nx = prevN[0] - d * tx; ny = prevN[1] - d * ty; nz = prevN[2] - d * tz;
    }
    const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
    prevN = [nx, ny, nz];
    const bx = ty * nz - tz * ny, by = tz * nx - tx * nz, bz = tx * ny - ty * nx;
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * Math.PI * 2, c = Math.cos(a) * radii[i], si = Math.sin(a) * radii[i];
      m.pos.push(p[0] + nx * c + bx * si, p[1] + ny * c + by * si, p[2] + nz * c + bz * si);
      m.slot.push(slot);
    }
  }
  for (let i = 0; i < n - 1; i++) for (let s = 0; s < sides; s++) {
    const a = i * sides + s, b = i * sides + ((s + 1) % sides), c = (i + 1) * sides + s, d = (i + 1) * sides + ((s + 1) % sides);
    m.idx.push(a, b, c, b, d, c);
  }
  for (const [row, end] of [[0, false], [n - 1, true]] as [number, boolean][]) {
    if (radii[row] <= 1e-4) continue;
    const ci = m.pos.length / 3;
    m.pos.push(...path[row]); m.slot.push(slot);
    for (let s = 0; s < sides; s++) {
      const a = row * sides + s, b = row * sides + ((s + 1) % sides);
      if (end) m.idx.push(a, b, ci); else m.idx.push(b, a, ci);
    }
  }
  return computeNormals(m);
}

/** Flat-shaded box centred on the origin. */
export function box(w: number, h: number, d: number, slot = 0): PartMesh {
  const m = emptyMesh();
  const x = w / 2, y = h / 2, z = d / 2;
  const faces: [number[], number[]][] = [
    [[1, 0, 0], [x, -y, z, x, -y, -z, x, y, -z, x, y, z]],
    [[-1, 0, 0], [-x, -y, -z, -x, -y, z, -x, y, z, -x, y, -z]],
    [[0, 1, 0], [-x, y, z, x, y, z, x, y, -z, -x, y, -z]],
    [[0, -1, 0], [-x, -y, -z, x, -y, -z, x, -y, z, -x, -y, z]],
    [[0, 0, 1], [-x, -y, z, x, -y, z, x, y, z, -x, y, z]],
    [[0, 0, -1], [x, -y, -z, -x, -y, -z, -x, y, -z, x, y, -z]],
  ];
  for (const [n, p] of faces) {
    const base = m.pos.length / 3;
    m.pos.push(...p);
    for (let k = 0; k < 4; k++) { m.nrm.push(...n); m.slot.push(slot); }
    m.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return m;
}

/** Extrudes a simple (convex or star-shaped) polygon in XY along Z, centred. */
export function extrude(poly: [number, number][], depth: number, slot = 0): PartMesh {
  const m = emptyMesh();
  const n = poly.length;
  const z = depth / 2;
  let cx = 0, cy = 0;
  poly.forEach(([x, y]) => { cx += x / n; cy += y / n; });
  for (const side of [1, -1]) {
    const base = m.pos.length / 3;
    m.pos.push(cx, cy, z * side); m.nrm.push(0, 0, side); m.slot.push(slot);
    for (const [x, y] of poly) { m.pos.push(x, y, z * side); m.nrm.push(0, 0, side); m.slot.push(slot); }
    for (let i = 0; i < n; i++) {
      const a = base + 1 + i, b = base + 1 + ((i + 1) % n);
      if (side > 0) m.idx.push(base, a, b); else m.idx.push(base, b, a);
    }
  }
  for (let i = 0; i < n; i++) {
    const [x0, y0] = poly[i], [x1, y1] = poly[(i + 1) % n];
    let nx = y1 - y0, ny = -(x1 - x0);
    const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l;
    const base = m.pos.length / 3;
    m.pos.push(x0, y0, z, x1, y1, z, x1, y1, -z, x0, y0, -z);
    for (let k = 0; k < 4; k++) { m.nrm.push(nx, ny, 0); m.slot.push(slot); }
    m.idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }
  // fix winding so faces point outwards for CCW polygons
  let area = 0;
  for (let i = 0; i < n; i++) { const [x0, y0] = poly[i], [x1, y1] = poly[(i + 1) % n]; area += x0 * y1 - x1 * y0; }
  if (area < 0) for (let k = 0; k < m.idx.length; k += 3) { const t = m.idx[k + 1]; m.idx[k + 1] = m.idx[k + 2]; m.idx[k + 2] = t; }
  return m;
}

/** Displaces vertices along their normals with smooth pseudo-random bumps. */
export function bumpy(m: PartMesh, amount: number, freq: number, seed = 1): PartMesh {
  const o: PartMesh = { pos: [...m.pos], nrm: [...m.nrm], slot: [...m.slot], idx: [...m.idx] };
  for (let k = 0; k < o.pos.length; k += 3) {
    const x = o.pos[k] * freq, y = o.pos[k + 1] * freq, z = o.pos[k + 2] * freq;
    const d = (Math.sin(x * 1.7 + seed) * Math.sin(y * 2.3 + seed * 2) * Math.sin(z * 1.9 + seed * 3) +
      0.5 * Math.sin(x * 3.1 + y * 2.7 + seed) * Math.sin(z * 3.3 - y)) * amount;
    o.pos[k] += o.nrm[k] * d; o.pos[k + 1] += o.nrm[k + 1] * d; o.pos[k + 2] += o.nrm[k + 2] * d;
  }
  return computeNormals(o);
}

/** Mirror across the YZ plane (x -> -x). */
export const mirrorX = (m: PartMesh) => transform(m, scaleM(-1, 1, 1));
