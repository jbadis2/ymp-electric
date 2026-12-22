/**
 * Stringing geometry, as in PVcase: a string from its + and − module, the
 * strings of one table copied onto the tables like it, small tables joined
 * into one string and the cable that bridges them.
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
 * PVcase "string frames / string area": the strings drawn on one table, slot for
 * slot on every other table (optionally mirrored along the row). `copies` are the
 * strings that fit; `why` is what kept the others out: another 'size', a 'removed'
 * or a 'taken' (wired) module.
 * @returns {Map<string, {copies:{tableId:string, slot:number}[][], why:string|null}>} by table id, in table order
 */
export function patternFits({ tables, source, strings, mirror = false, taken = () => false, skip = () => false }) {
  const from = tables.find(({ id }) => id === source), fits = new Map();
  if (!from || !strings.length) return fits;
  const grid = tableGrid(from);
  const pattern = strings.map((modules) => modules.map(({ slot }) => grid.of[slot]));
  if (pattern.some((cells) => cells.some((cell) => !cell))) return fits;
  for (const table of tables) {
    if (table.id === source) continue;
    const fit = { copies: [], why: null };
    fits.set(table.id, fit);
    const g = table.modules.length === from.modules.length ? tableGrid(table) : null;
    if (!g || g.cols !== grid.cols || g.lines !== grid.lines) { fit.why = 'size'; continue; }
    for (const cells of pattern) {
      const slots = cells.map(([line, col]) => g.at.get(`${line}:${mirror ? g.cols - 1 - col : col}`));
      const why = slots.some((slot) => slot == null) ? 'size' : slots.some((slot) => skip(table.id, slot)) ? 'removed'
        : slots.some((slot) => taken(table.id, slot)) ? 'taken' : null;
      if (why) fit.why = why;
      else fit.copies.push(slots.map((slot) => ({ tableId: table.id, slot })));
    }
  }
  return fits;
}

/**
 * The copies for the tables `targets` (every table without it), and what is left out:
 * how many tables get nothing, by reason, and how many get only some of the strings.
 */
export function planCopies(fits, targets = null) {
  const plan = { copies: [], tables: 0, partial: 0, skipped: { taken: 0, size: 0, removed: 0 } };
  for (const [id, { copies, why }] of fits) {
    if (targets && !targets.has(id)) continue;
    if (!copies.length) { plan.skipped[why]++; continue; }
    plan.tables++;
    if (why) plan.partial++;
    plan.copies.push(...copies);
  }
  return plan;
}

/** The new strings only, in table order. */
export const applyStringPattern = ({ targets = null, ...pattern }) => planCopies(patternFits(pattern), targets).copies;

/* ── one string from its + and − module, with the set module count ─────── */

const same = (a, b) => a.tableId === b.tableId && a.slot === b.slot;
/** Out on every second module, back on the others. */
const leapfrog = (cells) => [...cells.filter((_, k) => k % 2 === 0), ...cells.filter((_, k) => k % 2 === 1).reverse()];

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

/* ── one string from whole tables ─────────────────────────────────────── */

const ROW_GAP = 1;        // metres between two tables of a row that the module leads still cover
const ROW_OFFSET = 0.3;   // metres two tables of one row may differ across it
const EPS = 1e-6;
const parallel = (a, b) => dot(tableAxes(a.corners).d, tableAxes(b.corners).d) > 0.999;

/** Bounds of a ring along the axes d and n. */
function boundsOf(corners, { d, n }) {
  const us = corners.map((p) => dot(p, d)), vs = corners.map((p) => dot(p, n));
  return { u0: Math.min(...us), u1: Math.max(...us), v0: Math.min(...vs), v1: Math.max(...vs) };
}

