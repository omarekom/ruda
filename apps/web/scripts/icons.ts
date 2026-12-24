// Paints the app's icons into public/ from the game's own power block texture, so they look
// like the block in the game. Run it after the texture or the icons' look changes:
// pnpm --filter @ruda/web icons
import { writeFileSync } from 'node:fs';
import { paintBevel, paintPowerBlock, POWER_BLOCK_SEED } from '../src/renderer/skins/blockTextures';
import { createPainter, TEXTURE_SIZE as N } from '../src/renderer/skins/texture';
import { encodePng } from './png';
import { parseColor, Raster } from './raster';

const PUBLIC = new URL('../public/', import.meta.url);

/** The Workshop skin's floor, so the icon sits on the same pale stone as blocks in the game. */
const FLOOR = parseColor('#d2ccc0');

/** The block leans this far to the right, so it reads as a thing lying there, not a logo. */
const TILT = (8 * Math.PI) / 180;

/** The block's side as a share of the icon's side. */
const BLOCK_SHARE = 0.6;

/**
 * Android crops maskable icons to shapes as small as a circle 80% across; this keeps the
 * leaning block and its shadow inside it.
 */
const MASKABLE_BLOCK_SHARE = 0.49;

/** A soft, warm shadow below and right of the block; sizes are shares of the block's side. */
const SHADOW = {
  color: parseColor('rgb(60, 40, 20)'),
  alpha: 0.45,
  dx: 0.05,
  dy: 0.09,
  blur: 0.09,
};

/** Samples per pixel side, for smooth edges where the leaning block cuts across pixels. */
const SUPERSAMPLING = 4;

/** The power block as the Workshop skin draws it: the texture with its outline and bevel. */
function powerBlock(): Raster {
  const texture = new Raster(N, N);
  const painter = createPainter(POWER_BLOCK_SEED, N, N, (x, y, w, h, color) =>
    texture.fillRect(x, y, w, h, parseColor(color)),
  );
  paintPowerBlock(painter);
  paintBevel(painter, 0, 0, N, N);
  return texture;
}

/** Blurs a mask in place with a Gaussian of the given deviation, in pixels. */
function blur(mask: Float32Array, size: number, sigma: number): void {
  const radius = Math.ceil(sigma * 3);
  const kernel = Array.from({ length: radius * 2 + 1 }, (_, i) =>
    Math.exp(-((i - radius) ** 2) / (2 * sigma ** 2)),
  );
  const total = kernel.reduce((sum, weight) => sum + weight, 0);
  const pass = (at: (line: number, offset: number) => number): void => {
    const source = mask.slice();
    for (let line = 0; line < size; line++) {
      for (let offset = 0; offset < size; offset++) {
        let sum = 0;
        for (let k = -radius; k <= radius; k++) {
          const along = offset + k;
          if (along >= 0 && along < size)
            sum += (source[at(line, along)] ?? 0) * (kernel[k + radius] ?? 0);
        }
        mask[at(line, offset)] = sum / total;
      }
    }
  };
  pass((row, column) => row * size + column);
  pass((column, row) => row * size + column);
}

/** The block leaning on the floor, filling `share` of an icon `size` pixels across. */
function homeIcon(block: Raster, size: number, share: number): Raster {
  const icon = new Raster(size, size, FLOOR);
  const side = size * share;
  const centre = size / 2;
  const cos = Math.cos(TILT);
  const sin = Math.sin(TILT);
  const samples = SUPERSAMPLING ** 2;

  /** The texel of the block under a point of the icon, if the block covers it. */
  const texelAt = (x: number, y: number): [number, number] | undefined => {
    const dx = x - centre;
    const dy = y - centre;
    const u = (dx * cos + dy * sin) / side + 0.5;
    const v = (-dx * sin + dy * cos) / side + 0.5;
    return u >= 0 && u < 1 && v >= 0 && v < 1 ? [Math.floor(u * N), Math.floor(v * N)] : undefined;
  };
  const eachSample = (px: number, py: number, visit: (x: number, y: number) => void): void => {
    for (let sy = 0; sy < SUPERSAMPLING; sy++) {
      for (let sx = 0; sx < SUPERSAMPLING; sx++) {
        visit(px + (sx + 0.5) / SUPERSAMPLING, py + (sy + 0.5) / SUPERSAMPLING);
      }
    }
  };

  const shadow = new Float32Array(size * size);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let covered = 0;
      eachSample(px, py, (x, y) => {
        if (texelAt(x - side * SHADOW.dx, y - side * SHADOW.dy)) covered++;
      });
      shadow[py * size + px] = covered / samples;
    }
  }
  blur(shadow, size, side * SHADOW.blur);

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      icon.blend(px, py, SHADOW.color, (shadow[py * size + px] ?? 0) * SHADOW.alpha);
      let covered = 0;
      const sum = { r: 0, g: 0, b: 0 };
      eachSample(px, py, (x, y) => {
        const texel = texelAt(x, y);
        if (!texel) return;
        const color = block.pixel(texel[0], texel[1]);
        sum.r += color.r;
        sum.g += color.g;
        sum.b += color.b;
        covered++;
      });
      if (covered > 0) {
        const mean = { r: sum.r / covered, g: sum.g / covered, b: sum.b / covered };
        icon.blend(px, py, mean, covered / samples);
      }
    }
  }
  return icon;
}

/** The block straight and pixel for pixel, as an SVG of runs of same-coloured texels. */
function faviconSvg(block: Raster): string {
  const rects: string[] = [];
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N;) {
      const fill = block.hex(x, y);
      let end = x + 1;
      while (end < N && block.hex(end, y) === fill) end++;
      rects.push(`<rect x="${x}" y="${y}" width="${end - x}" height="1" fill="${fill}"/>`);
      x = end;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${N} ${N}" shape-rendering="crispEdges">${rects.join('')}</svg>\n`;
}

function write(name: string, data: string | Buffer): void {
  writeFileSync(new URL(name, PUBLIC), data);
  console.log(`Wrote public/${name}`);
}

const block = powerBlock();
const png = (size: number, share: number): Buffer => {
  const icon = homeIcon(block, size, share);
  return encodePng(size, size, icon.bytes());
};

write('favicon.svg', faviconSvg(block));
write('apple-touch-icon.png', png(180, BLOCK_SHARE));
write('icon-192.png', png(192, BLOCK_SHARE));
write('icon-512.png', png(512, BLOCK_SHARE));
write('icon-maskable-512.png', png(512, MASKABLE_BLOCK_SHARE));
