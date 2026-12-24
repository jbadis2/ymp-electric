/**
 * PV Layout — a road moved sideways from its drawn line, and a road all the way round a boundary.
 * Local metres (x east, y north).
 */
import { add, dot, normal, sub, unit } from './roads.js?v=__BUILD__';

const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
const MITRE = 4;                     // longest corner, times the shift

/** The sides of a line moved by `shift` (positive to the left) and joined again at their corners. */
export function shiftLine(points, shift, closed = false) {
  const line = points.filter((p, i) => (i ? unit(sub(p, points[i - 1])) : !closed || unit(sub(p, points.at(-1)))));
  if (line.length < 2) return line;
  const sides = (closed ? line : line.slice(0, -1)).map((a, i) => {
    const b = line[(i + 1) % line.length], dir = unit(sub(b, a));
    return { a: add(a, normal(dir), shift), b: add(b, normal(dir), shift), dir };
  });
  // the point where two sides meet now, or where the one stops if they are parallel
  const corner = (p, q) => {
    const den = cross(p.dir, q.dir);
    return Math.abs(den) < 1e-6 ? p.b : add(p.a, p.dir, cross(sub(q.a, p.a), q.dir) / den);
  };
  const start = (i) => (i || closed ? corner(sides.at(i - 1), sides[i]) : sides[i].a);
  const finish = (i) => (i + 1 < sides.length || closed ? corner(sides[i], sides[(i + 1) % sides.length]) : sides[i].b);
  // a side too short for the shift disappears, the one that does so first before the others
  while (sides.length > (closed ? 2 : 1)) {
    let worst = -1, least = 0;
    sides.forEach((side, i) => {
      const before = Math.hypot(...sub(side.b, side.a)), now = dot(sub(finish(i), start(i)), side.dir);
      if (now < -1e-9 && now / before < least) { least = now / before; worst = i; }
    });
    if (worst < 0) break;
    sides.splice(worst, 1);
  }
  if (closed && sides.length < 3) return [];
  const out = closed ? [] : [sides[0].a];
  sides.forEach((side, i) => {
    if (i + 1 === sides.length && !closed) { out.push(side.b); return; }
    const next = sides[(i + 1) % sides.length], at = corner(side, next);
    const limit = MITRE * Math.abs(shift) + 1e-6;
    if (Math.hypot(...sub(at, side.b)) > limit && Math.hypot(...sub(at, next.a)) > limit) out.push(side.b, next.a);
    else out.push(at);
  });
  return out;
}

const area = (ring) => ring.reduce((sum, a, i) => sum + cross(a, ring[(i + 1) % ring.length]), 0) / 2;
export const clockwise = (ring) => (area(ring) > 0 ? [...ring].reverse() : ring);

/** The middle of a road round a ring: clockwise, `shift` positive outside. Empty without room for it. */
export function loopLine(points, shift) {
  const ring = clockwise(points), line = shift ? shiftLine(ring, shift, true) : ring;
  return line.length > 2 && area(line) < -1e-3 ? line : [];
}
