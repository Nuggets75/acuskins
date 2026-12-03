import React, { useEffect, useRef, useState } from 'react';
import { useStore, store } from './store';
import { openFile, openGameFolder, reopenLastFolder, lastFolderName } from './actions';
import { canUseFolders, FA_PATH_HINT } from './install';
import { Editor } from './Editor';
import { Icon } from './icons';
import { downloadStockSkins } from './ExportDialog';

export function App() {
  const phase = useStore((s) => s.phase);
  const toast = useStore((s) => s.toast);
  return (
    <>
      {phase === 'editor' ? <Editor /> : <LoadScreen />}
      {toast && <div className={'toast ' + toast.kind} onClick={() => store.set({ toast: null })}>{toast.text}</div>}
    </>
  );
}

function LoadScreen() {
  const phase = useStore((s) => s.phase);
  const error = useStore((s) => s.error);
  const [drag, setDrag] = useState(false);
  const [last, setLast] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (canUseFolders()) lastFolderName().then(setLast); }, []);
  const busy = phase === 'opening';
  return (
    <div className={'load-screen' + (drag ? ' drag' : '')}
      onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files[0]; if (f) openFile(f); }}>
      <div className="load-card">
        <div className="brand big"><span className="brand-mark">ACU</span> Skins</div>
        <p className="lead">Design skins for your Supreme Commander commanders: colours, camo, decals, hand painting and add-on parts like hats and bunny ears. They show up in Forged Alliance Forever on your PC.</p>
        {busy ? (
          <div className="busy"><div className="spinner" />Reading the ACU models…</div>
        ) : (
          <>
            <div className="load-actions">
              {canUseFolders() && last && (
                <button className="primary big" onClick={() => reopenLastFolder().catch((e) => store.set({ error: e.message }))}>
                  <Icon.folder size={18} /> Continue with your game folder
                </button>
              )}
              {canUseFolders() && (
                <button className={last ? 'big' : 'primary big'} onClick={openGameFolder}>
                  <Icon.folder size={18} /> Open Forged Alliance folder
                </button>
              )}
              <button className="big" onClick={() => input.current?.click()}><Icon.file size={18} /> Choose units.scd</button>
              <input ref={input} type="file" accept=".scd,.zip" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) openFile(f); }} />
            </div>
            <p className="hint">The ACU models come from your own game install, from <b>units.scd</b> in:<br /><code>{FA_PATH_HINT}</code><br />
              {canUseFolders() ? 'Opening the folder lets the site install your skins with one click later.' : 'You can also drag units.scd onto this page.'}</p>
            {error && <div className="error-box"><Icon.warn /> {error}</div>}
          </>
        )}
        <p className="fine">Everything runs in your browser. No game files or skins are uploaded anywhere.</p>
        <p className="fine">Deleted or overwrote skins.scd by accident? <a href="#" onClick={(e) => { e.preventDefault(); downloadStockSkins(); }}>Download the original skins.scd</a> and put it back into the gamedata folder.</p>
      </div>
    </div>
  );
}
