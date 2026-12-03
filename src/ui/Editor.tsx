import React, { useEffect, useRef } from 'react';
import { useStore, store, undo, redo, editSkin } from './store';
import { selectFaction, saveSkinFile, loadSkinFile } from './actions';
import { FACTIONS } from '../lib/acu';
import { Icon } from './icons';
import { Viewport } from './Viewport';
import { PresetsPanel } from './PresetsPanel';
import { LayersPanel } from './LayersPanel';
import { PartsPanel } from './PartsPanel';
import { Properties } from './Properties';
import { ExportDialog } from './ExportDialog';

export function Editor() {
  const faction = useStore((s) => s.faction);
  const available = useStore((s) => s.available);
  const pack = useStore((s) => s.pack);
  const leftTab = useStore((s) => s.leftTab);
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const exportOpen = useStore((s) => s.exportOpen);
  const skin = pack[faction];
  const fileIn = useRef<HTMLInputElement>(null);
  const skinCount = Object.values(pack).filter(Boolean).length;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
      else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) { e.preventDefault(); redo(); }
      else if (e.key === 'Delete') {
        const sel = store.get().selection;
        if (!sel) return;
        editSkin((sk) => {
          if (sel.kind === 'layer') sk.layers = sk.layers.filter((l) => l.id !== sel.id);
          else sk.parts = sk.parts.filter((p) => p.id !== sel.id);
        });
        store.set({ selection: null, tool: 'orbit' });
      } else if (e.key === 'Escape') store.set({ tool: 'orbit' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="editor">
      <header className="topbar">
        <div className="brand"><span className="brand-mark">ACU</span> Skins</div>
        <nav className="faction-tabs">
          {available.map((f) => (
            <button key={f} className={'faction-tab' + (f === faction ? ' on' : '')} onClick={() => selectFaction(f)} style={{ ['--fc' as string]: FACTIONS[f].color }}>
              <span className="dot" />
              <span className="fname">{FACTIONS[f].name}</span>
              <span className="fskin">{pack[f] ? pack[f]!.name : 'Stock'}</span>
            </button>
          ))}
        </nav>
        <div className="topbar-actions">
          <button className="icon-btn" title="Undo (Ctrl+Z)" disabled={!canUndo} onClick={undo}><Icon.undo /></button>
          <button className="icon-btn" title="Redo (Ctrl+Y)" disabled={!canRedo} onClick={redo}><Icon.redo /></button>
          <span className="sep" />
          <button title="Open a .acuskin file" onClick={() => fileIn.current?.click()}><Icon.upload /> Open skin</button>
          <input ref={fileIn} type="file" accept=".acuskin,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) loadSkinFile(f); e.target.value = ''; }} />
          <button title="Save this skin as a file to share or keep" disabled={!skin} onClick={() => skin && saveSkinFile(skin)}><Icon.download /> Save skin</button>
          <button className="primary" disabled={!skinCount} onClick={() => store.set({ exportOpen: true })} title="Build skins.scd for the game">
            <Icon.sparkle /> Install in game{skinCount ? ` (${skinCount})` : ''}
          </button>
        </div>
      </header>
      <aside className="left">
        <div className="tabs">
          <button className={leftTab === 'presets' ? 'on' : ''} onClick={() => store.set({ leftTab: 'presets' })}><Icon.sparkle /> Presets</button>
          <button className={leftTab === 'layers' ? 'on' : ''} onClick={() => store.set({ leftTab: 'layers' })}><Icon.layers /> Layers{skin ? ` ${skin.layers.length}` : ''}</button>
          <button className={leftTab === 'parts' ? 'on' : ''} onClick={() => store.set({ leftTab: 'parts' })}><Icon.box /> Parts{skin ? ` ${skin.parts.length}` : ''}</button>
        </div>
        <div className="panel-scroll">
          {leftTab === 'presets' && <PresetsPanel />}
          {leftTab === 'layers' && <LayersPanel />}
          {leftTab === 'parts' && <PartsPanel />}
        </div>
      </aside>
      <main className="center"><Viewport /></main>
      <aside className="right"><Properties /></aside>
      {exportOpen && <ExportDialog />}
    </div>
  );
}
