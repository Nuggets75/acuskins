// What the viewport offers the global keymap. The viewport fills these in
// while it is mounted; until then they do nothing.
import type { ViewName } from '../viewer/viewer';
import type { TKind } from './transform';

export const vp = {
  transform: (_kind: TKind) => {},
  view: (_name: ViewName | 'home' | 'opposite') => {},
  orbit: (_left: number, _up: number) => {},
  zoom: (_factor: number) => {},
  toggleOrtho: () => {},
  frameSelected: () => {},
  frameAll: () => {},
  brushModal: (_kind: 'radius' | 'strength') => {},
  sampleColour: () => {},
};
