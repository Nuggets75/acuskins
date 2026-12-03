import React, { useEffect, useState } from 'react';
import { useStore, store, toast } from './store';
import { engine, refreshInstalled } from './actions';
import { FACTIONS, type FactionKey } from '../lib/acu';
import { canUseFolders, pickGameFolder, ensurePermission, installPack, uninstallPack, downloadParts, FA_PATH_HINT, type InstalledState } from './install';
import { stockSkinsScd } from '../lib/pack';
import { kvSet } from './persist';
import { Icon } from './icons';

export function downloadStockSkins() {
  downloadParts([stockSkinsScd() as BlobPart], 'skins.scd');
}

export function ExportDialog() {
  const pack = useStore((s) => s.pack);
  const available = useStore((s) => s.available);
  const gameDir = useStore((s) => s.gameDir);
  const [include, setInclude] = useState<Record<string, boolean>>(() => Object.fromEntries(available.map((f) => [f, !!pack[f]])));
  const [progress, setProgress] = useState<{ label: string; value: number } | null>(null);
  const [built, setBuilt] = useState<{ parts: Uint8Array[]; size: number } | null>(null);
  const [installed, setInstalled] = useState<InstalledState | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const close = () => store.set({ exportOpen: false });
  const chosen = available.filter((f) => include[f] && pack[f]) as FactionKey[];

  useEffect(() => { refreshInstalled().then(setInstalled); }, [gameDir]);

  const build = async () => {
    setBuilt(null); setDone(null);
    setProgress({ label: 'Starting', value: 0 });
    try {
      const r = await engine.export(chosen.map((f) => ({ faction: f, skin: pack[f]! })), (label, value) => setProgress({ label, value }));
      setBuilt(r);
      return r;
    } catch (e) {
      toast('Build failed: ' + (e as Error).message, 'error');
      return null;
    } finally {
      setProgress(null);
    }
  };

  const install = async () => {
    let dir = gameDir;
    try {
      if (!dir) {
        dir = await pickGameFolder();
        await kvSet('gameDir', dir);
        store.set({ gameDir: dir });
      }
      if (!(await ensurePermission(dir))) throw new Error('No permission to write to the game folder');
      const r = built ?? (await build());
      if (!r) return;
      const backup = await installPack(dir, r.parts);
      setDone(`Installed into ${dir.name}.${backup ? ` Your previous skins.scd was saved as ${backup}.` : ''} Start a game and look at your commander.`);
      setInstalled(await refreshInstalled());
    } catch (e) {
      if ((e as Error).name !== 'AbortError') toast((e as Error).message, 'error');
    }
  };

  const uninstall = async () => {
    if (!gameDir) return;
    try {
      if (!(await ensurePermission(gameDir))) return;
      await uninstallPack(gameDir);
      setDone('The original skins.scd is back. All ACUs look stock again.');
      setInstalled(await refreshInstalled());
    } catch (e) { toast((e as Error).message, 'error'); }
  };

  const download = async () => {
    const r = built ?? (await build());
    if (r) downloadParts(r.parts as BlobPart[], 'skins.scd');
  };

  return (
    <div className="modal-back" onClick={close}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <header><h2>Install in game</h2><button className="icon-btn" onClick={close}><Icon.x /></button></header>
        <div className="modal-body">
          <p className="muted">Your skins are packed into one <b>skins.scd</b> file that replaces the empty stock one in the game's gamedata folder. Only you see them, on every ACU of that faction, including enemies'.</p>
          <div className="export-list">
            {available.map((f) => (
              <label key={f} className={'export-row' + (pack[f] ? '' : ' disabled')}>
                <input type="checkbox" disabled={!pack[f]} checked={!!include[f] && !!pack[f]} onChange={(e) => { setInclude({ ...include, [f]: e.target.checked }); setBuilt(null); }} />
                <span className="dot" style={{ background: FACTIONS[f].color }} />
                <span className="fname">{FACTIONS[f].name}</span>
                <span className="muted">{pack[f] ? pack[f]!.name : 'stock (no skin)'}</span>
              </label>
            ))}
          </div>
          {installed && (
            <p className="small muted">
              Currently in the game folder: {installed.kind === 'acuskins' ? `ACU Skins pack (${Object.entries(installed.manifest?.factions ?? {}).map(([f, v]) => `${FACTIONS[f as FactionKey]?.name}: ${v?.name}`).join(', ') || 'empty'})` : installed.kind === 'stock' ? 'the original skins.scd' : installed.kind === 'missing' ? 'no skins.scd (it was deleted)' : 'a skins.scd from somewhere else (it will be backed up)'}
            </p>
          )}
          {progress && (
            <div className="progress"><div className="bar" style={{ width: `${Math.round(progress.value * 100)}%` }} /><span>{progress.label}</span></div>
          )}
          {done && <div className="success"><Icon.check /> {done}</div>}
          <div className="export-actions">
            {canUseFolders() && (
              <button className="primary big" disabled={!chosen.length || !!progress} onClick={install}>
                <Icon.sparkle /> {gameDir ? 'Install into game folder' : 'Choose game folder and install'}
              </button>
            )}
            <button className="big" disabled={!chosen.length || !!progress} onClick={download}><Icon.download /> Download skins.scd{built ? ` (${(built.size / 1e6).toFixed(1)} MB)` : ''}</button>
          </div>
          <details className="manual" open={!canUseFolders()}>
            <summary>Manual install</summary>
            <ol>
              <li>Open <code>{FA_PATH_HINT}</code></li>
              <li>Replace <b>skins.scd</b> there with the downloaded file.</li>
              <li>Start a game. To remove the skins, put the original skins.scd back (button below), or use Steam's "Verify integrity of game files".</li>
            </ol>
          </details>
          <div className="restore">
            <span className="muted small">Deleted or overwrote skins.scd by accident?</span>
            <button onClick={downloadStockSkins}><Icon.download /> Original skins.scd</button>
            {gameDir && installed?.kind !== 'stock' && <button onClick={uninstall}><Icon.reset /> Restore original in game folder</button>}
          </div>
        </div>
      </div>
    </div>
  );
}
