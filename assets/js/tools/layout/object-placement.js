/**
 * PV Layout — where the site equipment (site-objects.js) may stand: clear of the batteries, of one
 * another, of the electrical equipment and of the roads; a gate only on the boundary of a plot,
 * where a road passes centred on it. Pure functions, no DOM.
 */
import { localFrame } from './geo.js?v=__BUILD__';
import { ringDistance } from './substation.js?v=__BUILD__';
import { freeStoragePoint, storageCorners, storageFootprint, storageUnder } from './storage.js?v=__BUILD__';
import { GATE_POST, OBJECT_SPECS, gateOnBoundary, isObject, isRound, objectPlace } from './site-objects.js?v=__BUILD__';

const INVERTER = { length: 1.6, width: 1.05 }, OUTLET = { length: 1.36, width: 0.72 };   // m: as they stand in the 3D view

/** The item with the ground it takes: a gate with its posts. */
export const ground = (item) => (item.type === 'gate' ? { ...item, length: item.length + 2 * GATE_POST } : item);

/**
 * The electrical equipment as obstacles, shaped like the items: { id, kind, of, point, length, width, rotation }.
 * `angleAt(point)`: the direction of the rows there; the inverters and the AC panel stand along it.
 */
export function electricalObstacles({ substations = [], inverters = [], acPoint } = {}, angleAt = () => 0) {
  const stand = (id, kind, of, point, size) => ({ id, kind, of, point, ...size, rotation: angleAt(point) });
  return [
    ...substations.map((of) => ({ id: `substation:${of.id}`, kind: 'substation', of, point: of.point, length: of.length, width: of.width, rotation: of.rotation })),
    ...inverters.filter(({ point }) => point).map((of) => stand(`inverter:${of.id}`, 'inverter', of, of.point, INVERTER)),
    ...(acPoint ? [stand('outlet', 'outlet', null, acPoint, OUTLET)] : []),
  ];
}

/** Does the item stand on the asphalt? `roads`: [{ body: rings }] in lon/lat (geographicRoads). Beside it is fine. */
export function onRoad(item, roads = []) {
  if (!roads.length) return false;
  const { toLocal } = localFrame(...item.point), reach = Math.hypot(item.length, item.width) / 2;
  const own = (isRound(item) ? storageFootprint({ ...item, length: item.length - 0.02 }) : storageCorners(item, -0.01)).map((p) => toLocal(...p));
  return roads.some(({ body }) => body.some((ring) => {
    const at = ring.map((p) => toLocal(...p)), xs = at.map(([x]) => x), ys = at.map(([, y]) => y);
    if (Math.min(...xs) > reach || Math.max(...xs) < -reach || Math.min(...ys) > reach || Math.max(...ys) < -reach) return false;
    return ringDistance(own, at) === 0;
  }));
}

/**
 * The item with its centre at the point, or pushed beside what stands there: { item }, or { why }:
 * 'road', or 'noFit' where it finds no room. The batteries mind no roads.
 */
export function placeItem(item, point, { others = [], obstacles = [], roads = [] }) {
  const own = isObject(item);
  const free = freeStoragePoint({ ...item, point }, [...others.map(ground), ...obstacles]);
  if (!free) return { why: 'noFit' };
  const placed = { ...item, point: free };
  return own && onRoad(placed, roads) ? { why: 'road' } : { item: placed };
}

/* ── the gate ──────────────────────────────────────────────────── */

const LIMIT = OBJECT_SPECS.gate.limits.length;
const cross = (a, b) => a[0] * b[1] - a[1] * b[0], sub = (a, b) => [a[0] - b[0], a[1] - b[1]];

/**
 * The road that crosses a boundary near the point, or ends on it: { point, opening }, the place on the
 * boundary at its axis and the opening (m) the asphalt needs there, in steps of half a metre. Null without
 * one within `reach` metres of its edge, or where it runs along the boundary.
 */
export function roadThrough(point, sites, roads, reach) {
  const { toLocal, toLonLat } = localFrame(...point);
  let best = null, near = Infinity;
  for (const { axis, width } of roads) {
    const line = axis.map((p) => toLocal(...p)), far = width / 2 + reach;
    if (line.length < 2) continue;
    // a road that stops at the boundary counts too: its ends reach a little further
    if (Math.hypot(...sub(line[0], line.at(-1))) > 0.01) for (const [end, next] of [[0, 1], [line.length - 1, line.length - 2]]) {
      const d = sub(line[end], line[next]), size = Math.hypot(...d);
      if (size > 1e-6) line[end] = [line[end][0] + d[0] / size, line[end][1] + d[1] / size];
    }
    for (const site of sites) {
      const ring = site.map((p) => toLocal(...p));
      ring.forEach((a, i) => {
        const b = ring[(i + 1) % ring.length], side = sub(b, a), len = Math.hypot(...side);
        if (!(len > 1e-6) || Math.abs(cross(a, side)) / len > far) return;
        for (let k = 1; k < line.length; k++) {
          const from = line[k - 1], leg = sub(line[k], from), size = Math.hypot(...leg), turn = cross(side, leg);
          const sin = Math.abs(turn) / (len * size);
          if (!(sin > 0.35)) continue;                    // it runs along the boundary, not through it
          const s = cross(sub(from, a), leg) / turn, t = cross(sub(from, a), side) / turn;
          if (s < 0 || s > 1 || t < 0 || t > 1) continue;
          const at = [a[0] + side[0] * s, a[1] + side[1] * s], d = Math.hypot(...at);
          if (d > far || d >= near) continue;
          near = d;
          best = { point: toLonLat(...at), opening: Math.min(LIMIT[1], Math.max(LIMIT[0], Math.ceil((width / sin) * 2 - 0.01) / 2)) };
        }
      });
    }
  }
  return best;
}

