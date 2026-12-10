import { describe, expect, it } from 'vitest';
import {
  ACTIVE,
  DEFAULT_PHASES,
  LAUNDRY_CSS,
  PHASES,
  laundrySprite,
  phaseOf,
} from '../../src/arcane/laundry-sprite';
import { countElements } from '../../src/arcane/pixel';

/** Parses a sprite string so it can be queried. */
const dom = (svg: string): Element => {
  const div = document.createElement('div');
  div.innerHTML = svg;
  return div.firstElementChild!;
};

describe('phase mapping', () => {
  it('maps LG states to phases', () => {
    expect(phaseOf('detecting')).toBe('weigh');
    for (const s of ['running', 'rinsing', 'steam_softening', 'refreshing']) expect(phaseOf(s)).toBe('wash');
    expect(phaseOf('spinning')).toBe('spin');
    expect(phaseOf('drying')).toBe('dry');
    expect(phaseOf('cool_down')).toBe('cool');
    for (const s of ['pause', 'rinse_hold', 'reserved']) expect(phaseOf(s)).toBe('pause');
    expect(phaseOf('end')).toBe('done');
    expect(phaseOf('error')).toBe('error');
    for (const s of ['initial', 'power_off', 'sleep', 'unknown', 'unavailable', '', undefined, 'weird']) expect(phaseOf(s)).toBe('off');
  });

  it('extra map overrides defaults', () => {
    expect(phaseOf('running', { running: 'dry' })).toBe('dry');
    expect(phaseOf('x', { x: 'spin' })).toBe('spin');
    expect(phaseOf('running')).toBe('wash');
    expect(DEFAULT_PHASES.x).toBeUndefined();
  });

  it('does not take inherited object keys for states', () => {
    for (const s of ['toString', 'constructor', '__proto__', 'hasOwnProperty']) {
      expect(phaseOf(s)).toBe('off');
      expect(phaseOf(s, {})).toBe('off');
    }
  });

  it('lists the phases and the active ones', () => {
    expect([...PHASES]).toEqual(['weigh', 'wash', 'spin', 'dry', 'cool', 'pause', 'done', 'error', 'off']);
    expect([...ACTIVE].sort()).toEqual(['cool', 'dry', 'spin', 'wash', 'weigh']);
    for (const p of Object.values(DEFAULT_PHASES)) expect(PHASES).toContain(p);
  });
});

