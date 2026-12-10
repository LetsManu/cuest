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

/** A stepped circle made of one-unit rows. */
export function disc(cx: number, cy: number, r: number, fill: string, opacity = 1): string {
  const attrs = opacity < 1 ? `opacity="${opacity}"` : '';
  let out = '';
  for (let dy = -r; dy < r; dy++) {
    const yy = dy + 0.5;
    const half = Math.sqrt(Math.max(0, r * r - yy * yy));
    const left = int(cx - half);
    out += rect(left, cy + dy, int(cx + half) - left, 1, fill, attrs);
  }
  return out;
}

/** A stepped triangle (base at yBase, peak at yPeak) made of one-unit rows. */
export function tri(x1: number, x2: number, yBase: number, yPeak: number, fill: string): string {
  const cx = (x1 + x2) / 2;
  const span = yBase - yPeak;
  let out = '';
  for (let y = yPeak; y < yBase; y++) {
    const half = ((x2 - x1) / 2) * ((y + 1 - yPeak) / span);
    const left = int(cx - half);
    out += rect(left, y, int(cx + half) - left, 1, fill);
  }
  return out;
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
