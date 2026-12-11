import { MAX_PLAN_INVERTERS, MAX_PLAN_MODULES } from '../inverter-plan.js?v=__BUILD__';
import { localFrame } from './geo.js?v=__BUILD__';
import { polylineGeometry, clearStation } from './polyline.js?v=__BUILD__';

export { polylineGeometry };

const DEFAULT_SPACING = 2;
const MAX_AXIS_POINTS = 500;
const EPS = 1e-5;
const LAYERS = ['inverters', 'dc', 'ac'];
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
  const { axis, spacing, placements, trenches, acPoint, acTrenches, dcModes, dcEnds, moduleLead, visible } = value || {};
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
  // The chosen end of a string (its + terminal): a clicked point or a compass side, maybe swapped.
  const ends = {};
  for (const [key, end] of entries(dcEnds)) {
    const [inverter, string, extra] = key.split(':');
    if (extra !== undefined || !index(inverter, MAX_PLAN_INVERTERS) || !index(string, MAX_PLAN_MODULES)) continue;
    if (!end || typeof end !== 'object') continue;
    const at = lonLat(end.at), side = ['W', 'E', 'N', 'S'].includes(end.side) ? end.side : null;
    // { swap: true } alone keeps the automatic end with + and − exchanged.
    if ((at && side) || (!at && !side && end.swap !== true)) continue;
    ends[key] = { ...(at ? { at } : side ? { side } : {}), ...(end.swap === true ? { swap: true } : {}) };
  }
  const lines = [], remap = new Map(), connections = {};
  if (Array.isArray(trenches)) trenches.forEach((value, i) => {
    const line = parseLine(value);
    if (line) { remap.set(i, lines.length); lines.push(line); }
  });
  for (const [inverter, trench] of entries(acTrenches)) {
    if (index(inverter, MAX_PLAN_INVERTERS) && remap.has(trench)) connections[inverter] = remap.get(trench);
  }
  return {
    axis: Array.isArray(axis) && axis.length >= 2 && axis.length <= MAX_AXIS_POINTS ? parseLine(axis) : null,
    spacing: positive(spacing) ? spacing : DEFAULT_SPACING,
    placements: positions,
    trenches: lines,
    acPoint: lonLat(acPoint),
    acTrenches: connections,
    dcModes: modes,
    dcEnds: ends,
    moduleLead: positive(moduleLead) ? moduleLead : null,
    visible: Object.fromEntries(LAYERS.map((key) => [key, visible?.[key] !== false])),
  };
}

/**
 * The inverter line (a polyline of [lon, lat], two points or more) measured in metres: stations
 * along it (see polyline.js). `line` is the same polyline in the local metres of `frame`.
 */
export function axisGeometry(axis, frame) {
  if (!Array.isArray(axis) || axis.length < 2 || !axis.every(lonLat)) return null;
  const local = frame || localFrame(...axis[0]);
  const line = polylineGeometry(axis.map((point) => local.toLocal(...point)));
  if (!line || !(line.length > EPS) || !Number.isFinite(line.length)) return null;
  return {
    length: line.length, line, vertices: line.vertices, stations: line.stations, tangentAt: line.tangentAt,
    coordinates: (point) => line.coordinates(local.toLocal(...point)),
    pointAt(station) {
      if (station <= 0) return [...axis[0]];
      if (station >= line.length) return [...axis.at(-1)];
      return local.toLonLat(...line.pointAt(station));
    },
    toLocal: (point) => local.toLocal(...point),
  };
}

/** Move a marker to the closest point of the axis, including its end points. */
export function snapInverterToAxis(point, axis, frame) {
  const geometry = axisGeometry(axis, frame);
  if (!geometry || !lonLat(point)) return null;
  const [station] = geometry.coordinates(point);
  return Number.isFinite(station) ? geometry.pointAt(station) : null;
}

/** Allowed stations on the axis outside the spacing circles of fixed inverters. */
export function availableInverterSpans(length, spacing, fixed) {
  const cuts = [];
  for (const [station, lateral] of fixed) {
    if (Math.abs(lateral) >= spacing) continue;
    const radius = Math.sqrt((spacing - Math.abs(lateral)) * (spacing + Math.abs(lateral)));
    cuts.push([station - radius, station + radius]);
  }
  cuts.sort((a, b) => a[0] - b[0]);
  const gaps = [];
  let start = 0;
  for (const [left, right] of cuts) {
    if (right <= start || left > length) continue;
    if (left >= start) gaps.push([start, left]);
    start = right;
  }
  if (start <= length) gaps.push([start, length]);
  return gaps;
}

