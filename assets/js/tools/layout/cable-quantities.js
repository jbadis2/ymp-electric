/**
 * PV Layout — the cable schedule: every cable of the manual design with its
 * installed length (route on the tables in 3D, route in the ground, drops and
 * rises, terminations, slack), the module jumpers, the trenches and the
 * purchase list. One pure function; the Excel, the DXF tags, the selection bar
 * and the map all read its result. Routing code keeps producing geometry only.
 * Pure geometry in the local metric frame; no DOM.
 */

/** The user inputs: module lead (m, each), trench depth (m), purchase reserve (%), cable type labels. */
export const CABLE_DEFAULTS = Object.freeze({ lead: 1.2, trench: 0.7, reserve: 5, dcType: 'H1Z2Z2-K 1×6 mm²', acType: '' });
export const CABLE_LIMITS = Object.freeze({ lead: [0.1, 3], trench: [0, 2], reserve: [0, 30] });
/** Engineering defaults, listed in the Assumptions sheet of the Excel. */
export const CABLE_CONSTANTS = Object.freeze({
  snake: 0.02,        // slack on horizontal runs: cable on rails and in a trench is not taut
  boxEdge: 0.15,      // m, the + / − outlet of a split junction box from the long module edge
  jumperSlack: 0.2,   // m, sag and connectors per module link
  jumperMin: 1.0,     // m, the shortest jumper
  jumperStep: 0.5,    // m, jumpers are bought in these steps
  invHeight: 1.0,     // m, inverter connection height above ground
  panelHeight: 0.5,   // m, AC panel cable entry above ground
  termInvDC: 0.5,     // m per DC conductor at the inverter
  termInvAC: 0.5,     // m per AC run at the inverter
  termPanel: 1.0,     // m per AC run at the AC panel
  trenchBand: 0.5,    // m, a cable this close to a trench centreline lies in that trench
  structureGap: 1.0,  // m, a gap between tables that a cable crosses on the structure
});
const TEXT_MAX = 60;
const EPS = 1e-9;
const D2R = Math.PI / 180;
const LANE_PAIR = 0.10;     // m between + and − of one string on the plan
const LANE_STRING = 0.25;   // m between strings on the plan
const LANES = 6;            // strings side by side before the lanes repeat

/** Saved cable inputs → valid values; anything missing or out of range takes the default (old projects). */
export function parseCableSettings(raw = {}) {
  const out = { ...CABLE_DEFAULTS };
  for (const [key, [min, max]] of Object.entries(CABLE_LIMITS)) {
    const value = raw?.[key];
    if (Number.isFinite(value) && value >= min && value <= max) out[key] = Math.round(value * 1000) / 1000;
  }
  for (const key of ['dcType', 'acType']) {
    if (typeof raw?.[key] === 'string') out[key] = raw[key].trim().slice(0, TEXT_MAX);
  }
  return out;
}

const ceilTo = (x, step) => Math.ceil(x / step - 1e-9) * step;
/**
 * The jumper bought for one module-to-module link, 0 where the two leads reach.
 * dShort / dLong: centre-to-centre offsets along the module's short / long side, in the module plane.
 */
export function jumperLength(dShort, dLong, shortSide, lead, c = CABLE_CONSTANTS) {
  const b = shortSide / 2 - c.boxEdge;
  const eff = Math.hypot(Math.max(0, Math.abs(dShort) - 2 * b), Math.abs(dLong));
  const missing = eff + c.jumperSlack - 2 * lead;
  return missing <= 1e-9 ? 0 : Math.max(c.jumperMin, ceilTo(missing, c.jumperStep));
}

/* ── table frames and a small spatial index ───────────────────────────── */

const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const planLength = (points) => points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - points[i][0], p[1] - points[i][1]), 0);

/**
 * Each table in its own frame: u along the row, v up the slope (plan), v0 the
 * low edge; the height of the table plane at v is H0 + (v − v0)·tan β.
 */
