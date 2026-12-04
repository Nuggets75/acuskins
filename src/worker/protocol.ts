import type { FactionKey } from '../lib/acu';
import type { Anchors } from '../lib/parts/place';
import type { ScmBone } from '../lib/scm';
import type { ScaAnim } from '../lib/sca';
import type { Skin } from '../lib/skin';
import type { RGBAImage } from '../lib/dds';
import type { FafLock } from '../lib/faf';

export interface MeshPayload {
  bones: ScmBone[];
  pos: Float32Array; normal: Float32Array; tangent: Float32Array; binormal: Float32Array;
  uv: Float32Array; bone: Float32Array; indices: Uint32Array;
  vertexCount: number;
  stockVertexCount: number;
}

export interface FactionInfo {
  faction: FactionKey;
  anchors: Anchors;
  height: number;
  bonesLod0: { name: string; parent: number; vertexCount: number }[];
  bonesLod1: string[];
  walk?: ScaAnim;
  /** per LOD: files FAF ships itself, which a skin cannot replace */
  locks: [FafLock, FafLock];
}

export interface BakeReply {
  faction: FactionKey;
  lod: 0 | 1;
  mesh: MeshPayload;
  albedo: RGBAImage; spec: RGBAImage; normals: RGBAImage;
  partBones: (string | null)[];
  /** [partIndex, firstVertex, endVertex, mirrored 0/1] per placed part copy */
  partRanges: number[];
  warnings: string[];
  ms: number;
  /** id of the request this answers */
  seq: number;
}

export type Request =
  | { type: 'open'; file: Blob; faf?: Record<string, Uint8Array> }
  | { type: 'load'; faction: FactionKey }
  | { type: 'images'; images: { id: string; image: RGBAImage }[] }
  | { type: 'bake'; faction: FactionKey; lod: 0 | 1; skin: Skin; seq: number }
  | { type: 'export'; entries: { faction: FactionKey; skin: Skin }[] };

export type Reply =
  | { type: 'opened'; factions: FactionKey[]; cache?: Blob }
  | { type: 'loaded'; info: FactionInfo }
  | { type: 'baked'; result: BakeReply }
  | { type: 'progress'; label: string; value: number }
  | { type: 'exported'; parts: Uint8Array[]; size: number }
  | { type: 'error'; message: string; context?: string };
