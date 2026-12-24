export interface Rgb {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

export interface Rgba extends Rgb {
  /** Opacity, 0–1. */
  readonly a: number;
}

/** A CSS colour as the textures write them: `#rrggbb`, `rgb(r, g, b)` or `rgba(r, g, b, a)`. */
export function parseColor(css: string): Rgba {
  const hex = /^#([0-9a-f]{6})$/i.exec(css);
  if (hex?.[1]) {
    const n = parseInt(hex[1], 16);
    return { r: n >> 16, g: (n >> 8) & 0xff, b: n & 0xff, a: 1 };
  }
  const fn = /^rgba?\(([^)]*)\)$/.exec(css);
  const parts = fn?.[1]?.split(',').map(Number) ?? [];
  const [r, g, b, a = 1] = parts;
  if (r === undefined || g === undefined || b === undefined || parts.some(Number.isNaN)) {
    throw new Error(`Unsupported colour: ${css}`);
  }
  return { r, g, b, a };
}

const toByte = (value: number): number => Math.max(0, Math.min(255, Math.round(value)));

/** An opaque RGB image that colours are blended onto, as on a canvas. */
export class Raster {
  private readonly rgb: Float32Array;

  constructor(
    readonly width: number,
    readonly height: number,
    background: Rgb = { r: 0, g: 0, b: 0 },
  ) {
    this.rgb = new Float32Array(width * height * 3);
    for (let i = 0; i < width * height; i++)
      this.rgb.set([background.r, background.g, background.b], i * 3);
  }

  pixel(x: number, y: number): Rgb {
    const i = (y * this.width + x) * 3;
    return { r: this.rgb[i] ?? 0, g: this.rgb[i + 1] ?? 0, b: this.rgb[i + 2] ?? 0 };
  }

  /** Lays `color` over the pixel with the given opacity. */
  blend(x: number, y: number, color: Rgb, alpha: number): void {
    const i = (y * this.width + x) * 3;
    const keep = 1 - alpha;
    this.rgb[i] = (this.rgb[i] ?? 0) * keep + color.r * alpha;
    this.rgb[i + 1] = (this.rgb[i + 1] ?? 0) * keep + color.g * alpha;
    this.rgb[i + 2] = (this.rgb[i + 2] ?? 0) * keep + color.b * alpha;
  }

  fillRect(x: number, y: number, w: number, h: number, color: Rgba): void {
    for (let py = y; py < y + h; py++) {
      for (let px = x; px < x + w; px++) this.blend(px, py, color, color.a);
    }
  }

  hex(x: number, y: number): string {
    const { r, g, b } = this.pixel(x, y);
    return `#${[r, g, b].map((c) => toByte(c).toString(16).padStart(2, '0')).join('')}`;
  }

  bytes(): Uint8Array {
    return Uint8Array.from(this.rgb, toByte);
  }
}
