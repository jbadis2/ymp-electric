/**
 * Stringing from two chosen modules: the first and the last of the string.
 * The modules in between follow the wiring the user picked, as in PVcase:
 *  - daisy:    one module line, in order from the first module to the last.
 *  - leapfrog: one module line, out on every other module and back on the
 *              rest, so + and − finish on neighbouring modules.
 *  - first and last on two module lines of one table: a U through the table.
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

/**
 * @param {object} o
 * @param {Array<{id:string, corners:number[][], modules:{corners:number[][]}[]}>} o.tables local frame
 * @param {{tableId:string, slot:number}} o.start first module (+)
 * @param {{tableId:string, slot:number}} o.end   last module
 * @param {'daisy'|'leapfrog'} o.mode
 * @param {(tableId:string, slot:number) => boolean} [o.skip] modules that do not exist (erased)
 * @returns {{modules: {tableId:string, slot:number}[]} | {error:string}}
 */
export function autoStringModules({ tables, start, end, mode = 'daisy', skip = () => false }) {
  const startTable = tables.find(({ id }) => id === start.tableId);
  const endTable = tables.find(({ id }) => id === end.tableId);
  if (!startTable?.modules[start.slot] || !endTable?.modules[end.slot]) return { error: 'missing' };
  if (start.tableId === end.tableId && start.slot === end.slot) return { modules: [{ ...start }] };

  const { d, n } = tableAxes(startTable.corners);
  const probe = startTable.modules[start.slot].corners;
  const across = Math.max(...probe.map((p) => dot(p, n))) - Math.min(...probe.map((p) => dot(p, n)));
  const along = Math.max(...probe.map((p) => dot(p, d))) - Math.min(...probe.map((p) => dot(p, d)));
  const tolV = across * 0.45, tolU = along * 0.45;

  const all = [];
  for (const tb of tables) {
    tb.modules.forEach((md, slot) => {
      if (skip(tb.id, slot)) return;
      const c = centre(md.corners);
      all.push({ tableId: tb.id, slot, u: dot(c, d), v: dot(c, n) });
    });
  }
  const find = (ref) => all.find((m) => m.tableId === ref.tableId && m.slot === ref.slot);
  const s = find(start), e = find(end);
  if (!s || !e) return { error: 'missing' };
  const strip = ({ tableId, slot }) => ({ tableId, slot });

  if (Math.abs(e.v - s.v) < tolV) {
    // One module line: every module between the two, across tables of the same row.
    const lo = Math.min(s.u, e.u) - tolU, hi = Math.max(s.u, e.u) + tolU;
    const sign = e.u >= s.u ? 1 : -1;
    const run = all.filter((m) => Math.abs(m.v - s.v) < tolV && m.u >= lo && m.u <= hi)
      .sort((a, b) => sign * (a.u - b.u));
    if (mode !== 'leapfrog' || run.length < 3) return { modules: run.map(strip) };
    const out = run.filter((_, i) => i % 2 === 0);
    const back = run.filter((_, i) => i % 2 === 1).reverse();
    return { modules: [...out, ...back].map(strip) };
  }

  // Two module lines: a U through the table of the first module.
  if (start.tableId !== end.tableId) return { error: 'lines' };
  const own = all.filter((m) => m.tableId === start.tableId);
  const lineOf = (ref) => own.filter((m) => Math.abs(m.v - ref.v) < tolV);
  const first = lineOf(s), last = lineOf(e);
  const us = own.map((m) => m.u);
  const min = Math.min(...us), max = Math.max(...us);
  const mid = (s.u + e.u) / 2;
  const far = mid - min <= max - mid ? max : min;
  const toward = far >= s.u ? 1 : -1;
  const leg1 = first.filter((m) => toward * (m.u - s.u) >= -tolU).sort((a, b) => toward * (a.u - b.u));
  const leg2 = last.filter((m) => toward * (m.u - e.u) >= -tolU).sort((a, b) => toward * (b.u - a.u));
  return { modules: [...leg1, ...leg2].map(strip) };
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