/** Tables side by side in a row, read as one: their module lines run on from table to table. */
function rowBlocks(entries, axes) {
  const blocks = [];
  const items = entries.map((entry) => ({ ...entry, ...boundsOf(entry.table.corners, axes), count: gridOf(entry.table).lines }));
  for (const item of items.sort((a, b) => a.u0 - b.u0 || a.v0 - b.v0)) {
    const row = blocks.find(({ last }) => last.count === item.count && Math.abs(last.v0 - item.v0) < ROW_OFFSET
      && item.u0 - last.u1 > -EPS && item.u0 - last.u1 < ROW_GAP + EPS && parallel(last.table, item.table));
    if (row) { row.items.push(item); row.last = item; }
    else blocks.push({ items: [item], last: item });
  }
  return blocks.map(({ items: tables }) => {
    const lines = [];
    for (const { table, slots } of tables) for (const slot of slots) {
      const point = centre(table.modules[slot].corners);
      (lines[gridOf(table).of[slot][0]] ||= []).push({ ref: { tableId: table.id, slot }, u: dot(point, axes.d), v: dot(point, axes.n) });
    }
    return { u0: tables[0].u0, v0: tables[0].v0, id: tables[0].table.id, lines: lines.filter(Boolean).map((line) => line.sort((a, b) => a.u - b.u)) };
  }).sort((a, b) => (Math.abs(a.v0 - b.v0) > EPS ? a.v0 - b.v0 : a.u0 - b.u0) || a.id.localeCompare(b.id));
}

/** The ways through the lines of a block: daisy as a serpentine, leapfrog with every line from and to one end. */
function blockRoutes(lines, wiring) {
  const orders = lines.length > 1 ? [lines, [...lines].reverse()] : [lines];
  const alternate = (rows, flip) => rows.flatMap((row, i) => (flip !== Boolean(i % 2) ? [...row].reverse() : row));
  if (wiring !== 'leapfrog') return orders.flatMap((rows) => [false, true].map((flip) => ({ cells: alternate(rows, flip) })));
  return [false, true].flatMap((far) => orders.flatMap((rows) => {
    const loops = rows.map((row) => leapfrog(far ? [...row].reverse() : row));
    return [true, false].map((flip) => ({ cells: alternate(loops, flip), far }));
  }));
}

const SAME_END = 3;           // metres a bridge must save for leapfrog to go on from the other end of a table
const MAX_CHAIN_SEARCH = 4;   // blocks whose every order is tried; beyond that, the nearest next
/** The order of the blocks and the way through each: shortest bridges first, then + and − closest. */
function shortestChain(blocks) {
  const apart = (a, b) => Math.abs(a.u - b.u) + Math.abs(a.v - b.v);
  const step = (from, to) => apart(from.cells.at(-1), to.cells[0]) + (from.far === to.far ? 0 : SAME_END);
  const TIE = 0.001;
  let best = null;
  const keep = (chain, bridge) => {
    const ends = apart(chain[0].cells[0], chain.at(-1).cells.at(-1));
    if (!best || bridge < best.bridge - TIE || (bridge < best.bridge + TIE && ends < best.ends - TIE)) best = { chain, bridge, ends };
  };
  const search = (chain, left, bridge) => {
    if (best && bridge > best.bridge + TIE) return;
    if (!left.length) { keep(chain, bridge); return; }
    for (const routes of left) {
      const rest = left.filter((other) => other !== routes);
      for (const route of routes) search([...chain, route], rest, bridge + (chain.length ? step(chain.at(-1), route) : 0));
    }
  };
  if (blocks.length <= MAX_CHAIN_SEARCH) search([], blocks, 0);
  else for (const first of blocks) for (const start of first) {
    const chain = [start], left = blocks.filter((other) => other !== first);
    let bridge = 0;
    while (left.length) {
      const last = chain.at(-1);
      let next = null;
      left.forEach((routes, i) => {
        for (const route of routes) {
          const distance = step(last, route);
          if (!next || distance < next.distance - TIE) next = { route, distance, i };
        }
      });
      chain.push(next.route);
      bridge += next.distance;
      left.splice(next.i, 1);
    }
    keep(chain, bridge);
  }
  return best.chain;
}

/**
 * One series string from all the live modules of the selected tables.
 * `wiring` is 'daisy' (− comes back beside + with an even number of lines) or
 * 'leapfrog' (every line starts and ends at the same end of its table).
 */
