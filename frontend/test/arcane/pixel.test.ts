import { describe, expect, it } from 'vitest';
import { columns, countElements, disc, discSpans, rect, shape, tri, triSpans, type Span } from '../../src/arcane/pixel';

const rects = (svg: string) =>
  [...svg.matchAll(/<rect x="(-?\d+)" y="(-?\d+)" width="(\d+)" height="(\d+)"/g)].map(m => ({
    x: +m[1], y: +m[2], w: +m[3], h: +m[4],
  }));

describe('pixel primitives', () => {
  it('rect drops empty shapes and rounds to integers', () => {
    expect(rect(1.4, 2.6, 3.5, 0.4, '#fff')).toBe('');
    expect(rect(1.4, 2.6, 3.5, 1, '#fff')).toContain('x="1" y="3" width="4" height="1"');
    expect(rect(0, 0, 2, 2, '#fff', 'class="win lit"')).toContain('class="win lit"');
  });

  it('disc is a symmetric stepped circle', () => {
    const rows = rects(disc(10, 10, 3, '#fff'));
    expect(rows).toHaveLength(6);
    expect(rows[0].w).toBe(rows[5].w);
    expect(Math.max(...rows.map(r => r.w))).toBe(6);
    expect(disc(10, 10, 3, '#fff')).not.toContain('opacity');
    expect(disc(10, 10, 3, '#fff', 0.5)).toContain('opacity="0.5"');
  });

  it('tri is a stepped triangle', () => {
    const rows = rects(tri(0, 10, 10, 5, '#fff'));
    expect(rows).toHaveLength(5);
    expect(rows[rows.length - 1].w).toBe(10);
    expect(rows[0].w).toBeLessThanOrEqual(2);
  });

  it('columns merges equal tops', () => {
    const flat = columns(() => 40, 0, 130, 70, '#000');
    expect(rects(flat)).toHaveLength(1);
    expect(rects(flat)[0].w).toBe(130);
    const wavy = columns(x => 40 + 5 * Math.sin(x / 9), -130, 260, 70, '#000');
    expect(rects(wavy).length).toBeLessThanOrEqual(390);
    expect(wavy).not.toMatch(/="\d*\.\d/);
  });

  it('shape draws stacked one-span rows as one stepped polygon covering the same cells', () => {
    const spans: Span[] = [...discSpans(10, 10, 4), ...discSpans(15, 8, 5), [10, 6, 22]];
    const svg = shape(spans, '#fff', 'class="x"');
    expect(countElements(svg)).toBe(1);
    expect(svg).toMatch(/^<polygon points="[-\d, ]+" fill="#fff" class="x"\/>$/);
    // Rasterise the polygon by row: each row's span is the union of the input spans on that row.
    const pts = /points="([^"]+)"/.exec(svg)![1].split(' ').map(p => p.split(',').map(Number));
    const want = new Map<number, [number, number]>();
    for (const [y, a, b] of spans) {
      const w = want.get(y);
      want.set(y, w ? [Math.min(w[0], a), Math.max(w[1], b)] : [a, b]);
    }
    for (const [y, [a, b]] of want) {
      const xs: number[] = [];
      for (let k = 0; k < pts.length; k++) {
        const [x1, y1] = pts[k];
        const [x2, y2] = pts[(k + 1) % pts.length];
        if (x1 === x2 && Math.min(y1, y2) <= y && Math.max(y1, y2) >= y + 1) xs.push(x1);
      }
      expect([Math.min(...xs), Math.max(...xs)], `row ${y}`).toEqual([a, b]);
    }
  });

  it('shape falls back to rects for rows with gaps and matches tri rows', () => {
    const gap = shape([[0, 0, 2], [0, 5, 7], [1, 0, 7]], '#000');
    expect(rects(gap)).toHaveLength(2);
    expect(countElements(gap)).toBe(3);
    expect(shape([], '#000')).toBe('');
    const t = tri(0, 10, 10, 5, '#fff');
    expect(rects(t).map(r => [r.y, r.x, r.x + r.w])).toEqual(triSpans(0, 10, 10, 5));
  });

  it('countElements counts rect, g and polygon', () => {
    expect(countElements('<g><rect/><rect/></g><polygon/>')).toBe(4);
  });
});
