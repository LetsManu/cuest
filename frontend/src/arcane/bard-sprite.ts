import { type Span, rect, shape } from './pixel';

/**
 * The bard card's tavern stage: one SVG scene per pose. One unit is one art pixel; every coordinate is an integer and
 * every motion is a stepped whole-unit move (BARD_CSS), so the scene stays crisp. The card embeds BARD_CSS next to it.
 */

export type Pose = 'sleep' | 'wake' | 'play' | 'fanfare' | 'failed';

export const POSES: readonly Pose[] = ['sleep', 'wake', 'play', 'fanfare', 'failed'];

const OUTLINE = '#0B0D1C';

/** Palette letters of the bard's character map. */
const P: Record<string, string> = {
  h: '#B8323A', H: '#7E1F28', f: '#F7D27A', s: '#F2C9A0', S: '#D9A07A', e: '#14172A', m: '#8A3A3A',
  c: '#7A5BC4', C: '#523A8F', g: '#C9A14A', b: '#6B5A2E', k: '#3A4068', d: '#2B2620', l: '#C8884A',
  L: '#7A4E24', o: '#2B1A0E', n: '#8A5A2E',
};

const BODY = [
  '..........f.........', '.........ff.........', '......hhhhf.........', '.....hhhhhhh........',
  '....hhhhhhhhh.......', '...HHHHHHHHHHH......', '.....sssssss........', '.....s#sss#s........',
  '.....sssssss........', '......ssmss.........', '.......sss..........', '.....cgggggc........',
  '....ccccccccc.......', '...ccccccccccc......', '...cCcccccccCc......', '...cccbbbbbccc......',
  '...ccccccccccc......', '....ccccccccc.......', '....CCCCCCCCC.......', '.....kkk.kkk........',
  '.....kkk.kkk........', '.....kkk.kkk........', '....ddd...ddd.......', '....ddd...ddd.......',
];

const W = 22;

/** The bard as a character grid: eyes shut or open, the lute `ludy` rows lower, and hands as [x, y] pairs. */
function grid(shut: boolean, ludy: number, hands: [number, number][]): string[][] {
  const G = BODY.map((r) => [...r]);
  if (shut) {
    for (const x of [6, 7, 9, 10]) G[7][x] = 'S';
  } else {
    G[7][6] = 'e';
    G[7][10] = 'e';
  }
  const set = (x: number, y: number, c: string) => {
    if (y < 0 || y >= G.length || x < 0 || x >= W) return;
    while (G[y].length < W) G[y].push('.');
    G[y][x] = c;
  };
  const cx = 9;
  const cy = 16 + ludy;
  for (let y = -2; y <= 2; y++)
    for (let x = -3; x <= 3; x++) {
      if ((x * x) / 10 + (y * y) / 5 > 1) continue;
      set(cx + x, cy + y, x + y > 1 ? 'L' : 'l');
    }
  set(cx, cy, 'o');
  set(cx - 1, cy, 'o');
  for (let i = 1; i <= 6; i++) set(cx + 2 + i, cy - 1 - i, 'n');
  set(cx + 9, cy - 8, 'L');
  set(cx + 9, cy - 9, 'L');
  set(cx + 10, cy - 9, 'g');
  set(cx + 8, cy - 9, 'g');
  for (const [x, y] of hands) {
    set(x, y, 's');
    set(x + 1, y, 's');
  }
  return G;
}

/** The grid drawn with a one-pixel dark outline; equal colours merge into as few shapes as possible. */
function draw(G: string[][]): string {
  const H = G.length;
  const at = (x: number, y: number) => y >= 0 && y < H && x >= 0 && x < W && !!G[y][x] && G[y][x] !== '.';
  const byColour = new Map<string, Span[]>();
  const add = (fill: string, x: number, y: number) => {
    const spans = byColour.get(fill) ?? [];
    const last = spans[spans.length - 1];
    if (last && last[0] === y && last[2] === x) last[2] = x + 1;
    else spans.push([y, x, x + 1]);
    byColour.set(fill, spans);
  };
  for (let y = -1; y <= H; y++)
    for (let x = -1; x <= W; x++) {
      if (at(x, y)) continue;
      if (at(x - 1, y) || at(x + 1, y) || at(x, y - 1) || at(x, y + 1)) add(OUTLINE, x, y);
    }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (at(x, y)) add(P[G[y][x]], x, y);
  let out = '';
  for (const [fill, spans] of byColour) out += shape(spans, fill);
  return out;
}

const R = rect;

/** A music note whose bottom-left is at (x, y). */
const note = (x: number, y: number, fill: string, k = '') =>
  `<g class="note${k ? ' ' + k : ''}" fill="${fill}">${R(x, y, 2, 2, fill)}${R(x + 1, y - 3, 1, 3, fill)}${R(x + 2, y - 3, 1, 1, fill)}</g>`;

/** The sleeping bard's "z": a 5×5 pixel Z beside his hat. */
const ZZ = '#CFC8DB';

const HANDS_A: [number, number][] = [[14, 12], [6, 15]];
const HANDS_B: [number, number][] = [[14, 12], [6, 17]];

