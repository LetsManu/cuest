import { describe, expect, it } from 'vitest';
import { BARD_CSS, POSES, bardScene } from '../../src/arcane/bard-sprite';
import { countElements } from '../../src/arcane/pixel';

const dom = (svg: string): Element => {
  const div = document.createElement('div');
  div.innerHTML = svg;
  return div.firstElementChild!;
};
const count = (svg: string, cls: string): number => dom(svg).querySelectorAll(`.${cls}`).length;

describe('bard scene', () => {
  it('lists the poses', () => {
    expect([...POSES]).toEqual(['sleep', 'wake', 'play', 'fanfare', 'failed']);
  });

  it.each(POSES)('%s scene is pixel-true and within budget', (p) => {
    const svg = bardScene(p, '/cover.png');
    for (const m of svg.matchAll(/\b(x|y|width|height)="(-?[\d.]+)"/g)) expect(Number.isInteger(Number(m[2]))).toBe(true);
    expect(svg).not.toMatch(/rotate|filter/);
    expect(countElements(svg)).toBeLessThanOrEqual(400);
    expect(svg).toContain(`class="stage p-${p}"`);
    const root = dom(svg);
    expect(root.tagName.toLowerCase()).toBe('svg');
    expect(root.getAttribute('viewBox')).toBe('0 0 64 30');
    expect(root.getAttribute('shape-rendering')).toBe('crispEdges');
    expect(root.getAttribute('aria-hidden')).toBe('true');
  });

  it('poses carry their own motion hooks', () => {
    expect(count(bardScene('sleep', null), 'zz')).toBe(1);
    expect(count(bardScene('sleep', null), 'note')).toBe(0);
    expect(count(bardScene('wake', null), 'note')).toBe(1);
    const play = bardScene('play', null);
    expect(count(play, 'strum-a')).toBe(1);
    expect(count(play, 'strum-b')).toBe(1);
    expect(count(play, 'note')).toBe(3);
    expect(count(bardScene('fanfare', null), 'note')).toBe(4);
  });

  it('failed is the sleeping bard under a failed root', () => {
    expect(bardScene('failed', null)).toBe(bardScene('sleep', null).replace('p-sleep', 'p-failed'));
  });

  it('the candle is lit only while awake', () => {
    for (const p of ['play', 'fanfare'] as const) expect(count(bardScene(p, null), 'flame')).toBe(1);
    expect(bardScene('sleep', null)).not.toMatch(/class="flame"/);
  });

  it('shows the cover in the painting, escaped', () => {
    const svg = bardScene('play', '/api/x?a=1&b="2"');
    expect(svg).toContain('<image');
    expect(svg).toContain('href="/api/x?a=1&amp;b=&quot;2&quot;"');
    expect(svg).toContain('image-rendering:pixelated');
    expect(svg).toContain('preserveAspectRatio="xMidYMid slice"');
    expect(bardScene('play', null)).not.toContain('<image');
  });
});

describe('bard CSS', () => {
  it('is stepped, unrotated and stops under reduced motion', () => {
    expect(BARD_CSS).not.toMatch(/rotate|filter:/);
    for (const m of BARD_CSS.matchAll(/animation:[^;}]+/g)) {
      if (/^animation:\s*none\b/.test(m[0])) continue;
      expect(m[0]).toMatch(/steps\(/);
    }
    expect(BARD_CSS).toMatch(/prefers-reduced-motion:\s*reduce/);
    expect(BARD_CSS.slice(BARD_CSS.search(/prefers-reduced-motion/))).toMatch(/animation:none/);
  });

  it('defines every hook and every keyframes it uses', () => {
    for (const h of ['zz', 'note', 'strum-a', 'strum-b', 'flame']) expect(BARD_CSS).toMatch(new RegExp(`\\.${h}\\b`));
    const defined = new Set([...BARD_CSS.matchAll(/@keyframes ([\w-]+)/g)].map((m) => m[1]));
    const used = [...BARD_CSS.matchAll(/animation:\s*([\w-]+)/g)].map((m) => m[1]).filter((n) => n !== 'none');
    expect(used.length).toBeGreaterThan(0);
    for (const n of used) expect(defined).toContain(n);
  });

  it('moves only by whole units', () => {
    for (const m of BARD_CSS.matchAll(/translate[XY]?\(([^)]*)\)/g))
      for (const v of m[1].split(',')) expect(Number.isInteger(parseFloat(v))).toBe(true);
  });
});