export function stringFromTables({ tables, size, wiring = 'daisy', live = () => true, free = () => true }) {
  const entries = tables.map((table) => ({
    table, slots: table.modules.flatMap((module, slot) => live(table.id, slot) ? [slot] : []),
  }));
  const count = entries.reduce((sum, { slots }) => sum + slots.length, 0);
  if (entries.length < 2 || entries.some(({ slots }) => !slots.length)) return { error: 'tables' };
  if (count !== size || count < 2 || count > 200) return { error: 'count', count };
  if (entries.some(({ table, slots }) => slots.some((slot) => !free(table.id, slot)))) return { error: 'taken' };
  // the axes come from one table whatever the order they were picked in
  const axes = tableAxes([...tables].sort((a, b) => a.id.localeCompare(b.id))[0].corners);
  const blocks = rowBlocks(entries, axes).map(({ lines }) => blockRoutes(lines, wiring));
  return { modules: shortestChain(blocks).flatMap(({ cells }) => cells.map(({ ref }) => ref)) };
}

/* ── the cable between two tables of one string ───────────────────────── */

const LANE = 0.15;        // metres between the cable and the tables it runs beside, as in cable-router.js
const CROSSING = 1000;    // what passing over another table costs, in metres

/** Drop repeated points and those in the middle of a straight run ([u, v] points). */
function squarePath(points) {
  const out = [];
  for (const p of points) {
    const a = out.at(-2), b = out.at(-1);
    if (b && Math.abs(p[0] - b[0]) < EPS && Math.abs(p[1] - b[1]) < EPS) continue;
    if (a && [0, 1].some((k) => Math.abs(a[k] - b[k]) < EPS && Math.abs(b[k] - p[k]) < EPS)) out.pop();
    out.push(p);
  }
  return out;
}
const pathLength = (points) => points.slice(1).reduce((sum, p, i) => sum + Math.abs(p[0] - points[i][0]) + Math.abs(p[1] - points[i][1]), 0);

/**
 * The cable from module to module where a string goes to another table:
 * `(a, b) => { points, metres } | null`, null where the module leads reach (the
 * same table, or neighbours in a row). The path is square to the tables: along
 * the aisle and round the end of a table in between.
 */