export function tableFrames(tables = [], { tilt = 0, mountHeight = 0.8 } = {}) {
  const tan = Math.tan((tilt || 0) * D2R), cos = Math.cos((tilt || 0) * D2R);
  return tables.filter(({ corners }) => corners?.length >= 3).map((table) => {
    const [c0, c1] = table.corners;
    const len = Math.hypot(c1[0] - c0[0], c1[1] - c0[1]) || 1;
    const d = [(c1[0] - c0[0]) / len, (c1[1] - c0[1]) / len], n = [-d[1], d[0]];
    const us = table.corners.map((p) => dot(p, d)), vs = table.corners.map((p) => dot(p, n));
    const xs = table.corners.map(([x]) => x), ys = table.corners.map(([, y]) => y);
    return {
      id: table.id, d, n, u0: Math.min(...us), u1: Math.max(...us), v0: Math.min(...vs), v1: Math.max(...vs),
      box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], H0: mountHeight, tan, cos,
    };
  });
}

function spatialIndex(frames, cell = 25) {
  const cells = new Map();
  const key = (i, j) => `${i}:${j}`;
  for (const f of frames) {
    for (let i = Math.floor(f.box[0] / cell); i <= Math.floor(f.box[2] / cell); i++) {
      for (let j = Math.floor(f.box[1] / cell); j <= Math.floor(f.box[3] / cell); j++) {
        if (!cells.has(key(i, j))) cells.set(key(i, j), []);
        cells.get(key(i, j)).push(f);
      }
    }
  }
  return (a, b) => {
    const found = new Set();
    const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
    for (let i = Math.floor(x0 / cell); i <= Math.floor(x1 / cell); i++) {
      for (let j = Math.floor(y0 / cell); j <= Math.floor(y1 / cell); j++) {
        for (const f of cells.get(key(i, j)) || []) {
          if (f.box[0] <= x1 + EPS && f.box[2] >= x0 - EPS && f.box[1] <= y1 + EPS && f.box[3] >= y0 - EPS) found.add(f);
        }
      }
    }
    return [...found];
  };
}

const insideFrame = (p, f) => {
  const u = dot(p, f.d), v = dot(p, f.n);
  return u > f.u0 + 1e-6 && u < f.u1 - 1e-6 && v > f.v0 + 1e-6 && v < f.v1 - 1e-6;
};
/** Height of the table plane at a plan point (clamped to the table). */
export const tableHeight = (f, p) => f.H0 + (Math.min(f.v1, Math.max(f.v0, dot(p, f.n))) - f.v0) * f.tan;
/** Length of a piece on a table, up the slope in 3D. */
const length3D = (f, a, b) => Math.hypot(dot([b[0] - a[0], b[1] - a[1]], f.d), dot([b[0] - a[0], b[1] - a[1]], f.n) / (f.cos || 1));

/**
 * A polyline cut at every table edge, in runs of one table (or of the ground):
 * [{ table: frame | null, pieces: [{ a, b }], plan, length }].
 */
export function routeRuns(points, near) {
  const runs = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-9) continue;
    const frames = near(a, b), ts = [0, 1];
    for (const f of frames) {
      const ua = dot(a, f.d), ub = dot(b, f.d), va = dot(a, f.n), vb = dot(b, f.n);
      for (const [p, q, edges] of [[ua, ub, [f.u0, f.u1]], [va, vb, [f.v0, f.v1]]]) {
        if (Math.abs(q - p) < 1e-12) continue;
        for (const edge of edges) { const s = (edge - p) / (q - p); if (s > 1e-9 && s < 1 - 1e-9) ts.push(s); }
      }
    }
    ts.sort((x, y) => x - y);
    for (let j = 1; j < ts.length; j++) {
      if (ts[j] - ts[j - 1] < 1e-9) continue;
      const p = [a[0] + (b[0] - a[0]) * ts[j - 1], a[1] + (b[1] - a[1]) * ts[j - 1]];
      const q = [a[0] + (b[0] - a[0]) * ts[j], a[1] + (b[1] - a[1]) * ts[j]];
      const mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      const table = frames.find((f) => insideFrame(mid, f)) || null;
      const plan = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const length = table ? length3D(table, p, q) : plan;
      const last = runs.at(-1);
      if (last && last.table === table) { last.pieces.push({ a: p, b: q }); last.plan += plan; last.length += length; }
      else runs.push({ table, pieces: [{ a: p, b: q }], plan, length });
    }
  }
  return runs;
}

