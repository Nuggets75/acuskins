import React from 'react';
import { useStore } from './store';
import { FACTIONS } from '../lib/acu';
import { Icon } from './icons';

/** What FAF's own ACU files (lib/faf.ts) limit for the current ACU and model. */
export function FafNotice({ only }: { only?: 'mesh' }) {
  const faction = useStore((s) => s.faction);
  const lod = useStore((s) => s.lod);
  const locks = useStore((s) => s.info[s.faction]?.locks);
  if (!locks) return null;
  const name = FACTIONS[faction].name;
  const close = FACTIONS[faction].lods === 2 ? (lod === 0 ? 'close-up ' : 'far ') : '';
  const l = locks[lod];
  let text: string | null = null;
  if (l.mesh) text = `FAF replaces the ${name} ACU model with its own, so add-on parts can't show up in game and are left out. Colours, patterns, decals and paint work. Left and right share texture there, so paint on one side shows on both.`;
  else if (l.spec && only !== 'mesh') text = `FAF uses its own gloss and team colour texture for the ${close}${name} ACU. Colours, patterns, decals, paint and parts work, but finishes (matte, metal, glow and so on) and the team colour areas stay as FAF has them. Left and right share texture there, so paint on one side shows on both, and parts get less texture detail.`;
  if (!text) return null;
  return <div className="note faf-note"><Icon.warn /> <span>{text}</span></div>;
}

export function useMeshLocked(): boolean {
  return useStore((s) => !!s.info[s.faction]?.locks[s.lod].mesh);
}