/**
 * Stations of up to `limit` inverters packed from `a` within [a, b] of a polyline: `spacing` apart
 * along it and in a straight line too (after a sharp corner the next one moves on), clear of the
 * points `fixed`. On a straight line: a, a + spacing, …
 */
export function packInverterRun(line, a, b, spacing, limit, fixed = []) {
  const run = [], points = [];
  let next = a;
  while (run.length < limit) {
    const station = clearStation(line, next, spacing, [...points.slice(-3), ...fixed], b);
    if (station === null) break;
    run.push(station);
    points.push(line.pointAt(station));
    next = station + spacing;
  }
  return run;
}

/**
 * Automatic positions that fit on the axis at a spacing, outside the circles of the fixed inverters.
 * With `shape` = { line, points } (the polyline and the fixed inverters in its metres) the corners
 * of the line count too.
 */
function axisCapacity(length, spacing, fixed, limit, shape) {
  const tolerance = Math.min(EPS, spacing / 1000);
  let capacity = 0;
  for (const [a, b] of availableInverterSpans(length, spacing, fixed)) {
    if (a > b + tolerance) continue;
    capacity += shape?.line ? packInverterRun(shape.line, a, b, spacing, limit - capacity, shape.points).length
      : Math.min(limit, Math.floor((b - a + tolerance) / spacing) + 1);
    if (capacity >= limit) break;
  }
  return capacity;
}

/**
 * The spacing used between automatic inverters: the chosen spacing when the
 * axis holds them all, otherwise the largest spacing at which they all fit
 * (evenly spread along the whole axis when none is fixed). Shared by the
 * placement and the cable optimizer.
 */
export function effectiveInverterSpacing(length, spacing, fixed, count, shape = null) {
  if (!(count > 1) || !(length > EPS) || axisCapacity(length, spacing, fixed, count, shape) >= count) return spacing;
  const straight = !shape?.line || shape.line.vertices.length === 2;
  if (!fixed.length && straight) return Math.min(spacing, length / (count - 1));
  let lo = 0, hi = spacing;
  for (let i = 0; i < 60 && hi - lo > spacing * 1e-12; i++) {
    const mid = (lo + hi) / 2;
    if (axisCapacity(length, mid, fixed, count, shape) >= count) lo = mid;
    else hi = mid;
  }
  return lo > 0 ? lo : spacing;
}

/**
 * Place fixed inverters first. Each remaining gap takes a centered run of
 * automatic positions in proportion to its available slots. When the axis is
 * too short for the spacing, the spacing shrinks until every inverter fits;
 * those positions are marked `tight`.
 */
export function placeInverters(count, axis, spacing, placements = {}, frame) {
  if (!Number.isInteger(count) || count < 0 || count > MAX_PLAN_INVERTERS) return [];
  const result = Array.from({ length: count }, (_, inverter) => ({ inverter, point: null, reason: 'axis' }));
  const geometry = axisGeometry(axis, frame);
  const fixed = [], fixedPoints = [], automatic = [];
  for (const entry of result) {
    const point = lonLat(placements?.[entry.inverter]);
    if (point) {
      entry.point = point;
      delete entry.reason;
      if (geometry) { fixed.push(geometry.coordinates(point)); fixedPoints.push(geometry.toLocal(point)); }
    } else automatic.push(entry);
  }
  if (!geometry || !positive(spacing)) return result;
  const shape = { line: geometry.line, points: fixedPoints };
  const chosen = spacing;
  spacing = effectiveInverterSpacing(geometry.length, chosen, fixed, automatic.length, shape);
  const tight = spacing < chosen - Math.min(EPS, chosen / 1000);
  const tolerance = Math.min(EPS, spacing / 1000);
  for (const entry of automatic) entry.reason = 'capacity';
  const gaps = availableInverterSpans(geometry.length, spacing, fixed);
  const slots = gaps.filter(([a, b]) => a <= b + tolerance).map(([a, b]) => ({
    a, b, capacity: packInverterRun(geometry.line, a, b, spacing, automatic.length, fixedPoints).length,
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
    if (!size) continue;
    // centred in the gap: packed from its start, then moved by half the room left
    const packed = packInverterRun(geometry.line, a, b, spacing, size, fixedPoints);
    const centred = packInverterRun(geometry.line, a + (b - packed.at(-1)) / 2, b, spacing, size, fixedPoints);
    const run = centred.length === size ? centred : packed;
    for (let i = 0; i < size; i++) {
      const entry = automatic[next++];
      entry.point = geometry.pointAt(run[i]);
      delete entry.reason;
      if (tight) entry.tight = true;
    }
  }
  return result;
}
