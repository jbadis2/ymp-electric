export const CABLE_DEFAULTS = Object.freeze({ lead: 1.2, trench: 0.7, reserve: 5, dcType: 'H1Z2Z2-K 1×6 mm²', acType: '' });
export const CABLE_LIMITS = Object.freeze({ lead: [0.1, 3], trench: [0, 2], reserve: [0, 30] });
export const CABLE_CONSTANTS = Object.freeze({
  snake: 0.02,
  boxEdge: 0.15,
  jumperSlack: 0.2,
  jumperMin: 1.0,
  jumperStep: 0.5,
  invHeight: 1.0,
  panelHeight: 0.5,
  termInvDC: 0.5,
  termInvAC: 0.5,
  termPanel: 1.0,
  trenchBand: 0.5,
  structureGap: 1.0,
});
const TEXT_MAX = 60;
const EPS = 1e-9;
const D2R = Math.PI / 180;
const LANE_PAIR = 0.10;
const LANE_STRING = 0.25;
const LANES = 6;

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
export function jumperLength(dShort, dLong, shortSide, lead, c = CABLE_CONSTANTS) {
  const b = shortSide / 2 - c.boxEdge;
  const eff = Math.hypot(Math.max(0, Math.abs(dShort) - 2 * b), Math.abs(dLong));
  const missing = eff + c.jumperSlack - 2 * lead;
  return missing <= 1e-9 ? 0 : Math.max(c.jumperMin, ceilTo(missing, c.jumperStep));
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const planLength = (points) => points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - points[i][0], p[1] - points[i][1]), 0);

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

