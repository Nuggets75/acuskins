import React from 'react';

const I = (d: React.ReactNode) => (p: { size?: number }) => (
  <svg width={p.size ?? 16} height={p.size ?? 16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">{d}</svg>
);

export const Icon = {
  eye: I(<><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>),
  eyeOff: I(<><path d="M3 3l18 18" /><path d="M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6C3.8 8.4 2 12 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6" /><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" /></>),
  trash: I(<><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14H6L5 6" /></>),
  keyboard: I(<><rect x="2" y="6" width="20" height="12" rx="2" /><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10" /></>),
  copy: I(<><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></>),
  up: I(<path d="M6 15l6-6 6 6" />),
  down: I(<path d="M6 9l6 6 6-6" />),
  plus: I(<><path d="M12 5v14" /><path d="M5 12h14" /></>),
  brush: I(<><path d="M9.5 14.5l-3 3a2.1 2.1 0 1 1-3-3l3-3" /><path d="M20 4l-9.5 9.5-3-3L17 1z" transform="translate(0 2)" /></>),
  cursor: I(<path d="M5 3l14 8-6 2-3 6z" />),
  stamp: I(<><rect x="4" y="4" width="16" height="12" rx="2" /><path d="M8 20h8" /><circle cx="9" cy="9" r="1.5" /><path d="M20 13l-5-4-8 7" /></>),
  undo: I(<><path d="M9 14L4 9l5-5" /><path d="M4 9h10a6 6 0 0 1 0 12h-2" /></>),
  redo: I(<><path d="M15 14l5-5-5-5" /><path d="M20 9H10a6 6 0 0 0 0 12h2" /></>),
  download: I(<><path d="M12 3v12" /><path d="M7 10l5 5 5-5" /><path d="M5 21h14" /></>),
  upload: I(<><path d="M12 21V9" /><path d="M7 14l5-5 5 5" /><path d="M5 3h14" /></>),
  play: I(<path d="M7 4l13 8-13 8z" />),
  pause: I(<><rect x="6" y="4" width="4" height="16" /><rect x="14" y="4" width="4" height="16" /></>),
  camera: I(<><path d="M4 7h4l2-3h4l2 3h4v13H4z" /><circle cx="12" cy="13" r="4" /></>),
  target: I(<><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="3" /></>),
  layers: I(<><path d="M12 3l9 5-9 5-9-5z" /><path d="M3 13l9 5 9-5" /></>),
  box: I(<><path d="M12 2l9 5v10l-9 5-9-5V7z" /><path d="M12 22V12" /><path d="M21 7l-9 5-9-5" /></>),
  sparkle: I(<path d="M12 2l2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5z" />),
  check: I(<path d="M5 12l5 5L20 7" />),
  x: I(<><path d="M6 6l12 12" /><path d="M18 6L6 18" /></>),
  warn: I(<><path d="M12 3l10 18H2z" /><path d="M12 10v4" /><path d="M12 17h.01" /></>),
  folder: I(<path d="M3 6h6l2 2h10v11H3z" />),
  file: I(<><path d="M6 2h9l5 5v15H6z" /><path d="M14 2v6h6" /></>),
  move: I(<><path d="M12 2v20" /><path d="M2 12h20" /><path d="M9 5l3-3 3 3" /><path d="M9 19l3 3 3-3" /><path d="M5 9l-3 3 3 3" /><path d="M19 9l3 3-3 3" /></>),
  rotate: I(<><path d="M21 12a9 9 0 1 1-3-6.7" /><path d="M21 3v6h-6" /></>),
  scale: I(<><path d="M15 3h6v6" /><path d="M9 21H3v-6" /><path d="M21 3l-7 7" /><path d="M3 21l7-7" /></>),
  mirror: I(<><path d="M12 3v18" /><path d="M8 7L3 12l5 5z" /><path d="M16 7l5 5-5 5z" /></>),
  reset: I(<><path d="M3 12a9 9 0 1 0 3-6.7" /><path d="M3 3v6h6" /></>),
};
