// Static facts about the four ACUs (verified against units.scd and the FAF
// blueprints / unit scripts) plus asset loading from a units.scd archive.
import { ZipReader, writeStoredZip, type ZipInput } from './zip';
import { decodeDDS, RGBAImage } from './dds';
import { readScm, ScmMesh } from './scm';
import { readSca, ScaAnim } from './sca';

export type FactionKey = 'uef' | 'aeon' | 'cybran' | 'seraphim';

export interface UpgradeOption { id: string; name: string; show: string[]; hide: string[] }
export interface UpgradeSlot { id: 'LCH' | 'RCH' | 'Back'; name: string; options: UpgradeOption[] }

export interface FactionDef {
  key: FactionKey;
  id: string;
  name: string;
  shader: FactionKey;
  uniformScale: number;
  walk: string;
  walkRate: number;
  /** bones the unit script hides in OnCreate (HideBone(bone, true)) */
  defaultHidden: string[];
  slots: UpgradeSlot[];
  /** bone whose top we treat as the head for hats */
  headBone: string;
  color: string;
  /** mesh LODs the blueprint actually uses (Seraphim: only the close-up model) */
  lods: 1 | 2;
}

const opt = (id: string, name: string, show: string[] = [], hide: string[] = []): UpgradeOption => ({ id, name, show, hide });