export function bridgeFinder(tables) {
  if (!tables?.length) return () => null;
  const axes = tableAxes(tables[0].corners), { d, n } = axes;
  const boxes = tables.map((table) => ({ table, ...boundsOf(table.corners, axes) }));
  const byId = new Map(boxes.map((box) => [box.table.id, box]));
  const known = new Map();

  const crossings = (points, others) => points.slice(1).reduce((sum, [u, v], i) => {
    const [x, y] = points[i];
    return sum + others.filter((box) => Math.max(u, x) > box.u0 + EPS && Math.min(u, x) < box.u1 - EPS
      && Math.max(v, y) > box.v0 + EPS && Math.min(v, y) < box.v1 - EPS).length;
  }, 0);
  const choose = (paths, others) => {
    let best = null;
    for (const path of paths) {
      const points = squarePath(path), cost = pathLength(points) + CROSSING * crossings(points, others);
      if (!best || cost < best.cost - EPS) best = { points, cost };
    }
    return best.points;
  };

  function path(A, B, a, b) {
    const ma = boundsOf(A.table.modules[a.slot].corners, axes), mb = boundsOf(B.table.modules[b.slot].corners, axes);
    const p = [(ma.u0 + ma.u1) / 2, (ma.v0 + ma.v1) / 2], q = [(mb.u0 + mb.u1) / 2, (mb.v0 + mb.v1) / 2];
    const v0 = Math.min(A.v0, B.v0), v1 = Math.max(A.v1, B.v1);
    const u0 = Math.min(p[0], q[0]), u1 = Math.max(p[0], q[0]);
    const near = boxes.filter((box) => box !== A && box !== B && box.v0 < v1 + LANE && box.v1 > v0 - LANE && box.u0 < u1 + 60 && box.u1 > u0 - 60);
    const low = A.v0 <= B.v0 ? A : B, high = low === A ? B : A;
    if (high.v0 > low.v1 - EPS) {
      // one behind the other: along the aisle, past the end of any table in between
      const gap = high.v0 - low.v1;
      const lanes = gap > 2 * LANE ? [low.v1 + LANE, high.v0 - LANE] : [(low.v1 + high.v0) / 2, (low.v1 + high.v0) / 2];
      const [va, vb] = low === A ? lanes : [lanes[1], lanes[0]];
      const across = [p[0], q[0]];
      for (const box of near) if (box.v1 > low.v1 + EPS && box.v0 < high.v0 - EPS) across.push(box.u0 - LANE, box.u1 + LANE);
      return choose(across.map((u) => [p, [p[0], va], [u, va], [u, vb], [q[0], vb], q]), near);
    }
    const left = A.u0 <= B.u0 ? A : B, right = left === A ? B : A, gap = right.u0 - left.u1;
    const [ml, mr] = left === A ? [ma, mb] : [mb, ma];
    const width = ml.u1 - ml.u0;
    const paths = [];
    if (gap > -EPS) {
      // the next module of the row, or the one after it as in leapfrog: ordinary module leads
      if (gap < ROW_GAP + EPS && Math.abs(A.v0 - B.v0) < ROW_OFFSET && mr.u0 - ml.u1 < gap + 1.4 * width) return null;
      const middle = (left.u1 + right.u0) / 2;
      if (left.u1 - ml.u1 < 1.4 * width && mr.u0 - right.u0 < 1.4 * width) paths.push([p, [middle, p[1]], [middle, q[1]], q]);
    }
    // along the front or the back of the row
    for (const v of [v0 - LANE, v1 + LANE]) paths.push([p, [p[0], v], [q[0], v], q]);
    return choose(paths, near);
  }

  return (a, b) => {
    if (a.tableId === b.tableId) return null;
    const A = byId.get(a.tableId), B = byId.get(b.tableId);
    if (!A?.table.modules[a.slot] || !B?.table.modules[b.slot]) return null;
    const key = `${a.tableId}|${a.slot}|${b.tableId}|${b.slot}`;
    if (!known.has(key)) {
      const points = path(A, B, a, b);
      known.set(key, points && {
        points: points.map(([u, v]) => [u * d[0] + v * n[0], u * d[1] + v * n[1]]), metres: pathLength(points),
      });
    }
    return known.get(key);
  };
}

/* ── which small tables to join ───────────────────────────────────────── */

/**
 * Edmonds' maximum matching over the neighbour lists `near`, starting from
 * `mate` (−1 for none), which it completes in place.
 */
function maximumMatching(near, mate) {
  const size = near.length, dead = new Uint8Array(size);
  const parent = new Int32Array(size), base = new Int32Array(size), outer = new Uint8Array(size);
  const common = (a, b) => {
    const seen = new Set();
    for (let v = a; ; v = parent[mate[v]]) {
      v = base[v];
      seen.add(v);
      if (mate[v] < 0) break;
    }
    for (let v = b; ; v = parent[mate[v]]) {
      v = base[v];
      if (seen.has(v)) return v;
    }
  };
  for (let root = 0; root < size; root++) {
    if (mate[root] >= 0 || dead[root]) continue;
    parent.fill(-1);
    outer.fill(0);
    for (let i = 0; i < size; i++) base[i] = i;
    const queue = [root], tree = [root];
    outer[root] = 1;
    let end = -1;
    for (let head = 0; head < queue.length && end < 0; head++) {
      const v = queue[head];
      for (const to of near[v]) {
        if (dead[to] || base[v] === base[to] || mate[v] === to) continue;
        if (to === root || (mate[to] >= 0 && parent[mate[to]] >= 0)) {
          // an odd cycle: shrink it to its base
          const top = common(v, to), blossom = new Set();
          const mark = (from, child) => {
            for (let x = from, c = child; base[x] !== top; x = parent[mate[x]]) {
              blossom.add(base[x]).add(base[mate[x]]);
              parent[x] = c;
              c = mate[x];
            }
          };
          mark(v, to);
          mark(to, v);
          for (const i of tree) if (blossom.has(base[i])) {
            base[i] = top;
            if (!outer[i]) { outer[i] = 1; queue.push(i); }
          }
        } else if (parent[to] < 0) {
          parent[to] = v;
          if (mate[to] < 0) { end = to; break; }
          tree.push(to, mate[to]);
          outer[mate[to]] = 1;
          queue.push(mate[to]);
        }
      }
    }
    // a search without an end never helps a later one either
    if (end < 0) for (const i of tree) dead[i] = 1;
    while (end >= 0) {
      const from = parent[end], next = mate[from];
      mate[end] = from;
      mate[from] = end;
      end = next;
    }
  }
}

