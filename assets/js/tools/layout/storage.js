/**
 * PV Layout — battery storage as plain objects on the ground: battery container, battery
 * cabinet and PCS (power conversion system). Spatial only: no cables, no ratings and no
 * clearance; panels keep off the footprint itself. Pure functions, no DOM.
 *
 * An item is { id, type, point: [lon, lat] (centre), length, width, height (m),
 * rotation (degrees, the length axis counter-clockwise from east), name? }.
 */
import { localFrame } from './geo.js?v=__BUILD__';
import { normalAngle, ringDistance } from './substation.js?v=__BUILD__';

export const STORAGE_TYPES = ['container', 'cabinet', 'pcs'];
export const MAX_STORAGE = 1000;
/** Usual outside dimensions (m): a 20-ft container, an outdoor cabinet, a PCS cabinet. */
export const STORAGE_SIZES = {
  container: { length: 6.06, width: 2.44, height: 2.9 },
  cabinet: { length: 1.3, width: 1.4, height: 2.3 },
  pcs: { length: 1.6, width: 1, height: 2.2 },
};
export const STORAGE_LIMITS = { length: [0.3, 40], width: [0.3, 15], height: [0.3, 12] };

const round = (value, places = 3) => Math.round(value * 10 ** places) / 10 ** places;
const within = (value, [min, max], fallback) => (Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback);

/** A saved item, or null. Out-of-range sizes are brought into range. */
export function parseStorageItem(raw) {
  const { id, type, point } = raw || {};
  if (!Number.isInteger(id) || id < 0 || id >= 1e9 || !STORAGE_TYPES.includes(type)) return null;
  if (!Array.isArray(point) || point.length !== 2 || !point.every(Number.isFinite) || Math.abs(point[0]) > 180 || Math.abs(point[1]) > 90) return null;
  const size = STORAGE_SIZES[type], name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 60) : '';
  return {
    id, type, point: [...point],
    ...Object.fromEntries(Object.entries(STORAGE_LIMITS).map(([key, limits]) => [key, round(within(raw[key], limits, size[key]))])),
    rotation: round(normalAngle(Number.isFinite(raw.rotation) ? raw.rotation : 0), 4),
    ...(name && { name }),
  };
}

/** The saved items; malformed ones and repeated ids are dropped. */
export function parseStorage(raw) {
  const ids = new Set();
  return (Array.isArray(raw) ? raw : []).slice(0, MAX_STORAGE).map(parseStorageItem)
    .filter((item) => item && !ids.has(item.id) && ids.add(item.id));
}

/** The next id; the first free one when a file already holds the last. */
export function nextStorageId(items) {
  const next = items.reduce((top, { id }) => Math.max(top, id + 1), 0);
  if (next < 1e9) return next;
  const ids = new Set(items.map(({ id }) => id));
  let free = 0;
  while (ids.has(free)) free++;
  return free;
}

/** A new item with the usual size of its type, or with the given one. */
export const newStorageItem = (id, type, point, size = {}) => parseStorageItem({ ...STORAGE_SIZES[type], ...size, id, type, point });

/** Its number among the items of its type, from 1: "Battery 2". */
export const storageNumber = (items, item) => items.filter(({ type }) => type === item.type).findIndex(({ id }) => id === item.id) + 1;

/** Footprint corners (lon/lat): front-left, front-right, back-right, back-left. `grow`: metres added on every side. */
export function storageCorners(item, grow = 0) {
  const frame = localFrame(...item.point), a = (item.rotation * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const L = item.length / 2 + grow, W = item.width / 2 + grow;
  return [[-L, -W], [L, -W], [L, W], [-L, W]].map(([u, v]) => frame.toLonLat(u * c - v * s, u * s + v * c));
}

/** Ids of the tables (local metres, `frame` of the layout) that stand on an item; touching it is fine. */
export function tablesOnStorage(tables, items = [], frame) {
  const out = new Set();
  const box = (ring) => {
    const xs = ring.map(([x]) => x), ys = ring.map(([, y]) => y);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  };
  const rings = items.map((item) => {
    const ring = storageCorners(item, -0.001).map((p) => frame.toLocal(...p));
    return { ring, b: box(ring) };
  });
  if (rings.length) for (const { id, corners } of tables) {
    const [x0, y0, x1, y1] = box(corners);
    if (rings.some(({ ring, b }) => x1 > b[0] && x0 < b[2] && y1 > b[1] && y0 < b[3] && ringDistance(corners, ring) === 0)) out.add(id);
  }
  return out;
}