/**
 * The lengths of a route: on the structure (tables in 3D, and short gaps
 * between tables, crossed on the structure), in the ground, and each change
 * between the two with the height of the table there.
 */
export function measureRoute(points, near, c = CABLE_CONSTANTS) {
  const runs = routeRuns(points, near);
  // a short gap between two tables is crossed on the structure, with no drop
  runs.forEach((run, i) => {
    run.structure = Boolean(run.table) || (i > 0 && i < runs.length - 1 && runs[i - 1].table && runs[i + 1].table && run.plan <= c.structureGap + 1e-9);
  });
  let table3D = 0, ground = 0;
  const changes = [];   // [{ z, at }] where the cable leaves or enters the structure
  runs.forEach((run, i) => {
    if (run.structure) table3D += run.length; else ground += run.plan;
    const prev = runs[i - 1];
    if (prev && prev.structure !== run.structure) {
      const at = run.pieces[0].a;
      const table = prev.structure ? (prev.table || runs[i - 2]?.table) : run.table;
      if (table) changes.push({ z: tableHeight(table, at), at });
    }
  });
  return { runs, table3D, ground, changes, endsOnGround: runs.length > 0 && !runs.at(-1).structure };
}

/** DC home run of one conductor: [terminal module centre, …waypoints, inverter]. */
export function homeRunLength(points, near, settings, c = CABLE_CONSTANTS) {
  const m = measureRoute(points, near, c);
  const route = m.table3D + m.ground;
  const vertical = m.changes.reduce((sum, { z }) => sum + z + settings.trench, 0) + (m.endsOnGround ? settings.trench + c.invHeight : 0);
  const slack = c.snake * route;
  return { route, vertical, term: c.termInvDC, slack, total: route + vertical + c.termInvDC + slack, risers: m.changes.map(({ at }) => at), table3D: m.table3D, ground: m.ground };
}

/** Extension cable between two tables of one string: module centre to module centre, less what each lead covers on its table. */
export function bridgeLength(points, near, settings, c = CABLE_CONSTANTS) {
  const m = measureRoute(points, near, c);
  const { runs } = m;
  const first = runs.findIndex((run) => !run.structure);
  if (first < 0) {
    const horizontal = Math.max(0, m.table3D - 2 * settings.lead);
    return { route: horizontal, vertical: 0, term: c.jumperSlack, slack: c.snake * horizontal, total: horizontal * (1 + c.snake) + c.jumperSlack, risers: [] };
  }
  let last = runs.length - 1;
  while (runs[last].structure) last--;
  const onA = runs.slice(0, first).reduce((sum, run) => sum + run.length, 0);
  const onB = runs.slice(last + 1).reduce((sum, run) => sum + run.length, 0);
  const between = runs.slice(first, last + 1).reduce((sum, run) => sum + (run.structure ? run.length : run.plan), 0);
  const route = Math.max(0, onA - settings.lead) + Math.max(0, onB - settings.lead) + between;
  const vertical = m.changes.reduce((sum, { z }) => sum + z + settings.trench, 0);
  const slack = c.snake * route;
  return { route, vertical, term: c.jumperSlack, slack, total: route + slack + vertical + c.jumperSlack, risers: m.changes.map(({ at }) => at) };
}