/**
 * The gate on the boundary nearest to the point: { item }, or { why }: 'site' without a plot, 'noFit' where it
 * is too wide for the side, or the item that stands there; it is never pushed off the boundary.
 * `reach`: how near (m) the road is that it centres itself on; `fit`: with the opening the road needs.
 */
export function placeGate(item, point, { sites = [], others = [], obstacles = [], roads = [], reach = 0, fit = false }) {
  const plots = sites.filter((ring) => ring.length > 2), around = [...others.map(ground), ...obstacles];
  if (!plots.length) return { why: 'site' };
  const road = reach > 0 && roads.length ? roadThrough(point, plots, roads, reach) : null;
  let why = null;
  for (const [gate, at] of [...(road ? [[fit ? { ...item, length: road.opening } : item, road.point]] : []), [item, point]]) {
    const placed = gateOnBoundary(gate, at, plots), [other] = placed ? storageUnder(ground(placed), around) : [];
    if (placed && !other) return { item: placed };
    why ||= other || 'noFit';
  }
  return { why };
}

/** The same, or the nearest place of the boundary where it fits and nothing stands; null when there is none. */
export function nearestGate(item, point, context) {
  const here = placeGate(item, point, { ...context, reach: 0 });
  if (here.item || here.why === 'site') return here.item || null;
  const { toLocal, toLonLat } = localFrame(...point), spots = [];
  for (const site of context.sites) {
    const ring = site.map((p) => toLocal(...p)), sides = ring.map((a, i) => [a, sub(ring[(i + 1) % ring.length], a)]);
    const step = Math.max(1, sides.reduce((sum, [, d]) => sum + Math.hypot(...d), 0) / 400);
    for (const [a, d] of sides) {
      const parts = Math.max(2, Math.ceil(Math.hypot(...d) / step));
      for (let k = 0; k <= parts; k++) {
        const t = Math.min(0.999, Math.max(0.001, k / parts)), p = [a[0] + d[0] * t, a[1] + d[1] * t];
        spots.push({ p, d: Math.hypot(...p) });
      }
    }
  }
  const some = Math.ceil(spots.length / 800);         // a boundary of thousands of points: some of them will do
  for (const { p } of spots.filter((_, i) => i % some === 0).sort((a, b) => a.d - b.d)) {
    const { item: placed } = placeGate(item, toLonLat(...p), { ...context, reach: 0 });
    if (placed) return placed;
  }
  return null;
}

/** Are both ends of the gate on the edge of the plot? */
function onEdge(gate, ring) {
  const place = objectPlace(gate), { toLocal } = localFrame(...gate.point), half = gate.length / 2 + GATE_POST, at = ring.map((p) => toLocal(...p));
  return [-half, half].every((u) => edgeDistance(toLocal(...place([u, 0])), at) < 0.02);
}
/** Does the gate still stand along the boundary of a plot, with its front out of it? On an edge that two plots share, of either. */
const standsOnBoundary = (gate, sites) => sites.some((ring) => {
  const now = onEdge(gate, ring) && gateOnBoundary(gate, gate.point, [ring]);
  return Boolean(now) && Math.abs(((now.rotation - gate.rotation + 540) % 360) - 180) <= 1;
});
function edgeDistance(p, ring) {
  return Math.min(...ring.map((a, i) => {
    const d = sub(ring[(i + 1) % ring.length], a), len = d[0] ** 2 + d[1] ** 2, r = sub(p, a);
    const t = len ? Math.max(0, Math.min(1, (r[0] * d[0] + r[1] * d[1]) / len)) : 0;
    return Math.hypot(r[0] - d[0] * t, r[1] - d[1] * t);
  }));
}

/**
 * The plots a gate may go to after a change: its own one, as it is now. `before`: the plots as they were.
 * None when its plot was taken out; any where it stood on no plot.
 */
function plotsFor(gate, sites, before) {
  const touching = sites.filter((ring) => onEdge(gate, ring));
  if (touching.length) return touching;
  const index = (before || []).findIndex((ring) => ring.length > 2 && onEdge(gate, ring));
  if (index < 0) return sites;
  const same = (one, two) => JSON.stringify(one) === JSON.stringify(two), kept = sites.find((ring) => same(ring, before[index]));
  if (kept) return [kept];
  return sites.length === before.length ? [sites[index]] : sites.filter((ring) => !before.some((old) => same(old, ring)));
}

/**
 * The items after the plots changed: each gate that lost its boundary goes to the nearest place on that of
 * its own plot, and leaves with it. `before`: the plots before the change. The same list when nothing had to move.
 */
export function followGates(items, sites, obstacles = [], before = null) {
  const plots = sites.filter((ring) => ring.length > 2);
  let out = items;
  for (const gate of items) {
    if (gate.type !== 'gate' || standsOnBoundary(gate, plots)) continue;
    const own = plotsFor(gate, sites, before).filter((ring) => ring.length > 2);
    const next = nearestGate(gate, gate.point, { sites: own, others: out.filter(({ id }) => id !== gate.id), obstacles });
    out = out.flatMap((item) => (item !== gate ? [item] : next ? [next] : []));
  }
  return out;
}

/** The place for a copy of the gate: the nearest one along the boundary, a metre clear of it. */
export const gateBeside = (gate, context) => nearestGate({ ...gate, id: null }, gate.point,
  { ...context, others: [...context.others.filter(({ id }) => id !== gate.id), { ...gate, length: gate.length + 2 }] });
