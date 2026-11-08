// Colours of the developer toolbox and of the editor's colour swatches: reading CSS colours
// (`#rgb`, `#rrggbbaa`, `rgb()`, `hsl()`, names) and XAML / .NET ones (`#AARRGGBB`,
// `Color.FromArgb`), writing them in each syntax, and the WCAG contrast of two colours.
// Pure, tested.

/** Red, green, blue 0–255, alpha 0–1. */
export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

/** Hue 0–360, saturation and value 0–1 (the picker's square). */
export interface Hsva {
  h: number;
  s: number;
  v: number;
  a: number;
}

/** Where 8-digit hex keeps the alpha: CSS `#RRGGBBAA`, XAML and .NET `#AARRGGBB`. */
export type HexOrder = 'rgba' | 'argb';

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const round = (n: number, digits = 0) => {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};

/* CSS named colours (CSS Color Module Level 4). */
const NAMED: Record<string, string> = {
  aliceblue: 'f0f8ff',
  antiquewhite: 'faebd7',
  aqua: '00ffff',
  aquamarine: '7fffd4',
  azure: 'f0ffff',
  beige: 'f5f5dc',
  bisque: 'ffe4c4',
  black: '000000',
  blanchedalmond: 'ffebcd',
  blue: '0000ff',
  blueviolet: '8a2be2',
  brown: 'a52a2a',
  burlywood: 'deb887',
  cadetblue: '5f9ea0',
  chartreuse: '7fff00',
  chocolate: 'd2691e',
  coral: 'ff7f50',
  cornflowerblue: '6495ed',
  cornsilk: 'fff8dc',
  crimson: 'dc143c',
  cyan: '00ffff',
  darkblue: '00008b',
  darkcyan: '008b8b',
  darkgoldenrod: 'b8860b',
  darkgray: 'a9a9a9',
  darkgreen: '006400',
  darkgrey: 'a9a9a9',
  darkkhaki: 'bdb76b',
  darkmagenta: '8b008b',
  darkolivegreen: '556b2f',
  darkorange: 'ff8c00',
  darkorchid: '9932cc',
  darkred: '8b0000',
  darksalmon: 'e9967a',
  darkseagreen: '8fbc8f',
  darkslateblue: '483d8b',
  darkslategray: '2f4f4f',
  darkslategrey: '2f4f4f',
  darkturquoise: '00ced1',
  darkviolet: '9400d3',
  deeppink: 'ff1493',
  deepskyblue: '00bfff',
  dimgray: '696969',
  dimgrey: '696969',
  dodgerblue: '1e90ff',
  firebrick: 'b22222',
  floralwhite: 'fffaf0',
  forestgreen: '228b22',
  fuchsia: 'ff00ff',
  gainsboro: 'dcdcdc',
  ghostwhite: 'f8f8ff',
  gold: 'ffd700',
  goldenrod: 'daa520',
  gray: '808080',
  green: '008000',
  greenyellow: 'adff2f',
  grey: '808080',
  honeydew: 'f0fff0',
  hotpink: 'ff69b4',
  indianred: 'cd5c5c',
  indigo: '4b0082',
  ivory: 'fffff0',
  khaki: 'f0e68c',
  lavender: 'e6e6fa',
  lavenderblush: 'fff0f5',
  lawngreen: '7cfc00',
  lemonchiffon: 'fffacd',
  lightblue: 'add8e6',
  lightcoral: 'f08080',
  lightcyan: 'e0ffff',
  lightgoldenrodyellow: 'fafad2',
  lightgray: 'd3d3d3',
  lightgreen: '90ee90',
  lightgrey: 'd3d3d3',
  lightpink: 'ffb6c1',
  lightsalmon: 'ffa07a',
  lightseagreen: '20b2aa',
  lightskyblue: '87cefa',
  lightslategray: '778899',
  lightslategrey: '778899',
  lightsteelblue: 'b0c4de',
  lightyellow: 'ffffe0',
  lime: '00ff00',
  limegreen: '32cd32',
  linen: 'faf0e6',
  magenta: 'ff00ff',
  maroon: '800000',
  mediumaquamarine: '66cdaa',
  mediumblue: '0000cd',
  mediumorchid: 'ba55d3',
  mediumpurple: '9370db',
  mediumseagreen: '3cb371',
  mediumslateblue: '7b68ee',
  mediumspringgreen: '00fa9a',
  mediumturquoise: '48d1cc',
  mediumvioletred: 'c71585',
  midnightblue: '191970',
  mintcream: 'f5fffa',
  mistyrose: 'ffe4e1',
  moccasin: 'ffe4b5',
  navajowhite: 'ffdead',
  navy: '000080',
  oldlace: 'fdf5e6',
  olive: '808000',
  olivedrab: '6b8e23',
  orange: 'ffa500',
  orangered: 'ff4500',
  orchid: 'da70d6',
  palegoldenrod: 'eee8aa',
  palegreen: '98fb98',
  paleturquoise: 'afeeee',
  palevioletred: 'db7093',
  papayawhip: 'ffefd5',
  peachpuff: 'ffdab9',
  peru: 'cd853f',
  pink: 'ffc0cb',
  plum: 'dda0dd',
  powderblue: 'b0e0e6',
  purple: '800080',
  rebeccapurple: '663399',
  red: 'ff0000',
  rosybrown: 'bc8f8f',
  royalblue: '4169e1',
  saddlebrown: '8b4513',
  salmon: 'fa8072',
  sandybrown: 'f4a460',
  seagreen: '2e8b57',
  seashell: 'fff5ee',
  sienna: 'a0522d',
  silver: 'c0c0c0',
  skyblue: '87ceeb',
  slateblue: '6a5acd',
  slategray: '708090',
  slategrey: '708090',
  snow: 'fffafa',
  springgreen: '00ff7f',
  steelblue: '4682b4',
  tan: 'd2b48c',
  teal: '008080',
  thistle: 'd8bfd8',
  tomato: 'ff6347',
  turquoise: '40e0d0',
  violet: 'ee82ee',
  wheat: 'f5deb3',
  white: 'ffffff',
  whitesmoke: 'f5f5f5',
  yellow: 'ffff00',
  yellowgreen: '9acd32',
};

