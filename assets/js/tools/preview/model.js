import { pointInPolygon, segmentWithinSites, sitesOverlap, selfIntersects, area } from '../layout/fill.js?v=__BUILD__';

export const EQUIPMENT = {
  cabinet: { prefix: 'CAB', size: [1.15, 1.61, 2.45], ports: [['ac', 'ac', 1]] },
  container: { prefix: 'BESS', size: [6.058, 2.438, 2.896], ports: [['dc', 'dc', 1]] },
  containerAc: { prefix: 'BESS', size: [6.058, 2.438, 2.896], ports: [['ac', 'ac', 1]] },
  pcs: { prefix: 'PCS', size: [2.815, 1.588, 2.318], ports: [['dc', 'dc', -1], ['ac', 'ac', 1]] },
  dcdc: { prefix: 'DC-DC', size: [.96, .983, 2.03], ports: [['in', 'dc', -1], ['out', 'dc', 1]] },
  ac: { prefix: 'AC', size: [1, .6, 1], ports: [['ac', 'ac', 1]] },
  dc: { prefix: 'DC', size: [1, .6, 1], ports: [['dc', 'dc', 1]] },
};

const TYPES = new Set(['boundary', 'fence', 'zone', 'road']);
export const DEFAULT_ORIGIN = [23.73, 37.98];
export const newProject = () => ({
  version: 1, origin: [...DEFAULT_ORIGIN], located: false, serial: 0, equipment: [], features: [], routes: [],
});

export function nextId(project, prefix) {
  project.serial++;
  return `${prefix}-${String(project.serial).padStart(2, '0')}`;
}

function transform(item, x, y) {
  const angle = item.angle * Math.PI / 180;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  return [item.x + x * cos - y * sin, item.y + x * sin + y * cos];
}

export function footprint(item) {
  const { length, width } = item;
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => transform(item, x * length / 2, y * width / 2));
}

export function ports(item) {
  return EQUIPMENT[item.type].ports.map(([key, kind, side]) => ({
    equipment: item.id, key, kind, point: transform(item, side * item.length / 2, 0),
  }));
}

export function resolvePort(project, ref) {
  const item = project.equipment.find(({ id }) => id === ref?.equipment);
  return item && ports(item).find(({ key }) => key === ref.key);
}

export function cablePoints(project, route) {
  return [resolvePort(project, route.from).point, ...route.points, resolvePort(project, route.to).point];
}

export function lengthOf(points) {
  return points.slice(1).reduce((sum, [x, y], i) => sum + Math.hypot(x - points[i][0], y - points[i][1]), 0);
}

export function validFeature(kind, points) {
  if (!TYPES.has(kind)) return false;
  if (kind === 'road' || kind === 'fence') return points.length >= 2 && lengthOf(points) > .01;
  return points.length >= 3 && area(points) > .01 && !selfIntersects(points);
}

export function equipmentChecks(project, item) {
  const shape = footprint(item);
  const sites = project.features.filter((feature) => feature.kind === 'boundary').map(({ points }) => points);
  const zones = project.features.filter((feature) => feature.kind === 'zone');
  return {
    outside: sites.length > 0 && !shape.every((point, index) => segmentWithinSites(point, shape[(index + 1) % shape.length], sites)),
    zone: zones.some(({ points }) => sitesOverlap(shape, points)),
    overlaps: project.equipment.filter((other) => other.id !== item.id && sitesOverlap(shape, footprint(other))).map(({ id }) => id),
  };
}

export const contains = (item, point) => pointInPolygon(...point, footprint(item));

export function distanceToSegment([x, y], [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay;
  const squared = dx * dx + dy * dy;
  const t = squared > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / squared)) : 0;
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}

const real = (n, limit) => Number.isFinite(n) && Math.abs(n) <= limit;
const point = (p) => Array.isArray(p) && p.length === 2 && p.every((n) => real(n, 100000));
const points = (list) => Array.isArray(list) && list.length <= 5000 && list.every(point);
const within = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;
const identifier = (id) => typeof id === 'string' && /^[A-Z0-9-]{1,28}$/.test(id);
const list = (value) => Array.isArray(value) && value.length <= 1000;

export function validateProject(value) {
  if (value?.version !== 1 || typeof value.located !== 'boolean'
    || !point(value.origin) || !within(value.origin[0], -180, 180) || !within(value.origin[1], -84, 84)
    || !Number.isSafeInteger(value.serial) || value.serial < 0 || value.serial > 1000000000
    || ![value.features, value.equipment, value.routes].every(list)) return null;

  const validEquipment = value.equipment.every((item) => item && Object.hasOwn(EQUIPMENT, item.type)
    && real(item.x, 100000) && real(item.y, 100000) && within(item.angle, 0, 360)
    && ['length', 'width', 'height'].every((key) => within(item[key], .05, 100))
    && ['kwh', 'kw'].every((key) => item[key] === null || within(item[key], 0, 10000000)));
  if (!validEquipment || !value.features.every((feature) => feature && points(feature.points)
    && validFeature(feature.kind, feature.points) && (feature.kind !== 'road' || within(feature.width, .1, 100)))) return null;

  const records = [...value.equipment, ...value.features, ...value.routes];
  if (!records.every((record) => record && identifier(record.id)) || new Set(records.map(({ id }) => id)).size !== records.length) return null;
  if (!value.routes.every((route) => {
    const from = resolvePort(value, route.from), to = resolvePort(value, route.to);
    return from && to && from.equipment !== to.equipment && route.kind === from.kind && from.kind === to.kind && points(route.points);
  })) return null;
  const serial = records.reduce((max, { id }) => Math.max(max, Number(id.match(/-(\d{1,9})$/)?.[1]) || 0), value.serial);
  return structuredClone({ ...value, serial });
}
