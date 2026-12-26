/**
 * PV Layout — the site equipment that is not electrical: camera mast, weather station, control
 * house, main gate, lighting mast, lightning rod, fire point and water tank. They live in the same
 * list as the batteries (storage.js) and are placed the same way; here are their sizes, what the
 * user may set, the gate on the plot boundary, and the simple shapes every output draws them with.
 * Pure functions, no DOM.
 *
 * An item: { id, type, point: [lon, lat] (centre), length, width, height (m), rotation (degrees,
 * the length axis counter-clockwise from east), option?, name? }. A tank is round: length = width
 * = its diameter. The length of a gate is its clear opening, and its front (-v) looks out of the plot.
 */
import { localFrame } from './geo.js?v=__BUILD__';

export const OBJECT_TYPES = ['camera', 'weather', 'control', 'gate', 'light', 'rod', 'fire', 'tank'];
/** Usual size (m) of each type and, per size the user sets, its range. `option`: how many heads, or 1 sliding / 2 double leaf. */
export const OBJECT_SPECS = {
  camera: { size: { length: 0.6, width: 0.6, height: 6 }, limits: { height: [3, 15] }, option: [1, 4, 2] },
  weather: { size: { length: 1.2, width: 1.2, height: 3 }, limits: { height: [2, 12] } },
  control: { size: { length: 6, width: 2.5, height: 2.8 }, limits: { length: [2, 15], width: [1.5, 8], height: [2.2, 5] } },
  gate: { size: { length: 6, width: 0.3, height: 2 }, limits: { length: [3, 14], height: [1.2, 4] }, option: [1, 2, 1] },
  light: { size: { length: 0.6, width: 0.6, height: 6 }, limits: { height: [3, 15] }, option: [1, 4, 1] },
  rod: { size: { length: 0.8, width: 0.8, height: 10 }, limits: { height: [3, 30] } },
  fire: { size: { length: 1.6, width: 0.7, height: 2 }, limits: {} },
  tank: { size: { length: 4, width: 4, height: 3 }, limits: { length: [1, 24], height: [1, 12] } },
};
export const isObject = ({ type }) => typeof type === 'string' && Object.hasOwn(OBJECT_SPECS, type);
export const isRound = ({ type }) => type === 'tank';
export const GATE = { sliding: 1, double: 2 };
export const GATE_POST = 0.2;            // m: each post beside the opening

const round = (value, places = 3) => Math.round(value * 10 ** places) / 10 ** places;

/** The sizes and the option of an item of the type: what the user set, in range, and the usual ones for the rest. */
export function objectSize(type, raw = {}) {
  const { size, limits, option } = OBJECT_SPECS[type], out = {};
  for (const [key, usual] of Object.entries(size)) {
    const range = limits[key], value = raw[key];
    out[key] = range && Number.isFinite(value) ? round(Math.min(range[1], Math.max(range[0], value))) : usual;
  }
  if (isRound({ type })) out.width = out.length;
  if (option) out.option = Number.isFinite(raw.option) ? Math.min(option[1], Math.max(option[0], Math.round(raw.option))) : option[2];
  return out;
}

/** Radius (m) of the pole of a mast at its foot; it narrows to about 0.6 of it at the top. */
export const poleRadius = ({ type, height }) => (type === 'weather' ? 0.03 + 0.002 * height : 0.05 + 0.005 * height);