/** The name of a colour, when it has one (opaque only). */
export function colorName(c: Rgba): string | null {
  if (c.a < 1) return c.a === 0 ? 'transparent' : null;
  const hex = toHex({ ...c, a: 1 })
    .slice(1)
    .toLowerCase();
  return Object.keys(NAMED).find((name) => NAMED[name] === hex) ?? null;
}

const fromHexDigits = (digits: string, order: HexOrder): Rgba | null => {
  if (!/^[0-9a-f]+$/i.test(digits)) return null;
  const full =
    digits.length === 3 || digits.length === 4 ? [...digits].map((d) => d + d).join('') : digits;
  if (full.length !== 6 && full.length !== 8) return null;
  const n = (i: number) => parseInt(full.slice(i, i + 2), 16);
  if (full.length === 6) return { r: n(0), g: n(2), b: n(4), a: 1 };
  return order === 'argb'
    ? { a: round(n(0) / 255, 3), r: n(2), g: n(4), b: n(6) }
    : { r: n(0), g: n(2), b: n(4), a: round(n(6) / 255, 3) };
};

/** A channel of `rgb()`: `128`, `50%`. */
const channel = (s: string) => (s.endsWith('%') ? (parseFloat(s) / 100) * 255 : parseFloat(s));
/** An alpha: `0.5`, `50%`. */
const alpha = (s: string | undefined) =>
  s === undefined ? 1 : clamp(s.endsWith('%') ? parseFloat(s) / 100 : parseFloat(s), 0, 1);

