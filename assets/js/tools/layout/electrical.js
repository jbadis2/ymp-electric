import { MAX_PLAN_INVERTERS, MAX_PLAN_MODULES } from '../inverter-plan.js?v=__BUILD__';
import { localFrame } from './geo.js?v=__BUILD__';

const DEFAULT_SPACING = 2;
const EPS = 1e-5;
const LAYERS = ['inverters', 'dc', 'ac', 'trenches'];
const positive = (value) => Number.isFinite(value) && value > 0;
const lonLat = (point) => Array.isArray(point) && point.length === 2
  && point.every(Number.isFinite) && Math.abs(point[0]) <= 180 && Math.abs(point[1]) <= 90 ? [...point] : null;
const isSame = ([ax, ay], [bx, by]) => ax === bx && ay === by;
const entries = (value) => value && typeof value === 'object' && !Array.isArray(value) ? Object.entries(value) : [];
const index = (value, limit) => /^(0|[1-9]\d*)$/.test(value) && Number(value) < limit;

function parseLine(value) {
  if (!Array.isArray(value)) return null;
  const points = [];
  for (const rawPoint of value) {
    const point = lonLat(rawPoint);
    if (!point) return null;
    if (!points.length || !isSame(point, points.at(-1))) points.push(point);
  }
  return points.length >= 2 ? points : null;
}

/** Project inputs are persisted in WGS84; computed routes and placements are derived. */
export function parseElectrical(value) {
  const { axis, spacing, placements, trenches, acPoint, dcModes, moduleLead, visible } = value || {};
  const positions = {};
  for (const [id, rawPoint] of entries(placements)) {
    const point = lonLat(rawPoint);
    if (point && index(id, MAX_PLAN_INVERTERS)) positions[id] = point;
  }
  const modes = {};
  for (const [key, mode] of entries(dcModes)) {
    const [inverter, string, extra] = key.split(':');
    if (extra === undefined && index(inverter, MAX_PLAN_INVERTERS) && index(string, MAX_PLAN_MODULES)
      && (mode === 'chain' || mode === 'leapfrog')) modes[key] = mode;
  }
  return {
    axis: Array.isArray(axis) && axis.length === 2 ? parseLine(axis) : null,
    spacing: positive(spacing) ? spacing : DEFAULT_SPACING,
    placements: positions,
    trenches: Array.isArray(trenches) ? trenches.map(parseLine).filter(Boolean) : [],
    acPoint: lonLat(acPoint),
    dcModes: modes,
    moduleLead: positive(moduleLead) ? moduleLead : null,
    visible: Object.fromEntries(LAYERS.map((key) => [key, visible?.[key] !== false])),
  };
}

/** Express inverter positions as metres (station) along the axis. */
function axisGeometry(axis, frame) {
  if (!Array.isArray(axis) || axis.length !== 2 || !lonLat(axis[0]) || !lonLat(axis[1])) return null;
  const local = frame || localFrame(...axis[0]);
  const [a, b] = axis.map((point) => local.toLocal(...point));
  const vx = b[0] - a[0], vy = b[1] - a[1], length = Math.hypot(vx, vy);
  if (!(length > EPS) || !Number.isFinite(length)) return null;
  const dx = vx / length, dy = vy / length;
  return {
    length,
    project(point) {
      const [x, y] = local.toLocal(...point);
      return (x - a[0]) * dx + (y - a[1]) * dy;
    },
    pointAt(station) {
      if (station <= 0) return [...axis[0]];
      if (station >= length) return [...axis[1]];
      return local.toLonLat(a[0] + station * dx, a[1] + station * dy);
    },
  };
}

/** Move a marker to the closest point of the axis, including its end points. */
export function snapInverterToAxis(point, axis, frame) {
  const geometry = axisGeometry(axis, frame);
  if (!geometry || !lonLat(point)) return null;
  const station = geometry.project(point);
  return Number.isFinite(station) ? geometry.pointAt(station) : null;
}

/**
 * Place fixed inverters first. Each remaining gap takes a centered run of
 * automatic positions in proportion to its available slots.
 */
export function placeInverters(count, axis, spacing, placements = {}, frame) {
  if (!Number.isInteger(count) || count < 0 || count > MAX_PLAN_INVERTERS) return [];
  const result = Array.from({ length: count }, (_, inverter) => ({ inverter, point: null, reason: 'axis' }));
  const geometry = axisGeometry(axis, frame);
  if (!geometry || !positive(spacing)) return result;
  const tolerance = Math.min(EPS, spacing / 1000);
  const locked = [], automatic = [];
  for (const entry of result) {
    const fixed = lonLat(placements?.[entry.inverter]);
    const station = fixed && geometry.project(fixed);
    if (!Number.isFinite(station)) {
      automatic.push(entry);
      entry.reason = 'capacity';
    } else {
      locked.push({ entry, station: Math.max(0, Math.min(geometry.length, station)) });
      entry.reason = 'spacing';
    }
  }
  locked.sort((a, b) => a.station - b.station || a.entry.inverter - b.entry.inverter);
  const gaps = [];
  let start = 0;
  for (const { entry, station } of locked) {
    if (station < start - tolerance) continue;
    gaps.push([start, station - spacing]);
    entry.point = geometry.pointAt(station);
    delete entry.reason;
    start = station + spacing;
  }
  gaps.push([start, geometry.length]);
  const slots = gaps.filter(([a, b]) => a <= b + tolerance).map(([a, b]) => ({
    a, b, capacity: Math.min(automatic.length, Math.floor((b - a + tolerance) / spacing) + 1),
  }));
  const capacity = slots.reduce((sum, gap) => sum + gap.capacity, 0);
  if (!capacity) return result;
  const placed = Math.min(automatic.length, capacity);

  // Largest remainders keep each group centered without giving up usable gaps.
  for (const gap of slots) {
    const quota = (gap.capacity * placed) / capacity;
    gap.count = Math.floor(quota);
    gap.remainder = quota - gap.count;
  }
  const extras = placed - slots.reduce((sum, gap) => sum + gap.count, 0);
  for (const gap of [...slots].sort((a, b) => b.remainder - a.remainder).slice(0, extras)) gap.count++;

  let next = 0;
  for (const { a, b, count: size } of slots) {
    const first = (a + b - (size - 1) * spacing) / 2;
    for (let i = 0; i < size; i++) {
      const entry = automatic[next++];
      entry.point = geometry.pointAt(first + i * spacing);
      delete entry.reason;
    }
  }
  return result;
}