export const FACTIONS: Record<FactionKey, FactionDef> = {
  uef: {
    key: 'uef', id: 'UEL0001', name: 'UEF', shader: 'uef', uniformScale: 0.105,
    walk: 'uel0001_a001.sca', walkRate: 1.7,
    defaultHidden: ['Right_Upgrade', 'Left_Upgrade', 'Back_Upgrade_B01'],
    headBone: 'Head', color: '#3b82f6', lods: 2,
    slots: [
      { id: 'LCH', name: 'Left arm', options: [
        opt('AdvancedEngineering', 'Tech 2 Engineering Suite', ['Left_Upgrade']),
        opt('T3Engineering', 'Tech 3 Engineering Suite', ['Left_Upgrade']),
        opt('DamageStabilization', 'Nano-Repair System', ['Left_Upgrade']),
        opt('Teleporter', 'Personal Teleporter', ['Left_Upgrade']),
      ] },
      { id: 'RCH', name: 'Right arm', options: [
        opt('HeavyAntiMatterCannon', 'Zephyr Amplifier (gun)', ['Right_Upgrade']),
        opt('ResourceAllocation', 'Resource Allocation System', ['Right_Upgrade']),
      ] },
      { id: 'Back', name: 'Back', options: [
        opt('Shield', 'Personal Shield Generator', ['Back_Upgrade_B01']),
        opt('ShieldGeneratorField', 'Shield Generator Field', ['Back_Upgrade_B01']),
        opt('TacticalMissile', 'Tactical Missile Launcher', ['Back_Upgrade_B01']),
        opt('TacticalNukeMissile', 'Billy Nuke Launcher', ['Back_Upgrade_B01']),
        opt('LeftPod', 'Shoulder Drone', ['Back_Upgrade_B01']),
      ] },
    ],
  },
  aeon: {
    key: 'aeon', id: 'UAL0001', name: 'Aeon', shader: 'aeon', uniformScale: 0.018,
    walk: 'ual0001_awalk.sca', walkRate: 2.5,
    defaultHidden: ['Back_Upgrade', 'Right_Upgrade', 'Left_Upgrade'],
    headBone: 'Head', color: '#22c55e', lods: 2,
    slots: [
      { id: 'LCH', name: 'Left arm', options: [
        opt('AdvancedEngineering', 'Tech 2 Engineering Suite', ['Left_Upgrade']),
        opt('T3Engineering', 'Tech 3 Engineering Suite', ['Left_Upgrade']),
        opt('CrysalisBeam', 'Enhanced Quantum Disruptor', ['Left_Upgrade']),
        opt('FAF_CrysalisBeamAdvanced', 'Advanced Quantum Disruptor', ['Left_Upgrade']),
      ] },
      { id: 'RCH', name: 'Right arm', options: [
        opt('HeatSink', 'Quantum Accelerator', ['Right_Upgrade']),
        opt('EnhancedSensors', 'Enhanced Sensor System', ['Right_Upgrade']),
      ] },
      { id: 'Back', name: 'Back', options: [
        opt('Shield', 'Personal Shield Generator', ['Back_Upgrade']),
        opt('ShieldHeavy', 'Heavy Personal Shield Generator', ['Back_Upgrade']),
        opt('ResourceAllocation', 'Resource Allocation System', ['Back_Upgrade']),
        opt('ResourceAllocationAdvanced', 'Advanced Resource Allocation', ['Back_Upgrade']),
        opt('ChronoDampener', 'Chrono Dampener', ['Back_Upgrade']),
        opt('Teleporter', 'Personal Teleporter', ['Back_Upgrade']),
      ] },
    ],
  },
  cybran: {
    key: 'cybran', id: 'URL0001', name: 'Cybran', shader: 'cybran', uniformScale: 0.16,
    walk: 'url0001_awalk02.sca', walkRate: 1.45,
    defaultHidden: ['Back_Upgrade', 'Right_Upgrade'],
    headBone: 'Head', color: '#ef4444', lods: 2,
    slots: [
      { id: 'LCH', name: 'Left arm', options: [
        opt('AdvancedEngineering', 'Tech 2 Engineering Suite', ['Right_Upgrade']),
        opt('T3Engineering', 'Tech 3 Engineering Suite', ['Right_Upgrade']),
        opt('CoolingUpgrade', 'Microwave Accelerator', ['Right_Upgrade']),
      ] },
      { id: 'RCH', name: 'Chest', options: [
        opt('MicrowaveLaserGenerator', 'Microwave Laser Generator', [], ['Chest_Right', 'Chest_Left']),
        opt('NaniteTorpedoTube', 'Nanite Torpedo Launcher', [], ['Chest_Right', 'Chest_Left']),
      ] },
      { id: 'Back', name: 'Back', options: [
        opt('ResourceAllocation', 'Resource Allocation System', ['Back_Upgrade']),
        opt('StealthGenerator', 'Personal Stealth Generator', ['Back_Upgrade']),
        opt('FAF_SelfRepairSystem', 'Nano-Repair System', ['Back_Upgrade']),
        opt('CloakingGenerator', 'Personal Cloaking Generator', ['Back_Upgrade']),
        opt('Teleporter', 'Personal Teleporter', ['Back_Upgrade']),
      ] },
    ],
  },
  seraphim: {
    key: 'seraphim', id: 'XSL0001', name: 'Seraphim', shader: 'seraphim', uniformScale: 0.05,
    walk: 'xsl0001_awalk.sca', walkRate: 1.1,
    // Left_Upgrade_Amplifier only exists in FAF's own Seraphim mesh (see faf.ts)
    defaultHidden: ['Back_Upgrade', 'Right_Upgrade', 'Left_Upgrade', 'Left_Upgrade_Amplifier'],
    headBone: 'Torso', color: '#eab308', lods: 1,
    slots: [
      { id: 'LCH', name: 'Left arm', options: [
        opt('AdvancedEngineering', 'Tech 2 Engineering Suite', ['Left_Upgrade']),
        opt('T3Engineering', 'Tech 3 Engineering Suite', ['Left_Upgrade']),
        opt('RegenAura', 'Restoration Field', ['Left_Upgrade']),
        opt('AdvancedRegenAura', 'Rapid Restoration Field', ['Left_Upgrade']),
        opt('BlastAttack', 'Refracting Chronotron Amplifier', ['Left_Upgrade_Amplifier']),
      ] },
      { id: 'RCH', name: 'Right arm', options: [
        opt('RateOfFire', 'Chronotron Accelerator', ['Right_Upgrade']),
        opt('ResourceAllocation', 'Resource Allocation System', ['Right_Upgrade']),
        opt('ResourceAllocationAdvanced', 'Advanced Resource Allocation', ['Right_Upgrade']),
      ] },
      { id: 'Back', name: 'Back', options: [
        opt('DamageStabilization', 'Nano-Repair System', ['Back_Upgrade']),
        opt('DamageStabilizationAdvanced', 'Enhanced Nano-Repair System', ['Back_Upgrade']),
        opt('Missile', 'Tactical Missile Launcher', ['Back_Upgrade']),
        opt('Teleporter', 'Personal Teleporter', ['Back_Upgrade']),
      ] },
    ],
  },
};

