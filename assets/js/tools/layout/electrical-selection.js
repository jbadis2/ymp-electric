/**
 * PV Layout — the electrical selection, as pure functions: a set of string keys `inverter:string`,
 * the focus the map draws from it, bulk edits of the DC method and the AC entry trench, the strings
 * under a selection box and the shift of a group of inverters along the inverter line.
 */
import { quadHitsBox } from './edit.js?v=__BUILD__';

const EPS = 1e-9;

export const stringKey = (inverter, string) => `${inverter}:${string}`;
export const keyInverter = (key) => Number(key.slice(0, key.indexOf(':')));
export const keyString = (key) => Number(key.slice(key.indexOf(':') + 1));

/** The keys of every string of the given inverters (all inverters of the plan without a list). */
export function planKeys(plan, inverters) {
  const keys = [];
  const list = inverters ?? plan?.inverters.map((_, i) => i) ?? [];
  for (const inverter of list) {
    const strings = plan?.inverters[inverter]?.strings.length || 0;
    for (let string = 0; string < strings; string++) keys.push(stringKey(inverter, string));
  }
  return keys;
}

/** The inverters of a selection, in ascending order. */
export const selectionInverters = (keys) => [...new Set([...keys].map(keyInverter))].sort((a, b) => a - b);

/**
 * Replace, add or toggle keys. Toggle removes the keys when all of them are already selected
 * (Shift + click on a selected string or inverter), otherwise it adds them.
 */
export function updateSelection(keys, changed, how = 'replace') {
  if (how === 'replace') return new Set(changed);
  const next = new Set(keys);
  const remove = how === 'toggle' && changed.length > 0 && changed.every((key) => next.has(key));
  for (const key of changed) remove ? next.delete(key) : next.add(key);
  return next;
}

/**
 * What the map draws: has(inverter, string) is true for a selected string; without a string
 * (or with -1) it is true for an inverter with any selected string. `inverter` and `string`
 * keep the single-selection reading: the first selected inverter and its only string, or -1.
 */
export function selectionFocus(keys) {
  const inverters = selectionInverters(keys);
  const set = new Set(inverters);
  const inverter = inverters[0] ?? -1;
  const own = [...keys].filter((key) => keyInverter(key) === inverter);
  return {
    inverter,
    string: inverters.length === 1 && own.length === 1 ? keyString(own[0]) : -1,
    inverters,
    size: keys.size,
    has: (inv, string) => (string == null || string < 0 ? set.has(inv) : keys.has(stringKey(inv, string))),
  };
}

/** One value shared by every item, 'mixed' when they differ, '' without items. */
export function commonValue(items, valueOf) {
  let value = '';
  for (const item of items) {
    const next = valueOf(item);
    if (value === '') value = next;
    else if (value !== next) return 'mixed';
  }
  return value;
}

/** The DC method of the selected strings: 'chain', 'leapfrog', 'mixed' or '' without a selection. */
export const dcModeOf = (dcModes, keys) => commonValue(keys, (key) => dcModes[key] || 'chain');

/** dcModes with one method for every key; chain is the default and is not stored. */
export function applyDcMode(dcModes, keys, mode) {
  const next = { ...dcModes };
  for (const key of keys) {
    if (mode === 'leapfrog') next[key] = 'leapfrog';
    else delete next[key];
  }
  return next;
}

/** acTrenches with one entry trench for every inverter; -1 is the automatic choice and is not stored. */
export function applyAcTrench(acTrenches, inverters, trench) {
  const next = { ...acTrenches };
  for (const inverter of inverters) {
    if (trench < 0) delete next[inverter];
    else next[inverter] = trench;
  }
  return next;
}

/** The keys of the strings with a module touched by a Mercator box [x0, y0, x1, y1]. */
export function stringsInBox(mods, assignments, removed, box) {
  const keys = new Set();
  if (!mods || !assignments) return keys;
  for (const { key, m } of mods) {
    if (removed?.has(key)) continue;
    const assignment = assignments.get(key);
    if (assignment && !keys.has(stringKey(assignment.inverter, assignment.string)) && quadHitsBox(m, box)) {
      keys.add(stringKey(assignment.inverter, assignment.string));
    }
  }
  return keys;
}

/** Distance from point p to the segment a–b (any planar units). */
export function segmentDistance([px, py], [ax, ay], [bx, by]) {
  const vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy;
  const k = l2 ? Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / l2)) : 0;
  return Math.hypot(ax + k * vx - px, ay + k * vy - py);
}

/** The allowed shift closest to `wanted` in [lo, hi] outside the open intervals `blocked`. */
function closestAllowed(wanted, lo, hi, blocked) {
  if (lo > hi + EPS) return null;
  const merged = [];
  for (const [a, b] of blocked.filter(([a, b]) => b > lo && a < hi).sort((x, y) => x[0] - y[0])) {
    if (merged.length && a < merged.at(-1)[1]) merged.at(-1)[1] = Math.max(merged.at(-1)[1], b);
    else merged.push([a, b]);
  }
  const free = [];
  let start = lo;
  for (const [a, b] of merged) {
    if (a >= start - EPS) free.push([start, Math.min(a, hi)]);
    start = Math.max(start, b);
  }
  if (start <= hi + EPS) free.push([start, hi]);
  let best = null;
  for (const [a, b] of free) {
    const candidate = Math.min(Math.max(wanted, a), b);
    if (best === null || Math.abs(candidate - wanted) < Math.abs(best - wanted)) best = candidate;
  }
  return best;
}

