// Imports a user model (GLB / glTF / OBJ) into flat arrays, normalised to fit
// a unit box standing on its base, so it lands on the chosen anchor nicely.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface ImportedModel {
  positions: number[]; normals: number[]; uvs: number[]; indices: number[];
  texture?: string; color?: string;
}

const MAX_TRIS = 8000;

export async function importModel(file: File): Promise<ImportedModel> {
  const name = file.name.toLowerCase();
  let root: THREE.Object3D;
  if (name.endsWith('.obj')) {
    root = new OBJLoader().parse(await file.text());
  } else if (name.endsWith('.glb') || name.endsWith('.gltf')) {
    const buf = await file.arrayBuffer();
    const gltf = await new Promise<{ scene: THREE.Object3D }>((resolve, reject) => new GLTFLoader().parse(buf, '', resolve as never, reject));
    root = gltf.scene;
  } else throw new Error('Use a .glb, .gltf or .obj file');
  root.updateMatrixWorld(true);
  const pos: number[] = [], nrm: number[] = [], uv: number[] = [], idx: number[] = [];
  let texture: string | undefined;
  let color: string | undefined;
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.geometry) return;
    let g = m.geometry.clone();
    g.applyMatrix4(m.matrixWorld);
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    if (!g.index) g = mergeVertices(g);
    const p = g.getAttribute('position'), n = g.getAttribute('normal'), t = g.getAttribute('uv');
    const base = pos.length / 3;
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      nrm.push(n.getX(i), n.getY(i), n.getZ(i));
      uv.push(t ? t.getX(i) : 0, t ? t.getY(i) : 0);
    }
    const ix = g.index!;
    for (let i = 0; i < ix.count; i++) idx.push(base + ix.getX(i));
    const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial;
    if (mat?.color && !color) color = '#' + mat.color.getHexString();
    if (!texture && mat?.map?.image) {
      try {
        const im = mat.map.image as CanvasImageSource & { width: number; height: number };
        const c = document.createElement('canvas');
        c.width = Math.min(1024, im.width); c.height = Math.min(1024, im.height);
        c.getContext('2d')!.drawImage(im, 0, 0, c.width, c.height);
        texture = c.toDataURL('image/png');
      } catch { /* texture not readable */ }
    }
  });
  if (!idx.length) throw new Error('No meshes found in the file');
  if (idx.length / 3 > MAX_TRIS) throw new Error(`Model has ${idx.length / 3} triangles; please keep parts under ${MAX_TRIS}`);
  // OBJ uvs have v up; glTF (like the game) has v down
  if (name.endsWith('.obj')) for (let i = 1; i < uv.length; i += 2) uv[i] = 1 - uv[i];
  // normalise: fit into a unit box, base at y = 0, centred in x/z
  const bb = new THREE.Box3().setFromArray(pos);
  const size = bb.getSize(new THREE.Vector3());
  const s = 1 / Math.max(size.x, size.y, size.z, 1e-6);
  const cx = (bb.min.x + bb.max.x) / 2, cz = (bb.min.z + bb.max.z) / 2;
  for (let i = 0; i < pos.length; i += 3) {
    pos[i] = (pos[i] - cx) * s;
    pos[i + 1] = (pos[i + 1] - bb.min.y) * s;
    pos[i + 2] = (pos[i + 2] - cz) * s;
  }
  return { positions: pos, normals: nrm, uvs: uv, indices: idx, texture, color };
}
