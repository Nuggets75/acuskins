// Main-thread client for the bake worker.
import type { Request, Reply, BakeReply, FactionInfo } from '../worker/protocol';
import type { FactionKey } from '../lib/acu';
import type { Skin } from '../lib/skin';
import type { RGBAImage } from '../lib/dds';

type Listener = (r: Reply) => void;

export class Engine {
  worker: Worker;
  private listeners = new Set<Listener>();
  private sentImages = new Set<string>();
  private decoded = new Map<string, Promise<RGBAImage>>();
  private seq = 0;
  private pending: { faction: FactionKey; lod: 0 | 1; skin: Skin } | null = null;
  private busy = false;
  onBaked?: (r: BakeReply) => void;
  onBakeStart?: () => void;
  onError?: (msg: string) => void;

  constructor() {
    this.worker = new Worker(new URL('../worker/engine.worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (ev: MessageEvent<Reply>) => {
      const r = ev.data;
      if (r.type === 'baked') {
        this.busy = false;
        this.onBaked?.(r.result);
        this.pump();
      } else if (r.type === 'error') {
        if (r.context === 'bake') { this.busy = false; this.pump(); }
        this.onError?.(r.message);
      }
      this.listeners.forEach((l) => l(r));
    };
  }

  private send(r: Request, transfer: Transferable[] = []) { this.worker.postMessage(r, transfer); }

  private waitFor<T extends Reply['type']>(type: T): Promise<Extract<Reply, { type: T }>> {
    return new Promise((resolve, reject) => {
      const l = (r: Reply) => {
        if (r.type === type) { this.listeners.delete(l); resolve(r as Extract<Reply, { type: T }>); }
        else if (r.type === 'error') { this.listeners.delete(l); reject(new Error(r.message)); }
      };
      this.listeners.add(l);
    });
  }

  /** Opens units.scd (or the cached subset). cache is set when a full
   *  units.scd was opened: the ACU files only, small enough to keep. */
  async open(file: Blob, faf: Record<string, Uint8Array> = {}): Promise<{ factions: FactionKey[]; cache?: Blob }> {
    const p = this.waitFor('opened');
    this.sentImages.clear();
    this.send({ type: 'open', file, faf });
    const r = await p;
    return { factions: r.factions, cache: r.cache };
  }

  async load(f: FactionKey): Promise<FactionInfo> {
    const p = this.waitFor('loaded');
    this.send({ type: 'load', faction: f });
    return (await p).info;
  }

  /** decode image data URLs to RGBA (max 1024 px) */
  decode(id: string, src: string): Promise<RGBAImage> {
    let p = this.decoded.get(id);
    if (!p) {
      p = decodeImage(src);
      this.decoded.set(id, p);
    }
    return p;
  }

  async syncImages(skin: Skin) {
    const need = skin.images.filter((i) => !this.sentImages.has(i.id));
    if (!need.length) return;
    const imgs = await Promise.all(need.map(async (i) => ({ id: i.id, image: await this.decode(i.id, i.src) })));
    imgs.forEach((i) => this.sentImages.add(i.id));
    this.send({ type: 'images', images: imgs.map((i) => ({ id: i.id, image: { ...i.image, data: i.image.data.slice() } })) });
  }

  /** queue a bake; only the newest request is kept while one is running */
  bake(faction: FactionKey, lod: 0 | 1, skin: Skin) {
    this.pending = { faction, lod, skin };
    this.pump();
  }

  private async pump() {
    if (this.busy || !this.pending) return;
    const job = this.pending;
    this.pending = null;
    this.busy = true;
    this.onBakeStart?.();
    try {
      await this.syncImages(job.skin);
    } catch (e) {
      this.onError?.('Could not read an image: ' + (e as Error).message);
    }
    this.send({ type: 'bake', faction: job.faction, lod: job.lod, skin: job.skin, seq: ++this.seq });
  }

  async export(entries: { faction: FactionKey; skin: Skin }[], onProgress: (label: string, v: number) => void): Promise<{ parts: Uint8Array[]; size: number }> {
    for (const e of entries) await this.syncImages(e.skin);
    const l = (r: Reply) => { if (r.type === 'progress') onProgress(r.label, r.value); };
    this.listeners.add(l);
    try {
      const p = this.waitFor('exported');
      this.send({ type: 'export', entries });
      const r = await p;
      return { parts: r.parts, size: r.size };
    } finally {
      this.listeners.delete(l);
    }
  }
}

export async function decodeImage(src: string, max = 1024): Promise<RGBAImage> {
  const img = new Image();
  img.decoding = 'async';
  img.src = src;
  await img.decode();
  let w = img.naturalWidth || 512, h = img.naturalHeight || 512;
  const s = Math.min(1, max / Math.max(w, h));
  w = Math.max(1, Math.round(w * s)); h = Math.max(1, Math.round(h * s));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h);
  return { width: w, height: h, data: new Uint8Array(d.data.buffer.slice(0)) };
}
