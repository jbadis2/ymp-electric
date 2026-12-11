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

/* ── strings from a module count, and + / − placed by the user ───────────── */

/** Module centres of the given cells in one common frame: u along the rows, v across. */
function project(tables, cells) {
  const byId = new Map(tables.map((tb) => [tb.id, tb]));
  const first = byId.get(cells[0]?.tableId);
  if (!first) return null;
  const { d, n } = tableAxes(first.corners);
  const probe = first.modules[0].corners;
  const across = Math.max(...probe.map((p) => dot(p, n))) - Math.min(...probe.map((p) => dot(p, n)));
  const out = [];
  for (const cell of cells) {
    const md = byId.get(cell.tableId)?.modules[cell.slot];
    if (!md) return null;
    const c = centre(md.corners);
    out.push({ ...cell, u: dot(c, d), v: dot(c, n) });
  }
  return { cells: out, tol: across * 0.45 };
}

/** The module lines of a string: arrays of cells sorted along the row, lines sorted across. */
function linesOf(cells, tol) {
  const lines = [];
  for (const cell of [...cells].sort((a, b) => a.v - b.v)) {
    const line = lines.find((l) => Math.abs(l.v - cell.v) < tol);
    if (line) line.cells.push(cell); else lines.push({ v: cell.v, cells: [cell] });
  }
  for (const line of lines) line.cells.sort((a, b) => a.u - b.u);
  return lines.map(({ cells: c }) => c);
}

const same = (a, b) => a.tableId === b.tableId && a.slot === b.slot;
const strip = ({ tableId, slot }) => ({ tableId, slot });

/**
 * The wiring order of a string from where its + and − are:
 *  − next to + on one line → leapfrog (also from the middle of the line);
 *  − at the other end of the line → daisy chain;
 *  + and − in one column of two lines → U (also from the middle).
 * @returns {{modules:{tableId,slot}[], wiring:string} | {error:string}}
 */
export function orderStringFromTerminals({ tables, modules, plus, minus }) {
  if (same(plus, minus)) return { error: 'same' };
  const projected = project(tables, modules);
  if (!projected) return { error: 'missing' };
  const lines = linesOf(projected.cells, projected.tol);
  const where = (ref) => {
    for (let l = 0; l < lines.length; l++) {
      const i = lines[l].findIndex((cell) => same(cell, ref));
      if (i >= 0) return [l, i];
    }
    return null;
  };
  const p = where(plus), q = where(minus);
  if (!p || !q) return { error: 'other' };
  if (lines.length === 1) {
    const line = lines[0], k = line.length, [, a] = p, [, b] = q;
    if (Math.abs(a - b) === k - 1) {
      const order = a < b ? line : [...line].reverse();
      return { modules: order.map(strip), wiring: 'daisy' };
    }
    if (Math.abs(a - b) === 1) {
      const step = b > a ? -1 : 1;     // the + side, away from the −
      const left = [], right = [];
      for (let i = a + step; i >= 0 && i < k; i += step) left.push(line[i]);
      for (let i = b - step; i >= 0 && i < k; i -= step) right.push(line[i]);
      const odd = (list) => list.filter((_, i) => i % 2 === 1);
      const even = (list) => list.filter((_, i) => i % 2 === 0);
      const order = [line[a], ...odd(left), ...even(left).reverse(), ...even(right), ...odd(right).reverse(), line[b]];
      return { modules: order.map(strip), wiring: 'leapfrog' };
    }
    return { error: 'line' };
  }
  if (lines.length === 2 && p[0] !== q[0] && p[1] === q[1] && lines[0].length === lines[1].length) {
    const A = lines[p[0]], B = lines[q[0]], c = p[1], k = A.length;
    // from an end: the classic U; from the middle: one side, across, the other side, back
    const order = c === 0 ? [...A, ...[...B].reverse()]
      : c === k - 1 ? [...[...A].reverse(), ...B]
        : [A[c], ...A.slice(0, c).reverse(), ...B.slice(0, c), ...B.slice(c + 1), ...A.slice(c + 1).reverse(), B[c]];
    return { modules: order.map(strip), wiring: 'u' };
  }
  return { error: lines.length === 2 ? 'column' : 'shape' };
}

/** Where + and − sit in a string's shape: [line, index] of each, and the shape. */
export function terminalShape({ tables, modules }) {
  const projected = project(tables, modules);
  if (!projected) return null;
  const lines = linesOf(projected.cells, projected.tol);
  const at = (ref) => {
    for (let l = 0; l < lines.length; l++) {
      const i = lines[l].findIndex((cell) => same(cell, ref));
      if (i >= 0) return [l, i];
    }
    return null;
  };
  return { key: lines.map((l) => l.length).join('x'), lines, plus: at(modules[0]), minus: at(modules.at(-1)) };
}

/**
 * The + and − of one string copied onto strings of the same shape (same
 * module count per line), optionally mirrored along the row.
 * @returns {Array<{index:number, modules:{tableId,slot}[]}>} reordered targets
 */
