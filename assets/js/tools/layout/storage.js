import { localFrame } from './geo.js?v=__BUILD__';
import { normalAngle, ringDistance } from './substation.js?v=__BUILD__';
import { OBJECT_SPECS, isObject, isRound, objectOutline, objectPlace, objectSize } from './site-objects.js?v=__BUILD__';

export const STORAGE_TYPES = ['container', 'cabinet', 'pcs'];
export const MAX_STORAGE = 1000;
export const STORAGE_SIZES = {
  container: { length: 6.06, width: 2.44, height: 2.9 },
  cabinet: { length: 1.3, width: 1.4, height: 2.3 },
  pcs: { length: 1.6, width: 1, height: 2.2 },
};
export const STORAGE_LIMITS = { length: [0.3, 40], width: [0.3, 15], height: [0.3, 12] };

const round = (value, places = 3) => Math.round(value * 10 ** places) / 10 ** places;
const within = (value, [min, max], fallback) => (Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback);

export function parseStorageItem(raw) {
  const { id, type, point } = raw || {};
  if (!Number.isInteger(id) || id < 0 || id >= 1e9 || !(STORAGE_TYPES.includes(type) || isObject({ type }))) return null;
  if (!Array.isArray(point) || point.length !== 2 || !point.every(Number.isFinite) || Math.abs(point[0]) > 180 || Math.abs(point[1]) > 90) return null;
  const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 60) : '';
  return {
    id, type, point: [...point],
    ...(isObject({ type }) ? objectSize(type, raw)
      : Object.fromEntries(Object.entries(STORAGE_LIMITS).map(([key, limits]) => [key, round(within(raw[key], limits, STORAGE_SIZES[type][key]))]))),
    rotation: round(normalAngle(Number.isFinite(raw.rotation) ? raw.rotation : 0), 4),
    ...(name && { name }),
  };
}

export function parseStorage(raw) {
  const ids = new Set();
  return (Array.isArray(raw) ? raw : []).slice(0, MAX_STORAGE).map(parseStorageItem)
    .filter((item) => item && !ids.has(item.id) && ids.add(item.id));
}

export function nextStorageId(items) {
  const next = items.reduce((top, { id }) => Math.max(top, id + 1), 0);
  if (next < 1e9) return next;
  const ids = new Set(items.map(({ id }) => id));
  let free = 0;
  while (ids.has(free)) free++;
  return free;
}

export const newStorageItem = (id, type, point, size = {}) => parseStorageItem({ ...(STORAGE_SIZES[type] || OBJECT_SPECS[type]?.size), ...size, id, type, point });

export const storageNumber = (items, item) => items.filter(({ type }) => type === item.type).findIndex(({ id }) => id === item.id) + 1;

export function storageCorners(item, grow = 0) {
  const frame = localFrame(...item.point), a = (item.rotation * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const L = item.length / 2 + grow, W = item.width / 2 + grow;
  return [[-L, -W], [L, -W], [L, W], [-L, W]].map(([u, v]) => frame.toLonLat(u * c - v * s, u * s + v * c));
}

export const storageFootprint = (item) => (isRound(item) ? objectOutline(item).map(objectPlace(item)) : storageCorners(item));

function wayOut(item, other) {
  const [ox, oy] = localFrame(...item.point).toLocal(...other.point), x = -ox, y = -oy;
  if (Math.hypot(x, y) > (Math.hypot(item.length, item.width) + Math.hypot(other.length, other.width)) / 2) return null;
  const axes = ({ rotation }) => { const a = (rotation * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [[c, s], [-s, c]]; };
  const mine = axes(item), its = axes(other), dot = ([a, b], [c, d]) => a * c + b * d;
  const half = ([along, across], thing, n) => (isRound(thing) ? thing.length : thing.length * Math.abs(dot(along, n)) + thing.width * Math.abs(dot(across, n))) / 2;
  const ways = [...(isRound(item) ? [] : mine), ...(isRound(other) ? [] : its)];
  for (const [ball, box, turn, from] of [[item, other, its, [x, y]], [other, item, mine, [-x, -y]]]) if (isRound(ball)) {
    const near = isRound(box) ? [0, 0] : turn.map((n, i) => Math.max(-1, Math.min(1, dot(from, n) / ([box.length, box.width][i] / 2))) * [box.length, box.width][i] / 2)
      .reduce((p, k, i) => [p[0] + turn[i][0] * k, p[1] + turn[i][1] * k], [0, 0]);
    const n = [from[0] - near[0], from[1] - near[1]], size = Math.hypot(...n);
    if (size > 1e-6) ways.push(n.map((v) => v / size));
  }
  if (!ways.length) ways.push([1, 0]);
  let best = null, least = Infinity;
  for (const n of ways) {
    const d = dot([x, y], n), depth = half(mine, item, n) + half(its, other, n) - Math.abs(d);
    if (depth <= 0.01) return null;
    if (depth < least) { least = depth; best = n.map((v) => (d < 0 ? -v : v) * depth); }
  }
  return best;
}

export const storageUnder = (item, items) => items.filter((other) => other.id !== item.id && wayOut(item, other));

export function freeStoragePoint(item, items) {
  let at = item;
  for (let k = 0; k < 12; k++) {
    const [other] = storageUnder(at, items);
    if (!other) return at.point;
    at = { ...at, point: localFrame(...at.point).toLonLat(...wayOut(at, other)) };
  }
  return null;
}

export function tablesOnStorage(tables, items = [], frame) {
  const out = new Set();
  const box = (ring) => {
    const xs = ring.map(([x]) => x), ys = ring.map(([, y]) => y);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  };
  const rings = items.map((item) => {
    const ring = (isRound(item) ? storageFootprint(item) : storageCorners(item, -0.001)).map((p) => frame.toLocal(...p));
    return { ring, b: box(ring) };
  });
  if (rings.length) for (const { id, corners } of tables) {
    const [x0, y0, x1, y1] = box(corners);
    if (rings.some(({ ring, b }) => x1 > b[0] && x0 < b[2] && y1 > b[1] && y0 < b[3] && ringDistance(corners, ring) === 0)) out.add(id);
  }
  return out;
}
