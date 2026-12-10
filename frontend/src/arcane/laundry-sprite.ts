import { discSpans, rect, shape } from './pixel';

/**
 * The laundry card's washing machine: machine states mapped to phases, and one pixel sprite per phase as an SVG
 * string. One unit is one art pixel; every coordinate is an integer and every motion is a stepped whole-unit
 * translate (LAUNDRY_CSS), so the sprite stays crisp. The card embeds LAUNDRY_CSS next to the sprite.
 */

export type Phase = 'weigh' | 'wash' | 'spin' | 'dry' | 'cool' | 'pause' | 'done' | 'error' | 'off';

export const PHASES: readonly Phase[] = ['weigh', 'wash', 'spin', 'dry', 'cool', 'pause', 'done', 'error', 'off'];

/** Phases in which the machine is working (the card lights its border). */
export const ACTIVE: ReadonlySet<Phase> = new Set<Phase>(['weigh', 'wash', 'spin', 'dry', 'cool']);

/** LG ThinQ washer-dryer states. Any other state is `off`. */
export const DEFAULT_PHASES: Readonly<Record<string, Phase>> = Object.freeze({
  detecting: 'weigh',
  running: 'wash',
  rinsing: 'wash',
  // "Standby": switched on, not washing yet.
  initial: 'off',
  steam_softening: 'wash',
  refreshing: 'wash',
  spinning: 'spin',
  drying: 'dry',
  cool_down: 'cool',
  pause: 'pause',
  rinse_hold: 'pause',
  reserved: 'pause',
  end: 'done',
  error: 'error',
});

const own = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);

/** The phase for a machine state; `extra` adds or overrides state → phase entries. */
export function phaseOf(state: string | undefined, extra: Record<string, Phase> = {}): Phase {
  if (state === undefined) return 'off';
  if (own(extra, state)) return extra[state];
  if (own(DEFAULT_PHASES, state)) return DEFAULT_PHASES[state];
  return 'off';
}

const C = {
  body: '#DCDFE8',
  bodyHi: '#F1F2F7',
  bodySh: '#AEB3C4',
  panel: '#C6CAD8',
  seam: '#969CB2',
  foot: '#5E6380',
  ring: '#767C96',
  ringHi: '#B9BED0',
  hole: '#4A5070',
  glass: '#1E2A48',
  glassHi: '#3A4C78',
  doorGlass: '#2B3A5E',
  led: '#16241D',
  ledOn: '#7FD17E',
  ledErr: '#FF8A7A',
  button: '#E0605A',
  water: '#3F8FD6',
  waterHi: '#8FC8F2',
  foam: '#E8F4FF',
  gold: '#F7D27A',
  spark: '#FFE7A8',
  ember: '#FFB27A',
  emberTint: '#FF8A3D',
  frost: '#BFE6FF',
  frostTint: '#8FDCFF',
  spinLine: '#8FDCFF',
};

/** Porthole centre and glass radius. */
const CX = 13;
const CY = 16;
const GLASS_R = 5;

const R = rect;
const D = (cx: number, cy: number, r: number, fill: string, attrs = '') => shape(discSpans(cx, cy, r), fill, attrs);

/** The laundry: four pieces of clothing. */
const PIECES: { w: number; h: number; fill: string }[] = [
  { w: 2, h: 3, fill: '#F2C14E' },
  { w: 2, h: 2, fill: '#5BC0B4' },
  { w: 3, h: 2, fill: '#E0605A' },
  { w: 2, h: 2, fill: '#B98CFF' },
];

/** Eight points clockwise from the top on a stepped circle of radius 3 (tumble) and 4 (spin, pressed to the wall). */
const ORBIT: Record<3 | 4, [number, number][]> = {
  3: [[0, -3], [2, -2], [3, 0], [2, 2], [0, 3], [-2, 2], [-3, 0], [-2, -2]],
  4: [[0, -4], [3, -3], [4, 0], [3, 3], [0, 4], [-3, 3], [-4, 0], [-3, -3]],
};