/** AC run from the inverter to its AC destination, in the ground. */
export function acLength(points, settings, c = CABLE_CONSTANTS) {
  const route = planLength(points);
  const vertical = (settings.trench + c.invHeight) + (settings.trench + c.panelHeight);
  const term = c.termInvAC + c.termPanel;
  const slack = c.snake * route;
  return { route, vertical, term, slack, total: route + vertical + term + slack };
}

/** Purchase line: installed, the reserve as its own line, and whole metres to order. */
export const purchaseOf = (installed, reservePct) => {
  const reserve = installed * reservePct / 100;
  return { installed, reserve, order: Math.ceil(installed + reserve - 1e-9) };
};

/* ── trenches ─────────────────────────────────────────────────────────── */

/** Intervals [s0, s1] (0..1 along a → b) of a cable segment that lie in the trench segment p → q. */
function inTrench(a, b, p, q, band) {
  const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
  if (len < 1e-9) return null;
  const dir = [(q[0] - p[0]) / len, (q[1] - p[1]) / len];
  const off = (x) => (x[0] - p[0]) * -dir[1] + (x[1] - p[1]) * dir[0];
  const at = (x) => (x[0] - p[0]) * dir[0] + (x[1] - p[1]) * dir[1];
  if (Math.abs(off(a)) > band + 1e-9 || Math.abs(off(b)) > band + 1e-9) return null;
  const ta = at(a), tb = at(b);
  if (Math.abs(tb - ta) < 1e-9) return null;
  const s0 = Math.max(0, Math.min(1, (0 - ta) / (tb - ta))), s1 = Math.max(0, Math.min(1, (len - ta) / (tb - ta)));
  const lo = Math.min(s0, s1), hi = Math.max(s0, s1);
  return hi - lo > 1e-9 ? [lo, hi] : null;
}

/** The most cables on any stretch of one trench (each cable counted once). */
function trenchLoad(trench, cables, band) {
  let most = 0;
  for (let k = 1; k < trench.length; k++) {
    const p = trench[k - 1], q = trench[k], len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < 1e-9) continue;
    const dir = [(q[0] - p[0]) / len, (q[1] - p[1]) / len];
    const events = [];
    cables.forEach((points, id) => {
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i];
        if (!inTrench(a, b, p, q, band)) continue;
        const ta = (a[0] - p[0]) * dir[0] + (a[1] - p[1]) * dir[1], tb = (b[0] - p[0]) * dir[0] + (b[1] - p[1]) * dir[1];
        const lo = Math.max(0, Math.min(ta, tb)), hi = Math.min(len, Math.max(ta, tb));
        if (hi - lo > 1e-6) events.push([lo, 1, id], [hi, -1, id]);
      }
    });
    events.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
    const active = new Map();
    for (const [, change, id] of events) {
      const n = (active.get(id) || 0) + change;
      if (n > 0) active.set(id, n); else active.delete(id);
      most = Math.max(most, active.size);
    }
  }
  return most;
}

