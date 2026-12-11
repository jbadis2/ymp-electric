/**
 * Stringing geometry, as in PVcase: a string from its + and − module, the
 * strings of one table copied onto the tables like it, and the home runs.
 * Pure geometry in the local metric frame.
 */

const centre = (corners) => [
  corners.reduce((s, p) => s + p[0], 0) / corners.length,
  corners.reduce((s, p) => s + p[1], 0) / corners.length,
];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];

/** Row direction of a table: fill.js builds corners from (u1,v1) to (u2,v1) first. */
function tableAxes(corners) {
  const e = [corners[1][0] - corners[0][0], corners[1][1] - corners[0][1]];
  const len = Math.hypot(...e) || 1;
  const d = [e[0] / len, e[1] / len];
  return { d, n: [-d[1], d[0]] };
}

/** Module slot → [line, column] of a table, by the module centres in the table axes. */
function tableGrid(table) {
  const { d, n } = tableAxes(table.corners);
  const cells = table.modules.map((md) => { const c = centre(md.corners); return { u: dot(c, d), v: dot(c, n) }; });
  const probe = table.modules[0]?.corners || [];
  const across = probe.length ? Math.max(...probe.map((p) => dot(p, n))) - Math.min(...probe.map((p) => dot(p, n))) : 1;
  const along = probe.length ? Math.max(...probe.map((p) => dot(p, d))) - Math.min(...probe.map((p) => dot(p, d))) : 1;
  const vs = [...new Set(cells.map(({ v }) => Math.round(v / (across * 0.5))))].sort((a, b) => a - b);
  const u0 = Math.min(...cells.map(({ u }) => u));
  const pitch = (() => {
    const us = [...new Set(cells.map(({ u }) => Math.round((u - u0) * 100)))].sort((a, b) => a - b);
    return us.length > 1 ? (us[1] - us[0]) / 100 : along;
  })();
  const at = new Map(), of = [];
  cells.forEach(({ u, v }, slot) => {
    const line = vs.indexOf(Math.round(v / (across * 0.5)));
    const col = Math.round((u - u0) / pitch);
    at.set(`${line}:${col}`, slot);
    of[slot] = [line, col];
  });
  const cols = Math.max(...of.map(([, c]) => c)) + 1;
  return { at, of, lines: vs.length, cols };
}

/**
 * PVcase "string frames / string area": the strings drawn on one table, copied
 * slot for slot onto every other table of the same size (optionally mirrored
 * along the row). A copy is left out where one of its modules is erased or wired.
 * @returns {{tableId:string, slot:number}[][]} the new strings, in table order
 */
export function applyStringPattern({ tables, source, strings, mirror = false, taken = () => false, skip = () => false, targets = null }) {
  const from = tables.find(({ id }) => id === source);
  if (!from || !strings.length) return [];
  const grid = tableGrid(from);
  const pattern = strings.map((modules) => modules.map(({ slot }) => grid.of[slot]));
  if (pattern.some((cells) => cells.some((cell) => !cell))) return [];
  const out = [];
  for (const table of tables) {
    if (table.id === source || (targets && !targets.has(table.id)) || table.modules.length !== from.modules.length) continue;
    const g = tableGrid(table);
    if (g.cols !== grid.cols || g.lines !== grid.lines) continue;
    for (const cells of pattern) {
      const slots = cells.map(([line, col]) => g.at.get(`${line}:${mirror ? g.cols - 1 - col : col}`));
      if (slots.some((slot) => slot == null || skip(table.id, slot) || taken(table.id, slot))) continue;
      out.push(slots.map((slot) => ({ tableId: table.id, slot })));
    }
  }
  return out;
}

/**
 * Orthogonal home runs, as PVcase lays them along the aisles: from the terminal
 * module straight out to the aisle beside its table, along the aisle, then along
 * a free column (the inverter's own, or the end of the rows) to the inverter.
 * Each conductor keeps its own lane, side by side, and all meet at the inverter.
 * @param {object} o
 * @param {Array} o.tables local frame tables
 * @param {Array<{key:string, tableId:string, point:number[]}>} o.ends terminals (local)
 * @param {number[]} o.inverter inverter point (local)
 * @param {number} [o.lane] lane spacing in metres
 * @returns {Map<string, number[][]>} key → waypoints (local), terminal and inverter excluded
 */
