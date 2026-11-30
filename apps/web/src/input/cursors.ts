/**
 * Selection mode's own mouse cursors, drawn as pixel art like the game's icons, so the mode
 * shows right where the player looks. `#` is the outline, `o` the fill and `+` the frame of
 * the area being selected; the hot spot is the arrow's tip in the top left corner.
 */
const SELECT_PIXELS = [
  '#...............',
  '##..............',
  '#o#.............',
  '#oo#............',
  '#ooo#...........',
  '#oooo#..........',
  '#ooooo#.........',
  '#oooooo#........',
  '#oooo####.......',
  '#o#oo#..........',
  '##.#oo#.+.+.+.+.',
  '#..#oo#.........',
  '....##..+......+',
  '................',
  '........+......+',
  '........+.+.+.+.',
];

/** The same arrow with a plus: a click places what is in hand. */
const PLACE_PIXELS = [
  '#...............',
  '##..............',
  '#o#.............',
  '#oo#............',
  '#ooo#...........',
  '#oooo#..........',
  '#ooooo#.........',
  '#oooooo#........',
  '#oooo####.......',
  '#o#oo#....###...',
  '##.#oo#...#o#...',
  '#..#oo#.###o###.',
  '....##..#ooooo#.',
  '........###o###.',
  '..........#o#...',
  '..........###...',
];

const COLORS: Readonly<Record<string, string>> = { '#': '#000', o: '#fff', '+': '#7b85c6' };
/** Each pixel of the picture is this many screen pixels. */
const SCALE = 2;

function cursor(pixels: readonly string[], fallback: string): string {
  const rects = pixels.flatMap((row, y) =>
    [...row].map((pixel, x) => {
      const color = COLORS[pixel];
      return color ? `<rect x="${x}" y="${y}" width="1" height="1" fill="${color}"/>` : '';
    }),
  );
  const size = pixels.length * SCALE;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${pixels.length} ${pixels.length}" shape-rendering="crispEdges">${rects.join('')}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") 0 0, ${fallback}`;
}

/** Selection mode, pointing at nothing in particular: a press starts a new selection. */
export const SELECT_CURSOR = cursor(SELECT_PIXELS, 'default');
/** A paste or a module in hand: a click places it. */
export const PLACE_CURSOR = cursor(PLACE_PIXELS, 'copy');