/** Merged length of ground pieces outside every drawn trench (overlapping cables counted once). */
function groundOutsideTrenches(pieces, trenches, band) {
  const lines = new Map();
  for (const [a, b] of pieces) {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-6) continue;
    const covered = [];
    for (const trench of trenches) {
      for (let k = 1; k < trench.length; k++) {
        const span = inTrench(a, b, trench[k - 1], trench[k], band);
        if (span) covered.push(span);
      }
    }
    covered.sort((x, y) => x[0] - y[0]);
    const free = [];
    let from = 0;
    for (const [lo, hi] of covered) { if (lo > from + 1e-9) free.push([from, lo]); from = Math.max(from, hi); }
    if (from < 1 - 1e-9) free.push([from, 1]);
    // the same straight line (within 5 cm) is one dig
    let dir = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    if (dir[0] < -1e-9 || (Math.abs(dir[0]) <= 1e-9 && dir[1] < 0)) dir = [-dir[0], -dir[1]];
    const offset = a[0] * -dir[1] + a[1] * dir[0];
    const key = `${Math.round(Math.atan2(dir[1], dir[0]) * 1000)}:${Math.round(offset / 0.05)}`;
    if (!lines.has(key)) lines.set(key, []);
    for (const [s0, s1] of free) {
      const p = [a[0] + (b[0] - a[0]) * s0, a[1] + (b[1] - a[1]) * s0], q = [a[0] + (b[0] - a[0]) * s1, a[1] + (b[1] - a[1]) * s1];
      const t0 = dot(p, dir), t1 = dot(q, dir);
      lines.get(key).push([Math.min(t0, t1), Math.max(t0, t1)]);
    }
  }
  let total = 0;
  for (const spans of lines.values()) {
    spans.sort((x, y) => x[0] - y[0]);
    let start = -Infinity, end = -Infinity;
    for (const [lo, hi] of spans) {
      if (lo > end) { if (end > start) total += end - start; start = lo; end = hi; } else end = Math.max(end, hi);
    }
    if (end > start) total += end - start;
  }
  return total;
}

/* ── the schedule ─────────────────────────────────────────────────────── */

/** Daisy, leapfrog or U, read from where the + and − modules lie (the order itself is not changed). */
function wiringOf(first, last, frame, { modLen, modWid, orient, gapMod, tilt }) {
  if (!frame || !first || !last) return 'daisy';
  const delta = [last[0] - first[0], last[1] - first[1]];
  const du = Math.abs(dot(delta, frame.d)), dv = Math.abs(dot(delta, frame.n));
  const along = (orient === 'L' ? modLen : modWid) + gapMod;
  const across = (orient === 'L' ? modWid : modLen) * Math.cos(tilt * D2R) + gapMod;
  if (dv < 0.5 * across && du > 0.5 * along && du <= along + 1.05) return 'leapfrog';
  if (du < 0.5 * along && dv >= 0.5 * across) return 'u';
  return 'daisy';
}

const pad = (n) => String(n).padStart(2, '0');
/** Cable tags: INV1-S03+, INV1-S03−, INV1-S03-X1, INV1-S03-J1, INV1-AC. */
export const cableTag = (inverter, string, suffix) => `${inverter == null ? '' : `INV${inverter + 1}-`}${string == null ? '' : `S${pad(string + 1)}`}${suffix}`;

/** On the plan: + and − of a string 0.10 m apart, strings 0.25 m apart, + on the left toward the inverter (metres, left positive). */
export function conductorLanes(strings) {
  const byInverter = new Map();
  for (const { id, inverter } of strings) {
    if (inverter == null) continue;
    if (!byInverter.has(inverter)) byInverter.set(inverter, []);
    byInverter.get(inverter).push(id);
  }
  const lanes = new Map();
  for (const ids of byInverter.values()) {
    ids.sort((a, b) => a - b);
    const count = Math.min(ids.length, LANES);
    ids.forEach((id, rank) => {
      const centre = ((rank % count) - (count - 1) / 2) * LANE_STRING;
      lanes.set(id, { positive: centre + LANE_PAIR / 2, negative: centre - LANE_PAIR / 2 });
    });
  }
  return lanes;
}

/** A polyline offset sideways by d (left of the direction of travel positive in a y-up frame), mitred at the corners. */
export function offsetLine(points, d) {
  if (!d || points.length < 2) return points;
  const normals = [];
  for (let i = 1; i < points.length; i++) {
    const dx = points[i][0] - points[i - 1][0], dy = points[i][1] - points[i - 1][1], len = Math.hypot(dx, dy) || 1;
    normals.push([-dy / len, dx / len]);
  }
  return points.map(([x, y], i) => {
    const a = normals[Math.max(0, i - 1)], b = normals[Math.min(normals.length - 1, i)];
    let nx = a[0] + b[0], ny = a[1] + b[1];
    const len = Math.hypot(nx, ny);
    if (len < 1e-6) [nx, ny] = b; else { nx /= len; ny /= len; }
    const scale = 1 / Math.max(0.35, nx * b[0] + ny * b[1]);
    return [x + nx * d * scale, y + ny * d * scale];
  });
}

