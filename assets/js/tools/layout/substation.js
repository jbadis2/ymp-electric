/**
 * PV Layout — the substation (MV/LV transformer station): a prefabricated kiosk
 * with its AC (LV) panel, the inverters that feed it and the ground it keeps
 * clear of panels. Pure functions, no DOM.
 *
 * A substation is { id, point: [lon, lat] (centre), length, width, height (m),
 * rotation (degrees, the length axis counter-clockwise from east), kva,
 * clearance (m of free ground around it), name? }.
 *
 * Inside, along its length: MV switchgear | transformer | LV board. The doors
 * are on the front long side (−v). The AC panel of the station is the LV board.
 */
import { localFrame } from './geo.js?v=__BUILD__';

export const KVA_RATINGS = [250, 400, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150];
export const DEFAULT_KVA = 1600;
export const DEFAULT_CLEARANCE = 2;     // m: door swing (~1 m) plus a walkway, all round
export const MAX_SUBSTATIONS = 200;
export const SUBSTATION_LIMITS = {
  length: [1.5, 40], width: [1.2, 15], height: [1.5, 6], kva: [10, 20000], clearance: [0, 30], kw: [0.1, 100000],
};
/** Compartments along the length, as fractions: MV switchgear, transformer, LV board. */
export const COMPARTMENTS = [0.3, 0.38, 0.32];

/**
 * Typical outside dimensions (m) of a prefabricated station for a rating:
 * compact non-walk-in up to 630 kVA (≈ 3 × 2.3 m), walk-in compact up to
 * 1250 kVA (≈ 4–4.5 × 2.5 m), a 20-ft MV station up to 2500 kVA
 * (6.06 × 2.44 × 2.90 m) and a 40-ft one above.
 */
export function sizeForKva(kva) {
  if (kva <= 630) return { length: 3.3, width: 2.3, height: 2.6 };
  if (kva <= 1250) return { length: 4.5, width: 2.5, height: 2.8 };
  if (kva <= 2500) return { length: 6.1, width: 2.5, height: 2.9 };
  return { length: 12.2, width: 2.5, height: 2.9 };
}

const validId = (id) => Number.isInteger(id) && id >= 0 && id < 1e9;
const lonLat = (point) => Array.isArray(point) && point.length === 2 && point.every(Number.isFinite)
  && Math.abs(point[0]) <= 180 && Math.abs(point[1]) <= 90 ? [...point] : null;
const within = (value, [min, max], fallback) => (Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback);
const round = (value, places = 3) => Math.round(value * 10 ** places) / 10 ** places;
/** Degrees in (−180, 180]. */
export const normalAngle = (deg) => { const a = ((deg % 360) + 360) % 360; return a > 180 ? a - 360 : a; };

/** A saved substation, or null. Out-of-range sizes are brought into range. */
export function parseSubstation(raw) {
  if (!validId(raw?.id)) return null;
  const point = lonLat(raw.point);
  if (!point) return null;
  const kva = within(raw.kva, SUBSTATION_LIMITS.kva, DEFAULT_KVA);
  const size = sizeForKva(kva);
  const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 60) : '';
  return {
    id: raw.id, point,
    length: round(within(raw.length, SUBSTATION_LIMITS.length, size.length)),
    width: round(within(raw.width, SUBSTATION_LIMITS.width, size.width)),
    height: round(within(raw.height, SUBSTATION_LIMITS.height, size.height)),
    rotation: round(normalAngle(Number.isFinite(raw.rotation) ? raw.rotation : 0), 4),
    kva: round(kva, 2),
    clearance: round(within(raw.clearance, SUBSTATION_LIMITS.clearance, DEFAULT_CLEARANCE)),
    ...(name && { name }),
  };
}

/** A new substation at a point: the default rating, its typical size, along the rows. */
export function newSubstation(id, point, { rotation = 0, kva = DEFAULT_KVA } = {}) {
  return parseSubstation({ id, point, kva, ...sizeForKva(kva), rotation, clearance: DEFAULT_CLEARANCE });
}

/** The station with a new rating; a size still at the old rating's default follows the new one. */
export function withKva(station, kva) {
  const old = sizeForKva(station.kva), next = sizeForKva(kva);
  const standard = ['length', 'width', 'height'].every((key) => Math.abs(station[key] - old[key]) < 1e-6);
  return parseSubstation({ ...station, kva, ...(standard && next) });
}

/**
 * The geometry of a station in lon/lat: footprint corners (front-left,
 * front-right, back-right, back-left), the AC panel, the compartment walls
 * and a point of the local frame for anything else (local(u, v)).
 */
