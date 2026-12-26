/**
 * PV Layout — where the name of an object goes on a drawing: beside it, where it covers the least.
 * Boxes are [x0, y0, x1, y1] in the units of the drawing. Pure functions, no DOM.
 */
export const boxOf = (points) => [
  Math.min(...points.map(([x]) => x)), Math.min(...points.map(([, y]) => y)),
  Math.max(...points.map(([x]) => x)), Math.max(...points.map(([, y]) => y))];

/** What is drawn already, in cells of the given size. `BUSY` cells must stay clear; the others may be written over. */
export const BUSY = 1000;
export function takenCells(cell) {
  const cells = new Map();
  const each = ([x0, y0, x1, y1], visit) => {
    for (let i = Math.floor(x0 / cell); i <= Math.floor(x1 / cell); i++) for (let j = Math.floor(y0 / cell); j <= Math.floor(y1 / cell); j++) visit(`${i},${j}`);
  };
  const take = (box, weight = BUSY) => each(box, (key) => cells.set(key, Math.max(cells.get(key) || 0, weight)));
  return {
    take,
    line(points, weight) {
      for (let i = 1; i < points.length; i++) {
        const [a, b] = [points[i - 1], points[i]], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / cell));
        for (let k = 0; k <= n; k++) { const x = a[0] + ((b[0] - a[0]) * k) / n, y = a[1] + ((b[1] - a[1]) * k) / n; take([x, y, x, y], weight); }
      }
    },
    /** The inside of the closed rings (even-odd: a ring in another is a hole). */
    area(rings, weight) {
      const [x0, y0, x1, y1] = boxOf(rings.flat());
      for (let j = Math.floor(y0 / cell); j <= Math.floor(y1 / cell); j++) {
        const y = (j + 0.5) * cell, at = [];
        for (const ring of rings) ring.forEach((a, i) => {
          const b = ring[(i + 1) % ring.length];
          if ((a[1] > y) !== (b[1] > y)) at.push(a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
        });
        at.sort((a, b) => a - b);
        for (let i = 0; i + 1 < at.length; i += 2) take([Math.max(x0, at[i]), y, Math.min(x1, at[i + 1]), y], weight);
      }
    },
    cost(box) { let sum = 0; each(box, (key) => { sum += cells.get(key) || 0; }); return sum; },
  };
}

/**
 * The best place for a label w × h around `box`, `gap` away: { box, cost }. The sides first, then the corners.
 * `far`: where each of these covers something, also some rows further up or down, if that is clearer.
 */
export function besideSpot(taken, [x0, y0, x1, y1], w, h, gap, far = false) {
  const cx = (x0 + x1 - w) / 2, cy = (y0 + y1 - h) / 2, right = x1 + gap, left = x0 - gap - w, up = y1 + gap, down = y0 - gap - h;
  let best = null;
  for (const [x, y] of [[right, cy], [left, cy], [cx, up], [cx, down], [right, up], [left, up], [right, down], [left, down]]) {
    const box = [x, y, x + w, y + h], cost = taken.cost(box);
    if (!best || cost < best.cost) best = { box, cost };
    if (!cost) break;
  }
  if (far && best.cost) {
    for (let row = 1; row <= 3; row++) for (const y of [up + row * 0.6 * h, down - row * 0.6 * h]) for (const x of [cx, x0 - 0.7 * w, x1 - 0.3 * w]) {
      const box = [x, y, x + w, y + h], cost = taken.cost([x - gap / 2, y, x + w + gap / 2, y + h]) + 10 * row;
      if (cost < best.cost) best = { box, cost };
    }
  }
  return best;
}
