// Pixel-grid SVG markup builders. One unit is one art pixel, so every
// coordinate and size is an integer. Colors are trusted internal values.

const int = Math.round;

/** A filled rectangle snapped to the grid, or '' when it would be empty. */
export function rect(x: number, y: number, w: number, h: number, fill: string, attrs = ''): string {
  const rw = int(w);
  const rh = int(h);
  if (rw <= 0 || rh <= 0) return '';
  return `<rect x="${int(x)}" y="${int(y)}" width="${rw}" height="${rh}" fill="${fill}"${attrs ? ' ' + attrs : ''}/>`;
}

/** One row of a pixel shape: [y, left, right), all integers. */
export type Span = [number, number, number];

/** The rows of a stepped circle. */
export function discSpans(cx: number, cy: number, r: number): Span[] {
  const out: Span[] = [];
  for (let dy = -r; dy < r; dy++) {
    const yy = dy + 0.5;
    const half = Math.sqrt(Math.max(0, r * r - yy * yy));
    const left = int(cx - half);
    const right = int(cx + half);
    if (right > left) out.push([int(cy + dy), left, right]);
  }
  return out;
}

/** The rows of a stepped triangle (base at yBase, peak at yPeak). */
export function triSpans(x1: number, x2: number, yBase: number, yPeak: number): Span[] {
  const cx = (x1 + x2) / 2;
  const span = yBase - yPeak;
  const out: Span[] = [];
  for (let y = yPeak; y < yBase; y++) {
    const half = ((x2 - x1) / 2) * ((y + 1 - yPeak) / span);
    const left = int(cx - half);
    const right = int(cx + half);
    if (right > left) out.push([int(y), left, right]);
  }
  return out;
}

/** The rows of a rectangle. */
export function rectSpans(x: number, y: number, w: number, h: number): Span[] {
  const out: Span[] = [];
  for (let k = 0; k < int(h); k++) if (int(w) > 0) out.push([int(y) + k, int(x), int(x) + int(w)]);
  return out;
}

/**
 * The union of the spans in one colour, with as few elements as it can: each run of consecutive rows that are one
 * unbroken span becomes one stepped polygon; a row with gaps becomes one rect per piece.
 */
export function shape(spans: Span[], fill: string, attrs = ''): string {
  const byRow = new Map<number, [number, number][]>();
  for (const [y, a, b] of spans) {
    if (b <= a) continue;
    const row = byRow.get(y) ?? [];
    row.push([a, b]);
    byRow.set(y, row);
  }
  const rows = [...byRow.keys()].sort((p, q) => p - q).map((y) => {
    const parts = byRow.get(y)!.sort((p, q) => p[0] - q[0]);
    const merged: [number, number][] = [];
    for (const [a, b] of parts) {
      const last = merged[merged.length - 1];
      if (last && a <= last[1]) last[1] = Math.max(last[1], b);
      else merged.push([a, b]);
    }
    return { y, merged };
  });
  const tail = attrs ? ' ' + attrs : '';
  let out = '';
  let run: { y: number; a: number; b: number }[] = [];
  const flush = () => {
    if (!run.length) return;
    const left: string[] = [];
    const right: string[] = [];
    for (const { y, a, b } of run) {
      left.push(`${a},${y}`, `${a},${y + 1}`);
      right.unshift(`${b},${y}`, `${b},${y + 1}`);
    }
    // right was built bottom-up in pairs; restore each pair's bottom-to-top order.
    const up: string[] = [];
    for (let k = 0; k < right.length; k += 2) up.push(right[k + 1], right[k]);
    const pts = [...left, ...up].filter((p, k, all) => p !== all[k - 1]);
    out += `<polygon points="${pts.join(' ')}" fill="${fill}"${tail}/>`;
    run = [];
  };
  for (const { y, merged } of rows) {
    if (merged.length === 1 && (!run.length || run[run.length - 1].y === y - 1)) {
      const [a, b] = merged[0];
      const prev = run[run.length - 1];
      // Rows that do not overlap cannot share an outline.
      if (prev && (a >= prev.b || b <= prev.a)) flush();
      run.push({ y, a, b });
      continue;
    }
    flush();
    if (merged.length === 1) run.push({ y, a: merged[0][0], b: merged[0][1] });
    else for (const [a, b] of merged) out += rect(a, y, b - a, 1, fill, attrs);
  }
  flush();
  return out;
}

/** A stepped circle made of one-unit rows. */
export function disc(cx: number, cy: number, r: number, fill: string, opacity = 1): string {
  const attrs = opacity < 1 ? `opacity="${opacity}"` : '';
  return discSpans(cx, cy, r).map(([y, a, b]) => rect(a, y, b - a, 1, fill, attrs)).join('');
}

/** A stepped triangle (base at yBase, peak at yPeak) made of one-unit rows. */
export function tri(x1: number, x2: number, yBase: number, yPeak: number, fill: string): string {
  return triSpans(x1, x2, yBase, yPeak).map(([y, a, b]) => rect(a, y, b - a, 1, fill)).join('');
}

/** One-unit columns from fn(x + 0.5) down to bottom; equal neighbouring tops merge. */
export function columns(fn: (x: number) => number, x0: number, x1: number, bottom: number, fill: string): string {
  const top = (x: number) => Math.min(int(fn(x + 0.5)), bottom - 1);
  let out = '';
  let start = x0;
  let runTop = top(x0);
  for (let x = x0 + 1; x <= x1; x++) {
    const t = x < x1 ? top(x) : NaN;
    if (t !== runTop) {
      out += rect(start, runTop, x - start, bottom - runTop, fill);
      start = x;
      runTop = t;
    }
  }
  return out;
}

/** Counts the elements that count against the scene budget. */
export function countElements(svg: string): number {
  return (svg.match(/<(?:rect|g|polygon)\b/g) ?? []).length;
}
