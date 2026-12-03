// Constructors with sensible defaults for layers and parts.
import type { BoneGroup } from './acu';
import { PART_BY_ID, defaultParams } from './parts/library';
import {
  defaultMask, uid, type DecalLayer, type FillLayer, type Finish, type MaskSpec, type PaintLayer, type Part, type PatternKind, type PatternLayer,
} from './skin';

export function mask(p: Partial<MaskSpec> = {}): MaskSpec {
  return { ...defaultMask(), ...p };
}

export function fill(name: string, color: string, finish: Finish, o: Partial<FillLayer> & { groups?: BoneGroup[]; m?: Partial<MaskSpec> } = {}): FillLayer {
  const { groups, m, ...rest } = o;
  return {
    id: uid('l'), type: 'fill', name, visible: true, opacity: 1, finish, glow: 0.5, color, detail: 0.6,
    mask: mask({ ...(groups ? { groups } : {}), ...(m ?? {}) }), ...rest,
  };
}

export function pattern(name: string, kind: PatternKind, colors: string[], finish: Finish, o: Partial<PatternLayer> & { groups?: BoneGroup[]; m?: Partial<MaskSpec> } = {}): PatternLayer {
  const { groups, m, ...rest } = o;
  return {
    id: uid('l'), type: 'pattern', name, visible: true, opacity: 1, finish, glow: 0.5, pattern: kind, colors,
    scale: 1, angle: 0, seed: Math.floor(Math.random() * 1000), detail: 0.5, balance: 0.5, transparent: [],
    mask: mask({ ...(groups ? { groups } : {}), ...(m ?? {}) }), ...rest,
  };
}

export function decal(name: string, imageId: string, at: { pos: [number, number, number]; normal: [number, number, number]; size: number }, o: Partial<DecalLayer> = {}): DecalLayer {
  return {
    id: uid('l'), type: 'decal', name, visible: true, opacity: 1, finish: 'keep', glow: 0.5, imageId,
    position: at.pos, normal: at.normal, up: [0, 1, 0], size: at.size, aspect: 1, rotation: 0, mirror: false, tint: null, detail: 0.35,
    mask: mask({ includeTeamColour: true, includeParts: true }), ...o,
  };
}

export function paint(name = 'Paint'): PaintLayer {
  return {
    id: uid('l'), type: 'paint', name, visible: true, opacity: 1, finish: 'keep', glow: 0.5, strokes: [], detail: 0.45,
    mask: mask({ includeTeamColour: true, includeParts: true }),
  };
}

export function part(shape: string, o: Partial<Part> = {}): Part {
  const def = PART_BY_ID.get(shape);
  if (!def) throw new Error('unknown part ' + shape);
  return {
    id: uid('p'), name: def.name, visible: true, shape, anchor: def.anchor, offset: [0, 0, 0], rotation: [0, 0, 0], scale: 1, stretch: [1, 1, 1],
    slots: def.slots.map((s) => ({ ...s.slot })), params: defaultParams(def), mirror: false, useTexture: false, ...o,
  };
}