/** Reads a colour; `order` says how 8-digit hex is read (XAML: `argb`). */
export function parseColor(text: string, order: HexOrder = 'rgba'): Rgba | null {
  const s = text.trim().toLowerCase();
  if (s.startsWith('#')) return fromHexDigits(s.slice(1), order);
  if (s === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  if (NAMED[s]) return fromHexDigits(NAMED[s], 'rgba');
  const fn = /^(rgba?|hsla?|hwb|oklch)\(\s*([^)]*)\)$/.exec(s);
  if (fn) {
    const parts = fn[2].split(/\s*[,/]\s*|\s+/).filter(Boolean);
    if (parts.length < 3 || parts.length > 4 || parts.some((p) => !/^-?[\d.]+(%|deg)?$/.test(p)))
      return null;
    const [x, y, z, w] = parts;
    if (fn[1].startsWith('rgb'))
      return {
        r: clamp(round(channel(x)), 0, 255),
        g: clamp(round(channel(y)), 0, 255),
        b: clamp(round(channel(z)), 0, 255),
        a: alpha(w),
      };
    if (fn[1].startsWith('hsl'))
      return { ...hslToRgb(parseFloat(x), parseFloat(y) / 100, parseFloat(z) / 100), a: alpha(w) };
    if (fn[1] === 'oklch')
      return {
        ...oklchToRgb(
          x.endsWith('%') ? parseFloat(x) / 100 : parseFloat(x),
          parseFloat(y),
          parseFloat(z),
        ),
        a: alpha(w),
      };
    return null;
  }
  // .NET: `Color.FromArgb(255, 30, 144, 255)`, `Color.FromRgb(30, 144, 255)`.
  const net = /^color\.from(a?rgb)\(\s*([\d\s,]+)\)$/.exec(s);
  if (net) {
    const n = net[2].split(',').map((p) => parseInt(p.trim(), 10));
    if (net[1] === 'argb' && n.length === 4)
      return { a: round(n[0] / 255, 3), r: n[1], g: n[2], b: n[3] };
    if (n.length === 3) return { r: n[0], g: n[1], b: n[2], a: 1 };
  }
  return null;
}

const two = (n: number) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');

/** `#1e90ff`, or `#1e90ff80` (CSS) / `#801e90ff` (XAML) with transparency. */
export function toHex(c: Rgba, order: HexOrder = 'rgba', upper = false): string {
  const rgb = two(c.r) + two(c.g) + two(c.b);
  const a = two(c.a * 255);
  const text = c.a >= 1 && order === 'rgba' ? rgb : order === 'argb' ? a + rgb : rgb + a;
  return `#${upper ? text.toUpperCase() : text}`;
}

export function rgbToHsl({ r, g, b }: Rgba): { h: number; s: number; l: number } {
  const [rr, gg, bb] = [r / 255, g / 255, b / 255];
  const max = Math.max(rr, gg, bb);
  const min = Math.min(rr, gg, bb);
  const l = (max + min) / 2;
  const d = max - min;
  if (!d) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  const h =
    max === rr
      ? ((gg - bb) / d + (gg < bb ? 6 : 0)) * 60
      : max === gg
        ? ((bb - rr) / d + 2) * 60
        : ((rr - gg) / d + 4) * 60;
  return { h, s, l };
}

export function hslToRgb(h: number, s: number, l: number): Omit<Rgba, 'a'> {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return { r: Math.round(f(0) * 255), g: Math.round(f(8) * 255), b: Math.round(f(4) * 255) };
}

export function rgbToHsv(c: Rgba): Hsva {
  const [r, g, b] = [c.r / 255, c.g / 255, c.b / 255];
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  const h = !d
    ? 0
    : max === r
      ? ((g - b) / d + (g < b ? 6 : 0)) * 60
      : max === g
        ? ((b - r) / d + 2) * 60
        : ((r - g) / d + 4) * 60;
  return { h, s: max ? d / max : 0, v: max, a: c.a };
}

export function hsvToRgb({ h, s, v, a }: Hsva): Rgba {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return { r: Math.round(f(5) * 255), g: Math.round(f(3) * 255), b: Math.round(f(1) * 255), a };
}

/* OKLCH (CSS Color 4), through linear sRGB and OKLab. */
const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const fromLinear = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