function bard(pose: Pose): string {
  if (pose === 'sleep' || pose === 'failed') {
    return (
      draw(grid(true, 2, [[6, 18], [13, 17]])) +
      `<g class="zz" fill="${ZZ}">${R(16, 2, 5, 1, ZZ)}${R(19, 3, 1, 1, ZZ)}${R(18, 4, 1, 1, ZZ)}${R(17, 5, 1, 1, ZZ)}${R(16, 6, 5, 1, ZZ)}</g>`
    );
  }
  const a = draw(grid(false, 0, HANDS_A));
  if (pose === 'play') {
    return (
      `<g class="strum-a">${a}</g><g class="strum-b">${draw(grid(false, 0, HANDS_B))}</g>` +
      note(19, 8, '#F7D27A') + note(22, 12, '#B98CFF', 'd2') + note(20, 16, '#8FDCFF', 'd3')
    );
  }
  if (pose === 'wake') return a + note(20, 9, '#F7D27A');
  return a + note(19, 8, '#F7D27A') + note(22, 11, '#7FD17E', 'd2') + note(20, 15, '#F7D27A', 'd3') + note(25, 14, '#FFB27A', 'd2');
}

/** Escapes a string for use inside a double-quoted attribute. */
const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const CLIP_ID = 'cuest-bard-art';

/** The painting: gold frame with the album cover inside (or an empty dark frame). */
function painting(cover: string | null): string {
  let o = R(38, 2, 16, 14, '#6B5A2E') + R(39, 3, 14, 12, '#C9A14A');
  if (cover) {
    o +=
      `<clipPath id="${CLIP_ID}">${R(40, 4, 12, 10, '#fff')}</clipPath>` +
      `<image href="${esc(cover)}" x="40" y="4" width="12" height="10" preserveAspectRatio="xMidYMid slice" ` +
      `clip-path="url(#${CLIP_ID})" style="image-rendering:pixelated"/>`;
  } else {
    o += R(40, 4, 12, 10, '#1D2140') + R(45, 7, 3, 3, '#33395F');
  }
  return o;
}

/** The whole tavern stage with the bard acting out `pose`. `cover` is the picture for the painting, if any. */
export function bardScene(pose: Pose, cover: string | null): string {
  let o = `<svg class="stage p-${pose}" viewBox="0 0 64 30" shape-rendering="crispEdges" aria-hidden="true">`;
  // Plank wall and floor.
  for (let i = 0; i < 6; i++) o += R(0, i * 4, 64, 4, i % 2 ? '#2E2433' : '#352A38') + R(0, i * 4 + 3, 64, 1, '#231B28');
  for (const x of [14, 30, 46]) o += R(x, 0, 1, 24, '#231B28');
  o += R(0, 23, 64, 7, '#4A3524') + R(0, 23, 64, 1, '#6B4A2E') + R(0, 26, 64, 1, '#3A2A1C');
  // Window with a moon.
  o += R(2, 3, 9, 10, '#6B5A2E') + R(3, 4, 7, 8, '#14172A') + R(6, 4, 1, 8, '#6B5A2E') + R(3, 8, 7, 1, '#6B5A2E') + R(8, 5, 2, 2, '#FFE7A8');
  o += painting(cover);
  // Rug.
  o += R(12, 27, 24, 2, '#7E1F28') + R(13, 27, 22, 1, '#B8323A');
  // Candle on a stool.
  const lit = pose === 'play' || pose === 'fanfare';
  o += R(56, 17, 7, 2, '#7A4E24') + R(57, 19, 1, 6, '#5A3A1E') + R(61, 19, 1, 6, '#5A3A1E') + R(58, 13, 2, 4, '#ECE4D2');
  if (lit) {
    o += `<g class="flame">${R(58, 11, 2, 2, '#FFB27A')}${R(59, 10, 1, 1, '#FFE7A8')}</g>`;
    o += R(53, 7, 11, 13, '#FFE7A8', 'opacity="0.07"');
  } else {
    o += R(58, 11, 2, 2, '#D9862B');
  }
  o += `<g transform="translate(14 3)">${bard(pose)}</g>`;
  return o + '</svg>';
}

const STAGE = '.stage';

/**
 * Keyframes and classes for the scene. Every animation is stepped and moves by whole units per step; the second
 * strumming frame is hidden unless animated, so reduced motion leaves one still picture. Notes and the "z" start low
 * enough that their whole rise stays inside the 64×30 scene.
 */
export const BARD_CSS: string =
  `${STAGE} .strum-a{animation:bd-fr .6s steps(1) infinite}` +
  `${STAGE} .strum-b{opacity:0;animation:bd-fr .6s steps(1) infinite reverse}` +
  '@keyframes bd-fr{0%{opacity:1}50%{opacity:0}}' +
  `${STAGE} .note{animation:bd-rise 2.4s steps(4) infinite}` +
  `${STAGE} .note.d2{animation-delay:-.8s}${STAGE} .note.d3{animation-delay:-1.6s}` +
  '@keyframes bd-rise{0%{transform:translate(0,0);opacity:1}100%{transform:translate(4px,-8px);opacity:0}}' +
  `${STAGE} .zz{animation:bd-drift 3s steps(2) infinite}` +
  '@keyframes bd-drift{0%{transform:translate(0,0);opacity:1}100%{transform:translate(2px,-4px);opacity:0}}' +
  `${STAGE} .flame{animation:bd-flame .5s steps(2) infinite}` +
  '@keyframes bd-flame{50%{transform:translateY(-1px)}}' +
  `@media (prefers-reduced-motion: reduce){${STAGE} *{animation:none!important}}`;
