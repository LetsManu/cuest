import { disc, discSpans, rect, rectSpans, shape, tri, triSpans } from './pixel';
import { clamp01, lightLevel, mix, moonXY, skyColors, starOpacity, sunXY, type SkyBox, type SunInfo } from './sky';
import type { SkyWeather, WeatherKind } from './village';

/**
 * The alpine pixel village as SVG markup on a one-unit grid. Pure: equal input gives an equal string.
 * The header mounts `svg` inside its own <svg viewBox=VIEW.box> and animates the classed parts with CSS.
 */

export type Layout = 'phone' | 'wide';

/**
 * Both view boxes are shown whole (`meet`); the scene draws past them, so a card of another shape shows more sky
 * above or more landscape to the sides instead of cropping. Wide is anchored bottom-left: past 430 units the
 * landscape runs on to the right (out to x 900, a 2560 px card), and above 57 units of height more sky shows.
 */
export const VIEW: Record<Layout, { w: number; h: number; box: string; aspect: string }> = {
  phone: { w: 130, h: 70, box: '0 0 130 70', aspect: 'xMidYMax meet' },
  wide: { w: 430, h: 57, box: '0 0 430 57', aspect: 'xMinYMax meet' },
};

/**
 * Cloud drift per layout, in scene units: the header's keyframes run translateX from `from` to `to` in one-unit steps.
 * `view` is the width a card normally shows (phone 390 px, wide 1280 px). Cloud counts scale by path / view so the
 * view holds about as many clouds as the weather asks for, and durations by path / 430 so that every cloud moves
 * 430 units in 70 to 110 s (divided by the weather's speed) in both layouts.
 */
export const DRIFT: Record<Layout, { from: number; to: number; view: number }> = {
  phone: { from: -150, to: 280, view: 130 },
  wide: { from: -25, to: 900, view: 430 },
};

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SceneInput {
  layout: Layout;
  sun: SunInfo;
  weather: SkyWeather;
  fall: WeatherKind;
  /** Lit light slots, 0..5. */
  lit: number;
  /**
   * Wall-clock seconds (Date.now() / 1000). Used only for the cloud delays, so a rebuilt scene picks the drift up
   * where the old one was instead of sending every cloud back to its start.
   */
  clock?: number;
}

export interface Scene {
  svg: string;
  /** Top sky colour, for the `.sky` background behind the scene. */
  top: string;
  /** Light level L, 0 (night) to 1 (day). */
  light: number;
  /** Star opacity. */
  stars: number;
  /** Door leaf colour for the light level (the header draws the phone door over the doorway). */
  door: string;
  /** Phone only: where the header draws the door leaf, smoke and robot. */
  anchors: { door?: Box; chimney?: { x: number; y: number }; robot?: { x: number; y: number; span: number } };
}

interface Frame {
  /** Landscape and sky extent, in layout units. */
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  /** The ground is drawn in phone units (meadow at y 58, bottom 70) and shifted by dy. */
  dy: number;
  /** Sky bands run from `bands` down to y1; above it the sky is one rect in the top colour. */
  bands: number;
  sky: SkyBox;
  /** Range of the clouds' top rows. */
  cloudY: [number, number];
  /** Star fields: count and spread of each. */
  stars: { n: number; x: [number, number]; y: [number, number] }[];
  /** Rain and snow spawn range and height, and a count multiplier that keeps the 0..130 density of the phone header. */
  fall: { x: [number, number]; y: number; scale: number };
  seed: number;
}