export function substationGeometry(station) {
  const frame = localFrame(...station.point);
  const a = (station.rotation * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const L = station.length / 2, W = station.width / 2;
  const local = (u, v) => frame.toLonLat(u * c - v * s, u * s + v * c);
  const corners = [local(-L, -W), local(L, -W), local(L, W), local(-L, W)];
  const walls = [];
  let u = -L;
  for (const share of COMPARTMENTS.slice(0, -1)) {
    u += share * station.length;
    walls.push([local(u, -W), local(u, W)]);
  }
  const lv = COMPARTMENTS.at(-1) * station.length;
  return { corners, panel: local(L - lv / 2, 0), walls, local };
}

/** Metres between two lon/lat points (equirectangular, ample at plant scale). */
function metres(a, b) {
  const k = Math.cos(((a[1] + b[1]) / 2) * (Math.PI / 180));
  return Math.hypot((a[0] - b[0]) * 111320 * k, (a[1] - b[1]) * 110574);
}

/**
 * The substation of each inverter: the one chosen for it, else the one whose
 * panel is nearest. Map inverter id → substation id; empty without substations.
 */
export function substationOwners(inverters, substations) {
  const owners = new Map();
  if (!substations.length) return owners;
  const panels = substations.map((station) => ({ id: station.id, panel: substationGeometry(station).panel }));
  const ids = new Set(panels.map(({ id }) => id));
  for (const { id, point, substation } of inverters) {
    if (ids.has(substation)) { owners.set(id, substation); continue; }
    let best = null, distance = Infinity;
    for (const { id: station, panel } of panels) {
      const d = metres(point, panel);
      if (d < distance - 1e-9) { distance = d; best = station; }
    }
    owners.set(id, best);
  }
  return owners;
}

/* ── keep-out ───────────────────────────────────────────────────────── */

function segmentDistance(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
function inside(p, ring) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}
function crosses(a, b, c, d) {
  const side = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}
/** Distance between two simple polygons (local metres); 0 where they overlap. */
export function ringDistance(p, q) {
  if (p.some((point) => inside(point, q)) || q.some((point) => inside(point, p))) return 0;
  let best = Infinity;
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length];
    for (let j = 0; j < q.length; j++) {
      const c = q[j], d = q[(j + 1) % q.length];
      if (crosses(a, b, c, d)) return 0;
      best = Math.min(best, segmentDistance(a, c, d), segmentDistance(b, c, d), segmentDistance(c, a, b), segmentDistance(d, a, b));
    }
  }
  return best;
}

/** The free ground each station keeps: its own clearance, at least the clearance from keep-out zones. */
export const keepoutOf = (station, zoneKeepout = 0) => Math.max(station.clearance, Number.isFinite(zoneKeepout) ? zoneKeepout : 0);

/**
 * Ids of the tables (local metres, `frame` of the layout) that stand on a
 * station or within its keep-out. Panels never stand there: these tables are
 * left out of the layout shown, as a fill would leave them out of a zone.
 */
export function blockedTables(tables, substations, frame, zoneKeepout = 0) {
  const out = new Set();
  if (!substations.length || !tables.length) return out;
  const stations = substations.map((station) => {
    const ring = substationGeometry(station).corners.map((p) => frame.toLocal(...p));
    const reach = keepoutOf(station, zoneKeepout);
    const xs = ring.map(([x]) => x), ys = ring.map(([, y]) => y);
    return { ring, reach, box: [Math.min(...xs) - reach, Math.min(...ys) - reach, Math.max(...xs) + reach, Math.max(...ys) + reach] };
  });
  for (const table of tables) {
    const xs = table.corners.map(([x]) => x), ys = table.corners.map(([, y]) => y);
    const [x0, y0, x1, y1] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    for (const { ring, reach, box } of stations) {
      if (x1 < box[0] || x0 > box[2] || y1 < box[1] || y0 > box[3]) continue;
      if (ringDistance(table.corners, ring) < reach - 1e-6) { out.add(table.id); break; }
    }
  }
  return out;
}

/**
 * The stations as keep-out polygons for a fill (lon/lat), grown so that the
 * fill's own distance from zones (`zoneKeepout`) adds up to each station's keep-out.
 */
export function fillKeepouts(substations, zoneKeepout = 0) {
  return substations.map((station) => {
    const grow = Math.max(0, keepoutOf(station, zoneKeepout) - (zoneKeepout || 0));
    const { local } = substationGeometry(station);
    const L = station.length / 2 + grow, W = station.width / 2 + grow;
    return [local(-L, -W), local(L, -W), local(L, W), local(-L, W)];
  });
}

/** The footprint grown by `grow` metres on every side (lon/lat corners). */
export function substationRing(station, grow = 0) {
  const { local } = substationGeometry(station);
  const L = station.length / 2 + grow, W = station.width / 2 + grow;
  return [local(-L, -W), local(L, -W), local(L, W), local(-L, W)];
}

/* ── loads ──────────────────────────────────────────────────────────── */

/**
 * Per station: its inverters, their AC power (the inverter's rating, else the
 * DC kWp of its strings, flagged as estimated), the DC kWp and the loading.
 * `dcKwp(id)` gives the DC power of an inverter.
 */
export function substationLoads(substations, inverters, owners, dcKwp = () => 0) {
  return substations.map((station) => {
    const own = inverters.filter(({ id }) => owners.get(id) === station.id);
    const dc = own.reduce((sum, { id }) => sum + (dcKwp(id) || 0), 0);
    const estimated = own.some(({ kw }) => !Number.isFinite(kw));
    const ac = own.reduce((sum, { id, kw }) => sum + (Number.isFinite(kw) ? kw : dcKwp(id) || 0), 0);
    return {
      id: station.id, kva: station.kva, inverters: own.map(({ id }) => id), ac, dc, estimated,
      loading: station.kva > 0 ? ac / station.kva : 0, over: ac > station.kva + 1e-9,
    };
  });
}
