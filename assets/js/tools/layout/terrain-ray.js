/** PV Layout 3D: where a ray meets the ground, and what the ground hides. Metres from the middle of the block. */

/** The part [t0, t1] of a ray inside the block of the scene, or null when it passes by. */
function across({ width, height, low, high }, from, ray) {
  let t0 = 0, t1 = Infinity;
  [[-width / 2, width / 2], [-height / 2, height / 2], [low, high]].forEach(([least, most], i) => {
    const [a, b] = [(least - from[i]) / ray[i], (most - from[i]) / ray[i]].sort((p, q) => p - q);
    if (ray[i]) { t0 = Math.max(t0, a); t1 = Math.min(t1, b); } else if (from[i] < least || from[i] > most) t1 = -1;
  });
  return t1 > t0 ? [t0, t1] : null;
}

/** Where a ray first meets the ground, or null: off the block, or on its cut side. */
export function groundHit(scene, from, ray, steps = 360) {
  const part = across(scene, from, ray);
  if (!part) return null;
  const at = (t) => from.map((value, i) => value + ray[i] * t);
  const over = (t) => { const [x, y, z] = at(t); return z - scene.groundAt(x, y); };
  let [above, end] = part;
  const stride = (end - above) / steps;
  if (over(above) < 0) return null;
  for (let i = 1; i <= steps; i++) {
    let below = i < steps ? above + stride : end;
    if (over(below) > 0) { above = below; continue; }
    for (let k = 0; k < 24; k++) { const t = (above + below) / 2; if (over(t) > 0) above = t; else below = t; }
    const [x, y] = at(below);
    return [x, y, scene.groundAt(x, y)];
  }
  return null;
}

/** Whether no ground stands between a point on the ground and the camera. */
export function inSight(scene, point, camera, steps = 140) {
  const ray = camera.map((value, i) => value - point[i]);
  const end = Math.min(1, across(scene, point, ray)?.[1] ?? 0);
  const slack = Math.max(scene.width, scene.height) * 0.002;
  for (let i = 1; i <= steps; i++) {
    const t = end * i / steps;
    if (scene.groundAt(point[0] + ray[0] * t, point[1] + ray[1] * t) > point[2] + ray[2] * t + slack) return false;
  }
  return true;
}

/** How far out a point is from each side of a thing's outline (its corners run counter-clockwise), in metres. */
const sides = ({ corners }, [x, y]) => corners.map(([a, b], i) => {
  const [u, v] = corners[(i + 1) % corners.length], nx = v - b, ny = a - u, length = Math.hypot(nx, ny) || 1;
  return { n: [nx / length, ny / length], out: ((x - a) * nx + (y - b) * ny) / length };
});

/** Where a ray from outside first meets one of the things that stand on the ground ({ corners, low, high }), or null. */
export function thingHit(things = [], from, ray) {
  let best = Infinity;
  for (const thing of things) {
    let t0 = 0, t1 = best;
    const clip = (out, by) => { if (by < 0) t0 = Math.max(t0, -out / by); else if (by > 0) t1 = Math.min(t1, -out / by); else if (out > 0) t1 = -1; };
    for (const { n, out } of sides(thing, from)) clip(out, n[0] * ray[0] + n[1] * ray[1]);
    clip(from[2] - thing.high, ray[2]);
    clip(thing.low - from[2], -ray[2]);
    if (t1 > t0 && t0 > 0) best = t0;
  }
  return best < Infinity ? from.map((value, i) => value + ray[i] * best) : null;
}

/** A point kept `gap` metres away from the things: out through the nearest side of the one it is in. */
export function clearOf(things = [], [x, y, z], gap) {
  for (const thing of things) {
    if (z > thing.high + gap) continue;
    const nearest = sides(thing, [x, y]).reduce((a, b) => (b.out > a.out ? b : a));
    if (nearest.out < gap) { x += nearest.n[0] * (gap - nearest.out); y += nearest.n[1] * (gap - nearest.out); }
  }
  return [x, y, z];
}