/** Where piece i starts on the orbit: a quarter turn apart, like the clothes in a turning drum. */
const START = [0, 2, 4, 6];

/** The pieces at their start points on an orbit; each moves along it by its own keyframes. */
function tumble(r: 3 | 4, cls: string): string {
  const pieces = PIECES.map(({ w, h, fill }, i) => {
    const [px, py] = ORBIT[r][START[i]];
    return R(CX + px - Math.floor(w / 2), CY + py - Math.floor(h / 2), w, h, fill, `class="l${i}"`);
  }).join('');
  return `<g class="${cls}">${pieces}</g>`;
}

/** The laundry lying at the bottom of the drum. */
const PILE = `${R(9, 18, 3, 2, '#E0605A')}${R(12, 19, 3, 2, '#F2C14E')}${R(15, 18, 2, 2, '#5BC0B4')}${R(12, 17, 2, 2, '#B98CFF')}`;

/** Water with its surface at `level`; `moving` makes the surface run. */
function water(level: number, moving: boolean): string {
  let crests = '';
  for (let x = 4; x < 28; x += 4) crests += R(x, level - 1, 2, 1, C.waterHi);
  const body = `${crests}${R(4, level, 24, 1, C.waterHi)}${R(4, level + 1, 24, 6, C.water)}`;
  return moving ? `<g class="wave">${body}</g>` : body;
}

const delay = (s: number) => `style="animation-delay:-${s.toFixed(2)}s"`;

function bubbles(): string {
  let s = '';
  for (let i = 0; i < 5; i++) s += R(8 + ((i * 3) % 10), 20 - (i % 2), 1, 1, C.foam, `class="bub" ${delay(i * 0.37)}`);
  return s;
}

/** A four-point sparkle centred on (x, y). */
const sparkle = (x: number, y: number, d: number, fill: string) =>
  `<g class="spark" ${delay(d)}>${R(x, y - 1, 1, 3, fill)}${R(x - 1, y, 3, 1, fill)}</g>`;

/** Heat shimmer: three wiggles rising above the machine. */
function heat(): string {
  let s = '';
  for (let i = 0; i < 3; i++) {
    const x = 8 + i * 5;
    s += `<g class="heat" ${delay(i * 0.6)}>${R(x, 0, 1, 1, C.ember)}${R(x + 1, -1, 1, 1, C.ember)}${R(x, -2, 1, 1, C.ember)}${R(x + 1, -3, 1, 1, C.ember)}</g>`;
  }
  return s;
}

/** A small balance scale above the machine. */
const SCALE = `${R(13, -5, 1, 1, C.gold)}${R(10, -4, 7, 1, C.gold)}${R(10, -3, 1, 2, C.gold)}${R(16, -3, 1, 2, C.gold)}${R(9, -1, 3, 1, C.gold)}${R(15, -1, 3, 1, C.gold)}`;

/** Motion lines on both sides of the spinning machine. */
const LINES = `<g class="lines">${[[12, 0], [15, 1], [18, 0]]
  .map(([y, out]) => R(-2 - out, y, 2, 1, C.spinLine) + R(26 + out, y, 2, 1, C.spinLine))
  .join('')}</g>`;

/** Two digits, the second blinking. */
const digits = (fill: string) => `${R(12, 5, 2, 1, fill)}${R(15, 5, 2, 1, fill, 'class="blink"')}`;

interface Look {
  /** Inside the glass, clipped to it. */
  inner: string;
  /** Above the machine (not shaken). */
  above?: string;
  /** On the display. */
  display?: string;
  shake?: boolean;
  dim?: boolean;
  open?: boolean;
}