const EXCHANGE = 10;  // tables in one exchange of partners
const MIXED = 1000;   // added in metres for a first-row table joined with one behind it

/** The most pairs that add up to `size`, then the cheapest ones. `links`: [i, j, cost] that may be joined. */
function pairUp(count, links) {
  const mate = new Int32Array(count).fill(-1), near = Array.from({ length: count }, () => []);
  const costs = new Map(), costOf = (i, j) => costs.get(i < j ? i * count + j : j * count + i);
  for (const [i, j, cost] of [...links].sort((a, b) => a[2] - b[2])) {
    near[i].push(j);
    near[j].push(i);
    costs.set(i < j ? i * count + j : j * count + i, cost);
    if (mate[i] < 0 && mate[j] < 0) { mate[i] = j; mate[j] = i; }
  }
  maximumMatching(near, mate);
  // Exchange partners while it shortens the bridges: a chain of pairs opened at
  // table a, each step giving the open table a nearer partner, until it closes
  // on a or on a table without one. The gain so far stays positive all along.
  let budget = 0;
  const exchange = (a, open, gain, chain) => {
    for (const c of near[open]) {
      const rest = gain - costOf(open, c);
      if (rest < 0.01 || budget-- < 0) return false;    // the neighbours are in order of cost
      if (c === a ? chain.length < 4 : chain.includes(c)) continue;
      if (c === a || mate[c] < 0) {
        mate[a] = -1;
        const ends = [...chain.slice(1), c];
        for (let i = 0; i < ends.length; i += 2) { mate[ends[i]] = ends[i + 1]; mate[ends[i + 1]] = ends[i]; }
        return true;
      }
      if (chain.length < EXCHANGE && exchange(a, mate[c], rest + costOf(c, mate[c]), [...chain, c, mate[c]])) return true;
    }
    return false;
  };
  for (let pass = 0, changed = true; changed && pass < 30; pass++) {
    changed = false;
    for (let a = 0; a < count; a++) {
      budget = 2000;
      if (mate[a] >= 0 && exchange(a, mate[a], costOf(a, mate[a]), [a, mate[a]])) changed = true;
    }
  }
  return [...mate].flatMap((j, i) => (j > i ? [[i, j]] : []));
}

