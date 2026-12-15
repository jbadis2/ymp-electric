import { segmentWithinSites, sitesOverlap } from '../layout/fill.js?v=__BUILD__';
import { ACCESS_SIDES, footprint } from './model.js?v=__BUILD__';

export { ACCESS_SIDES };

// Ignore floating-point contact at an edge without hiding measurable overlap.
const TOLERANCE = 1e-6;

const dot = ([x, y], [a, b]) => x * a + y * b;
const delta = ([x, y], [a, b]) => [x - a, y - b];
const magnitude = (vector) => Math.hypot(...vector);
const unit = (vector) => {
  const length = magnitude(vector);
  return vector.map((value) => value / length);
};

function distanceOnSide(access, side) {
  const distance = access?.[side];
  return Number.isFinite(distance) && distance > 0 ? distance : 0;
}

export function accessZones(item) {
  if (!item.access) return [];
  const distances = Object.fromEntries(ACCESS_SIDES.map((side) => [side, distanceOnSide(item.access, side)]));
  if (!ACCESS_SIDES.some((side) => distances[side])) return [];
  const [origin, rightCorner, , leftCorner] = footprint(item);
  const localX = unit(delta(rightCorner, origin));
  const localY = unit(delta(leftCorner, origin));
  const { length, width } = item;
  const { front, rear, left, right } = distances;

  // The door edge is local -Y. Assign each corner to its front or rear band
  // so the configured rectangular envelope is covered without double counting.
  const bounds = {
    front: [-left, -front, length + right, 0],
    rear: [-left, width, length + right, width + rear],
    left: [-left, 0, 0, width],
    right: [length, 0, length + right, width],
  };
  const world = ([x, y]) => origin.map((value, i) => value + x * localX[i] + y * localY[i]);
  return ACCESS_SIDES.filter((side) => distances[side]).map((side) => {
    const [x0, y0, x1, y1] = bounds[side];
    return {
      side,
      distance: distances[side],
      points: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(world),
    };
  });
}

function intersectsFence(points, fence) {
  const [origin, xEnd, , yEnd] = points;
  const axes = [delta(xEnd, origin), delta(yEnd, origin)].map((vector) => ({
    direction: unit(vector), extent: magnitude(vector),
  }));
  return fence.slice(1).some((end, i) => {
    const start = delta(fence[i], origin);
    const step = delta(end, fence[i]);
    let low = 0, high = 1;
    for (const { direction, extent } of axes) {
      if (extent <= 2 * TOLERANCE) return false;
      const position = dot(start, direction);
      const speed = dot(step, direction);
      if (Math.abs(speed) <= TOLERANCE) {
        if (position <= TOLERANCE || position >= extent - TOLERANCE) return false;
        continue;
      }
      const entry = (TOLERANCE - position) / speed;
      const exit = (extent - TOLERANCE - position) / speed;
      low = Math.max(low, Math.min(entry, exit));
      high = Math.min(high, Math.max(entry, exit));
      if (low >= high) return false;
    }
    return true;
  });
}

export function accessConflicts(project, item) {
  const bands = accessZones(item);
  if (!bands.length) return [];
  const blockers = project.equipment.filter((other) => other.id !== item.id)
    .map((other) => ({ id: other.id, shape: footprint(other) }));
  const exclusions = project.features.filter((feature) => feature.kind === 'zone');
  const fences = project.features.filter((feature) => feature.kind === 'fence');
  const sites = project.features.filter((feature) => feature.kind === 'boundary').map(({ points }) => points);
  return bands.map(({ side, points }) => {
    const contained = (a, b) => segmentWithinSites(a, b, sites);
    const outside = sites.length > 0 && (
      !points.every((point, i) => contained(point, points[(i + 1) % points.length]))
      || !contained(points[0], points[2]) || !contained(points[1], points[3])
    );
    return {
      side,
      equipment: blockers.filter(({ shape }) => sitesOverlap(points, shape, TOLERANCE)).map(({ id }) => id),
      zones: exclusions.filter((zone) => sitesOverlap(points, zone.points, TOLERANCE)).map(({ id }) => id),
      fences: fences.filter((fence) => intersectsFence(points, fence.points)).map(({ id }) => id),
      outside,
    };
  });
}

export function hasAccessConflict({ outside, equipment, zones, fences }) {
  return outside || equipment.length > 0 || zones.length > 0 || fences.length > 0;
}

// Inspect the reverse relationship when the selected or proposed unit blocks
// a neighbour's access, even if the selected unit has no clearances of its own.
export function obstructedAccess(project, item) {
  const shape = footprint(item);
  return project.equipment.flatMap((other) => {
    if (other.id === item.id) return [];
    const sides = accessZones(other).filter(({ points }) => sitesOverlap(shape, points, TOLERANCE)).map(({ side }) => side);
    return sides.length ? [{ id: other.id, sides }] : [];
  });
}
