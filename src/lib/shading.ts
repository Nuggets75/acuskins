// CPU side of the faction shaders: what each texture channel does, so the
// editor can turn "make this part red chrome" into albedo + SpecTeam values
// that the game's shader actually renders as red chrome. Formulas follow
// FAF effects/mesh.fx (PBR_UEF / PBR_Aeon / PBR_Cybran / PBR_Seraphim).
import type { FactionKey } from './acu';
import type { Finish } from './skin';

const sat = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const mapRange = (v: number, a: number, b: number, c: number, d: number) => ((v - a) / (b - a)) * (d - c) + c;

export interface FinishSpec {
  r: number; g: number; b: number; tc: number;
}

export interface FactionShading {
  /** where the team colour mask lives */
  tcInAlbedoAlpha: boolean;
  /** team colour mask amount (0..1) at a texel */
  tcAmount(alb: ArrayLike<number>, ai: number, spec: ArrayLike<number>, si: number): number;
  /** spec channel targets for a finish; null = keep stock */
  finish(f: Finish, glow: number): FinishSpec | null;
  /** effective albedo the lighting sees (team colour blend excluded), written to out[0..2] */
  effective(alb: ArrayLike<number>, ai: number, spec: ArrayLike<number>, si: number, out: Float32Array): void;
  /** albedo that produces effective colour t with the given spec values */
  solve(t0: number, t1: number, t2: number, r: number, g: number, b: number, a: number, out: Float32Array, glowing: boolean): void;
  /** how far a colour is from what this shader can show (0 = exact) */
  note?: string;
}

const S = 1 / 255;

const uef: FactionShading = {
  tcInAlbedoAlpha: false,
  tcAmount: (_a, _ai, s, si) => Math.min(Math.pow(s[si + 3] * S * 1.1, 0.6), 1),
  finish(f, glow) {
    switch (f) {
      case 'keep': return null;
      case 'matte': return { r: 0.19, g: 0.0, b: 0, tc: 0 };
      case 'satin': return { r: 0.19, g: 0.4, b: 0, tc: 0 };
      case 'metal': return { r: 0.19, g: 0.72, b: 0, tc: 0 };
      case 'chrome': return { r: 0.19, g: 1.0, b: 0, tc: 0 };
      case 'glow': return { r: 0.19, g: 0.5, b: 0.12 + 0.48 * sat(glow), tc: 0 };
      case 'team': return { r: 0.19, g: 0.25, b: 0, tc: 0.5 };
    }
  },
  effective(alb, ai, spec, si, out) {
    const a = spec[si + 3] * S;
    const tc = Math.min(Math.pow(a * 1.1, 0.6), 1);
    const m = Math.max(1 - tc * 2.2, 0);
    const f = 1 + 0.9 * m;
    const ck = sat((spec[si] * S - 0.65) * 3);
    out[0] = alb[ai] * S * f + ck; out[1] = alb[ai + 1] * S * f + ck; out[2] = alb[ai + 2] * S * f + ck;
  },
  solve(t0, t1, t2, r, _g, _b, a, out) {
    const tc = Math.min(Math.pow(a * 1.1, 0.6), 1);
    const m = Math.max(1 - tc * 2.2, 0);
    const f = 1 + 0.9 * m;
    const ck = sat((r - 0.65) * 3);
    out[0] = sat((t0 - ck) / f); out[1] = sat((t1 - ck) / f); out[2] = sat((t2 - ck) / f);
  },
};

function aeonMetal(r: number, a: number) {
  let m = r < 0.4 ? sat(mapRange(r, 0.2267, 0.3643, 0, 1)) : Math.min(Math.max(mapRange(r, 0.4129, 0.5384, 1, 0), 0.3), 1);
  return sat(m - sat(a * 2.5));
}

const aeon: FactionShading = {
  tcInAlbedoAlpha: false,
  tcAmount: (_a, _ai, s, si) => sat(s[si + 3] * S * 2.5),
  finish(f, glow) {
    switch (f) {
      case 'keep': return null;
      // full metal raises the albedo to the power 0.05: every channel below
      // ~75 percent would round to 0 in an 8-bit texture (gold turns red), so
      // metal and chrome use a moderate metallic value; matte and satin use
      // r >= 0.54 because lower values cap the albedo multiplier at 0.66
      case 'matte': return { r: 0.6, g: 0.85, b: 0, tc: 0 };
      case 'satin': return { r: 0.6, g: 0.42, b: 0, tc: 0 };
      case 'metal': return { r: 0.3, g: 0.3, b: 0, tc: 0 };
      case 'chrome': return { r: 0.31, g: 0.05, b: 0, tc: 0 };
      case 'glow': return { r: 0.6, g: 0.42, b: 0.1 + 0.45 * sat(glow), tc: 0 };
      case 'team': return { r: 0.4, g: 0.4, b: 0, tc: 0.4 };
    }
  },
  effective(alb, ai, spec, si, out) {
    const r = spec[si] * S, a = spec[si + 3] * S;
    const m = aeonMetal(r, a);
    const k = (r + 0.3) * 1.25, e = 1 - m * 0.95;
    for (let c = 0; c < 3; c++) out[c] = Math.pow(Math.max(0, alb[ai + c] * S * k), e);
  },
  solve(t0, t1, t2, r, _g, _b, a, out) {
    const m = aeonMetal(r, a);
    const k = (r + 0.3) * 1.25, inv = 1 / (1 - m * 0.95);
    out[0] = sat(Math.pow(Math.max(0, t0), inv) / k);
    out[1] = sat(Math.pow(Math.max(0, t1), inv) / k);
    out[2] = sat(Math.pow(Math.max(0, t2), inv) / k);
  },
};