function look(phase: Phase, id: string): Look {
  switch (phase) {
    case 'weigh':
      return {
        inner: `<g class="rock">${PILE}</g>`,
        above: SCALE,
        display: `<clipPath id="${id}d">${R(12, 5, 6, 1, '#fff')}</clipPath><g clip-path="url(#${id}d)"><g class="fill">${R(12, 5, 6, 1, C.ledOn)}</g></g>`,
      };
    case 'wash':
      return { inner: water(17, true) + tumble(3, 'tumble') + bubbles(), display: digits(C.ledOn) };
    case 'spin':
      return { inner: water(19, true) + tumble(4, 'tumble fast'), above: LINES, display: R(12, 5, 5, 1, C.ledOn, 'class="blink"'), shake: true };
    case 'dry':
      return {
        inner: tumble(3, 'tumble slow') + R(8, 11, 10, 10, C.emberTint, 'opacity="0.28"'),
        above: heat(),
        display: digits(C.ember),
      };
    case 'cool':
      return {
        inner: tumble(3, 'tumble slow') + R(8, 11, 10, 10, C.frostTint, 'opacity="0.22"'),
        above: sparkle(9, -2, 0, C.frost) + sparkle(17, -3, 0.9, C.frost),
        display: digits(C.frostTint),
      };
    case 'pause':
      return {
        inner: water(18, false) + PILE,
        display: `<g class="blink">${R(13, 4, 1, 3, C.ledOn)}${R(15, 4, 1, 3, C.ledOn)}</g>`,
      };
    case 'done':
      return {
        inner: PILE,
        above: sparkle(5, 0, 0, C.spark) + sparkle(13, -3, 0.6, C.spark) + sparkle(21, -1, 1.2, C.spark),
        display: R(12, 5, 5, 1, C.ledOn),
        open: true,
      };
    case 'error':
      // An "E" and a bar, blinking red.
      return {
        inner: PILE,
        display: `<g class="blink">${R(12, 4, 2, 1, C.ledErr)}${R(12, 5, 1, 1, C.ledErr)}${R(12, 6, 2, 1, C.ledErr)}${R(15, 5, 2, 1, C.ledErr)}</g>`,
      };
    case 'off':
      return { inner: PILE, dim: true };
  }
}

let seq = 0;

/** The machine acting out `phase`. Each call gets its own clip ids, so several sprites can share a page. */
export function laundrySprite(phase: Phase): string {
  const id = `cuest-lg${++seq}`;
  const l = look(phase, id);
  const porthole = l.open
    ? D(CX, CY, GLASS_R + 1, C.hole)
    : D(CX, CY, GLASS_R + 2, C.ring) + D(CX, CY, GLASS_R + 1, C.ringHi);
  const glint = l.open ? '' : R(10, 12, 2, 1, C.glassHi) + R(9, 13, 1, 1, C.glassHi);
  const door = l.open
    ? `<g class="door-open">${D(3, 16, 6, C.ring)}${D(3, 16, 5, C.ringHi)}${D(3, 16, 4, C.doorGlass)}${R(1, 13, 2, 1, C.glassHi)}</g>`
    : '';
  const attrs = (l.shake ? ' class="shake"' : '') + (l.dim ? ' opacity="0.55"' : '');
  return (
    `<svg class="machine p-${phase}" viewBox="-4 -6 34 34" shape-rendering="crispEdges" aria-hidden="true">` +
    `<clipPath id="${id}">${D(CX, CY, GLASS_R, '#fff')}</clipPath>` +
    `<g${attrs}>` +
    R(3, 25, 3, 1, C.foot) +
    R(20, 25, 3, 1, C.foot) +
    R(2, 3, 22, 22, C.body) +
    R(2, 3, 22, 1, C.bodyHi) +
    R(23, 3, 1, 22, C.bodySh) +
    R(2, 24, 22, 1, C.bodySh) +
    R(2, 4, 22, 4, C.panel) +
    R(2, 8, 22, 1, C.seam) +
    D(6, 6, 2, C.ring) +
    R(6, 5, 1, 1, C.ringHi) +
    R(11, 4, 8, 3, C.led) +
    (l.display ?? '') +
    R(21, 5, 1, 1, C.seam) +
    R(21, 6, 1, 1, C.button) +
    porthole +
    D(CX, CY, GLASS_R, C.glass) +
    `<g clip-path="url(#${id})">${l.inner}</g>` +
    glint +
    door +
    `</g>` +
    (l.above ?? '') +
    `</svg>`
  );
}