export function copyTerminals({ tables, source, targets, mirror = false }) {
  const from = terminalShape({ tables, modules: source });
  if (!from?.plus || !from.minus) return [];
  const out = [];
  targets.forEach((modules, index) => {
    const shape = terminalShape({ tables, modules });
    if (!shape || shape.key !== from.key) return;
    const pick = ([l, i]) => {
      const line = shape.lines[l];
      return line[mirror ? line.length - 1 - i : i];
    };
    const result = orderStringFromTerminals({ tables, modules, plus: pick(from.plus), minus: pick(from.minus) });
    if (result.modules) out.push({ index, modules: result.modules });
  });
  return out;
}

/**
 * PVcase Ground Mount stringing of whole tables ("String frames" / "String area").
 *  type 'single'   single-row: each module line cut into strings, + at the start, − at the far end;
 *  type 'leapfrog' each line cut into strings, + and − side by side at the start;
 *  type 'u'        two lines per string, + and − one above the other at the start.
 * The start is the beginning of the row (the end with `mirror`). What is left at
 * the end of a line follows `leftover`:
 *  'leave' unstrung;  'u' the rest of two lines as one U string when it has `size`;
 *  'row'   jump to the next line of the table (S shape);  'frame' continue on the
 *  next table of the same row.
 * Only modules for which `free` holds are used; a string never jumps over others.
 * @returns {{tableId:string, slot:number}[][]} strings in wiring order (+ first)
 */
export function stringTables({ tables, size, type = 'leapfrog', leftover = 'leave', mirror = false, free = () => true }) {
  if (!(size >= 1) || !tables.length) return [];
  if (type === 'u' && size % 2) return [];
  const { d, n } = tableAxes(tables[0].corners);
  // units: one table, or all the tables of one row when strings continue between tables
  let units;
  if (leftover === 'frame') {
    const rows = [];
    for (const tb of tables) {
      const vs = tb.corners.map((p) => dot(p, n)), us = tb.corners.map((p) => dot(p, d));
      const item = { tb, v0: Math.min(...vs), u0: Math.min(...us), lines: gridOf(tb).lines };
      const row = rows.find((r) => Math.abs(r.v0 - item.v0) < 0.3 && r.lines === item.lines);
      if (row) row.items.push(item); else rows.push({ v0: item.v0, lines: item.lines, items: [item] });
    }
    units = rows.map((r) => r.items.sort((a, b) => a.u0 - b.u0).map(({ tb }) => tb));
  } else units = tables.map((tb) => [tb]);

  const out = [];
  const order = (cells, plus, minus) => orderStringFromTerminals({ tables, modules: cells, plus, minus }).modules || cells;
  // runs of free modules in a sequence, in sequence order
  const runsOf = (seq) => {
    const runs = [];
    let run = [];
    for (const cell of seq) { if (free(cell.tableId, cell.slot)) run.push(cell); else { if (run.length) runs.push(run); run = []; } }
    if (run.length) runs.push(run);
    return runs;
  };
  for (const unit of units) {
    const lineCount = Math.max(...unit.map((tb) => gridOf(tb).lines));
    const line = (l) => {
      const cells = unit.flatMap((tb) => {
        const g = gridOf(tb), row = [];
        for (let c = 0; c < g.cols; c++) {
          const slot = g.at.get(`${l}:${c}`);
          if (slot != null) row.push({ tableId: tb.id, slot });
        }
        return row;
      });
      return mirror ? cells.reverse() : cells;     // from the terminal side on
    };
    const lines = Array.from({ length: lineCount }, (_, l) => line(l));

    if (type === 'u') {
      const half = size / 2;
      for (let l = 0; l + 1 < lineCount; l += 2) {
        const A = lines[l], B = lines[l + 1];
        const width = Math.min(A.length, B.length);
        for (let c = 0; c + half <= width; c += half) {
          const a = A.slice(c, c + half), b = B.slice(c, c + half);
          if (![...a, ...b].every((cell) => free(cell.tableId, cell.slot))) continue;
          out.push(order([...a, ...b], a[0], b[0]));
        }
      }
      continue;
    }
    const single = (cells) => (type === 'single' || cells.length < 3 ? cells : order(cells, cells[0], cells[1]));
    if (leftover === 'row') {
      // an S through the lines of the table; strings within one line keep the type
      const snake = lines.flatMap((cells, l) => (l % 2 ? [...cells].reverse() : cells));
      for (const run of runsOf(snake)) {
        for (let i = 0; i + size <= run.length; i += size) {
          const cells = run.slice(i, i + size);
          const oneLine = lines.some((ln) => cells.every((cell) => ln.some((x) => same(x, cell))));
          out.push(oneLine ? single(cells) : cells);
        }
      }
      continue;
    }
    const rests = [];
    for (const cells of lines) {
      const runs = runsOf(cells);
      let rest = [];
      runs.forEach((run, r) => {
        let i = 0;
        for (; i + size <= run.length; i += size) out.push(single(run.slice(i, i + size)));
        if (r === runs.length - 1) rest = run.slice(i);
      });
      rests.push(rest);
    }
    if (leftover === 'u') {
      for (let l = 0; l + 1 < rests.length; l += 2) {
        const a = rests[l], b = rests[l + 1];
        if (a.length + b.length !== size || a.length !== b.length) continue;
        out.push(order([...a, ...b], a[0], b[0]));
      }
    }
  }
  return out;
}

const gridCache = new WeakMap();
function gridOf(table) {
  let g = gridCache.get(table);
  if (!g) { g = tableGrid(table); gridCache.set(table, g); }
  return g;
}