export function spatialIndex(frames, cell = 25) {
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

export const insideFrame = (p, f) => {
  const u = dot(p, f.d), v = dot(p, f.n);
  return u > f.u0 + 1e-6 && u < f.u1 - 1e-6 && v > f.v0 + 1e-6 && v < f.v1 - 1e-6;
};
export const tableHeight = (f, p) => f.H0 + (Math.min(f.v1, Math.max(f.v0, dot(p, f.n))) - f.v0) * f.tan;
const length3D = (f, a, b) => Math.hypot(dot([b[0] - a[0], b[1] - a[1]], f.d), dot([b[0] - a[0], b[1] - a[1]], f.n) / (f.cos || 1));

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

export function measureRoute(points, near, c = CABLE_CONSTANTS) {
  const runs = routeRuns(points, near);
  runs.forEach((run, i) => {
    run.structure = Boolean(run.table) || (i > 0 && i < runs.length - 1 && runs[i - 1].table && runs[i + 1].table && run.plan <= c.structureGap + 1e-9);
    if (run.structure && !run.table) run.length = Math.hypot(run.plan, tableHeight(runs[i + 1].table, run.pieces.at(-1).b) - tableHeight(runs[i - 1].table, run.pieces[0].a));
  });
  let table3D = 0, ground = 0;
  const changes = [];
  runs.forEach((run, i) => {
    if (run.structure) table3D += run.length; else ground += run.plan;
    const prev = runs[i - 1];
    if (prev && prev.structure !== run.structure) {
      const at = run.pieces[0].a;
      const table = prev.structure ? (prev.table || runs[i - 2]?.table) : run.table;
      if (table) changes.push({ z: tableHeight(table, at), at });
    }
  });
  const end = runs.at(-1);
  return { runs, table3D, ground, changes, endsOnGround: runs.length > 0 && !end.structure, endHeight: end?.table ? tableHeight(end.table, end.pieces.at(-1).b) : null };
}

export function homeRunLength(points, near, settings, c = CABLE_CONSTANTS) {
  const m = measureRoute(points, near, c);
  const route = m.table3D + m.ground;
  const vertical = m.changes.reduce((sum, { z }) => sum + z + settings.trench, 0) + (m.endsOnGround ? settings.trench + c.invHeight : m.endHeight === null ? 0 : Math.abs(m.endHeight - c.invHeight));
  const slack = c.snake * route;
  return { route, vertical, term: c.termInvDC, slack, total: route + vertical + c.termInvDC + slack, risers: m.changes.map(({ at }) => at), table3D: m.table3D, ground: m.ground };
}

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

export function acLength(points, settings, c = CABLE_CONSTANTS) {
  const route = planLength(points);
  const vertical = (settings.trench + c.invHeight) + (settings.trench + c.panelHeight);
  const term = c.termInvAC + c.termPanel;
  const slack = c.snake * route;
  return { route, vertical, term, slack, total: route + vertical + term + slack };
}

export const purchaseOf = (installed, reservePct) => {
  const reserve = installed * reservePct / 100;
  return { installed, reserve, order: Math.ceil(installed + reserve - 1e-9) };
};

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

function wiringOf(centres, frame, { modLen, modWid, orient, gapMod, tilt }) {
  const [first, second] = centres, last = centres.at(-1);
  if (!frame || !first || !second) return 'daisy';
  const delta = [last[0] - first[0], last[1] - first[1]];
  const du = Math.abs(dot(delta, frame.d)), dv = Math.abs(dot(delta, frame.n));
  const along = (orient === 'L' ? modLen : modWid) + gapMod;
  const across = (orient === 'L' ? modWid : modLen) * Math.cos(tilt * D2R) + gapMod;
  if (dv < 0.5 * across && du > 0.5 * along && du <= along + 1.05) return 'leapfrog';
  if (du < 0.5 * along && dv >= 0.5 * across) return 'u';
  const step = Math.abs(dot([second[0] - first[0], second[1] - first[1]], frame.d));
  if (dv >= 0.5 * across && du <= 1.5 * along && step > 1.5 * along) return 'leapfrog';
  return 'daisy';
}

const pad = (n) => String(n).padStart(2, '0');
export const cableTag = (inverter, string, suffix) => `${inverter == null ? '' : `INV${inverter + 1}-`}${string == null ? '' : `S${pad(string + 1)}`}${suffix}`;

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
      lanes.set(id, { positive: centre + LANE_PAIR / 2, negative: centre - LANE_PAIR / 2, spread: ((count - 1) * LANE_STRING + LANE_PAIR) / 2 });
    });
  }
  return lanes;
}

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
    if (source.gone) continue;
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
    item.wiring = wiringOf(centres, tableOf(0), g);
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
    for (const kind of ['positive', 'negative']) {
      const route = (run.drawing || []).find((entry) => entry.kind === kind);
      if (!route || inverter == null) continue;
      const points = route.points.map(local);
      const len = homeRunLength(points, near, s, c);
      item[kind] = len.total;
      addRisers(inverter, len.risers);
      collectGround(points);
      dcLines.push(points);
      cables.push({
        tag: cableTag(inverter, string, kind === 'positive' ? '+' : '−'), kind: kind === 'positive' ? 'dc+' : 'dc-', inverter, string,
        ...pick(len), type: s.dcType, colour: kind === 'positive' ? 'red' : 'black', points: route.points,
      });
    }
    const parts = [item.jumperMetres || null, item.extension, item.positive, item.negative].filter(Number.isFinite);
    item.total = parts.length ? parts.reduce((sum, v) => sum + v, 0) : null;
  }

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
      cables.push({ tag: cableTag(id, null, 'AC'), kind: 'ac', inverter: id, string: null, ...pick(row), type: s.acType, colour: null, points: route.points, station: row.station });
    }
    ac.push(row);
  }

  const trenchLines = frame ? (solution.trenches || []).map((line) => line.map(local)) : [];
  const trenches = trenchLines.map((line, index) => ({
    index, length: planLength(line), dc: trenchLoad(line, dcLines, c.trenchBand), ac: trenchLoad(line, acLines, c.trenchBand), depth: s.trench,
  }));
  const trenchTotal = trenches.reduce((sum, { length }) => sum + length, 0);
  const groundWithoutTrench = groundOutsideTrenches(groundPieces, trenchLines, c.trenchBand);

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
  };
}
const pick = ({ route, vertical, term, slack, total }) => ({ route, vertical, term, slack, total });

export function scheduleLengths(schedule, { kind, string, inverter }) {
  const cable = schedule?.cables.find((entry) => (kind === 'ac' ? entry.kind === 'ac' && entry.inverter === inverter
    : entry.string === string && entry.kind === (kind === 'positive' ? 'dc+' : 'dc-')));
  return cable ? { total: cable.total, route: cable.route } : null;
}