/** The longest straight piece of a polyline: where its tag goes. */
function longestSegment(points) {
  let best = null;
  for (let i = 1; i < points.length; i++) {
    const len = Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    if (!best || len > best.len) best = { len, a: points[i - 1], b: points[i] };
  }
  return best && [(best.a[0] + best.b[0]) / 2, (best.a[1] + best.b[1]) / 2];
}

/**
 * The cable schedule of a solved manual design.
 * @param {object} o
 * @param {object} o.solution  solveManualElectrical's result (dc, ac, strings, inverters, outletOf, owners)
 * @param {{toLocal:Function, toLonLat:Function}|null} o.frame  the local metric frame
 * @param {Array} [o.tables]  table footprints in the local frame (layout.result.tables)
 * @param {object} [o.geometry]  { tilt, mountHeight, modLen, modWid, orient, gapMod }
 * @param {object} [o.settings]  the cable inputs (parseCableSettings)
 * @param {Array} [o.acMissing]  inverters with an AC destination but no route: [{ inverter }]
 */
export function cableSchedule({ solution, frame = null, tables = [], geometry = {}, settings = CABLE_DEFAULTS, constants = CABLE_CONSTANTS } = {}) {
  const c = constants;
  const s = parseCableSettings(settings);
  const g = { tilt: 20, mountHeight: 0.8, modLen: 2.278, modWid: 1.134, orient: 'P', gapMod: 0.02, ...geometry };
  const frames = frame ? tableFrames(tables, g) : [];
  const frameById = new Map(frames.map((f) => [f.id, f]));
  const near = frames.length ? spatialIndex(frames) : () => [];
  const local = (p) => frame.toLocal(...p);
  const lonLat = (p) => frame.toLonLat(...p);
  const cables = [], strings = [], risers = new Map(), jumperMarks = [];
  const addRisers = (inverter, points) => {
    for (const p of points) risers.set(`${p[0].toFixed(2)},${p[1].toFixed(2)}`, { inverter, point: lonLat(p) });
  };
  const stringOf = new Map((solution.strings || []).map((entry) => [entry.id, entry]));
  const groundPieces = [], dcLines = [], acLines = [];
  const collectGround = (points) => {
    for (const run of routeRuns(points, near)) if (!run.table) for (const { a, b } of run.pieces) groundPieces.push([a, b]);
  };

  for (const run of solution.dc || []) {
    const source = stringOf.get(run.string) || {};
    const { inverter, string } = run;
    const item = {
      string, inverter, modules: run.placed ?? source.modules?.length ?? 0, expected: run.expected ?? source.modules?.length ?? 0,
      wiring: 'daisy', jumpers: 0, jumperMetres: 0, extension: null, extensions: 0, positive: null, negative: null, total: null,
      issues: [...(run.issues || [])],
    };
    strings.push(item);
    if (!frame || !source.points || source.pending) continue;
    const centres = source.points.map(local);
    const tableOf = (i) => frameById.get(source.modules[i]?.tableId);
    item.wiring = wiringOf(centres[0], centres.at(-1), tableOf(0), g);
    // module links: only the jumpers are bought
    const bridgeAfter = new Set((run.drawing || []).filter(({ kind }) => kind === 'bridge').map(({ after }) => after));
    const shortSide = g.modWid;
    let jumperIndex = 0;
    for (let i = 1; i < centres.length; i++) {
      if (bridgeAfter.has(i)) continue;
      const f = tableOf(i - 1) || tableOf(i);
      if (!f) continue;
      const delta = [centres[i][0] - centres[i - 1][0], centres[i][1] - centres[i - 1][1]];
      const du = dot(delta, f.d), dv = dot(delta, f.n) / (f.cos || 1);
      const [dShort, dLong] = g.orient === 'L' ? [dv, du] : [du, dv];
      const metres = jumperLength(dShort, dLong, shortSide, s.lead, c);
      if (!metres) continue;
      item.jumpers++;
      item.jumperMetres += metres;
      const len = Math.hypot(...delta) || 1, normal = [-delta[1] / len * 0.2, delta[0] / len * 0.2];
      const mid = [(centres[i][0] + centres[i - 1][0]) / 2, (centres[i][1] + centres[i - 1][1]) / 2];
      jumperMarks.push({ inverter, string, points: [lonLat([mid[0] - normal[0], mid[1] - normal[1]]), lonLat([mid[0] + normal[0], mid[1] + normal[1]])] });
      cables.push({ tag: cableTag(inverter, string, `-J${++jumperIndex}`), kind: 'jumper', inverter, string, route: null, vertical: null, term: null, slack: null, total: metres, type: s.dcType, colour: null });
    }
    // extensions between tables
    let extIndex = 0;
    for (const bridge of (run.drawing || []).filter(({ kind }) => kind === 'bridge')) {
      const points = bridge.points.map(local);
      const len = bridgeLength(points, near, s, c);
      item.extension = (item.extension || 0) + len.total;
      item.extensions++;
      addRisers(inverter, len.risers);
      collectGround(points);
      dcLines.push(points);
      cables.push({ tag: cableTag(inverter, string, `-X${++extIndex}`), kind: 'extension', inverter, string, ...pick(len), type: s.dcType, colour: null, points: bridge.points });
    }
    // + and − home runs
    for (const kind of ['positive', 'negative']) {
      const route = (run.drawing || []).find((entry) => entry.kind === kind);
      if (!route || inverter == null) continue;
      const points = route.points.map(local);
      const len = homeRunLength(points, near, s, c);
      item[kind] = len.total;
      addRisers(inverter, len.risers);
      collectGround(points);
      dcLines.push(points);
      const at = longestSegment(points);
      cables.push({
        tag: cableTag(inverter, string, kind === 'positive' ? '+' : '−'), kind: kind === 'positive' ? 'dc+' : 'dc-', inverter, string,
        ...pick(len), type: s.dcType, colour: kind === 'positive' ? 'red' : 'black', points: route.points, tagAt: at && lonLat(at),
      });
    }
    const parts = [item.jumperMetres || null, item.extension, item.positive, item.negative].filter(Number.isFinite);
    item.total = parts.length ? parts.reduce((sum, v) => sum + v, 0) : null;
  }

  // AC, per inverter, to the panel of its own substation (or the one AC panel)
  const ac = [];
  const acByInverter = new Map((solution.ac || []).map((route) => [route.inverter, route]));
  for (const entry of solution.inverters || []) {
    const id = entry.id ?? entry.inverter;
    const destination = solution.outletOf ? solution.outletOf(id) : solution.outlet;
    const station = solution.owners?.get(id) ?? null;
    const route = acByInverter.get(id);
    const row = { inverter: id, station: (solution.substations || []).length ? station : null, hasDestination: Boolean(destination), route: null, vertical: null, term: null, slack: null, total: null, source: null, issue: null };
    if (!destination) row.status = 'no-destination';
    else if (!route || !frame || route.points.length < 2) row.status = 'ac-missing';
    else {
      const points = route.points.map(local);
      Object.assign(row, acLength(points, s, c), { source: route.automatic ? 'trench' : 'drawn', issue: route.issue || null, status: 'ok' });
      collectGround(points);
      acLines.push(points);
      const at = longestSegment(points);
      cables.push({ tag: cableTag(id, null, 'AC'), kind: 'ac', inverter: id, string: null, ...pick(row), type: s.acType, colour: null, points: route.points, tagAt: at && lonLat(at), station: row.station });
    }
    ac.push(row);
  }

  // trenches: each counted once, whatever runs in it
  const trenchLines = frame ? (solution.trenches || []).map((line) => line.map(local)) : [];
  const trenches = trenchLines.map((line, index) => ({
    index, length: planLength(line), dc: trenchLoad(line, dcLines, c.trenchBand), ac: trenchLoad(line, acLines, c.trenchBand), depth: s.trench,
  }));
  const trenchTotal = trenches.reduce((sum, { length }) => sum + length, 0);
  const groundWithoutTrench = groundOutsideTrenches(groundPieces, trenchLines, c.trenchBand);

  // cutting list order: inverter, string, kind; AC last in its inverter
  const KIND = { 'dc+': 0, 'dc-': 1, extension: 2, jumper: 3, ac: 4 };
  const order = (v) => (v == null ? Infinity : v);
  cables.sort((a, b) => order(a.inverter) - order(b.inverter) || order(a.string) - order(b.string) || KIND[a.kind] - KIND[b.kind]);

  const sum = (kind) => cables.filter((cable) => cable.kind === kind).reduce((total, { total: v }) => total + v, 0);
  const count = (kind) => cables.filter((cable) => cable.kind === kind).length;
  const line = (item, kind, type, colour) => ({ item, type, colour, pieces: kind ? count(kind) : null, ...purchaseOf(sum(kind), s.reserve) });
  const purchase = [
    line('dcPos', 'dc+', s.dcType, 'red'), line('dcNeg', 'dc-', s.dcType, 'black'),
    line('extension', 'extension', s.dcType, null), line('jumper', 'jumper', s.dcType, null),
    line('ac', 'ac', s.acType, null),
  ].map((entry) => (['dcPos', 'dcNeg'].includes(entry.item) ? { ...entry, pieces: null } : entry));
  if (trenches.length) purchase.push({ item: 'trench', type: '', colour: null, pieces: trenches.length, installed: trenchTotal, reserve: null, order: trenchTotal });

  const inverters = (solution.inverters || []).map((entry) => {
    const id = entry.id ?? entry.inverter;
    const own = strings.filter(({ inverter }) => inverter === id);
    const add = (key) => own.reduce((total, item) => total + (Number.isFinite(item[key]) ? item[key] : 0), 0);
    const row = ac.find(({ inverter }) => inverter === id);
    return {
      inverter: id, station: row?.station ?? null, hasDestination: Boolean(row?.hasDestination),
      strings: own.length, modules: own.reduce((n, { modules }) => n + modules, 0),
      positive: add('positive'), negative: add('negative'), extJump: add('extension') + add('jumperMetres'),
      ac: row?.total ?? null, status: row?.status || 'ok',
    };
  });

  return {
    settings: s, geometry: g, constants: c, strings, cables, ac, inverters, trenches, trenchTotal, groundWithoutTrench, purchase,
    risers: [...risers.values()], jumpers: jumperMarks,
    totals: {
      dc: sum('dc+') + sum('dc-') + sum('extension') + sum('jumper'), ac: sum('ac'),
      dcOrder: purchase.filter(({ item }) => ['dcPos', 'dcNeg', 'extension', 'jumper'].includes(item)).reduce((n, { order }) => n + order, 0),
    },
  };
}
const pick = ({ route, vertical, term, slack, total }) => ({ route, vertical, term, slack, total });

/** Installed and route length of the conductors of one string or of one AC cable, from the schedule. */
export function scheduleLengths(schedule, { kind, string, inverter }) {
  const cable = schedule?.cables.find((entry) => (kind === 'ac' ? entry.kind === 'ac' && entry.inverter === inverter
    : entry.string === string && entry.kind === (kind === 'positive' ? 'dc+' : 'dc-')));
  return cable ? { total: cable.total, route: cable.route } : null;
}