/**
 * Move a group of inverters along the inverter line (local metres). The group keeps its own
 * stations, stays on the line [a, b] and keeps `spacing` from the fixed inverters; when the pointer
 * asks for a blocked position the group stops at the nearest allowed one (it may jump past a fixed
 * inverter). Returns the new points on the line, or null without a line or room.
 */
export function shiftAlongAxis({ axis, points, fixed = [], spacing, from, to }) {
  const [a, b] = axis;
  const dx = b[0] - a[0], dy = b[1] - a[1], length = Math.hypot(dx, dy);
  if (!(length > EPS) || !points.length) return null;
  const ux = dx / length, uy = dy / length;
  const station = ([x, y]) => (x - a[0]) * ux + (y - a[1]) * uy;
  const lateral = ([x, y]) => (y - a[1]) * ux - (x - a[0]) * uy;
  const stations = points.map((point) => Math.min(length, Math.max(0, station(point))));
  const blocked = [];
  for (const point of fixed) {
    const offset = Math.abs(lateral(point));
    if (offset >= spacing) continue;
    const radius = Math.sqrt(spacing * spacing - offset * offset), at = station(point);
    for (const s of stations) blocked.push([at - s - radius, at - s + radius]);
  }
  const shift = closestAllowed(station(to) - station(from), -Math.min(...stations), length - Math.max(...stations), blocked);
  if (shift === null) return null;
  return stations.map((s) => [a[0] + (s + shift) * ux, a[1] + (s + shift) * uy]);
}

/* ── DC connection points: project.dcEnds['inv:string'] = { at: [lon, lat] } | { side }, optional swap ── */
export const DC_SIDES = ['W', 'E', 'N', 'S'];

/** Where a string connects: 'auto', a side 'W' | 'E' | 'N' | 'S', or 'point' (a module picked on the map). */
export const dcEndOf = (entry) => (entry?.at ? 'point' : DC_SIDES.includes(entry?.side) ? entry.side : 'auto');

/** The connection of the selected strings: one value, 'mixed' or '' without a selection. */
export const dcEndsOf = (dcEnds, keys) => commonValue(keys, (key) => dcEndOf(dcEnds[key]));

/** Whether + and − are swapped on the selected strings: true, false, 'mixed' or '' without a selection. */
export const dcSwapOf = (dcEnds, keys) => commonValue(keys, (key) => dcEnds[key]?.swap === true);

/** One entry, without what is automatic: no position and no swap means no entry. */
function endEntry(position, swap) {
  const entry = { ...position, ...(swap ? { swap: true } : {}) };
  return Object.keys(entry).length ? entry : null;
}
function updateEnds(dcEnds, keys, change) {
  const next = { ...dcEnds };
  for (const key of keys) {
    const entry = change(next[key] || {});
    if (entry) next[key] = entry;
    else delete next[key];
  }
  return next;
}

/** dcEnds with one side ('auto' clears the position) for every key; a swap is kept. */
export const applyDcSide = (dcEnds, keys, side) => updateEnds(dcEnds, keys,
  (entry) => endEntry(DC_SIDES.includes(side) ? { side } : {}, entry.swap));

/** dcEnds with the connection of one string at a point [lon, lat]; a swap is kept. */
export const applyDcPoint = (dcEnds, key, at) => updateEnds(dcEnds, [key], (entry) => endEntry({ at: [...at] }, entry.swap));

/** Swap + / − on every key, or undo the swap when all of them are already swapped. */
export function toggleDcSwap(dcEnds, keys) {
  const swap = dcSwapOf(dcEnds, keys) !== true;
  return updateEnds(dcEnds, keys, ({ swap: _, ...position }) => endEntry(position, swap));
}

/** dcEnds without the entries of the keys: back to automatic. */
export const resetDcEnds = (dcEnds, keys) => updateEnds(dcEnds, keys, () => null);

/**
 * The two end modules of a string (indices into `points`): the farthest pair found from the first
 * point, which is exact for a string along one row.
 */
export function stringEnds(points) {
  if (!points.length) return [];
  const far = (from) => points.reduce((best, p, i) => (
    Math.hypot(p[0] - from[0], p[1] - from[1]) > Math.hypot(points[best][0] - from[0], points[best][1] - from[1]) ? i : best), 0);
  const a = far(points[0]), b = far(points[a]);
  return a === b ? [a] : [a, b];
}

/** The end module of a string nearest to a point (index into `points`), or -1. */
export function nearestStringEnd(points, [x, y]) {
  let best = -1, distance = Infinity;
  for (const i of stringEnds(points)) {
    const d = Math.hypot(points[i][0] - x, points[i][1] - y);
    if (d < distance) { best = i; distance = d; }
  }
  return best;
}