export const FACTION_KEYS: FactionKey[] = ['uef', 'aeon', 'cybran', 'seraphim'];

/** Selected option id per slot ('' = none). */
export type UpgradeState = Partial<Record<UpgradeSlot['id'], string>>;

/** Set of bone names that are hidden (the bone and its whole subtree). */
export function hiddenRoots(def: FactionDef, ups: UpgradeState): Set<string> {
  const hidden = new Set(def.defaultHidden);
  for (const slot of def.slots) {
    const o = slot.options.find((x) => x.id === ups[slot.id]);
    if (!o) continue;
    o.show.forEach((b) => hidden.delete(b));
    o.hide.forEach((b) => hidden.add(b));
  }
  return hidden;
}

export function boneVisibility(mesh: ScmMesh, hidden: Set<string>): boolean[] {
  const vis: boolean[] = [];
  mesh.bones.forEach((b, i) => {
    const parentVisible = b.parent < 0 ? true : vis[b.parent];
    vis[i] = parentVisible && !hidden.has(b.name);
  });
  return vis;
}

/** Bones that can be hidden by some upgrade state (the bone and its subtree). */
export function hideableBones(def: FactionDef, mesh: ScmMesh): Set<number> {
  const roots = new Set<string>(def.defaultHidden);
  def.slots.forEach((s) => s.options.forEach((o) => o.hide.forEach((b) => roots.add(b))));
  const out = new Set<number>();
  mesh.bones.forEach((b, i) => {
    if (roots.has(b.name) || (b.parent >= 0 && out.has(b.parent))) out.add(i);
  });
  return out;
}

// ---------------------------------------------------------------------------
// Semantic bone groups

export type BoneGroup = 'head' | 'torso' | 'arms' | 'weapons' | 'legs' | 'feet' | 'upgrades';
export const BONE_GROUPS: { id: BoneGroup; name: string }[] = [
  { id: 'head', name: 'Head' },
  { id: 'torso', name: 'Torso' },
  { id: 'arms', name: 'Arms' },
  { id: 'weapons', name: 'Guns' },
  { id: 'legs', name: 'Legs' },
  { id: 'feet', name: 'Feet' },
  { id: 'upgrades', name: 'Upgrades' },
];

export function boneGroup(name: string, def: FactionDef): BoneGroup {
  if (/upgrade/i.test(name)) return 'upgrades';
  if (/^head$/i.test(name)) return 'head';
  if (/(foot|ankle)/i.test(name)) return 'feet';
  if (/leg_/i.test(name)) return 'legs';
  if (/(barrel|turret|muzzle)/i.test(name)) return 'weapons';
  if (/arm_/i.test(name)) return 'arms';
  return 'torso';
}

export type Side = 'left' | 'right' | 'center';
export function boneSide(name: string): Side {
  if (/(^|_)left/i.test(name)) return 'left';
  if (/(^|_)right/i.test(name)) return 'right';
  return 'center';
}

export function mirrorBoneName(name: string): string {
  if (/left/i.test(name)) return name.replace(/Left/g, 'Right').replace(/left/g, 'right');
  if (/right/i.test(name)) return name.replace(/Right/g, 'Left').replace(/right/g, 'left');
  return name;
}

// ---------------------------------------------------------------------------
// Asset loading

export interface LodAsset {
  scmName: string;
  mesh: ScmMesh;
  albedoName: string;
  specName: string;
  normalsName: string;
  albedo: RGBAImage;
  spec: RGBAImage;
  normals: RGBAImage;
  /** extra textures drawn with this mesh's UVs (PhaseShield normals) */
  extra: { name: string; image: RGBAImage; format: 'DXT1' | 'DXT5' }[];
  formats: { albedo: 'DXT1' | 'DXT5'; spec: 'DXT1' | 'DXT5'; normals: 'DXT1' | 'DXT5' };
}

