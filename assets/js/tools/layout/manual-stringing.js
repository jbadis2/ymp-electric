/**
 * Stringing geometry, as in PVcase: a string from its + and − module, the
 * strings of one table copied onto the tables like it.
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

/** One series string from all the live modules of the selected tables. */
export function stringFromTables({ tables, size, live = () => true, free = () => true }) {
  const entries = tables.map((table) => ({
    table, slots: table.modules.flatMap((module, slot) => live(table.id, slot) ? [slot] : []),
  }));
  const count = entries.reduce((sum, { slots }) => sum + slots.length, 0);
  if (entries.length < 2 || entries.some(({ slots }) => !slots.length)) return { error: 'tables' };
  if (count !== size || count < 2 || count > 200) return { error: 'count', count };
  if (entries.some(({ table, slots }) => slots.some((slot) => !free(table.id, slot)))) return { error: 'taken' };

  const { d, n } = tableAxes(entries[0].table.corners);
  entries.sort(({ table: a }, { table: b }) => dot(centre(a.corners), n) - dot(centre(b.corners), n)
    || dot(centre(a.corners), d) - dot(centre(b.corners), d) || a.id.localeCompare(b.id));
  const routes = entries.map(({ table, slots }) => {
    const grid = gridOf(table);
    const rows = new Map();
    for (const slot of slots) {
      const [row, col] = grid.of[slot];
      if (!rows.has(row)) rows.set(row, []);
      rows.get(row).push({ col, ref: { tableId: table.id, slot }, point: centre(table.modules[slot].corners) });
    }
    const ordered = [...rows.entries()].sort(([a], [b]) => a - b).map(([, row]) => row.sort((a, b) => a.col - b.col));
    const variants = (lines) => [false, true].map((reverse) => lines.flatMap((row, i) =>
      reverse !== Boolean(i % 2) ? [...row].reverse() : row));
    return [...variants(ordered), ...variants([...ordered].reverse())];
  });
  let route = routes.shift()[0];
  const modules = route.map(({ ref }) => ref);
  while (routes.length) {
    const [x, y] = route.at(-1).point;
    let bestDistance = Infinity, at = 0;
    routes.forEach((variants, i) => {
      for (const candidate of variants) {
        const [u, v] = candidate[0].point;
        const distance = (x - u) ** 2 + (y - v) ** 2;
        if (distance < bestDistance) { bestDistance = distance; at = i; route = candidate; }
      }
    });
    modules.push(...route.map(({ ref }) => ref));
    routes.splice(at, 1);
  }
  return { modules };
}
