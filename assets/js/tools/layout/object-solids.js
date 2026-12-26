/**
 * PV Layout — the site equipment (site-objects.js) as closed bodies for the files that need its
 * volume: PVsyst, where it shades the panels, and Google Earth. An object stands plumb and level, as
 * it is built: its floor is the highest ground under it, and what stands on the floor reaches down to
 * the lowest. Pure functions, no DOM.
 */
import { clipGround } from './terrain.js?v=__BUILD__';
import { objectOutline, objectSolids } from './site-objects.js?v=__BUILD__';

const TANK_SIDES = 24, POLE_SIDES = 8, WIDE = 0.4;   // a radius from here on is drawn round
export const grounded = ({ at }) => at[2] === 0;

/** Direction (radians) of the length axis of an item, and its centre, in the plane of `toLocal`; its sizes stay true metres. */
export function standing({ corners: [a, b, c], point }, toLocal) {
  const [[ax, ay], [bx, by]] = [a, b].map((p) => toLocal(...p)), angle = Math.atan2(by - ay, bx - ax);
  const cos = Math.cos(angle), sin = Math.sin(angle), [x, y] = toLocal(...point);
  return { angle, centre: [x, y], place: ([u, v]) => [x + u * cos - v * sin, y + u * sin + v * cos] };
}

/** The floor and the lowest ground (absolute) under a convex ring. */
export function footing(ring, terrain) {
  let floor = -Infinity, low = Infinity;
  for (const triangle of terrain.trianglesUnder(ring)) for (const [, , z] of clipGround(triangle, ring)) {
    floor = Math.max(floor, z); low = Math.min(low, z);
  }
  return Number.isFinite(floor) ? { floor, low } : { floor: terrain.height(ring[0]), low: terrain.height(ring[0]) };
}
/** The ground an item takes, in the plane of `toLocal`. */
export const groundRing = (item, toLocal) => objectOutline(item).map(standing(item, toLocal).place);

/**
 * One solid of objectSolids as { points: [[u, v, z]], faces: [[index]] }, the faces convex and
 * counter-clockwise from outside: underside, top, walls. `down`: metres that its foot goes under the floor.
 */
export function solidMesh({ at: [u, v, z], size, turn = 0, r, h, top = r }, down = 0) {
  const n = size ? 4 : r >= WIDE ? TANK_SIDES : POLE_SIDES, cos = Math.cos(turn), sin = Math.sin(turn);
  const ring = (radius) => (size
    ? [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [a * size[0] / 2, b * size[1] / 2]).map(([a, b]) => [u + a * cos - b * sin, v + a * sin + b * cos])
    : Array.from({ length: n }, (_, i) => [u + radius * Math.cos((2 * Math.PI * i) / n), v + radius * Math.sin((2 * Math.PI * i) / n)]));
  const foot = z === 0 ? -down : z, index = Array.from({ length: n }, (_, i) => i);
  return {
    points: [...ring(r).map((p) => [...p, foot]), ...ring(top).map((p) => [...p, z + (size ? size[2] : h)])],
    faces: [[...index].reverse(), index.map((i) => i + n), ...index.map((i) => { const j = (i + 1) % n; return [i, j, j + n, i + n]; })],
  };
}

/** All the solids of an item as one list of points and outward triangles; each solid is closed by itself. */
export function objectMesh(item, down = 0) {
  const points = [], indices = [];
  for (const solid of objectSolids(item)) {
    const from = points.length, mesh = solidMesh(solid, down);
    points.push(...mesh.points);
    for (const [first, ...rest] of mesh.faces) for (let k = 1; k < rest.length; k++) indices.push(from + first, from + rest[k - 1], from + rest[k]);
  }
  return { points, indices };
}
