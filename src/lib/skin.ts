// Skin document model. A skin is a non-destructive recipe (layers + parts)
// that is baked onto one faction's ACU. Everything is JSON-serialisable;
// images are referenced by id and stored in the skin's image table.
import type { BoneGroup, FactionKey } from './acu';

export type Finish = 'keep' | 'matte' | 'satin' | 'metal' | 'chrome' | 'glow' | 'team';

export const FINISHES: { id: Finish; name: string; hint: string }[] = [
  { id: 'keep', name: 'Original', hint: 'Keep the stock gloss and metal' },
  { id: 'matte', name: 'Matte', hint: 'Rough, no shine' },
  { id: 'satin', name: 'Satin', hint: 'Soft sheen' },
  { id: 'metal', name: 'Metal', hint: 'Polished metal' },
  { id: 'chrome', name: 'Chrome', hint: 'Mirror-like' },
  { id: 'glow', name: 'Glow', hint: 'Emits light (capped)' },
  { id: 'team', name: 'Team colour', hint: 'Shows the player colour' },
];

export type MaterialFilter = 'all' | 'light' | 'dark';

export interface MaskSpec {
  /** empty = everything */
  groups: BoneGroup[];
  /** explicit bones (in addition to groups) */
  bones: string[];
  side: 'both' | 'left' | 'right';
  material: MaterialFilter;
  /** paint over the stock team-colour areas too (they stay player coloured unless the finish changes them) */
  includeTeamColour: boolean;
  /** also affect added parts */
  includeParts: boolean;
  /** also affect the stock ACU */
  includeAcu: boolean;
}

export const defaultMask = (): MaskSpec => ({
  groups: [], bones: [], side: 'both', material: 'all', includeTeamColour: false, includeParts: false, includeAcu: true,
});

interface LayerBase {
  id: string;
  name: string;
  visible: boolean;
  opacity: number;
  mask: MaskSpec;
  finish: Finish;
  /** 0..1, only for glow finish */
  glow: number;
}

export interface FillLayer extends LayerBase {
  type: 'fill';
  color: string;
  /** 0 = flat colour, 1 = keep all of the stock shading detail */
  detail: number;
}

export type PatternKind = 'camo' | 'digital' | 'tiger' | 'zebra' | 'spots' | 'stripes' | 'hex' | 'checker' | 'carbon' | 'dots' | 'gradient' | 'noise' | 'scales' | 'flames';

export const PATTERNS: { id: PatternKind; name: string; colors: number }[] = [
  { id: 'camo', name: 'Camouflage', colors: 4 },
  { id: 'digital', name: 'Digital camo', colors: 4 },
  { id: 'tiger', name: 'Tiger stripes', colors: 2 },
  { id: 'zebra', name: 'Zebra', colors: 2 },
  { id: 'spots', name: 'Leopard spots', colors: 3 },
  { id: 'stripes', name: 'Stripes', colors: 2 },
  { id: 'hex', name: 'Hex grid', colors: 2 },
  { id: 'checker', name: 'Checker', colors: 2 },
  { id: 'carbon', name: 'Carbon fibre', colors: 2 },
  { id: 'dots', name: 'Polka dots', colors: 2 },
  { id: 'scales', name: 'Scales', colors: 2 },
  { id: 'flames', name: 'Flames', colors: 3 },
  { id: 'gradient', name: 'Gradient', colors: 2 },
  { id: 'noise', name: 'Weathering', colors: 2 },
];

export interface PatternLayer extends LayerBase {
  type: 'pattern';
  pattern: PatternKind;
  colors: string[];
  scale: number;
  angle: number;
  seed: number;
  detail: number;
  /** 0..1 balance between the colours */
  balance: number;
  /** pattern colours that are see-through (index list) */
  transparent: number[];
}

export interface DecalLayer extends LayerBase {
  type: 'decal';
  imageId: string;
  /** model space */
  position: [number, number, number];
  normal: [number, number, number];
  up: [number, number, number];
  /** width in model units */
  size: number;
  aspect: number;
  rotation: number;
  mirror: boolean;
  /** recolour the image with a single colour */
  tint: string | null;
  detail: number;
}

export interface Stroke {
  color: string;
  finish: Finish;
  glow: number;
  radius: number;
  hardness: number;
  opacity: number;
  erase: boolean;
  /** flat list x,y,z,nx,ny,nz per point (model space) */
  points: number[];
  /** also paint the mirrored stroke (x -> -x) */
  mirror: boolean;
}

export interface PaintLayer extends LayerBase {
  type: 'paint';
  strokes: Stroke[];
  detail: number;
}

export type Layer = FillLayer | PatternLayer | DecalLayer | PaintLayer;

// ---------------------------------------------------------------------------
// Parts

export type AnchorId = 'headTop' | 'face' | 'back' | 'pelvisBack' | 'chest' | 'leftShoulder' | 'rightShoulder' | 'leftHand' | 'rightHand' | 'neck' | 'bone';

export interface PartSlot {
  color: string;
  finish: Finish;
  glow: number;
}

export interface Part {
  id: string;
  name: string;
  visible: boolean;
  /** builtin shape id or 'mesh' for an imported model */
  shape: string;
  meshId?: string;
  anchor: AnchorId;
  /** used when anchor === 'bone' (or overrides the anchor's bone) */
  bone?: string;
  offset: [number, number, number];
  /** euler degrees XYZ */
  rotation: [number, number, number];
  scale: number;
  stretch: [number, number, number];
  slots: PartSlot[];
  /** shape parameters (builtin generators) */
  params: Record<string, number>;
  /** mirror copy on the other side (x -> -x, Left <-> Right bones) */
  mirror: boolean;
  /** imported mesh keeps its own texture */
  useTexture: boolean;
}

export interface MeshAsset {
  id: string;
  name: string;
  positions: number[];
  normals: number[];
  uvs: number[];
  indices: number[];
  /** image id of the model's own texture, if any */
  textureId?: string;
}

export interface ImageAsset {
  id: string;
  name: string;
  /** data URL (png/jpg/svg) */
  src: string;
}

export interface Skin {
  format: 'acuskin';
  version: 1;
  id: string;
  name: string;
  faction: FactionKey;
  preset?: string;
  /** multiplies the size of every part (default 1) */
  partScale?: number;
  layers: Layer[];
  parts: Part[];
  images: ImageAsset[];
  meshes: MeshAsset[];
}

export function uid(prefix = ''): string {
  return prefix + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
}

export function emptySkin(faction: FactionKey, name = 'My skin'): Skin {
  return { format: 'acuskin', version: 1, id: uid('s'), name, faction, layers: [], parts: [], images: [], meshes: [] };
}

export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const v = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6), 16);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
}

export function rgbToHex(r: number, g: number, b: number): string {
  const c = (x: number) => Math.max(0, Math.min(255, Math.round(x * 255))).toString(16).padStart(2, '0');
  return '#' + c(r) + c(g) + c(b);
}

export function cloneSkin(s: Skin): Skin {
  return JSON.parse(JSON.stringify(s));
}
