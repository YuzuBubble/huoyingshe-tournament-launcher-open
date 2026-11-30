// Palette math in OKLab so mixed tones keep the accent's perceived hue on both light and dark surfaces.
type Rgb = [number, number, number];

export function parseHex(hex: string): Rgb {
  const value = hex.replace('#', '');
  const full = value.length === 3 ? value.split('').map(c => c + c).join('') : value;
  return [0, 2, 4].map(i => parseInt(full.slice(i, i + 2), 16) / 255) as Rgb;
}

export function toHex([r, g, b]: Rgb) {
  return '#' + [r, g, b].map(c => Math.round(Math.min(1, Math.max(0, c)) * 255).toString(16).padStart(2, '0')).join('');
}

const linear = (c: number) => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
const gamma = (c: number) => c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;

function toOklab(rgb: Rgb): Rgb {
  const [r, g, b] = rgb.map(linear) as Rgb;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

function fromOklab([L, a, b]: Rgb): Rgb {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map(gamma) as Rgb;
}

/** Mixes `amount` of `a` into `b` (0 keeps b, 1 gives a). */
export function mix(a: string, b: string, amount: number) {
  const x = toOklab(parseHex(a)); const y = toOklab(parseHex(b));
  return toHex(fromOklab(x.map((v, i) => v * amount + y[i]! * (1 - amount)) as Rgb));
}

/** Moves the colour to an OKLab lightness while keeping its hue and chroma. */
export function withLightness(hex: string, lightness: number) {
  const [, a, b] = toOklab(parseHex(hex));
  return toHex(fromOklab([lightness, a, b]));
}

export function lightness(hex: string) { return toOklab(parseHex(hex))[0]; }

export function alpha(hex: string, value: number) {
  return `${hex}${Math.round(Math.min(1, Math.max(0, value)) * 255).toString(16).padStart(2, '0')}`;
}