export interface AcuAsset {
  def: FactionDef;
  lods: [LodAsset, LodAsset];
  walk?: ScaAnim;
}

function fmt(buf: Uint8Array): 'DXT1' | 'DXT5' {
  const f = String.fromCharCode(buf[84], buf[85], buf[86], buf[87]);
  return f === 'DXT1' ? 'DXT1' : 'DXT5';
}

/** Every file loadAcu reads for one faction, relative to units/<id>/.
 *  The browser cache of game files is built from this list too. */
export function acuFiles(key: FactionKey) {
  const def = FACTIONS[key];
  const id = def.id.toLowerCase();
  return {
    dir: `units/${id}/`,
    lod0: { scm: `${id}_lod0.scm`, albedo: `${id}_albedo.dds`, spec: `${id}_specteam.dds`, normals: `${id}_normalsts.dds`, extra: [`${id}_normals.dds`] },
    lod1: { scm: `${id}_lod1.scm`, albedo: `${id}_lod1_albedo.dds`, spec: `${id}_lod1_specteam.dds`, normals: `${id}_lod1_normalsts.dds`, extra: [] as string[] },
    walk: def.walk,
  };
}

export function acuFileList(key: FactionKey): string[] {
  const f = acuFiles(key);
  const names = [f.walk];
  for (const l of [f.lod0, f.lod1]) names.push(l.scm, l.albedo, l.spec, l.normals, ...l.extra);
  return names.map((n) => f.dir + n);
}

export async function loadAcu(zip: ZipReader, key: FactionKey): Promise<AcuAsset> {
  const def = FACTIONS[key];
  const files = acuFiles(key);
  const dir = files.dir;
  const entry = (n: string) => {
    const e = zip.find(dir + n);
    if (!e) throw new Error(`units.scd is missing ${def.id}/${n}`);
    return e;
  };
  const lod = async (l: typeof files.lod0): Promise<LodAsset> => {
    const scmE = entry(l.scm);
    const albE = entry(l.albedo);
    const spE = entry(l.spec);
    const nE = entry(l.normals);
    const [scmB, albB, spB, nB] = await Promise.all([zip.read(scmE), zip.read(albE), zip.read(spE), zip.read(nE)]);
    const extra: LodAsset['extra'] = [];
    for (const n of l.extra) {
      const e = zip.find(dir + n);
      if (!e) continue;
      const b = await zip.read(e);
      extra.push({ name: e.name, image: decodeDDS(b), format: fmt(b) });
    }
    return {
      scmName: scmE.name, mesh: readScm(scmB),
      albedoName: albE.name, specName: spE.name, normalsName: nE.name,
      albedo: decodeDDS(albB), spec: decodeDDS(spB), normals: decodeDDS(nB),
      extra,
      formats: { albedo: fmt(albB), spec: fmt(spB), normals: fmt(nB) },
    };
  };
  const lod0 = await lod(files.lod0);
  const lod1 = await lod(files.lod1);
  let walk: ScaAnim | undefined;
  const we = zip.find(dir + files.walk);
  if (we) walk = readSca(await zip.read(we));
  return { def, lods: [lod0, lod1], walk };
}

/** Marker entry of a cache archive built by buildAcuCache. */
export const CACHE_MARKER = 'acuskins-cache.json';
/** Bump when acuFileList changes, so old browser caches are rebuilt. */
export const CACHE_VERSION = 1;

export function hasAcu(zip: ZipReader, key: FactionKey): boolean {
  return !!zip.find(acuFiles(key).dir + acuFiles(key).lod0.scm);
}

/** Copies just the ACU files out of units.scd (about 20 MB of 1.1 GB) into a
 *  small archive the browser can keep, with original entry names. */
export async function buildAcuCache(zip: ZipReader, factions: FactionKey[]): Promise<Uint8Array[]> {
  const files: ZipInput[] = [{ name: CACHE_MARKER, data: new TextEncoder().encode(JSON.stringify({ version: CACHE_VERSION, factions })) }];
  for (const f of factions) {
    for (const path of acuFileList(f)) {
      const e = zip.find(path);
      if (e) files.push({ name: e.name, data: await zip.read(e) });
    }
  }
  return writeStoredZip(files);
}