const FRAME: Record<Layout, Frame> = {
  phone: {
    x0: -130, x1: 260, y0: -30, y1: 70, dy: 0, bands: -30,
    // The title and status line cover about x 5..84, y 6..26 at 390 px, and the far peak at x 71 rises to y 27, so an
    // orb held under the text there would hide behind it. The sun and moon cross the open sky right of the text
    // instead, rising and setting low at its edge, and stay under the text left of x 84.
    sky: { x0: 74, x1: 126, horizon: 58, top: 6, clear: { x: 84, y: 30, ramp: 12 } },
    cloudY: [-2, 16], stars: [{ n: 147, x: [-130, 260], y: [-30, 34] }], fall: { x: [-146, 260], y: -4, scale: 390 / 160 }, seed: 4242,
  },
  wide: {
    // Ground lowered so the chalet roof (y 27) clears the title block at every width.
    x0: 0, x1: 900, y0: -60, y1: 57, dy: -6, bands: 0,
    sky: { x0: 10, x1: 420, horizon: 52, top: 6 },
    cloudY: [1, 12],
    stars: [{ n: 200, x: [0, 900], y: [0, 30] }, { n: 100, x: [0, 430], y: [-30, 0] }],
    fall: { x: [-16, 900], y: -28, scale: 2 }, seed: 9001,
  },
};

const GROUND = 70;
const GOLD = '#f7d27a';

/** Seeded Park-Miller generator, as in the mockup; the first value is discarded. */
function rng(seed: number): () => number {
  let s = seed;
  const next = () => (s = (s * 16807) % 2147483647) / 2147483647;
  next();
  return next;
}

const op = (v: number) => `style="opacity:${v.toFixed(2)}"`;
const group = (inner: string, attrs: string) => (inner ? `<g ${attrs}>${inner}</g>` : '');

/** A filled silhouette under fn as one stepped polygon: one-unit columns, integer vertices. */
function stairs(fn: (x: number) => number, x0: number, x1: number, bottom: number, fill: string, attrs = ''): string {
  const pts = [`${x0},${bottom}`];
  let prev = bottom;
  for (let x = x0; x < x1; x++) {
    const t = Math.min(Math.round(fn(x + 0.5)), bottom - 1);
    if (x === x0 || t !== prev) {
      if (x !== x0) pts.push(`${x},${prev}`);
      pts.push(`${x},${t}`);
      prev = t;
    }
  }
  pts.push(`${x1},${prev}`, `${x1},${bottom}`);
  return `<polygon points="${pts.join(' ')}" fill="${fill}"${attrs ? ' ' + attrs : ''}/>`;
}

/** Snowcaps: one stepped polygon per stretch of ridge above `line`, with a jagged lower edge. */
function caps(fn: (x: number) => number, x0: number, x1: number, line: number, fill: string): string {
  let out = '';
  let top: string[] = [];
  let bottom: string[] = [];
  const flush = () => {
    if (top.length) out += `<polygon points="${[...top, ...bottom.reverse()].join(' ')}" fill="${fill}"/>`;
    top = [];
    bottom = [];
  };
  for (let x = x0; x < x1; x++) {
    const t = Math.round(fn(x + 0.5));
    if (t >= line) {
      flush();
      continue;
    }
    const b = line + (x & 1 ? 0 : 1);
    top.push(`${x},${t}`, `${x + 1},${t}`);
    bottom.push(`${x},${b}`, `${x + 1},${b}`);
  }
  flush();
  return out;
}

/** Mountain peaks: the mockup's ridge in the middle, seeded alternating peaks out to both sides. */
const PEAKS: [number, number][] = (() => {
  const core: [number, number][] = [[0, 40], [13, 29], [26, 37], [41, 23], [57, 36], [71, 27], [87, 39], [100, 25], [115, 35], [130, 30]];
  const out = [...core];
  const grow = (dir: 1 | -1, seed: number, limit: number) => {
    const r = rng(seed);
    let [x, y] = dir > 0 ? core[core.length - 1] : core[0];
    while (dir > 0 ? x < limit : x > limit) {
      x += dir * Math.round(12 + r() * 6);
      y = y < 32 ? Math.round(34 + r() * 6) : Math.round(22 + r() * 8);
      if (dir > 0) out.push([x, y]);
      else out.unshift([x, y]);
    }
  };
  grow(1, 77, 920);
  grow(-1, 131, -150);
  return out;
})();

