import React, { useEffect, useRef, useState } from 'react';
import { useStore, store } from './store';
import { openFile, openCached } from './actions';
import { FA_PATH_HINT } from './install';
import { PathBox } from './controls';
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
  const [checking, setChecking] = useState(true);
  const input = useRef<HTMLInputElement>(null);
  // ACU files kept from an earlier visit: straight into the editor
  useEffect(() => { openCached().finally(() => setChecking(false)); }, []);
  const busy = phase === 'opening' || checking;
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
            <p className="hint">The ACU models come from your own game install. Pick <b>units.scd</b> once; the site keeps the ACU files from it (about 20 MB) in this browser, so next time it opens straight away.</p>
            <ol className="steps">
              <li>Click <b>Choose units.scd</b> below.</li>
              <li>Paste this into the address bar of the file dialog and press Enter:
                <PathBox path={FA_PATH_HINT} />
                Game in another Steam library? In Steam, right-click Forged Alliance, Manage, Browse local files, then open <b>gamedata</b>.</li>
              <li>Select <b>units.scd</b>.</li>
            </ol>
            <div className="load-actions">
              <button className="primary big" onClick={() => input.current?.click()}><Icon.file size={18} /> Choose units.scd</button>
              <input ref={input} type="file" accept=".scd" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) openFile(f); }} />
            </div>
            <p className="hint">You can also drag units.scd onto this page.</p>
            {error && <div className="error-box"><Icon.warn /> {error}</div>}
          </>
        )}
        <p className="fine">Everything runs in your browser. No game files or skins are uploaded anywhere.</p>
        <p className="fine">Deleted or overwrote skins.scd by accident? <a href="#" onClick={(e) => { e.preventDefault(); downloadStockSkins(); }}>Download the original skins.scd</a> and put it back into the gamedata folder.</p>
      </div>
    </div>
  );
}