const cybran: FactionShading = {
  tcInAlbedoAlpha: false,
  tcAmount: (_a, _ai, s, si) => s[si + 3] * S,
  finish(f, glow) {
    switch (f) {
      case 'keep': return null;
      case 'matte': return { r: 0, g: 0.1, b: 0, tc: 0 };
      case 'satin': return { r: 0, g: 0.35, b: 0, tc: 0 };
      case 'metal': return { r: 0.45, g: 0.6, b: 0, tc: 0 };
      case 'chrome': return { r: 1, g: 1, b: 0, tc: 0 };
      case 'glow': { const e = 0.25 + 0.55 * sat(glow); return { r: 0, g: 0.3, b: 0.04 + e * e, tc: 0 }; }
      case 'team': return { r: 0.1, g: 0.3, b: 0, tc: 0.85 };
    }
  },
  effective(alb, ai, spec, si, out) {
    const r = spec[si] * S, g = spec[si + 1] * S, a = spec[si + 3] * S;
    const m = sat(r + sat(g - 0.1) * 0.87 - a * 2.2);
    const f = 1 + 1.3 * Math.pow(m, 2.5);
    for (let c = 0; c < 3; c++) out[c] = Math.min((alb[ai + c] * S + r * 0.1) * f, 0.9);
  },
  solve(t0, t1, t2, r, g, _b, a, out) {
    const m = sat(r + sat(g - 0.1) * 0.87 - a * 2.2);
    const f = 1 + 1.3 * Math.pow(m, 2.5);
    out[0] = sat(Math.min(t0, 0.9) / f - r * 0.1);
    out[1] = sat(Math.min(t1, 0.9) / f - r * 0.1);
    out[2] = sat(Math.min(t2, 0.9) / f - r * 0.1);
  },
};

const seraphim: FactionShading = {
  tcInAlbedoAlpha: true,
  tcAmount: (a, ai) => a[ai + 3] * S,
  note: 'The Seraphim shader only uses the albedo\'s brightness and a blue-yellow tint. Strong reds, greens and purples cannot be shown; glow and team colour work normally.',
  finish(f, glow) {
    switch (f) {
      case 'keep': return null;
      case 'matte': return { r: 0.5, g: 0.0, b: 0, tc: 0 };
      case 'satin': return { r: 0.6, g: 0.3, b: 0, tc: 0 };
      case 'metal': return { r: 0.9, g: 0.62, b: 0, tc: 0 };
      case 'chrome': return { r: 1, g: 1, b: 0, tc: 0 };
      case 'glow': return { r: 0.6, g: 0.4, b: 0.2 + 0.4 * sat(glow), tc: 0 };
      case 'team': return { r: 0.9, g: 0.6, b: 0, tc: 1 };
    }
  },
  effective(alb, ai, _spec, _si, out) {
    const b = alb[ai + 2] * S, g = alb[ai + 1] * S;
    out[0] = (b + 0.4) * 0.8; out[1] = (b + 0.43) * 0.8; out[2] = (g + 0.47) * 0.8;
  },
  solve(t0, t1, t2, _r, _g, _b, _a, out, glowing) {
    // values above 0.4 also feed the shader's "whiteness" emission, so keep
    // them below that unless the finish is meant to glow
    const lim = glowing ? 1 : 0.42;
    const bb = Math.max(0, Math.min(lim, (t0 + t1) * 0.5 / 0.8 - 0.415));
    const gg = Math.max(0, Math.min(lim, t2 / 0.8 - 0.47));
    const effR = (bb + 0.4) * 0.8;
    // the red channel only reaches the screen through that emission, which
    // makes things glow in game; keep it below the threshold
    void effR;
    out[0] = Math.min(0.4, bb); out[1] = gg; out[2] = bb;
  },
};

export const SHADING: Record<FactionKey, FactionShading> = { uef, aeon, cybran, seraphim };

export function luminance(r: number, g: number, b: number) {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}