const lerp = (pts: [number, number][]) => (x: number): number => {
  for (let i = 0; i < pts.length - 1; i++) {
    const [xa, ya] = pts[i];
    const [xb, yb] = pts[i + 1];
    if (x <= xb) return ya + ((yb - ya) * (x - xa)) / (xb - xa);
  }
  return pts[pts.length - 1][1];
};
const FAR = lerp(PEAKS);
const NEAR = lerp(PEAKS.map(([x, y]) => [x + 7, y + 10] as [number, number]));
const MEADOW = (x: number) => 58 - 0.7 * Math.sin((x * 3) / 50);

/** The row of small pines as one height profile (two tiers per pine). */
const PINE_ROW = (() => {
  const r = rng(555);
  const pines: { x: number; base: number; h: number }[] = [];
  for (let x = -134; x < 910; x += 14 / 3) pines.push({ x: x + r() * 2, base: 55 + r() * 1.3, h: 5.3 + r() * 3.3 });
  return (x: number): number => {
    let top = GROUND;
    for (const p of pines) {
      const d = Math.abs(x - p.x);
      const w1 = 0.32 * p.h;
      const w2 = 0.42 * p.h;
      if (d <= w1) top = Math.min(top, p.base - p.h + (d / w1) * 0.58 * p.h);
      if (d <= w2) top = Math.min(top, p.base - 0.62 * p.h + (d / w2) * (0.62 * p.h - 1));
    }
    return top;
  };
})();

/** A big two-tier pine standing on y, as one stepped polygon. */
const pine = (x: number, y: number, h: number, fill: string): string =>
  shape([
    ...triSpans(Math.round(x - 0.32 * h), Math.round(x + 0.32 * h), Math.round(y - 0.42 * h), Math.round(y - h)),
    ...triSpans(Math.round(x - 0.42 * h), Math.round(x + 0.42 * h), y - 1, Math.round(y - 0.62 * h)),
  ], fill);

/** The extra big pines and hut that fill the right of the wide scene, on past 430 units for very wide cards. */
const WIDE_PINES: [number, number][] = [
  [150, 12], [158, 16], [196, 11], [236, 15], [246, 12], [300, 17], [310, 12], [352, 14], [384, 18], [396, 13], [420, 15],
  [468, 13], [478, 17], [530, 12], [586, 16], [596, 12], [652, 15], [700, 13], [712, 17], [770, 12], [824, 16], [834, 12], [888, 14],
];

/** Light slots in lighting order: chalet ground left, chalet upper left, barn, lamp, chalet upper right. */
const SLOTS: { x: number; y: number; w: number; h: number; halo: number }[] = [
  { x: 16, y: 53, w: 3, h: 3, halo: 5 },
  { x: 16, y: 44, w: 3, h: 3, halo: 5 },
  { x: 63, y: 51, w: 3, h: 3, halo: 5 },
  { x: 84, y: 43, w: 3, h: 2, halo: 9 },
  { x: 34, y: 44, w: 3, h: 3, halo: 5 },
];