describe('sprite', () => {
  it.each(PHASES)('%s sprite is pixel-true and within budget', (p) => {
    const svg = laundrySprite(p);
    for (const m of svg.matchAll(/\b(x|y|width|height)="(-?[\d.]+)"/g)) expect(Number.isInteger(Number(m[2]))).toBe(true);
    expect(svg).not.toMatch(/rotate|filter/);
    expect(countElements(svg)).toBeLessThanOrEqual(400);
    expect(svg).toContain(`p-${p}`);
  });

  it.each(PHASES)('%s sprite is an svg root with the sprite attributes', (p) => {
    const root = dom(laundrySprite(p));
    expect(root.tagName.toLowerCase()).toBe('svg');
    expect(root.getAttribute('viewBox')).toBe('-4 -6 34 34');
    expect(root.getAttribute('shape-rendering')).toBe('crispEdges');
    expect(root.getAttribute('aria-hidden')).toBe('true');
    expect(root.getAttribute('class')).toBe(`machine p-${p}`);
  });

  it.each(PHASES)('%s sprite has no transform attributes for CSS to override', (p) => {
    expect(laundrySprite(p)).not.toMatch(/\btransform=/);
  });

  it('each phase has its own look', () => {
    expect(laundrySprite('weigh')).toMatch(/class="[^"]*rock/);
    expect(laundrySprite('wash')).toMatch(/class="[^"]*wave/);
    expect(laundrySprite('wash')).toMatch(/class="[^"]*bub/);
    expect(laundrySprite('spin')).toMatch(/class="[^"]*shake/);
    expect(laundrySprite('dry')).toMatch(/class="[^"]*heat/);
    expect(laundrySprite('dry')).not.toMatch(/class="[^"]*wave/);
    expect(laundrySprite('done')).toMatch(/door-open/);
    for (const p of ['pause', 'error', 'off'] as const) {
      expect(laundrySprite(p)).not.toMatch(/class="[^"]*(tumble|rock|wave|bub|shake|heat)/);
    }
  });

  it('active phases tumble or rock; the drying phases tumble without water', () => {
    for (const p of ['wash', 'spin', 'dry', 'cool'] as const) expect(laundrySprite(p)).toMatch(/class="[^"]*tumble/);
    expect(laundrySprite('cool')).toMatch(/class="[^"]*spark/);
    expect(laundrySprite('cool')).not.toMatch(/class="[^"]*wave/);
    expect(laundrySprite('done')).toMatch(/class="[^"]*spark/);
    expect(laundrySprite('pause')).toMatch(/class="[^"]*blink/);
    expect(laundrySprite('error')).toMatch(/class="[^"]*blink/);
  });

  it('only the off machine is dimmed', () => {
    for (const p of PHASES) {
      const dimmed = dom(laundrySprite(p)).querySelector('[opacity="0.55"]') !== null;
      expect(dimmed).toBe(p === 'off');
    }
  });

  it('gives every sprite its own clip ids, and every clip reference resolves', () => {
    const a = laundrySprite('wash');
    const b = laundrySprite('wash');
    const ids = (svg: string) => [...svg.matchAll(/<clipPath id="([^"]+)"/g)].map((m) => m[1]);
    expect(ids(a).length).toBeGreaterThan(0);
    for (const id of ids(a)) expect(ids(b)).not.toContain(id);
    for (const p of PHASES) {
      const svg = laundrySprite(p);
      const own = ids(svg);
      for (const m of svg.matchAll(/url\(#([^)]+)\)/g)) expect(own).toContain(m[1]);
    }
  });

  it('every animated class in a sprite has a CSS rule', () => {
    const hooks = ['tumble', 'rock', 'wave', 'bub', 'shake', 'heat', 'spark', 'blink'];
    for (const h of hooks) expect(LAUNDRY_CSS).toMatch(new RegExp(`\\.${h}\\b`));
  });
});

describe('sprite CSS', () => {
  it('CSS is stepped, unrotated and stops under reduced motion', () => {
    expect(LAUNDRY_CSS).not.toMatch(/rotate|filter:/);
    // `animation:none` is the reduced-motion rule, which has no timing.
    for (const m of LAUNDRY_CSS.matchAll(/animation:[^;}]+/g)) {
      if (/^animation:\s*none\b/.test(m[0])) continue;
      expect(m[0]).toMatch(/steps\(/);
    }
    expect(LAUNDRY_CSS).not.toMatch(/animation-timing-function/);
    expect(LAUNDRY_CSS).toMatch(/prefers-reduced-motion:\s*reduce/);
  });

  it('reduced motion turns every sprite animation off, over the more specific rules', () => {
    const block = LAUNDRY_CSS.slice(LAUNDRY_CSS.search(/prefers-reduced-motion:\s*reduce/));
    expect(block).toMatch(/\.machine \*[^{]*\{animation:none!important\}/);
  });

  it('moves only by whole units', () => {
    const moves = [...LAUNDRY_CSS.matchAll(/translate[XY]?\(([^)]*)\)/g)];
    expect(moves.length).toBeGreaterThan(0);
    for (const m of moves) {
      for (const v of m[1].split(',')) expect(Number.isInteger(parseFloat(v))).toBe(true);
    }
    expect(LAUNDRY_CSS).not.toMatch(/scale/);
  });

  it('every keyframes name used is defined', () => {
    const defined = new Set([...LAUNDRY_CSS.matchAll(/@keyframes ([\w-]+)/g)].map((m) => m[1]));
    const used = [...LAUNDRY_CSS.matchAll(/animation(?:-name)?:\s*([\w-]+)/g)].map((m) => m[1]).filter((n) => n !== 'none');
    expect(used.length).toBeGreaterThan(0);
    for (const n of used) expect(defined).toContain(n);
  });
});
