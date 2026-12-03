// Ready-made skins. Each preset is a recipe that adapts to the faction it is
// applied to (anchors place the parts, bone groups pick the regions).
import type { FactionKey } from './acu';
import type { Anchors } from './parts/place';
import { emptySkin, uid, type Skin, type ImageAsset } from './skin';
import { fill, pattern, part, decal } from './factory';
import { STICKERS, stickerDataUrl } from './stickers';

export interface Preset {
  id: string;
  name: string;
  tags: string[];
  swatch: string[];
  build(f: FactionKey, a: Anchors): Skin;
}

function sticker(skin: Skin, id: string): string {
  const s = STICKERS.find((x) => x.id === id)!;
  const existing = skin.images.find((i) => i.name === 'sticker:' + id);
  if (existing) return existing.id;
  const img: ImageAsset = { id: uid('i'), name: 'sticker:' + id, src: stickerDataUrl(s) };
  skin.images.push(img);
  return img.id;
}

function chestDecal(a: Anchors, scale = 0.55) {
  return { pos: [a.chest.pos[0], a.chest.pos[1], a.chest.pos[2]] as [number, number, number], normal: [0, 0, 1] as [number, number, number], size: a.chest.size * scale };
}

const mk = (id: string, name: string, tags: string[], swatch: string[], fn: (s: Skin, f: FactionKey, a: Anchors) => void): Preset => ({
  id, name, tags, swatch,
  build(f, a) {
    const s = emptySkin(f, name);
    s.preset = id;
    fn(s, f, a);
    return s;
  },
});