export function alpineScene(i: SceneInput): Scene {
  const f = FRAME[i.layout];
  const phone = i.layout === 'phone';
  const e = i.sun.elevation;
  const w = i.weather;
  const c = w.cover;
  const L = lightLevel(e);
  const { top, bottom } = skyColors(e, c);
  const so = starOpacity(e, c);
  const gold = clamp01(1 - Math.abs(e - 1.5) / 6) * (1 - c);
  const m = (night: string, day: string) => mix(night, day, L);
  const P = {
    far: mix(m('#1a2238', '#7e9ab0'), bottom, 0.35),
    meadow: m('#16281f', '#5c8a45'),
    snow: m('#9aa6bc', '#f6f8fc'),
    pines: m('#0f1d18', '#2f5a3a'),
    mist: m('#2a3050', '#f4f6fa'),
    wood: m('#2a1d14', '#8a5a34'),
    plaster: m('#2c2a2a', '#e8dcc4'),
    roof: m('#2a2424', '#5b4a44'),
    timber: m('#1c1712', '#5a3a26'),
    shutter: m('#13261c', '#3e7a4e'),
    brick: m('#3a2420', '#8a4a3a'),
    door: m('#24160f', '#6a3e22'),
    doorway: m('#0e0a08', '#2a1a10'),
    barn: m('#26180f', '#7a4a28'),
    barnDoor: m('#1e130c', '#5a3418'),
    wall2: m('#2a2520', '#c69f78'),
    tree: m('#12241a', '#3f7a3a'),
    tree2: m('#0f1e16', '#336830'),
    post: m('#1c1a20', '#3b3a44'),
    win: m('#2c3048', '#9cc3e0'),
  };
  const near = mix(P.far, m('#0e1420', '#46607a'), 0.55);

  // Sky bands (a plain top-colour rect above them), and the band colour at a given y (for the moon's cut).
  const BANDS = 14;
  const bandY = (k: number) => Math.round(f.bands + (k * (f.y1 - f.bands)) / BANDS);
  const bandColor = (k: number) => mix(top, bottom, k / (BANDS - 1));
  let sky = rect(f.x0, f.y0, f.x1 - f.x0, f.bands - f.y0, top);
  for (let k = 0; k < BANDS; k++) sky += rect(f.x0, bandY(k), f.x1 - f.x0, bandY(k + 1) - bandY(k), bandColor(k));
  const skyAt = (y: number) => bandColor(Math.min(BANDS - 1, Math.max(0, Math.floor(((y - f.bands) / (f.y1 - f.bands)) * BANDS))));

  // Stars, in four twinkle groups with one animation each.
  let stars = '';
  if (so > 0) {
    const r = rng(f.seed + 7);
    const tw = ['', '', '', ''];
    let k = 0;
    for (const { n, x: sx, y: sy } of f.stars) {
      for (let j = 0; j < n; j++, k++) {
        const x = sx[0] + r() * (sx[1] - sx[0]);
        const y = sy[0] + r() * (sy[1] - sy[0]);
        tw[k % 4] += rect(x, y, 1, 1, '#f4ecd8', 'class="star"');
      }
    }
    stars = `<g ${op(so)}>${tw.map((g, n) => group(g, `class="tw" style="animation-delay:-${(n * 0.875).toFixed(3)}s"`)).join('')}</g>`;
  }

  // Sun and moon, behind the mountains.
  let orbs = '';
  const sp = sunXY(i.sun, f.sky);
  if (sp) {
    const col = mix('#ff8a4c', '#fff1bf', clamp01(e / 12));
    const r = Math.round(4 + (1 - clamp01(e / 10)) * 1.4);
    orbs += `<g class="sun" ${op(1 - c * 0.85)}><g ${op(0.16)}>${disc(sp.x, sp.y, Math.round(r * 2.4), col)}</g>` +
      `<g ${op(0.22)}>${disc(sp.x, sp.y, Math.round(r * 1.5), col)}</g>${disc(sp.x, sp.y, r, col)}</g>`;
  }
  const mp = moonXY(i.sun, f.sky);
  if (mp) {
    const o = (1 - c * 0.9) * clamp01((-e - 3) / 4);
    orbs += `<g class="moon" ${op(o)}><g ${op(0.1)}>${disc(mp.x, mp.y, 7, '#f3e6c0')}</g>` +
      `${disc(mp.x, mp.y, 4, '#f3e6c0')}${disc(mp.x + 2, mp.y - 1, 3, skyAt(mp.y - 1))}</g>`;
  }

  // Clouds: stepped lumps over a flat base, darker underside; drift comes from the header's CSS (DRIFT).
  // All clouds of a scene share one duration and evenly spread phases, so the view never runs empty; the phase is
  // offset by the wall clock, so a rebuilt scene keeps every cloud where it was.
  const cBase = mix(m('#2b3145', '#ffffff'), '#f4a27e', gold * 0.55);
  const cCol = mix(cBase, m('#1b1f2c', '#7c8596'), c * 0.75);
  const cUnder = mix(cCol, '#000000', 0.14);
  let clouds = '';
  if (w.clouds > 0) {
    const r = rng(f.seed + 11);
    const drift = DRIFT[i.layout];
    const path = drift.to - drift.from;
    const n = Math.round((w.clouds * path) / drift.view);
    const dur = Math.round(((70 + r() * 40) / w.speed) * (path / 430));
    const now = i.clock ?? 0;
    for (let k = 0; k < n; k++) {
      const s = 0.75 + r() * 0.55;
      const y = Math.round(f.cloudY[0] + r() * (f.cloudY[1] - f.cloudY[0])) + Math.round(2 * s) + Math.round(5 * s);
      const phase = (k + 0.5 * r()) / n;
      const delay = (((now + phase * dur) % dur) + dur) % dur;
      const a = Math.round(4 * s);
      const bw = Math.round(19 * s);
      const bh = Math.max(2, Math.round(4 * s));
      const body = shape([
        ...discSpans(0, y, a), ...discSpans(Math.round(5 * s), y - Math.round(2 * s), Math.round(5 * s)),
        ...discSpans(Math.round(11 * s), y, a), ...rectSpans(-a, y, bw, bh),
      ], cCol) + rect(1 - a, y + bh - 1, bw - 2, 1, cUnder);
      clouds += `<g class="cloud" style="animation-duration:${dur}s;animation-delay:-${delay.toFixed(1)}s">${body}</g>`;
    }
  }

  // Ground, in phone units, shifted up for the wide layout.
  const gx0 = f.x0;
  const gx1 = f.x1;
  const mist = w.mist;
  const shift = (s: string) => (f.dy ? `<g transform="translate(0 ${f.dy})">${s}</g>` : s);
  // Back to front: far range, near range, mist (with a fainter row above and below), then the clouds, then the rest.
  const my = 46 - (mist - 1) * 5;
  const mh = 10 * mist;
  const back = stairs(FAR, gx0, gx1, GROUND, P.far) + caps(FAR, gx0, gx1, 28, P.snow) +
    stairs(NEAR, gx0, gx1, GROUND, near) + caps(NEAR, gx0, gx1, 38, P.snow) +
    group(rect(gx0, my, gx1 - gx0, mh, P.mist) + rect(gx0, my - 1, gx1 - gx0, 1, P.mist, op(0.5)) +
      rect(gx0, my + mh, gx1 - gx0, 1, P.mist, op(0.5)), `class="mist" ${op((0.18 + c * 0.2) * mist)}`);
  let ground =
    stairs(PINE_ROW, gx0, gx1, GROUND, P.pines) +
    stairs(MEADOW, gx0, gx1, GROUND, P.meadow, 'class="meadow"') +
    group(w.snow ? stairs(MEADOW, gx0, gx1, GROUND, P.snow) : '', 'class="snow"');

  // Chalet: chimney, wooden upper floor with balcony, plastered ground floor, wide shallow roof.
  ground += rect(36, 33, 3, 7, P.brick, 'class="chimney"') +
    rect(13, 42, 28, 9, P.wood) + rect(13, 51, 28, 8, P.plaster) +
    tri(7, 47, 43, 33, P.roof) + rect(7, 41, 40, 2, P.roof);
  for (const [x, y] of [[16, 44], [34, 44], [16, 53], [34, 53]]) ground += rect(x - 1, y, 1, 3, P.shutter) + rect(x + 3, y, 1, 3, P.shutter);
  for (let k = 0; k < 15; k++) ground += rect(13 + 2 * k, 47, 1, 3, P.timber);
  ground += rect(12, 50, 30, 1, P.timber) + rect(34, 53, 3, 3, P.win); // the ground-floor right window is never a slot
  ground += rect(24, 51, 7, 8, P.timber) + rect(25, 52, 5, 7, phone ? P.doorway : P.door);
  // Barn, lamp post, two big pines.
  ground += rect(52, 48, 17, 11, P.barn) + tri(49, 72, 48, 40, P.roof) + rect(54, 51, 6, 8, P.barnDoor) +
    rect(85, 45, 1, 14, P.post) + rect(84, 42, 3, 1, P.post) +
    pine(107, 59, 18, P.tree2) + pine(117, 59, 14, P.tree);
  let snow = rect(36, 32, 3, 1, P.snow) + tri(7, 47, 41, 33, P.snow) + tri(49, 72, 46, 40, P.snow) +
    pine(107, 47, 5, P.snow) + pine(117, 49, 4, P.snow);
  if (!phone) {
    WIDE_PINES.forEach(([x, h], k) => {
      ground += pine(x, 59, h, k & 1 ? P.tree : P.tree2);
      snow += pine(x, 59 - Math.round(0.7 * h), Math.round(0.3 * h), P.snow);
    });
    ground += rect(262, 52, 14, 7, P.wall2) + tri(259, 279, 53, 46, P.roof) + rect(265, 55, 3, 4, P.door) + rect(271, 54, 3, 2, P.win);
    snow += tri(259, 279, 51, 46, P.snow);
  }
  if (w.snow) ground += group(snow, 'class="snow"');

  // Light slots and their halos.
  const lit = Math.max(0, Math.min(SLOTS.length, Math.round(i.lit)));
  let halos = '';
  let wins = '';
  SLOTS.forEach((s, k) => {
    const on = k < lit;
    if (on && L < 0.55) {
      const cx = s.x + s.w / 2;
      const cy = s.y + s.h / 2;
      halos += `<g class="halo"><g ${op(0.14)}>${disc(cx, cy, s.halo, GOLD)}</g><g ${op(0.14)}>${disc(cx, cy, Math.round(s.halo * 0.6), GOLD)}</g></g>`;
    }
    const off = k === 3 ? P.post : P.win;
    wins += rect(s.x, s.y, s.w, s.h, on ? GOLD : off, on ? `class="win lit" style="animation-delay:${(k * 0.9).toFixed(1)}s"` : 'class="win"');
  });
  ground += halos + wins;

  // Golden-hour wash, rain and snow particles, lightning.
  const warm = gold > 0.02 ? rect(f.x0, f.y0, f.x1 - f.x0, f.y1 - f.y0, '#ff9a5a', op(gold * 0.1)) : '';
  let fx = '';
  {
    const r = rng(f.seed + 3);
    const drop = m('#8fa3c0', '#d2e0f2');
    const parts = (count: number, cls: 'drop' | 'flake', dur: number) => {
      const n = Math.round(count * f.fall.scale);
      for (let k = 0; k < n; k++) {
        const x = f.fall.x[0] + r() * (f.fall.x[1] - f.fall.x[0]);
        const y = f.fall.y - r() * 5;
        const d = dur * (0.85 + ((k * 7) % 5) * 0.08);
        const style = `style="animation-duration:${d.toFixed(2)}s;animation-delay:-${(r() * d).toFixed(2)}s"`;
        fx += cls === 'drop' ? rect(x, y, 1, 3, drop, `class="drop" ${style}`) : rect(x, y, 1, 1, '#f6f8ff', `class="flake" ${style}`);
      }
    };
    const k = i.fall;
    if (k === 'snow') parts(18, 'flake', 6);
    else if (k === 'mix') {
      parts(9, 'drop', 1.1);
      parts(9, 'flake', 6);
    } else if (k === 'heavy') parts(28, 'drop', 0.8);
    else if (k === 'rain' || k === 'storm') parts(16, 'drop', 1.1);
    if (k === 'storm' || k === 'flash') fx += rect(f.x0, f.y0, f.x1 - f.x0, f.y1 - f.y0, '#e8eeff', 'class="flash" opacity="0"');
  }

  return {
    svg: sky + stars + orbs + shift(back) + clouds + shift(ground) + warm + fx,
    top,
    door: P.door,
    light: L,
    stars: so,
    anchors: phone
      ? { door: { x: 25, y: 52, w: 5, h: 7 }, chimney: { x: 37, y: 32 }, robot: { x: 20, y: 62, span: 44 } }
      : {},
  };
}