/** Keyframes moving piece i along an orbit: eight whole-unit offsets from its start point, one per step. */
function orbitKeyframes(r: 3 | 4, i: number): string {
  const pts = ORBIT[r];
  const [x0, y0] = pts[START[i]];
  let stops = '';
  for (let j = 0; j <= 8; j++) {
    const [x, y] = pts[(START[i] + j) % 8];
    stops += `${j * 12.5}%{transform:translate(${x - x0}px,${y - y0}px)}`;
  }
  return `@keyframes lg-o${r}-${i}{${stops}}`;
}

const pieceRules = PIECES.map(
  (_, i) =>
    `.machine .tumble>.l${i}{animation:lg-o3-${i} 3.2s steps(1) infinite}` +
    `.machine .tumble.slow>.l${i}{animation:lg-o3-${i} 5s steps(1) infinite}` +
    `.machine .tumble.fast>.l${i}{animation:lg-o4-${i} .6s steps(1) infinite}` +
    orbitKeyframes(3, i) +
    orbitKeyframes(4, i),
).join('');

/**
 * Keyframes and classes for the sprite. Every animation is stepped and moves by whole units. Rules are scoped to
 * `.machine` so they win over the shared Arcane theme's own `.wave` and `.spark`; reduced motion stops them all and
 * leaves the picture as drawn.
 */
export const LAUNDRY_CSS: string =
  pieceRules +
  '.machine .rock{animation:lg-rock 2.6s steps(1) infinite}' +
  '@keyframes lg-rock{0%{transform:translate(-2px,-1px)}25%{transform:translate(0,0)}50%{transform:translate(2px,-1px)}75%{transform:translate(0,0)}100%{transform:translate(-2px,-1px)}}' +
  '.machine .wave{animation:lg-wave 1.2s steps(4) infinite}' +
  '@keyframes lg-wave{from{transform:translateX(0)}to{transform:translateX(-4px)}}' +
  '.machine .bub{animation:lg-bub 1.6s steps(6) infinite}' +
  '@keyframes lg-bub{from{transform:translateY(0);opacity:1}to{transform:translateY(-6px);opacity:0}}' +
  '.machine .shake{animation:lg-shake .32s steps(1) infinite}' +
  '@keyframes lg-shake{0%,100%{transform:translate(0,0)}25%{transform:translate(1px,0)}50%{transform:translate(0,-1px)}75%{transform:translate(-1px,0)}}' +
  '.machine .lines{animation:lg-blink .5s steps(1) infinite}' +
  '.machine .heat{animation:lg-heat 1.8s steps(3) infinite}' +
  '@keyframes lg-heat{from{transform:translateY(0);opacity:1}to{transform:translateY(-3px);opacity:0}}' +
  '.machine .spark{display:inline;animation:lg-spark 1.8s steps(2) infinite}' +
  '@keyframes lg-spark{0%,100%{opacity:.25}50%{opacity:1}}' +
  '.machine .blink{animation:lg-blink 1s steps(1) infinite}' +
  '@keyframes lg-blink{50%{opacity:0}}' +
  '.machine .fill{animation:lg-fill 2.6s steps(6) infinite}' +
  '@keyframes lg-fill{0%{transform:translateX(-6px)}86%,100%{transform:translateX(0)}}' +
  '@media (prefers-reduced-motion: reduce){.machine *{animation:none!important}}';