const NEAREST = 7;   // neighbours of a table tried for groups of three and four
/** Groups of three or four of the tables left over, the most that one of a few simple orders gives. */
function groupUp(items, size, apart, reach) {
  const groups = [];
  let left = items;
  for (;;) {
    const found = [], around = left.map(() => []);
    for (let i = 0; i < left.length; i++) for (let j = i + 1; j < left.length && left[j].v0 - left[i].v1 <= reach; j++) {
      const metres = apart(left[i], left[j]);
      if (metres > reach) continue;
      around[i].push([metres, left[j]]);
      around[j].push([metres, left[i]]);
    }
    left.forEach((item, i) => {
      const near = around[i].sort((a, b) => a[0] - b[0]).slice(0, NEAREST).map(([, other]) => other);
      const grow = (group, from, sum, mixed, metres) => {
        if (group.length > 2 && sum === size) { found.push({ group, mixed, metres }); return; }
        if (group.length === 4) return;
        for (let k = from; k < near.length; k++) {
          const next = near[k];
          if (sum + next.count > size) continue;
          const step = Math.min(...group.map((member) => apart(member, next)));
          grow([...group, next], k + 1, sum + next.count, mixed || next.front !== item.front, metres + step);
        }
      };
      grow([item], 0, item.count, false, 0);
    });
    if (!found.length) return { groups, left };
    const fewest = (a, b) => a.group.length - b.group.length;
    const orders = [
      (a, b) => a.mixed - b.mixed || fewest(a, b) || a.metres - b.metres,
      (a, b) => fewest(a, b) || a.metres - b.metres,
      (a, b) => a.group[0].v0 - b.group[0].v0 || fewest(a, b) || a.metres - b.metres,
      (a, b) => a.group[0].u0 - b.group[0].u0 || a.group[0].v0 - b.group[0].v0 || fewest(a, b) || a.metres - b.metres,
    ];
    let best = null;
    for (const order of orders) {
      const used = new Set(), taken = [];
      for (const entry of [...found].sort(order)) {
        if (entry.group.some((item) => used.has(item))) continue;
        entry.group.forEach((item) => used.add(item));
        taken.push(entry);
      }
      const mixed = taken.filter((entry) => entry.mixed).length, metres = taken.reduce((sum, entry) => sum + entry.metres, 0);
      if (!best || taken.length > best.taken.length || (taken.length === best.taken.length
        && (mixed < best.mixed || (mixed === best.mixed && metres < best.metres - EPS)))) best = { taken, used, mixed, metres };
    }
    groups.push(...best.taken.map(({ group }) => group));
    left = left.filter((item) => !best.used.has(item));
  }
}

/**
 * The tables without a string that are smaller than one, in groups that add up
 * to `size`: as many strings as possible, then the shortest bridges. A table
 * of the first row (nothing in front of it towards the sun) goes with one from
 * behind only where that saves a string. Never further apart than `reach` metres.
 * @returns {{groups:string[][], left:string[]}} table ids
 */
export function groupTables({ tables, size, live = () => true, free = () => true, reach = 25 }) {
  const groups = [], left = [], sets = [];
  for (const table of tables) {
    const slots = table.modules.flatMap((module, slot) => (live(table.id, slot) ? [slot] : []));
    if (!slots.length) continue;
    let set = sets.find(({ first }) => parallel(first, table));
    if (!set) sets.push(set = { first: table, axes: tableAxes(table.corners), items: [] });
    set.items.push({
      id: table.id, count: slots.length, ...boundsOf(table.corners, set.axes),
      open: slots.length < size && slots.every((slot) => free(table.id, slot)),
    });
  }
  for (const { items: all } of sets) {
    // row by row, along each row; to the decimetre, so that rounding cannot shuffle a row
    const step = (value) => Math.round(value * 10);
    all.sort((a, b) => step(a.v0) - step(b.v0) || a.u0 - b.u0);
    const items = all.filter(({ open }) => open);
    for (const item of items) {
      item.front = !all.some((other) => other.v1 < item.v0 + EPS && item.v0 - other.v1 < reach && other.u0 < item.u1 - EPS && other.u1 > item.u0 + EPS);
    }
    // end to end along the rows plus the aisle: what the cable of the wiring comes to
    const apart = (a, b) => {
      const along = Math.min(...[a.u0, a.u1].flatMap((u) => [b.u0, b.u1].map((w) => Math.abs(u - w))));
      return step(along + Math.max(0, a.v0 - b.v1, b.v0 - a.v1)) / 10;
    };
    const links = [];
    for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length && items[j].v0 - items[i].v1 <= reach; j++) {
      if (items[i].count + items[j].count !== size) continue;
      const metres = apart(items[i], items[j]);
      if (metres <= reach) links.push([i, j, metres + (items[i].front === items[j].front ? 0 : MIXED)]);
    }
    const pairs = pairUp(items.length, links), paired = new Set(pairs.flat());
    const more = groupUp(items.filter((_, i) => !paired.has(i)), size, apart, reach);
    groups.push(...[...pairs.map((pair) => pair.map((i) => items[i])), ...more.groups].map((group) => group.map(({ id }) => id)));
    left.push(...more.left.map(({ id }) => id));
  }
  return { groups, left };
}
