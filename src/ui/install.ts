// Writing skins.scd into the game folder.
// Chromium browsers can do this directly (File System Access API), but never
// under C:\Program Files or C:\Program Files (x86): Chrome blocks those folders
// for websites, and that is where Steam puts the game by default. So the
// download plus a manual copy is the main path, direct install the extra.
// units.scd itself is always opened with a plain file input, which has no
// such block.
import { ZipReader } from '../lib/zip';
import { MANIFEST, PackManifest, emptySkinsScd } from '../lib/pack';

export const FA_PATH_HINT = 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Supreme Commander Forged Alliance\\gamedata';

type DirPickerWindow = Window & { showDirectoryPicker?: (o?: { id?: string; mode?: 'read' | 'readwrite'; startIn?: string }) => Promise<FileSystemDirectoryHandle> };

export const canUseFolders = () => typeof (window as DirPickerWindow).showDirectoryPicker === 'function';

/** Asks for the Forged Alliance folder (or its gamedata folder) and returns gamedata. */
export async function pickGameFolder(): Promise<FileSystemDirectoryHandle> {
  const dir = await (window as DirPickerWindow).showDirectoryPicker!({ id: 'fa-gamedata', mode: 'readwrite' });
  if (await hasFile(dir, 'units.scd')) return dir;
  try {
    const gd = await dir.getDirectoryHandle('gamedata');
    if (await hasFile(gd, 'units.scd')) return gd;
  } catch { /* not there */ }
  throw new Error('That folder has no units.scd. Pick the Forged Alliance install folder or its "gamedata" folder.');
}

async function hasFile(dir: FileSystemDirectoryHandle, name: string) {
  try { await dir.getFileHandle(name); return true; } catch { return false; }
}

type PermHandle = FileSystemDirectoryHandle & {
  queryPermission?: (o: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (o: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>;
};

export async function ensurePermission(dir: FileSystemDirectoryHandle, mode: 'read' | 'readwrite' = 'readwrite'): Promise<boolean> {
  const h = dir as PermHandle;
  if (!h.queryPermission) return true;
  if ((await h.queryPermission({ mode })) === 'granted') return true;
  return (await h.requestPermission?.({ mode })) === 'granted';
}

export async function hasPermission(dir: FileSystemDirectoryHandle, mode: 'read' | 'readwrite' = 'readwrite'): Promise<boolean> {
  const h = dir as PermHandle;
  if (!h.queryPermission) return true;
  try { return (await h.queryPermission({ mode })) === 'granted'; } catch { return false; }
}

export interface InstalledState { kind: 'stock' | 'acuskins' | 'other' | 'missing'; manifest?: PackManifest; size: number }

export async function readInstalled(dir: FileSystemDirectoryHandle): Promise<InstalledState> {
  let file: File;
  try { file = await (await dir.getFileHandle('skins.scd')).getFile(); } catch { return { kind: 'missing', size: 0 }; }
  try {
    const z = await ZipReader.open(file);
    const m = z.find(MANIFEST);
    if (m) return { kind: 'acuskins', manifest: JSON.parse(new TextDecoder().decode(await z.read(m))), size: file.size };
    const realFiles = z.entries.filter((e) => !e.name.endsWith('/'));
    return { kind: realFiles.length ? 'other' : 'stock', size: file.size };
  } catch {
    return { kind: 'other', size: file.size };
  }
}

async function writeFile(dir: FileSystemDirectoryHandle, name: string, parts: BlobPart[]) {
  const fh = await dir.getFileHandle(name, { create: true });
  const w = await fh.createWritable();
  await w.write(new Blob(parts));
  await w.close();
}

/** Writes skins.scd. A skins.scd that is neither stock nor ours is backed up first. */
export async function installPack(dir: FileSystemDirectoryHandle, parts: Uint8Array[]): Promise<string | null> {
  const cur = await readInstalled(dir);
  let backup: string | null = null;
  if (cur.kind === 'other') {
    const f = await (await dir.getFileHandle('skins.scd')).getFile();
    backup = 'skins.scd.backup';
    await writeFile(dir, backup, [await f.arrayBuffer()]);
  }
  await writeFile(dir, 'skins.scd', parts as BlobPart[]);
  return backup;
}

export async function uninstallPack(dir: FileSystemDirectoryHandle) {
  await writeFile(dir, 'skins.scd', emptySkinsScd() as BlobPart[]);
}

export function downloadParts(parts: BlobPart[], name: string, type = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob(parts, { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 20000);
}
