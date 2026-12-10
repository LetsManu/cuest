import { describe, expect, it } from 'vitest';
import { columns, countElements, disc, rect, tri } from '../../src/arcane/pixel';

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

  it('countElements counts rect, g and polygon', () => {
    expect(countElements('<g><rect/><rect/></g><polygon/>')).toBe(4);
  });
});
