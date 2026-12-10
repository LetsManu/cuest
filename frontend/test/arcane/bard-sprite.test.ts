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