describe('bard motion stays on stage', () => {
  /** The translate at the 100% frame of `name`'s keyframes, in scene units. */
  const endShift = (name: string): [number, number] => {
    const body = BARD_CSS.match(new RegExp(`@keyframes ${name}\\{(.*?\\}\\})`))![1];
    const m = body.match(/100%\{[^}]*translate\(\s*(-?\d+)px\s*,\s*(-?\d+)px\s*\)/)!;
    return [Number(m[1]), Number(m[2])];
  };
  const animOf = (cls: string): string => BARD_CSS.match(new RegExp(`\\.${cls}\\{animation:([\\w-]+)`))![1];
  /** Bounds in scene units of every element with class `cls`, with the bard group's offset applied. */
  const bounds = (svg: string, cls: string) => {
    const root = dom(svg);
    const off = root.querySelector('g[transform]')!.getAttribute('transform')!.match(/translate\((-?\d+) (-?\d+)\)/)!;
    const [ox, oy] = [Number(off[1]), Number(off[2])];
    return Array.from(root.querySelectorAll(`.${cls}`)).map((g) => {
      const rs = Array.from(g.querySelectorAll('rect')).map((r) => ['x', 'y', 'width', 'height'].map((k) => Number(r.getAttribute(k))));
      return {
        left: ox + Math.min(...rs.map(([x]) => x)),
        right: ox + Math.max(...rs.map(([x, , w]) => x + w)),
        top: oy + Math.min(...rs.map(([, y]) => y)),
        bottom: oy + Math.max(...rs.map(([, y, , h]) => y + h)),
      };
    });
  };

  it.each([
    ['note', ['wake', 'play', 'fanfare'] as const],
    ['zz', ['sleep', 'failed'] as const],
  ])('every %s starts and ends inside the 64×30 scene', (cls, poses) => {
    const [dx, dy] = endShift(animOf(cls));
    expect(dy).toBeLessThan(0);
    for (const p of poses) {
      const all = bounds(bardScene(p, null), cls);
      expect(all.length).toBeGreaterThan(0);
      for (const b of all) {
        expect(b.top).toBeGreaterThanOrEqual(0);
        expect(b.bottom).toBeLessThanOrEqual(30);
        expect(b.top + dy).toBeGreaterThanOrEqual(0);
        expect(b.bottom + dy).toBeLessThanOrEqual(30);
        expect(b.left + Math.min(0, dx)).toBeGreaterThanOrEqual(0);
        expect(b.right + Math.max(0, dx)).toBeLessThanOrEqual(64);
      }
    }
  });

  it('the stepped rise lands on whole units every frame', () => {
    for (const cls of ['note', 'zz']) {
      const [dx, dy] = endShift(animOf(cls));
      const steps = Number(BARD_CSS.match(new RegExp(`\\.${cls}\\{animation:[^;}]*steps\\((\\d+)\\)`))![1]);
      expect(Number.isInteger(dx / steps)).toBe(true);
      expect(Number.isInteger(dy / steps)).toBe(true);
    }
  });

  it('the sleeping "z" is a pixel Z: full top and bottom rows joined by a falling diagonal', () => {
    const g = dom(bardScene('sleep', null)).querySelector('.zz')!;
    const px = new Set<string>();
    for (const r of Array.from(g.querySelectorAll('rect'))) {
      const [x, y, w, h] = ['x', 'y', 'width', 'height'].map((k) => Number(r.getAttribute(k)));
      for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) px.add(`${x + i},${y + j}`);
    }
    const pts = [...px].map((s) => s.split(',').map(Number));
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const row = (y: number) => pts.filter((p) => p[1] === y).map((p) => p[0]).sort((a, b) => a - b);
    const width = x1 - x0 + 1;
    expect(width).toBeGreaterThanOrEqual(4);
    expect(y1 - y0 + 1).toBeGreaterThanOrEqual(4);
    expect(row(y0)).toHaveLength(width);
    expect(row(y1)).toHaveLength(width);
    let last = x1 + 1;
    for (let y = y0 + 1; y < y1; y++) {
      expect(row(y)).toHaveLength(1);
      expect(row(y)[0]).toBeLessThan(last);
      last = row(y)[0];
    }
  });
});
