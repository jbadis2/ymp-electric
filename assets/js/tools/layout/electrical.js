import { MAX_PLAN_INVERTERS, MAX_PLAN_MODULES } from '../inverter-plan.js?v=__BUILD__';

const DEFAULT_SPACING = 2;
const MAX_AXIS_POINTS = 500;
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

export function parseElectrical(value) {
  const { axis, spacing, placements, trenches, acPoint, acTrenches, dcModes, moduleLead, visible } = value || {};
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
    moduleLead: positive(moduleLead) ? moduleLead : null,
    visible: Object.fromEntries(LAYERS.map((key) => [key, visible?.[key] !== false])),
  };
}