export function autoHomeRuns({ tables, ends, inverter, lane = 0.2 }) {
  const result = new Map();
  if (!ends.length) return result;
  const first = tables.find(({ id }) => id === ends[0].tableId) || tables[0];
  if (!first) return result;
  const { d, n } = tableAxes(first.corners);
  const toUV = (p) => [dot(p, d), dot(p, n)];
  const fromUV = ([u, v]) => [u * d[0] + v * n[0], u * d[1] + v * n[1]];
  const boxes = tables.map((tb) => {
    const uv = tb.corners.map(toUV);
    return { id: tb.id, u0: Math.min(...uv.map((p) => p[0])), u1: Math.max(...uv.map((p) => p[0])), v0: Math.min(...uv.map((p) => p[1])), v1: Math.max(...uv.map((p) => p[1])) };
  });
  const [uI, vI] = toUV(inverter);
  const columnFree = (u, va, vb) => !boxes.some((b) => u > b.u0 - 0.2 && u < b.u1 + 0.2
    && Math.max(va, vb) > b.v0 + 0.05 && Math.min(va, vb) < b.v1 - 0.05);

  const legs = ends.map((end) => {
    const box = boxes.find(({ id }) => id === end.tableId);
    const [uT, vT] = toUV(end.point);
    if (!box) return { end, uT, vT, vA: vT };
    // The aisle on the inverter's side of the table (or the nearer one).
    const up = vI > box.v1 ? true : vI < box.v0 ? false : (box.v1 - vT) <= (vT - box.v0);
    const edge = up ? box.v1 : box.v0;
    let next = Infinity;
    for (const b of boxes) {
      if (b === box || b.u1 < box.u0 || b.u0 > box.u1) continue;
      const gap = up ? b.v0 - box.v1 : box.v0 - b.v1;
      if (gap > 0.01 && gap < next) next = gap;
    }
    const half = Number.isFinite(next) ? next / 2 : 1;
    const vA = up ? edge + half : edge - half;
    return { end, uT, vT, vA, row: boxes.filter((b) => b.v0 < Math.max(vA, vI) && b.v1 > Math.min(vA, vI)) };
  });
  // The column each one turns into towards the inverter.
  for (const leg of legs) {
    if (Math.abs(leg.vA - vI) < 0.05 || columnFree(uI, leg.vA, vI)) { leg.uX = uI; continue; }
    const blocking = leg.row || [];
    const lo = Math.min(...blocking.map((b) => b.u0)) - 0.6, hi = Math.max(...blocking.map((b) => b.u1)) + 0.6;
    leg.uX = Math.abs(uI - lo) <= Math.abs(uI - hi) ? lo : hi;
  }
  // Lanes: in an aisle, by distance from the turn; in a column, by aisle.
  const byAisle = new Map();
  for (const leg of legs) {
    const key = `${Math.round(leg.vA * 10)}:${Math.round(leg.uX * 10)}`;
    if (!byAisle.has(key)) byAisle.set(key, []);
    byAisle.get(key).push(leg);
  }
  for (const group of byAisle.values()) {
    group.sort((a, b) => Math.abs(b.uT - b.uX) - Math.abs(a.uT - a.uX));
    group.forEach((leg, i) => { leg.laneA = (i - (group.length - 1) / 2) * lane; });
  }
  const byColumn = new Map();
  for (const leg of legs) {
    const key = Math.round(leg.uX * 10);
    if (!byColumn.has(key)) byColumn.set(key, []);
    byColumn.get(key).push(leg);
  }
  for (const group of byColumn.values()) {
    group.sort((a, b) => Math.abs(b.vA - vI) - Math.abs(a.vA - vI) || a.laneA - b.laneA);
    const side = Math.sign(uI - group[0].uX) || 1;
    group.forEach((leg, i) => { leg.laneX = -side * i * lane; });
  }
  // Stubs that leave a table at the same place (+ and − of a U) side by side.
  const byStub = new Map();
  for (const leg of legs) {
    const key = `${leg.end.tableId}:${Math.round(leg.uT * 5)}:${Math.round(leg.vA * 5)}`;
    if (!byStub.has(key)) byStub.set(key, []);
    byStub.get(key).push(leg);
  }
  for (const group of byStub.values()) {
    const toward = Math.sign(group[0].uX - group[0].uT) || 1;
    group.sort((a, b) => Math.abs(b.vT - b.vA) - Math.abs(a.vT - a.vA));
    group.forEach((leg, i) => { leg.laneS = toward * i * lane; });
  }
  for (const leg of legs) {
    const vA = leg.vA + (leg.laneA || 0), uX = leg.uX + (leg.laneX || 0), uS = leg.uT + (leg.laneS || 0);
    const pts = leg.laneS ? [[uS, leg.vT], [uS, vA], [uX, vA]] : [[uS, vA], [uX, vA]];
    if (Math.abs(vA - vI) > 0.05 || Math.abs(uX - uI) > 0.05) pts.push([uX, vI]);
    const clean = pts.filter((p, i) => !i || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 0.02)
      .filter((p) => Math.hypot(p[0] - uI, p[1] - vI) > 0.02 && Math.hypot(p[0] - leg.uT, p[1] - leg.vT) > 0.02);
    result.set(leg.end.key, clean.map(fromUV));
  }
  return result;
}

/* ── one string from its + and − module, with the set module count ─────── */

const same = (a, b) => a.tableId === b.tableId && a.slot === b.slot;