/** From the axes of the item (u along its length, v across, metres from the centre) to lon/lat. */
export function objectPlace({ point, rotation }) {
  const frame = localFrame(...point), a = (rotation * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return ([u, v]) => frame.toLonLat(u * c - v * s, u * s + v * c);
}

const circle = ([u, v], r, n = 24) => Array.from({ length: n }, (_, i) => { const a = (2 * Math.PI * i) / n; return [u + r * Math.cos(a), v + r * Math.sin(a)]; });
const rect = (u, v, l, w) => [[u - l / 2, v - w / 2], [u + l / 2, v - w / 2], [u + l / 2, v + w / 2], [u - l / 2, v + w / 2]];
/** Directions (radians in the axes of the item) the heads of a mast look to: one to the front, the others shared out around. */
export const headAngles = ({ option = 1 }) => Array.from({ length: option }, (_, i) => -Math.PI / 2 + (2 * Math.PI * i) / option);

/** The ground an item takes, as a ring in its own axes. */
export const objectOutline = (item) => (isRound(item) ? circle([0, 0], item.length / 2, 32) : rect(0, 0, item.length, item.width));

/**
 * The plan symbol at true size, in the axes of the item: { rings (closed), circles: [{ at, r }],
 * lines (open) }. The map, the sheet and the DXF draw the same one.
 */
export function objectPlan(item) {
  const { type, length: L, width: W } = item, r = Math.max(0.12, poleRadius(item));
  const ray = (a, from, to) => [[Math.cos(a) * from, Math.sin(a) * from], [Math.cos(a) * to, Math.sin(a) * to]];
  switch (type) {
    case 'camera': return {     // the pole and the view of each camera
      rings: headAngles(item).map((a) => [ray(a, r, r)[0], ray(a - 0.35, 0, 1.5)[1], ray(a + 0.35, 0, 1.5)[1]]), circles: [{ at: [0, 0], r }], lines: [],
    };
    case 'light': return {
      rings: headAngles(item).map((a) => { const [x, y] = ray(a, 0, 0.8)[1], c = Math.cos(a), s = Math.sin(a); return rect(0, 0, 0.36, 0.5).map(([p, q]) => [x + p * c - q * s, y + p * s + q * c]); }),
      circles: [{ at: [0, 0], r }], lines: headAngles(item).map((a) => ray(a, r, 0.62)),
    };
    case 'rod': return { rings: [], circles: [{ at: [0, 0], r }, { at: [0, 0], r: L / 2 }], lines: [0, 1, 2, 3].map((k) => ray((k * Math.PI) / 2, r, L / 2)) };
    case 'weather': return { rings: [], circles: [{ at: [0, 0], r }, { at: [-L / 2, 0], r: 0.16 }], lines: [[[-L / 2 + 0.16, 0], [L / 2, 0]], [[L / 2 - 0.22, 0.14], [L / 2, 0], [L / 2 - 0.22, -0.14]]] };
    case 'control': return { rings: [rect(0, 0, L, W), rect(0, 0, L - 0.24, W - 0.24)], circles: [], lines: [[[L / 2 - 1.5, -W / 2], [L / 2 - 1.5, -W / 2 - 0.95], [L / 2 - 0.55, -W / 2]]] };
    case 'fire': return { rings: [rect(0, 0, L, W)], circles: [-0.45, -0.15].map((u) => ({ at: [u, 0], r: 0.1 })), lines: [[[0.15, -W / 2], [0.15, W / 2]]] };
    case 'tank': return { rings: [], circles: [{ at: [0, 0], r: L / 2 }, { at: [0, 0], r: Math.max(0.05, L / 2 - 0.12) }, { at: [L * 0.28, 0], r: 0.25 }], lines: [] };
    case 'gate': {
      const posts = [-1, 1].map((side) => rect(side * (L + GATE_POST) / 2, 0, GATE_POST, GATE_POST));
      if (item.option !== GATE.double) return { rings: [...posts, rect(0, 0.16, L, 0.08)], circles: [], lines: [[[L / 2, 0.24], [L * 1.5, 0.24]]] };
      const arc = (side) => Array.from({ length: 13 }, (_, i) => { const a = (Math.PI / 2) * (i / 12); return [side * (L / 2 - (L / 2) * Math.cos(a)), (L / 2) * Math.sin(a)]; });
      return { rings: [...posts, rect(-L / 4, 0, L / 2, 0.08), rect(L / 4, 0, L / 2, 0.08)], circles: [], lines: [-1, 1].flatMap((side) => [arc(side), [[side * L / 2, 0], [side * L / 2, L / 2]]]) };
    }
    default: return { rings: [objectOutline(item)], circles: [], lines: [] };
  }
}

/**
 * The item as a few closed solids of its real dimensions, for the outputs that need shade (PVsyst)
 * or a simple 3D shape (KML): boxes { at: [u, v, z] middle of the underside, size: [l, w, h], turn? }
 * and cylinders { at, r, h, top? } (`top`: radius at the top). The 3D view draws the details.
 */
export function objectSolids(item) {
  const { type, length: L, width: W, height: H } = item, r = poleRadius(item);
  const box = (u, v, z, l, w, h, turn = 0) => ({ at: [u, v, z], size: [l, w, h], ...(turn && { turn }) });
  const pole = (h) => ({ at: [0, 0, 0], r, h, top: r * 0.6 });
  const heads = (out, z, l, w, h) => headAngles(item).map((a) => box(Math.cos(a) * out, Math.sin(a) * out, z, l, w, h, a));
  switch (type) {
    case 'camera': return [pole(H), box(0, 0, 0, L, W, 0.12), box(0, r + 0.13, 1.1, 0.4, 0.22, 0.6), ...heads(0.4, H - 0.35, 0.36, 0.14, 0.14)];
    case 'light': return [pole(H), box(0, 0, 0, L, W, 0.12), ...heads(0.8, H - 0.15, 0.36, 0.5, 0.1)];
    case 'rod': return [{ at: [0, 0, 0], r, h: H * 0.75, top: r * 0.6 }, { at: [0, 0, H * 0.75], r: r * 0.4, h: H * 0.25, top: 0.008 }, box(0, 0, 0, L, W, 0.2)];
    case 'weather': return [pole(H - 0.35), box(0, 0, H - 0.4, L, 0.05, 0.05), { at: [-L / 2 + 0.1, 0, H - 0.35], r: 0.07, h: 0.35, top: 0.07 }, { at: [L / 2 - 0.1, 0, H - 0.35], r: 0.03, h: 0.35, top: 0.03 }, box(0, 0, 0, 0.5, 0.5, 0.12), box(0, r + 0.12, 1.1, 0.35, 0.2, 0.45)];
    case 'control': return [box(0, 0, 0, L, W, H)];
    case 'fire': return [box(-L / 2 + 0.05, 0.1, 0, 0.07, 0.07, H - 0.08), box(L / 2 - 0.05, 0.1, 0, 0.07, 0.07, H - 0.08), box(0, 0.1, 0.55, L - 0.1, 0.03, 1.05), box(0, 0, H - 0.08, L, W, 0.08), box(0.45, 0, 0, 0.55, 0.45, 0.55)];
    case 'tank': return [{ at: [0, 0, 0], r: L / 2, h: H, top: L / 2 }];
    case 'gate': return [
      ...[-1, 1].map((side) => box(side * (L + GATE_POST) / 2, 0, 0, GATE_POST * 0.7, GATE_POST * 0.7, H + 0.15)),
      ...[0.12, H * 0.5, H - 0.08].map((z) => box(0, 0, z, L, 0.06, 0.08)),
    ];
    default: return [box(0, 0, 0, L, W, H)];
  }
}

/* ── the gate on the plot boundary ─────────────────────────────── */

const span = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const BOW = 0.6;                         // m: how far a curved boundary may leave the straight gate across it

/** How far `p` is from the plots, metres; Infinity without a plot. */
function nearest(p, rings) {
  let best = { d: Infinity };
  rings.forEach((ring) => ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length], len = span(a, b);
    if (!(len > 1e-6)) return;
    const t = Math.min(1, Math.max(0, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / (len * len))), q = lerp(a, b, t), d = span(p, q);
    if (d < best.d) best = { d, ring, i, s: t * len, len };
  }));
  return best;
}