export function rgbToOklch(c: Rgba): { l: number; c: number; h: number } {
  const [r, g, b] = [c.r, c.g, c.b].map((v) => toLinear(v / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const chroma = Math.sqrt(A * A + B * B);
  const hue = (Math.atan2(B, A) * 180) / Math.PI;
  return { l: L, c: chroma, h: chroma < 1e-4 ? 0 : (hue + 360) % 360 };
}

export function oklchToRgb(L: number, C: number, H: number): Omit<Rgba, 'a'> {
  const A = C * Math.cos((H * Math.PI) / 180);
  const B = C * Math.sin((H * Math.PI) / 180);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  const r = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const b = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
  const to = (v: number) => clamp(Math.round(fromLinear(v) * 255), 0, 255);
  return { r: to(r), g: to(g), b: to(b) };
}

export const COLOR_FORMATS = ['hex', 'rgb', 'hsl', 'oklch', 'xaml', 'csharp', 'name'] as const;
export type ColorFormat = (typeof COLOR_FORMATS)[number];

/** A colour in a syntax (`name`: `null` when it has none). */
export function formatColor(c: Rgba, format: ColorFormat): string | null {
  const a = round(c.a, 3);
  switch (format) {
    case 'hex':
      return toHex(c);
    case 'rgb':
      return a < 1 ? `rgb(${c.r} ${c.g} ${c.b} / ${a})` : `rgb(${c.r} ${c.g} ${c.b})`;
    case 'hsl': {
      const { h, s, l } = rgbToHsl(c);
      const body = `${round(h)} ${round(s * 100)}% ${round(l * 100)}%`;
      return a < 1 ? `hsl(${body} / ${a})` : `hsl(${body})`;
    }
    case 'oklch': {
      const o = rgbToOklch(c);
      const body = `${round(o.l * 100, 1)}% ${round(o.c, 3)} ${round(o.h, 1)}`;
      return a < 1 ? `oklch(${body} / ${a})` : `oklch(${body})`;
    }
    case 'xaml':
      return toHex(c, 'argb', true);
    case 'csharp':
      return a < 1
        ? `Color.FromArgb(${Math.round(c.a * 255)}, ${c.r}, ${c.g}, ${c.b})`
        : `Color.FromArgb(${c.r}, ${c.g}, ${c.b})`;
    case 'name':
      return colorName(c);
  }
}

/** Relative luminance (WCAG 2.2). */
export function luminance(c: Rgba): number {
  const [r, g, b] = [c.r, c.g, c.b].map((v) => toLinear(v / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** A colour over a background (its alpha blended), for contrast and preview. */
export const over = (c: Rgba, bg: Rgba): Rgba => ({
  r: Math.round(c.r * c.a + bg.r * (1 - c.a)),
  g: Math.round(c.g * c.a + bg.g * (1 - c.a)),
  b: Math.round(c.b * c.a + bg.b * (1 - c.a)),
  a: 1,
});

/** WCAG contrast ratio (1–21) of a text colour over a background, and what it passes. */
export function contrast(text: Rgba, background: Rgba) {
  const bg = over(background, { r: 255, g: 255, b: 255, a: 1 });
  const fg = over(text, bg);
  const [hi, lo] = [luminance(fg), luminance(bg)].sort((x, y) => y - x);
  const ratio = (hi + 0.05) / (lo + 0.05);
  return {
    ratio: round(ratio, 2),
    aa: ratio >= 4.5,
    aaLarge: ratio >= 3,
    aaa: ratio >= 7,
    aaaLarge: ratio >= 4.5,
  };
}

/**
 * Colours written in a text, for the editor's swatches: CSS colours, and for XAML / C# the
 * `#AARRGGBB` form and `Color.FromArgb(…)`. Offsets in the text, end excluded.
 */
export function findColors(
  text: string,
  flavour: 'css' | 'xaml' | 'code',
): { start: number; end: number; color: Rgba; source: string }[] {
  const out: { start: number; end: number; color: Rgba; source: string }[] = [];
  const order: HexOrder = flavour === 'xaml' ? 'argb' : 'rgba';
  const patterns =
    flavour === 'css'
      ? /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|oklch)\([^)\n]{4,60}\)/g
      : flavour === 'xaml'
        ? /#[0-9a-fA-F]{3,8}\b|\bColor\.From(?:Argb|Rgb)\([\d\s,]+\)/g
        : /(?<=["'`])#[0-9a-fA-F]{3,8}(?=["'`])|\b(?:rgba?|hsla?)\([^)\n]{4,60}\)|\bColor\.From(?:Argb|Rgb)\([\d\s,]+\)/g;
  for (const match of text.matchAll(patterns)) {
    const source = match[0];
    // 3, 4, 6 or 8 digits only (`#12345` is no colour; `#region`, `#if` are not hex at all).
    if (source.startsWith('#') && ![4, 5, 7, 9].includes(source.length)) continue;
    const color = parseColor(source, order);
    if (color) out.push({ start: match.index, end: match.index + source.length, color, source });
  }
  return out;
}
