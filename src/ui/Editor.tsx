import React, { useEffect, useRef } from 'react';
import { useStore, store, undo, redo } from './store';
import { selectFaction, saveSkinFile, loadSkinFile } from './actions';
import { FACTIONS } from '../lib/acu';
import { Icon } from './icons';
import { Viewport } from './Viewport';
import { PresetsPanel } from './PresetsPanel';
import { LayersPanel } from './LayersPanel';
import { PartsPanel } from './PartsPanel';
import { Properties } from './Properties';
import { ExportDialog } from './ExportDialog';
import { Shortcuts } from './Shortcuts';
import { installHotkeys } from './hotkeys';

export function Editor() {
  const faction = useStore((s) => s.faction);
  const available = useStore((s) => s.available);
  const pack = useStore((s) => s.pack);
  const leftTab = useStore((s) => s.leftTab);
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const exportOpen = useStore((s) => s.exportOpen);
  const helpOpen = useStore((s) => s.helpOpen);
  const panels = useStore((s) => s.panels);
  const skin = pack[faction];
  const fileIn = useRef<HTMLInputElement>(null);
  const skinCount = Object.values(pack).filter(Boolean).length;

  useEffect(() => installHotkeys(), []);

  return (
    <div className={'editor' + (panels.left ? '' : ' no-left') + (panels.right ? '' : ' no-right')}>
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
          <button className="icon-btn" title="Redo (Ctrl+Shift+Z)" disabled={!canRedo} onClick={redo}><Icon.redo /></button>
          <button className="icon-btn" title="Keyboard shortcuts (F1)" onClick={() => store.set({ helpOpen: true })}><Icon.keyboard /></button>
          <span className="sep" />
          <button title="Open a .acuskin file (Ctrl+O)" onClick={() => fileIn.current?.click()}><Icon.upload /> Open skin</button>
          <input id="open-skin-input" ref={fileIn} type="file" accept=".acuskin,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) loadSkinFile(f); e.target.value = ''; }} />
          <button title="Save this skin as a file to share or keep (Ctrl+S)" disabled={!skin} onClick={() => skin && saveSkinFile(skin)}><Icon.download /> Save skin</button>
          <button className="primary" disabled={!skinCount} onClick={() => store.set({ exportOpen: true })} title="Build skins.scd for the game">
            <Icon.sparkle /> Install in game{skinCount ? ` (${skinCount})` : ''}
          </button>
        </div>
      </header>
      {panels.left && <aside className="left">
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
      </aside>}
      <main className="center"><Viewport /></main>
      {panels.right && <aside className="right"><Properties /></aside>}
      {exportOpen && <ExportDialog />}
      {helpOpen && <Shortcuts />}
    </div>
  );
}
