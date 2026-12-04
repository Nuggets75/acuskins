// Builds the skins.scd archive the game loads. It replaces the stock (empty)
// skins.scd in FA's gamedata folder; FAF mounts it before units.scd, so files
// in it override the stock ACU files.
import { encodeDDS, mipChain, RGBAImage } from './dds';
import { writeScm } from './scm';
import { writeStoredZip, ZipInput } from './zip';
import type { BakeResult, LodBase } from './bake';
import type { FactionKey } from './acu';

export const MANIFEST = 'acuskins.json';

export interface PackManifest {
  app: 'acuskins';
  version: 1;
  created: string;
  factions: Partial<Record<FactionKey, { name: string; preset?: string }>>;
}

export function lodFiles(base: LodBase, res: BakeResult): ZipInput[] {
  const src = base.src;
  const enc = (img: RGBAImage, f: 'DXT1' | 'DXT5') => encodeDDS(mipChain(img), f);
  // files FAF ships itself would never be loaded from skins.scd, so they are left out
  const files: ZipInput[] = [
    ...(base.lock.mesh ? [] : [{ name: src.scmName, data: writeScm(res.mesh) }]),
    { name: src.albedoName, data: enc(res.albedo, src.formats.albedo === 'DXT1' && !base.shading.tcInAlbedoAlpha ? 'DXT1' : 'DXT5') },
    ...(base.lock.spec ? [] : [{ name: src.specName, data: enc(res.spec, 'DXT5') }]),
    { name: src.normalsName, data: enc(res.normals, 'DXT5') },
  ];
  for (const e of res.extra) files.push({ name: e.name, data: enc(e.image, e.format) });
  return files;
}

export function buildArchive(files: ZipInput[], manifest: PackManifest): Uint8Array[] {
  const all: ZipInput[] = [
    { name: 'skins/', data: new Uint8Array(0) },
    { name: MANIFEST, data: new TextEncoder().encode(JSON.stringify(manifest, null, 2)) },
    ...files,
  ];
  return writeStoredZip(all);
}

/**
 * The stock skins.scd, byte for byte: a zip holding nothing but an empty
 * "skins/" folder entry (271 bytes). Used to restore the original.
 */
const STOCK_SKINS_HEX = '504b03040a00000000004054de3a00000000000000000000000006009000736b696e732f53447b00f4000000000800b17c61b0636460691061606030006210f0016246563093551448cd4c6a49f5f2fe946a576a637e12288e4b8e91898181896105031b58ab0ac37f46799c6a41e63070ab80540ae0320fac864104620e23d850562110c50d722d501fb2188304441dd00d40c0aa002414406c6e092001548b260e0055540d0007874c4a4a874c4a4a874c4a4a504b0102170b0a00000000004054de3a000000000000000000000000060011000000000000001000ff4100000000736b696e732f53440400f40000005554050007874c4a4a504b0506000000000100010045000000b40000000000';

export function stockSkinsScd(): Uint8Array {
  const out = new Uint8Array(STOCK_SKINS_HEX.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(STOCK_SKINS_HEX.substr(i * 2, 2), 16);
  return out;
}

export function emptySkinsScd(): Uint8Array[] {
  return [stockSkinsScd()];
}
