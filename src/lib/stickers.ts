// Built-in decal stickers (original simple vector art).
export interface Sticker { id: string; name: string; svg: string }

const wrap = (body: string, vb = '0 0 100 100') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" width="512" height="512">${body}</svg>`;

export const STICKERS: Sticker[] = [
  { id: 'heart', name: 'Heart', svg: wrap('<path d="M50 88 C20 66 6 50 6 32 C6 18 17 8 30 8 C39 8 46 13 50 20 C54 13 61 8 70 8 C83 8 94 18 94 32 C94 50 80 66 50 88Z" fill="#ff3b6b" stroke="#fff" stroke-width="4"/>') },
  { id: 'star', name: 'Star', svg: wrap('<path d="M50 5 L61 38 L96 38 L68 58 L79 92 L50 71 L21 92 L32 58 L4 38 L39 38Z" fill="#ffd23f" stroke="#fff" stroke-width="3"/>') },
  { id: 'skull', name: 'Skull & bones', svg: wrap('<g fill="#f4f4f4"><path d="M50 10 C28 10 16 26 16 42 C16 54 22 60 28 63 L28 74 L72 74 L72 63 C78 60 84 54 84 42 C84 26 72 10 50 10Z"/><rect x="20" y="80" width="60" height="9" rx="4" transform="rotate(20 50 84)"/><rect x="20" y="80" width="60" height="9" rx="4" transform="rotate(-20 50 84)"/></g><g fill="#111"><circle cx="37" cy="43" r="9"/><circle cx="63" cy="43" r="9"/><path d="M50 52 L45 61 L55 61Z"/><rect x="38" y="66" width="4" height="8"/><rect x="48" y="66" width="4" height="8"/><rect x="58" y="66" width="4" height="8"/></g>') },
  { id: 'paw', name: 'Paw print', svg: wrap('<g fill="#ff8fb1"><ellipse cx="50" cy="66" rx="22" ry="18"/><ellipse cx="24" cy="40" rx="9" ry="12"/><ellipse cx="40" cy="26" rx="9" ry="12"/><ellipse cx="60" cy="26" rx="9" ry="12"/><ellipse cx="76" cy="40" rx="9" ry="12"/></g>') },
  { id: 'bolt', name: 'Lightning', svg: wrap('<path d="M58 4 L20 56 L46 56 L38 96 L80 40 L53 40Z" fill="#ffe14d" stroke="#222" stroke-width="3"/>') },
  { id: 'flame', name: 'Flame', svg: wrap('<path d="M50 96 C26 96 14 80 14 62 C14 42 30 34 34 14 C44 26 46 34 44 44 C52 36 56 26 54 10 C72 24 86 42 86 62 C86 80 74 96 50 96Z" fill="#ff5a1f"/><path d="M50 92 C38 92 30 84 30 72 C30 60 40 56 42 46 C48 54 50 58 48 66 C54 62 58 56 58 48 C66 56 70 64 70 72 C70 84 62 92 50 92Z" fill="#ffd23f"/>') },
  { id: 'smile', name: 'Smiley', svg: wrap('<circle cx="50" cy="50" r="44" fill="#ffd23f" stroke="#222" stroke-width="4"/><circle cx="35" cy="40" r="6" fill="#222"/><circle cx="65" cy="40" r="6" fill="#222"/><path d="M28 58 Q50 82 72 58" fill="none" stroke="#222" stroke-width="6" stroke-linecap="round"/>') },
  { id: 'carrot', name: 'Carrot', svg: wrap('<path d="M30 36 L76 82 C80 86 74 92 70 88 L24 42Z" fill="#ff8a1f"/><path d="M30 36 C22 24 26 12 30 8 C32 18 36 24 40 26 C40 16 46 8 52 6 C50 16 48 26 44 32 C50 30 58 30 66 34 C56 38 46 42 38 42Z" fill="#3cb043"/>') },
  { id: 'target', name: 'Target', svg: wrap('<circle cx="50" cy="50" r="44" fill="#e63946"/><circle cx="50" cy="50" r="32" fill="#fff"/><circle cx="50" cy="50" r="20" fill="#e63946"/><circle cx="50" cy="50" r="8" fill="#fff"/>') },
  { id: 'chevron', name: 'Chevrons', svg: wrap('<g fill="#ffd23f"><path d="M10 20 L50 50 L90 20 L90 36 L50 66 L10 36Z"/><path d="M10 48 L50 78 L90 48 L90 64 L50 94 L10 64Z"/></g>') },
  { id: 'eye', name: 'Eye', svg: wrap('<path d="M4 50 Q50 6 96 50 Q50 94 4 50Z" fill="#fff" stroke="#111" stroke-width="4"/><circle cx="50" cy="50" r="18" fill="#2a9df4"/><circle cx="50" cy="50" r="8" fill="#111"/>') },
  { id: 'pumpkinface', name: 'Pumpkin face', svg: wrap('<g fill="#ffb300"><path d="M18 30 L38 30 L28 44Z"/><path d="M62 30 L82 30 L72 44Z"/><path d="M44 48 L56 48 L50 58Z"/><path d="M14 62 L26 70 L34 62 L42 70 L50 62 L58 70 L66 62 L74 70 L86 62 C80 84 20 84 14 62Z"/></g>') },
  { id: 'number', name: 'Number 1', svg: wrap('<circle cx="50" cy="50" r="44" fill="#fff" stroke="#111" stroke-width="5"/><text x="50" y="72" font-family="Arial Black, Arial, sans-serif" font-size="64" font-weight="900" text-anchor="middle" fill="#111">1</text>') },
];

export function stickerDataUrl(s: Sticker): string {
  return 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(s.svg)));
}