/**
 * The gate moved to the place of the boundary nearest to `point`, along it, its front looking out:
 * on one straight side, clear of its corners, or across a gentle curve of short sides. Null without
 * a boundary, or where it does not fit.
 */
export function gateOnBoundary(item, point, sites) {
  const frame = localFrame(...point), opening = item.length + 2 * GATE_POST;
  const rings = (sites || []).filter((ring) => ring.length > 2).map((ring) => {
    const local = ring.map((p) => frame.toLocal(...p));
    const turn = local.reduce((sum, [x, y], i) => { const [u, v] = local[(i + 1) % local.length]; return sum + x * v - y * u; }, 0);
    return turn < 0 ? local.reverse() : local;      // the plot on the left: +v looks into it
  });
  const { ring, i, s, len } = nearest([0, 0], rings);
  if (!ring) return null;
  let a, b;
  if (len >= opening) {
    const mid = Math.min(len - opening / 2, Math.max(opening / 2, s)), from = ring[i], to = ring[(i + 1) % ring.length];
    [a, b] = [mid - opening / 2, mid + opening / 2].map((at) => lerp(from, to, at / len));
  } else {
    const sides = ring.map((p, k) => span(p, ring[(k + 1) % ring.length])), whole = sides.reduce((sum, v) => sum + v, 0);
    const at = (dist) => {
      let rest = ((dist % whole) + whole) % whole, k = 0;
      while (k < sides.length - 1 && rest > sides[k]) rest -= sides[k++];
      return lerp(ring[k], ring[(k + 1) % ring.length], sides[k] ? Math.min(1, rest / sides[k]) : 0);
    };
    const mid = sides.slice(0, i).reduce((sum, v) => sum + v, 0) + s;
    let low = opening / 2, high = Math.min(whole / 3, opening);
    if (span(at(mid - high), at(mid + high)) < opening) return null;
    for (let k = 0; k < 40; k++) { const h = (low + high) / 2; if (span(at(mid - h), at(mid + h)) < opening) low = h; else high = h; }
    [a, b] = [at(mid - high), at(mid + high)];
    const n = [-(b[1] - a[1]) / opening, (b[0] - a[0]) / opening];
    for (let k = 0; k <= 16; k++) { const p = at(mid - high + (2 * high * k) / 16); if (Math.abs((p[0] - a[0]) * n[0] + (p[1] - a[1]) * n[1]) > BOW) return null; }
  }
  const centre = frame.toLonLat(...lerp(a, b, 0.5)), here = localFrame(...centre);
  const [p, q] = [a, b].map((end) => here.toLocal(...frame.toLonLat(...end)));
  return { ...item, point: centre, rotation: round((Math.atan2(q[1] - p[1], q[0] - p[0]) * 180) / Math.PI, 4) };
}