/** The tables of the row of `table`, in order along it; a gap over `gap` metres ends the row. */
function rowOf(tables, table, gap = 5) {
  const { d, n } = tableAxes(table.corners);
  const span = (tb) => {
    const us = tb.corners.map((p) => dot(p, d)), vs = tb.corners.map((p) => dot(p, n));
    return { tb, u0: Math.min(...us), u1: Math.max(...us), v0: Math.min(...vs) };
  };
  const own = span(table), lines = gridOf(table).lines;
  const row = tables.filter((tb) => dot(tableAxes(tb.corners).d, d) > 0.999 && gridOf(tb).lines === lines)
    .map(span).filter(({ v0 }) => Math.abs(v0 - own.v0) < 0.3).sort((a, b) => a.u0 - b.u0);
  const i = row.findIndex(({ tb }) => tb === table);
  let lo = i, hi = i;
  while (lo > 0 && row[lo].u0 - row[lo - 1].u1 < gap) lo--;
  while (hi < row.length - 1 && row[hi + 1].u0 - row[hi].u1 < gap) hi++;
  return { tables: row.slice(lo, hi + 1).map(({ tb }) => tb), lines };
}

/**
 * PVcase-style manual stringing: the user clicks the + module and the − module,
 * the string takes `size` modules and the wiring follows from where they are:
 *  - − beside + on the same line: leapfrog, away from + toward −
 *    (the other way round when there is no room);
 *  - − further along the same line: daisy chain of every module in between;
 *  - − on another line, in the same column: a U, away from what lies beside them.
 * Lines run on across the neighbouring tables of the row. Where the free modules
 * are fewer than `size` (the end of a row) the string takes what is there.
 * @returns {{modules:{tableId:string, slot:number}[], wiring:string, short:boolean} | {error:string}}
 */
export function stringFromTerminals({ tables, plus, minus, size, free = () => true }) {
  const table = tables.find(({ id }) => id === plus.tableId);
  if (!table?.modules[plus.slot] || !tables.some(({ id, modules }) => id === minus.tableId && modules[minus.slot])) return { error: 'missing' };
  if (same(plus, minus)) return { error: 'same' };
  const row = rowOf(tables, table);
  const lines = Array.from({ length: row.lines }, (_, l) => row.tables.flatMap((tb) => {
    const g = gridOf(tb), cells = [];
    for (let c = 0; c < g.cols; c++) {
      const slot = g.at.get(`${l}:${c}`);
      if (slot != null) cells.push({ tableId: tb.id, slot });
    }
    return cells;
  }));
  const where = (ref) => {
    for (let l = 0; l < lines.length; l++) {
      const i = lines[l].findIndex((cell) => same(cell, ref));
      if (i >= 0) return [l, i];
    }
    return null;
  };
  const p = where(plus), q = where(minus);
  if (!p || !q) return { error: 'row' };
  const ok = (cell) => Boolean(cell) && free(cell.tableId, cell.slot);
  if (!ok(lines[p[0]][p[1]]) || !ok(lines[q[0]][q[1]])) return { error: 'taken' };
  // up to `count` free modules of line l from index `from` on, stepping `dir`
  const run = (l, from, dir, count) => {
    const out = [];
    for (let k = 0; k < count && ok(lines[l][from + dir * k]); k++) out.push(lines[l][from + dir * k]);
    return out;
  };
  const leapfrog = (cells) => [...cells.filter((_, k) => k % 2 === 0), ...cells.filter((_, k) => k % 2 === 1).reverse()];
  const done = (modules, wiring) => ({ modules, wiring, short: modules.length < size });

  if (p[0] === q[0]) {
    const gap = Math.abs(q[1] - p[1]), dir = Math.sign(q[1] - p[1]);
    if (gap === 1 && size > 2) {
      const ahead = run(p[0], p[1], dir, size), back = run(q[0], q[1], -dir, size);
      if (ahead.length === size || ahead.length >= back.length) return done(leapfrog(ahead), 'leapfrog');
      return done(leapfrog(back).reverse(), 'leapfrog');
    }
    if (gap + 1 > size) return { error: 'long' };
    const cells = run(p[0], p[1], dir, gap + 1);
    return cells.length === gap + 1 ? done(cells, 'daisy') : { error: 'taken' };
  }
  if (p[1] !== q[1]) return { error: 'shape' };
  if (size % 2) return { error: 'odd' };
  const half = size / 2;
  const options = [1, -1].map((dir) => {
    const k = Math.min(run(p[0], p[1], dir, half).length, run(q[0], q[1], dir, half).length);
    const own = run(p[0], p[1], dir, k).filter(({ tableId }) => tableId === plus.tableId).length;
    return { dir, k, own, snug: !ok(lines[p[0]][p[1] - dir]) };
  }).sort((a, b) => (b.k - a.k) || (b.own - a.own) || (b.snug - a.snug));
  const { dir, k } = options[0];
  return done([...run(p[0], p[1], dir, k), ...run(q[0], q[1], dir, k).reverse()], 'u');
}

const gridCache = new WeakMap();
function gridOf(table) {
  let g = gridCache.get(table);
  if (!g) { g = tableGrid(table); gridCache.set(table, g); }
  return g;
}