export const PRESETS: Preset[] = [
  mk('bunny', 'Bunny Costume', ['costume', 'cute'], ['#f4f1ee', '#f29bb7'], (s, _f, a) => {
    s.layers.push(fill('White fur', '#efeae4', 'matte', { detail: 0.55 }));
    s.layers.push(fill('Pink paws', '#f3a3bf', 'matte', { groups: ['feet'], detail: 0.5 }));
    s.layers.push(fill('Soft trim', '#d8cfc6', 'matte', { m: { material: 'dark' }, detail: 0.4, opacity: 0.7 }));
    s.layers.push(decal('Heart', sticker(s, 'heart'), chestDecal(a, 0.5)));
    s.parts.push(part('bunnyEars'));
    s.parts.push(part('bunnyTail'));
  }),
  mk('royal', 'Royal Gold', ['fancy'], ['#d4af37', '#5b1a7a'], (s) => {
    s.layers.push(fill('Gold plating', '#e3b448', 'chrome', { detail: 0.65 }));
    s.layers.push(fill('Royal purple', '#5b1a7a', 'satin', { groups: ['weapons', 'feet'], detail: 0.55 }));
    s.parts.push(part('crown'));
    s.parts.push(part('cape', { slots: [{ color: '#5b1a7a', finish: 'satin', glow: 0 }, { color: '#e3b448', finish: 'metal', glow: 0 }] }));
  }),
  mk('santa', 'Santa Claus', ['holiday', 'costume'], ['#c8102e', '#f5f5f5'], (s) => {
    s.layers.push(fill('Red suit', '#c1121f', 'matte', { detail: 0.6 }));
    s.layers.push(fill('Black boots', '#151515', 'satin', { groups: ['feet'], detail: 0.5 }));
    s.layers.push(pattern('Snow', 'dots', ['#ffffff', '#ffffff'], 'matte', { transparent: [0], scale: 2.4, balance: 0.12, seed: 7, opacity: 0.9 }));
    s.parts.push(part('santaHat'));
    s.parts.push(part('bowTie', { slots: [{ color: '#151515', finish: 'satin', glow: 0 }] }));
  }),
  mk('reindeer', 'Red-Nosed Reindeer', ['holiday', 'costume'], ['#7b4b2a', '#e11d48'], (s) => {
    s.layers.push(fill('Fur', '#7b4b2a', 'matte', { detail: 0.6 }));
    s.layers.push(fill('Light belly', '#c49a6c', 'matte', { m: { material: 'light' }, detail: 0.5, opacity: 0.6 }));
    s.parts.push(part('antlers'));
    s.parts.push(part('sphere', { name: 'Red nose', anchor: 'face', params: { size: 0.32 }, offset: [0, 0, 0.05], slots: [{ color: '#ff1a3c', finish: 'glow', glow: 0.7 }] }));
  }),
  mk('pirate', 'Pirate Captain', ['costume'], ['#1c1c1c', '#d4a72c'], (s, _f, a) => {
    s.layers.push(fill('Tarred hull', '#2b2118', 'satin', { detail: 0.65 }));
    s.layers.push(fill('Brass', '#c9a227', 'metal', { m: { material: 'light' }, detail: 0.5, opacity: 0.55 }));
    s.layers.push(decal('Jolly Roger', sticker(s, 'skull'), chestDecal(a, 0.6)));
    s.parts.push(part('pirateHat'));
  }),
  mk('viking', 'Viking Raider', ['costume'], ['#8c949c', '#6b4a2b'], (s) => {
    s.layers.push(fill('Steel', '#a4adb6', 'metal', { detail: 0.7 }));
    s.layers.push(fill('Leather', '#6b4a2b', 'matte', { groups: ['feet', 'weapons'], detail: 0.5 }));
    s.layers.push(pattern('Fur', 'noise', ['#ffffff', '#5a3d22'], 'matte', { groups: ['legs'], transparent: [0], balance: 0.7, scale: 1.5 }));
    s.parts.push(part('vikingHelmet'));
  }),
  mk('party', 'Party Animal', ['fun'], ['#2ec4f1', '#ff3d8b', '#ffd23f'], (s) => {
    s.layers.push(fill('Base', '#f7f7fb', 'satin', { detail: 0.5 }));
    s.layers.push(pattern('Confetti pink', 'dots', ['#ffffff', '#ff3d8b'], 'satin', { transparent: [0], scale: 1.6, balance: 0.25, seed: 11 }));
    s.layers.push(pattern('Confetti blue', 'dots', ['#ffffff', '#2ec4f1'], 'satin', { transparent: [0], scale: 2.3, balance: 0.2, seed: 29 }));
    s.layers.push(pattern('Confetti yellow', 'dots', ['#ffffff', '#ffd23f'], 'satin', { transparent: [0], scale: 3.1, balance: 0.2, seed: 47 }));
    s.parts.push(part('partyHat'));
  }),
  mk('halloween', 'Pumpkin King', ['holiday'], ['#ff7518', '#1a1a1a'], (s, _f, a) => {
    s.layers.push(fill('Pumpkin', '#ff7518', 'satin', { detail: 0.6 }));
    s.layers.push(fill('Night', '#16121c', 'matte', { groups: ['feet', 'weapons'], detail: 0.4 }));
    s.layers.push(decal('Face', sticker(s, 'pumpkinface'), chestDecal(a, 0.6), { finish: 'glow', glow: 0.6 }));
    s.parts.push(part('witchHat'));
  }),
  mk('woodland', 'Woodland Camo', ['camo'], ['#4b5320', '#6b5b3e'], (s) => {
    s.layers.push(pattern('Camo', 'camo', ['#4b5320', '#2f3a1f', '#6b5b3e', '#1d1f17'], 'matte', { detail: 0.55 }));
  }),
  mk('desert', 'Desert Camo', ['camo'], ['#c2b280', '#8b6f47'], (s) => {
    s.layers.push(pattern('Camo', 'camo', ['#c9b98a', '#a68a5b', '#8b6f47', '#e0d3ad'], 'matte', { detail: 0.55 }));
  }),
  mk('arctic', 'Arctic Digital', ['camo'], ['#e9eef2', '#5d6b75'], (s) => {
    s.layers.push(pattern('Digital camo', 'digital', ['#e9eef2', '#b7c3cc', '#8a98a3', '#5d6b75'], 'matte', { detail: 0.5 }));
  }),
  mk('tiger', 'Tiger', ['animal'], ['#ff8c1a', '#1a1a1a'], (s) => {
    s.layers.push(pattern('Tiger', 'tiger', ['#f28a1c', '#151515'], 'satin', { detail: 0.55 }));
    s.layers.push(fill('White chest', '#f1ece2', 'satin', { m: { material: 'light' }, groups: ['torso'], opacity: 0.5, detail: 0.5 }));
    s.parts.push(part('catEars', { slots: [{ color: '#f28a1c', finish: 'matte', glow: 0 }, { color: '#f1ece2', finish: 'matte', glow: 0 }] }));
  }),
  mk('zebra', 'Zebra', ['animal'], ['#f5f5f5', '#111111'], (s) => {
    s.layers.push(pattern('Zebra', 'zebra', ['#f2f2f2', '#111111'], 'satin', { detail: 0.5 }));
  }),
  mk('stealth', 'Midnight Stealth', ['tactical'], ['#121316', '#ff2a2a'], (s) => {
    s.layers.push(fill('Black ops', '#141518', 'matte', { detail: 0.75 }));
    s.layers.push(fill('Red lights', '#ff2a2a', 'glow', { m: { material: 'dark' }, groups: ['weapons', 'upgrades'], detail: 0.2, glow: 0.35, opacity: 0.6 }));
  }),
  mk('chrome', 'Mirror Chrome', ['fancy'], ['#e8e8e8', '#9aa0a6'], (s) => {
    s.layers.push(fill('Chrome', '#e6e8ea', 'chrome', { detail: 0.6 }));
  }),
  mk('carbon', 'Carbon Racer', ['tactical'], ['#1a1a1a', '#d00000'], (s) => {
    s.layers.push(pattern('Carbon fibre', 'carbon', ['#2f2f2f', '#101010'], 'satin', { detail: 0.4 }));
    s.layers.push(fill('Red guns', '#c60000', 'metal', { groups: ['weapons'], detail: 0.6 }));
    s.layers.push(pattern('Racing stripe', 'stripes', ['#ffffff', '#ffffff'], 'satin', { groups: ['torso', 'legs'], transparent: [0], angle: 90, scale: 0.35, balance: 0.85 }));
  }),
  mk('unicorn', 'Unicorn', ['cute', 'costume'], ['#ffd1ec', '#c8b6ff'], (s) => {
    s.layers.push(fill('Pearl', '#fff5fb', 'satin', { detail: 0.5 }));
    s.layers.push(pattern('Rainbow', 'gradient', ['#ffc4e6', '#c8b6ff'], 'satin', { angle: 0, scale: 1, opacity: 0.8 }));
    s.parts.push(part('unicornHorn'));
  }),
  mk('devil', 'Little Devil', ['costume'], ['#a4161a', '#111111'], (s) => {
    s.layers.push(fill('Red', '#a4161a', 'satin', { detail: 0.6 }));
    s.layers.push(fill('Black', '#111111', 'satin', { m: { material: 'dark' }, detail: 0.4 }));
    s.parts.push(part('devilHorns'));
    s.parts.push(part('devilTail'));
  }),
  mk('angel', 'Guardian Angel', ['costume'], ['#fbfbfb', '#e8c25a'], (s) => {
    s.layers.push(fill('White', '#f7f7f7', 'satin', { detail: 0.55 }));
    s.layers.push(fill('Gold trim', '#e8c25a', 'chrome', { groups: ['weapons', 'feet'], detail: 0.5 }));
    s.parts.push(part('halo'));
    s.parts.push(part('angelWings'));
  }),
  mk('gentleman', 'The Gentleman', ['fancy'], ['#1f2a44', '#16161a'], (s) => {
    s.layers.push(fill('Navy suit', '#1f2a44', 'satin', { detail: 0.6 }));
    s.layers.push(pattern('Pinstripe', 'stripes', ['#ffffff', '#c8cbd2'], 'satin', { transparent: [0], angle: 90, scale: 3, balance: 0.9, opacity: 0.7 }));
    s.layers.push(fill('Polished shoes', '#0d0d0d', 'chrome', { groups: ['feet'], detail: 0.5 }));
    s.parts.push(part('topHat'));
    s.parts.push(part('bowTie'));
  }),
  mk('chef', 'Chef', ['costume'], ['#fbfbfb', '#c8102e'], (s) => {
    s.layers.push(fill('Whites', '#f4f4f4', 'matte', { detail: 0.5 }));
    s.layers.push(pattern('Checked trousers', 'checker', ['#f4f4f4', '#1d1d1d'], 'matte', { groups: ['legs'], scale: 2 }));
    s.parts.push(part('chefHat'));
    s.parts.push(part('bowTie', { slots: [{ color: '#c8102e', finish: 'satin', glow: 0 }] }));
  }),
  mk('construction', 'Construction Crew', ['fun'], ['#f5c400', '#1d1d1d'], (s) => {
    s.layers.push(fill('Safety yellow', '#f5c400', 'satin', { detail: 0.6 }));
    s.layers.push(pattern('Hazard stripes', 'stripes', ['#f5c400', '#151515'], 'satin', { groups: ['arms', 'feet'], angle: 45, scale: 1.6 }));
    s.parts.push(part('hardHat'));
  }),
  mk('cowboy', 'Space Cowboy', ['costume'], ['#8a5a2b', '#3b2412'], (s) => {
    s.layers.push(fill('Leather', '#8a5a2b', 'satin', { detail: 0.65 }));
    s.layers.push(fill('Dark leather', '#3b2412', 'satin', { m: { material: 'dark' }, detail: 0.5 }));
    s.parts.push(part('cowboyHat'));
  }),
  mk('punk', 'Punk', ['fun'], ['#151515', '#ff2d95'], (s, _f, a) => {
    s.layers.push(fill('Black leather', '#151515', 'satin', { detail: 0.7 }));
    s.layers.push(decal('Bolt', sticker(s, 'bolt'), chestDecal(a, 0.5)));
    s.parts.push(part('mohawk'));
    s.parts.push(part('shoulderSpikes', { mirror: true }));
  }),
  mk('lava', 'Molten Core', ['elemental'], ['#1a0e0a', '#ff7b00'], (s) => {
    s.layers.push(fill('Obsidian', '#1b120f', 'matte', { detail: 0.7 }));
    s.layers.push(pattern('Flames', 'flames', ['#c1121f', '#ff7b00', '#ffd000'], 'glow', { glow: 0.55, balance: 0.45, scale: 1.2 }));
  }),
  mk('cat', 'Kitty', ['cute', 'animal'], ['#2b2b2b', '#e88aa6'], (s, _f, a) => {
    s.layers.push(fill('Black fur', '#242424', 'matte', { detail: 0.6 }));
    s.layers.push(fill('Pink paws', '#e88aa6', 'matte', { groups: ['feet'], detail: 0.5 }));
    s.layers.push(decal('Paw', sticker(s, 'paw'), chestDecal(a, 0.45)));
    s.parts.push(part('catEars'));
  }),
  mk('wizard', 'Battle Mage', ['costume'], ['#2a1a3a', '#7c3aed'], (s) => {
    s.layers.push(fill('Robes', '#2a1a3a', 'satin', { detail: 0.6 }));
    s.layers.push(fill('Arcane runes', '#8b5cf6', 'glow', { m: { material: 'dark' }, glow: 0.4, opacity: 0.6, detail: 0.2 }));
    s.parts.push(part('witchHat', { name: 'Wizard hat', slots: [{ color: '#2a1a3a', finish: 'matte', glow: 0 }, { color: '#7c3aed', finish: 'glow', glow: 0.3 }, { color: '#e8b730', finish: 'chrome', glow: 0 }] }));
  }),
  mk('propeller', 'Nerd Mode', ['fun'], ['#2563eb', '#facc15'], (s) => {
    s.layers.push(fill('Polo', '#2b5bd7', 'satin', { detail: 0.55 }));
    s.layers.push(fill('Khaki', '#c8b48a', 'matte', { groups: ['legs', 'feet'], detail: 0.5 }));
    s.parts.push(part('propellerHat'));
    s.parts.push(part('shades', { name: 'Glasses', slots: [{ color: '#9fd3ff', finish: 'chrome', glow: 0 }, { color: '#111111', finish: 'satin', glow: 0 }] }));
  }),
];

export const PRESET_BY_ID = new Map(PRESETS.map((p) => [p.id, p]));
