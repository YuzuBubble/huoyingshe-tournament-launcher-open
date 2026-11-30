// Displacement maps for liquid glass, after Kyant0/AndroidLiquidGlass's backdrop shaders (Apache-2.0):
// RoundedRectSDF, the refraction shader's circleMap bend and the dispersion shader's quadrant spread.
// feDisplacementMap reads them as P'(p) = P(p + scale * (C(p) - 0.5)), so each channel stores
// 0.5 + offset / scale and the filter's scale is set to twice the largest offset.

function sdRoundedRect(x: number, y: number, hx: number, hy: number, r: number) {
  const cx = Math.abs(x) - (hx - r); const cy = Math.abs(y) - (hy - r);
  const outside = Math.hypot(Math.max(cx, 0), Math.max(cy, 0)) - r;
  return outside + Math.min(Math.max(cx, cy), 0);
}

function gradSdRoundedRect(x: number, y: number, hx: number, hy: number, r: number): [number, number] {
  const cx = Math.abs(x) - (hx - r); const cy = Math.abs(y) - (hy - r);
  const sx = Math.sign(x) || 1; const sy = Math.sign(y) || 1;
  if (cx >= 0 || cy >= 0) {
    const gx = Math.max(cx, 0); const gy = Math.max(cy, 0); const length = Math.hypot(gx, gy) || 1;
    return [sx * gx / length, sy * gy / length];
  }
  const gradX = cy <= cx ? 1 : 0;
  return [sx * gradX, sy * (1 - gradX)];
}

const circleMap = (x: number) => 1 - Math.sqrt(Math.max(0, 1 - x * x));

export interface LensMapOptions {
  width: number; height: number; radius: number;
  /** Width of the bending band along the rim, in CSS px. */
  refractionHeight: number;
  /** Largest bend at the rim, in CSS px; content is pulled from further inside the shape. */
  refractionAmount: number;
  /** Spread colours apart across the rim as the dispersion shader does. */
  dispersion?: boolean;
  /** Map pixels per CSS px. */
  density?: number;
}

export interface LensMaps { scale: number; red: string; green: string; blue: string }

const rimCache = new Map<string, string>();

/**
 * The backdrop library's Highlight.Default: a 0.5dp rim, blurred by half its width, white at 50%, lit by
 * |dot(normal, (cos 45°, sin 45°))| so the top-left and bottom-right edges glow. Composited normally, not with Plus.
 */
export function rimImage(width: number, height: number, radius: number) {
  const density = Math.min(3, Math.max(1, globalThis.devicePixelRatio || 1));
  const key = `${width}x${height}r${radius}@${density}`;
  const hit = rimCache.get(key);
  if (hit) return hit;
  const w = Math.max(1, Math.round(width * density)); const h = Math.max(1, Math.round(height * density));
  const hx = width / 2; const hy = height / 2; const r = Math.min(radius, hx, hy);
  const gradRadius = Math.min(r * 1.5, Math.min(hx, hy));
  // 2·ceil(0.5dp in pixels), back in CSS px, as HighlightModifier strokes it.
  const stroke = (2 * Math.ceil(Math.min(0.5, Math.min(hx, hy)) * density)) / density / 2;
  const image = new ImageData(w, h);
  const light = [Math.cos(Math.PI / 4), Math.sin(Math.PI / 4)];
  for (let j = 0; j < h; j += 1) {
    for (let i = 0; i < w; i += 1) {
      const x = (i + 0.5) / density - hx; const y = (j + 0.5) / density - hy;
      const sd = sdRoundedRect(x, y, hx, hy, r);
      if (sd > 0.5 || sd < -stroke - 0.75) continue;
      // Coverage of the inside band [-stroke, 0], softened by the 0.25dp blur.
      const edge = Math.min(1, Math.max(0, 0.5 - sd * density)) * Math.min(1, Math.max(0, (sd + stroke + 0.25) / 0.5));
      if (edge <= 0) continue;
      const [gx, gy] = gradSdRoundedRect(x, y, hx, hy, gradRadius);
      const intensity = Math.abs(gx * light[0]! + gy * light[1]!);
      const index = (j * w + i) * 4;
      image.data[index] = 255; image.data[index + 1] = 255; image.data[index + 2] = 255;
      image.data[index + 3] = Math.round(255 * 0.5 * intensity * edge);
    }
  }
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  canvas.getContext('2d')!.putImageData(image, 0, 0);
  const url = canvas.toDataURL('image/png');
  if (rimCache.size > 24) rimCache.clear();
  rimCache.set(key, url);
  return url;
}

const cache = new Map<string, LensMaps>();

/** Builds the maps once per shape; the `green` map alone is the plain refraction lens. */
export function lensMaps(options: LensMapOptions): LensMaps {
  const density = options.density ?? Math.min(2, Math.max(1, Math.round(globalThis.devicePixelRatio || 1)));
  const key = JSON.stringify({ ...options, density });
  const hit = cache.get(key);
  if (hit) return hit;
  const w = Math.max(1, Math.round(options.width * density));
  const h = Math.max(1, Math.round(options.height * density));
  const hx = options.width / 2; const hy = options.height / 2;
  const radius = Math.min(options.radius, hx, hy);
  const gradRadius = Math.min(radius * 1.5, Math.min(hx, hy));
  const amount = options.refractionAmount;
  // The shader blends seven taps along the spread; each channel's weighted mean tap sits this far along it
  // (red 3/7, green 2/21, blue -2/3), and a single tap there per channel stands in for the blend.
  const channels = options.dispersion ? [3 / 7, 2 / 21, -2 / 3] : [0];
  const scale = Math.max(1, amount * 2 * (1 + Math.max(...channels.map(Math.abs))));
  const images = channels.map(() => new ImageData(w, h));
  for (let j = 0; j < h; j += 1) {
    for (let i = 0; i < w; i += 1) {
      const x = (i + 0.5) / density - hx; const y = (j + 0.5) / density - hy;
      let dx = 0; let dy = 0; let spread = 0;
      const sd = sdRoundedRect(x, y, hx, hy, radius);
      if (-sd < options.refractionHeight) {
        // Inward: the FlClash port passes minus the amount, so the rim shows what lies further inside.
        const d = -circleMap(1 - -Math.min(sd, 0) / options.refractionHeight) * amount;
        const [gx, gy] = gradSdRoundedRect(x, y, hx, hy, gradRadius);
        const length = Math.hypot(gx, gy) || 1;
        dx = d * gx / length; dy = d * gy / length;
        spread = (x * y) / (hx * hy);
      }
      const index = (j * w + i) * 4;
      channels.forEach((mean, c) => {
        // Red leans one way across each quadrant and blue the other, as the shader's taps do.
        const k = 1 + mean * spread;
        const data = images[c]!.data;
        data[index] = Math.round((0.5 + (dx * k) / scale) * 255);
        data[index + 1] = Math.round((0.5 + (dy * k) / scale) * 255);
        data[index + 2] = 128; data[index + 3] = 255;
      });
    }
  }
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const context = canvas.getContext('2d')!;
  const urls = images.map(image => { context.putImageData(image, 0, 0); return canvas.toDataURL('image/png'); });
  const maps = options.dispersion ? { scale, red: urls[0]!, green: urls[1]!, blue: urls[2]! } : { scale, red: urls[0]!, green: urls[0]!, blue: urls[0]! };
  if (cache.size > 24) cache.clear();
  cache.set(key, maps);
  return maps;
}