/** The gates of a list as the fence needs them, in the plane of `toLocal`: [{ a, b }], the two ends with their posts. */
export const gateLines = (items, toLocal) => items.filter(({ type }) => type === 'gate').map((item) => {
  const place = objectPlace(item), half = item.length / 2 + GATE_POST;
  return { a: toLocal(...place([-half, 0])), b: toLocal(...place([half, 0])) };
});

/** The stretches [from, to] (m from a) of the boundary side a–b that stand in a gate. */
export function gateGaps(a, b, gates) {
  const length = span(a, b), out = [];
  if (!(length > 0.01)) return out;
  for (const gate of gates) {
    const L = span(gate.a, gate.b), d = [(gate.b[0] - gate.a[0]) / L, (gate.b[1] - gate.a[1]) / L];
    const along = (p) => (p[0] - gate.a[0]) * d[0] + (p[1] - gate.a[1]) * d[1], off = (p) => Math.abs((p[1] - gate.a[1]) * d[0] - (p[0] - gate.a[0]) * d[1]);
    const from = along(a), to = along(b);
    if (Math.abs(to - from) < 0.5 * length) continue;                 // the side crosses the gate, it does not run along it
    const [low, high] = [-from / (to - from), (L - from) / (to - from)].sort((p, q) => p - q).map((t) => Math.min(1, Math.max(0, t)));
    if ((high - low) * length < 0.01 || off(lerp(a, b, (low + high) / 2)) > BOW + 0.2) continue;
    out.push([low * length, high * length]);
  }
  return out.sort((p, q) => p[0] - q[0]);
}
