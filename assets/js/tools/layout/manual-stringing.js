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

const ROW_GAP = 1;        // metres between two tables of a row that the module leads still cover
const ROW_OFFSET = 0.3;   // metres two tables of one row may differ across it
const EPS = 1e-6;
const parallel = (a, b) => dot(tableAxes(a.corners).d, tableAxes(b.corners).d) > 0.999;

const same = (a, b) => a.tableId === b.tableId && a.slot === b.slot;
const refKey = ({ tableId, slot }) => `${tableId}|${slot}`;
/** Out on every second module, back on the others. It ends beside where it starts. */
const leapfrog = (cells) => [...cells.filter((_, k) => k % 2 === 0), ...cells.filter((_, k) => k % 2 === 1).reverse()];

/** The tables of the row of `table`, in order along it; a gap over `gap` metres ends the row. */
function rowOf(tables, table, gap = ROW_GAP) {
  const { d, n } = tableAxes(table.corners);
  const span = (tb) => {
    const us = tb.corners.map((p) => dot(p, d)), vs = tb.corners.map((p) => dot(p, n));
    return { tb, u0: Math.min(...us), u1: Math.max(...us), v0: Math.min(...vs) };
  };
  const own = span(table), lines = gridOf(table).lines;
  const row = tables.filter((tb) => dot(tableAxes(tb.corners).d, d) > 0.999 && gridOf(tb).lines === lines)
    .map(span).filter(({ v0 }) => Math.abs(v0 - own.v0) < ROW_OFFSET).sort((a, b) => a.u0 - b.u0);
  const i = row.findIndex(({ tb }) => tb === table);
  let lo = i, hi = i;
  while (lo > 0 && row[lo].u0 - row[lo - 1].u1 < gap + EPS) lo--;
  while (hi < row.length - 1 && row[hi + 1].u0 - row[hi].u1 < gap + EPS) hi++;
  return { tables: row.slice(lo, hi + 1).map(({ tb }) => tb), lines };
}

/** Every module of a row, line by line, in order along it: lines[line][column] = ref. */
function rowLines(row) {
  return Array.from({ length: row.lines }, (_, l) => row.tables.flatMap((tb) => {
    const g = gridOf(tb), cells = [];
    for (let c = 0; c < g.cols; c++) {
      const slot = g.at.get(`${l}:${c}`);
      if (slot != null) cells.push({ tableId: tb.id, slot });
    }
    return cells;
  }));
}

/**
 * PVcase-style manual stringing on part of a row: the user clicks the + module
 * and the − module, the string takes `size` modules and the wiring follows from
 * where they are:
 *  - − beside + on the same line: leapfrog, away from + toward −
 *    (the other way round when there is no room); where the line holds fewer
 *    than `size` free modules, a leapfrog over every line of the first columns;
 *  - − further along the same line: daisy chain of every module in between;
 *  - − on another line, in the same column: a U, away from what lies beside them.
 * Lines run on across the neighbouring tables of the row (gaps up to a metre).
 * Where the free modules are fewer than `size` (the end of a row) the string takes what is there.
 * @returns {{modules:{tableId:string, slot:number}[], wiring:string, short:boolean} | {error:string}}
 */
export function stringFromTerminals({ tables, plus, minus, size, free = () => true }) {
  const table = tables.find(({ id }) => id === plus.tableId);
  if (!table?.modules[plus.slot] || !tables.some(({ id, modules }) => id === minus.tableId && modules[minus.slot])) return { error: 'missing' };
  if (same(plus, minus)) return { error: 'same' };
  const row = rowOf(tables, table), lines = rowLines(row);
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
  /** From an end module on an outer line: the serpentine over every line of the first columns, `size` long. */
  const block = (line, from, dir) => {
    const k = lines.length, width = Math.ceil(size / k);
    if (k < 2 || (line !== 0 && line !== k - 1)) return null;
    const order = line === 0 ? [...lines.keys()] : [...lines.keys()].reverse();
    const cells = order.flatMap((l, i) => {
      const part = Array.from({ length: width }, (_, c) => lines[l][from + dir * c]);
      return i % 2 ? part.reverse() : part;
    });
    const used = cells.slice(0, size);
    return used.length === size && used.every(ok) ? used : null;
  };

  if (p[0] === q[0]) {
    const gap = Math.abs(q[1] - p[1]), dir = Math.sign(q[1] - p[1]);
    if (gap === 1 && size > 2) {
      const ahead = run(p[0], p[1], dir, size), back = run(q[0], q[1], -dir, size);
      if (ahead.length === size) return done(leapfrog(ahead), 'leapfrog');
      if (back.length === size) return done(leapfrog(back).reverse(), 'leapfrog');
      const wide = block(p[0], p[1], dir), other = !wide && block(q[0], q[1], -dir);
      if (wide) return done(leapfrog(wide), 'leapfrog');
      if (other) return done(leapfrog(other).reverse(), 'leapfrog');
      if (ahead.length >= back.length) return done(leapfrog(ahead), 'leapfrog');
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

/* ── the virtual table: every way to wire a set of modules as one string ── */

/** Bounds of a ring along the axes d and n. */
function boundsOf(corners, { d, n }) {
  const us = corners.map((p) => dot(p, d)), vs = corners.map((p) => dot(p, n));
  return { u0: Math.min(...us), u1: Math.max(...us), v0: Math.min(...vs), v1: Math.max(...vs) };
}

/**
 * Tables side by side in a row, read as one: their module lines run on from
 * table to table. Each block: its lines in line order (front first), each line
 * its cells { ref, u, v, line } in order along the row; `top` and `bottom` the
 * highest and lowest line with a cell.
 */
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
      const point = centre(table.modules[slot].corners), line = gridOf(table).of[slot][0];
      (lines[line] ||= []).push({ ref: { tableId: table.id, slot }, u: dot(point, axes.d), v: dot(point, axes.n), line });
    }
    const kept = lines.filter(Boolean).map((line) => line.sort((a, b) => a.u - b.u));
    return {
      u0: tables[0].u0, u1: tables.at(-1).u1, v0: Math.min(...tables.map(({ v0 }) => v0)), v1: Math.max(...tables.map(({ v1 }) => v1)),
      id: tables[0].table.id, lines: kept, top: kept.at(-1)?.[0].line, bottom: kept[0]?.[0].line,
    };
  }).filter(({ lines }) => lines.length)
    .sort((a, b) => (Math.abs(a.v0 - b.v0) > EPS ? a.v0 - b.v0 : a.u0 - b.u0) || a.id.localeCompare(b.id));
}

/** The ways through one block: daisy serpentines and leapfrog loops (every line from and to one end), from every corner. */
function blockWays(lines) {
  const orders = lines.length > 1 ? [lines, [...lines].reverse()] : [lines], out = [];
  const serpentine = (rows, flip) => rows.flatMap((row, i) => ((i % 2 === 1) !== flip ? [...row].reverse() : row));
  for (const rows of orders) for (const flip of [false, true]) {
    out.push({ kind: 'daisy', cells: serpentine(rows, flip) });
    for (const far of [false, true]) out.push({ kind: 'loops', cells: serpentine(rows.map((row) => leapfrog(far ? [...row].reverse() : row)), flip) });
  }
  return out;
}

/**
 * From one block to the next: to another row, out on the line nearest to it and
 * in on its line nearest to the last; along the same row, in on the same line.
 */
function entryOk(from, out, to, way) {
  const first = way.cells[0], last = out.cells.at(-1);
  if (Math.abs(from.v0 - to.v0) < ROW_OFFSET) return first.line === last.line;
  const ahead = to.v0 < from.v0;
  return first.line === (ahead ? to.top : to.bottom) && last.line === (ahead ? from.bottom : from.top);
}

const MAX_ORDERS = 4;   // blocks whose every order is tried; beyond that, nearest next from each one
/** The orders to visit the blocks `ids` in. */
function blockOrders(blocks, ids) {
  if (ids.length <= MAX_ORDERS) {
    const all = [];
    const permute = (done, left) => {
      if (!left.length) { all.push(done); return; }
      for (const id of left) permute([...done, id], left.filter((other) => other !== id));
    };
    permute([], ids);
    return all;
  }
  const mid = (b) => [(b.u0 + b.u1) / 2, (b.v0 + b.v1) / 2];
  const apart = (a, b) => { const p = mid(blocks[a]), q = mid(blocks[b]); return Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]); };
  return ids.map((start) => {
    const order = [start], left = ids.filter((id) => id !== start);
    while (left.length) {
      left.sort((a, b) => apart(order.at(-1), a) - apart(order.at(-1), b));
      order.push(left.shift());
    }
    return order;
  });
}

/** Chains of ways of one kind through the blocks in this order, each entry by the rule above. */
function chainsIn(blocks, ways, order, kind, out) {
  const walk = (i, acc) => {
    if (i === order.length) { out(acc); return; }
    for (const way of ways[order[i]]) {
      if (way.kind !== kind || (i && !entryOk(blocks[order[i - 1]], acc.at(-1), blocks[order[i]], way))) continue;
      walk(i + 1, [...acc, way]);
    }
  };
  walk(0, []);
}

/**
 * Every candidate wiring of the blocks: { wiring, style, cells }, each also reversed.
 *  daisy     the blocks one after the other, each line opposite to the last;
 *  leapfrog  out on every other module of that daisy pass, back on the others: − beside +;
 *  loops     every line a leapfrog loop from and to one end, the lines and tables in turn;
 *  return    from a two-line block: its + line, the other blocks, back on its other line.
 */
function candidates(blocks) {
  const ways = blocks.map(({ lines }) => blockWays(lines)), ids = [...blocks.keys()];
  const out = [], seen = new Set();
  const add = (wiring, style, cells) => {
    for (const list of [cells, [...cells].reverse()]) {
      const key = `${wiring}:${list.map(({ id }) => id).join(',')}`;
      if (!seen.has(key)) { seen.add(key); out.push({ wiring, style, cells: list }); }
    }
  };
  for (const order of blockOrders(blocks, ids)) {
    chainsIn(blocks, ways, order, 'daisy', (chain) => {
      const cells = chain.flatMap((way) => way.cells);
      add('daisy', 'daisy', cells);
      add('leapfrog', 'leapfrog', leapfrog(cells));
    });
    chainsIn(blocks, ways, order, 'loops', (chain) => add('loops', 'leapfrog', chain.flatMap((way) => way.cells)));
  }
  if (blocks.length > 1) blocks.forEach((home, i) => {
    if (home.lines.length !== 2) return;
    const others = ids.filter((id) => id !== i), reverse = (row) => [...row].reverse();
    for (const kind of ['daisy', 'loops']) {
      const shapes = (row) => (kind === 'daisy' ? [row, reverse(row)]
        : [leapfrog(row), reverse(leapfrog(row)), leapfrog(reverse(row)), reverse(leapfrog(reverse(row)))]);
      for (const [a, b] of [home.lines, reverse(home.lines)]) for (const order of blockOrders(blocks, others)) {
        const next = blocks[order[0]];
        chainsIn(blocks, ways, order, kind, (chain) => {
          if (Math.abs(next.v0 - home.v0) >= ROW_OFFSET && chain[0].cells[0].line !== (next.v0 < home.v0 ? next.top : next.bottom)) return;
          const middle = chain.flatMap((way) => way.cells);
          for (const x of shapes(a)) for (const y of shapes(b)) add('return', kind === 'daisy' ? 'daisy' : 'leapfrog', [...x, ...middle, ...y]);
        });
      }
    }
  });
  return out;
}

const finders = new WeakMap();
const finderFor = (tables) => {
  if (!finders.has(tables)) finders.set(tables, bridgeFinder(tables));
  return finders.get(tables);
};
const SAME_END = 3;   // metres of extension that choose the other end of a table for + (automatic joining)

/**
 * The modules of `tables` that `ok` lets in, read as one virtual table: every
 * way to wire them as one string, found once and asked by + and −.
 * `around`: every table of the plan, for the extension cables to go round.
 */
function virtualTable(tables, ok, around) {
  const entries = tables.map((table) => ({ table, slots: table.modules.flatMap((module, slot) => (ok(table.id, slot) ? [slot] : [])) }))
    .filter(({ slots }) => slots.length);
  if (!entries.length) return null;
  // the axes come from one table whatever the order they were picked in
  const axes = tableAxes([...tables].sort((a, b) => a.id.localeCompare(b.id))[0].corners);
  const blocks = rowBlocks(entries, axes), cells = new Map();
  for (const { lines } of blocks) for (const line of lines) for (const cell of line) { cell.id = cells.size; cells.set(refKey(cell.ref), cell); }
  const us = [...cells.values()].map(({ u }) => u);
  const span = Math.max(...us) - Math.min(...us);
  const find = finderFor(around || tables);
  let routes = null, starts = null;
  const all = () => {
    if (!routes) {
      routes = candidates(blocks);
      starts = new Map();
      for (const route of routes) {
        const key = refKey(route.cells[0].ref);
        if (!starts.has(key)) starts.set(key, []);
        starts.get(key).push(route);
      }
    }
    return routes;
  };
  const from = (plus) => { all(); return starts.get(refKey(plus)) || []; };
  const score = (route) => {
    if (!route.score) {
      const bridges = [];
      let turns = 0;
      route.cells.forEach((cell, i) => {
        if (!i) return;
        const prev = route.cells[i - 1], bridge = find(prev.ref, cell.ref);
        if (bridge) bridges.push(bridge);
        else if (prev.line !== cell.line) turns++;
      });
      route.score = { bridges, turns, metres: bridges.reduce((sum, { metres }) => sum + metres, 0) };
    }
    return route.score;
  };
  const before = (x, y) => (x.tableId !== y.tableId ? x.tableId.localeCompare(y.tableId) : x.slot - y.slot);
  /** A fixed order of routes with the same ends, read from the lower end, so − to + is + to − reversed. */
  const order = (a, b) => {
    const n = a.cells.length, flip = before(a.cells[0].ref, a.cells[n - 1].ref) > 0;
    for (let k = 0; k < n; k++) {
      const i = flip ? n - 1 - k : k, x = a.cells[i].ref, y = b.cells[i].ref;
      if (x.tableId !== y.tableId) return x.tableId.localeCompare(y.tableId);
      if (x.slot !== y.slot) return x.slot - y.slot;
    }
    return 0;
  };
  /** Fewer extensions, then shorter ones, then fewer changes of line, then a fixed order. */
  const rank = (a, b) => {
    const p = score(a), q = score(b);
    return (p.bridges.length - q.bridges.length) || (Math.abs(p.metres - q.metres) > 1e-6 ? p.metres - q.metres : 0)
      || (p.turns - q.turns) || order(a, b);
  };
  const best = (list, style) => [...list].sort((a, b) => (Number(a.style !== style) - Number(b.style !== style)) || rank(a, b))[0] || null;
  const result = (route) => {
    const { bridges, metres } = score(route), ends = [route.cells[0], route.cells.at(-1)];
    return {
      modules: route.cells.map(({ ref }) => ref), wiring: route.wiring, style: route.style,
      extensions: bridges.length, metres, bridges, farEnd: span > EPS && Math.abs(ends[0].u - ends[1].u) > span / 2,
    };
  };
  const ends = (list) => [...new Map(list.map(({ cells }) => [refKey(cells.at(-1).ref), cells.at(-1).ref])).values()];
  return {
    count: cells.size, blocks,
    has: (ref) => cells.has(refKey(ref)),
    /** Where + may go: the corners of the virtual table and the modules beside them. */
    plus: () => ends(all().map((route) => ({ cells: [route.cells.at(-1)] }))),
    /** Where − may go once + is set. */
    minus: (plus) => ends(from(plus)),
    /** The string from + to −, the wiring of the toggle first; null where none ends there. */
    string(plus, minus, style = 'leapfrog') {
      const key = refKey(minus), route = best(from(plus).filter(({ cells }) => refKey(cells.at(-1).ref) === key), style);
      return route && result(route);
    },
    /** Automatic joining: + on the back line of the back block, at the end with the shorter extensions (the right end when they differ by less than SAME_END); − as the wiring has it. */
    standard(style) {
      const wiring = style === 'leapfrog' ? 'leapfrog' : 'daisy';
      const back = blocks.reduce((a, b) => (b.v0 > a.v0 + ROW_OFFSET || (Math.abs(b.v0 - a.v0) < ROW_OFFSET && b.u1 > a.u1) ? b : a));
      const line = back.lines.at(-1);
      const options = [line.at(-1), line[0]].map((cell) => best(from(cell.ref).filter((route) => route.wiring === wiring), style));
      const [right, left] = options;
      let route = right && left ? (score(left).metres < score(right).metres - SAME_END ? left : right) : right || left;
      route ||= best(all(), style);
      return route && result(route);
    },
  };
}

/** The modules of one table that are live and free. */
const freeOf = (table, ok) => table.modules.reduce((n, _, slot) => n + (ok(table.id, slot) ? 1 : 0), 0);

/**
 * The tables as one virtual table (the «Ένωση τραπεζιών» tool): the live, free
 * modules of all of them, wired as one string from the + and − the user clicks.
 * @returns {null | {count:number, has:Function, plus:Function, minus:Function, string:Function}}
 */
export function joinedTables({ tables, live = () => true, free = () => true, around }) {
  return virtualTable(tables, (id, slot) => live(id, slot) && free(id, slot), around);
}

/**
 * The String tool once + is clicked. Its virtual table is the row the + is on
 * (tables up to a metre apart) when its free modules do not exceed `size`, else
 * the + table alone when it holds exactly `size`; − picks the wiring there. Any
 * other case, or a − that no whole wiring ends at, goes by the line rules of
 * stringFromTerminals.
 * @returns {{error:string} | {whole:boolean, minus:() => object[], string:(minus:object, style:string) => object}}
 */
export function stringPlan({ tables, plus, size, live = () => true, free = () => true, around }) {
  const table = tables.find(({ id }) => id === plus.tableId);
  if (!table?.modules[plus.slot]) return { error: 'missing' };
  const ok = (id, slot) => live(id, slot) && free(id, slot);
  if (!ok(plus.tableId, plus.slot)) return { error: 'taken' };
  const row = rowOf(tables, table);
  let whole = null;
  if (row.tables.reduce((n, tb) => n + freeOf(tb, ok), 0) <= size) whole = virtualTable(row.tables, ok, around);
  else if (freeOf(table, ok) === size) whole = virtualTable([table], ok, around);
  if (whole && !whole.minus(plus).length) whole = null;
  const find = finderFor(around || tables);
  const byLines = (minus) => {
    const r = stringFromTerminals({ tables, plus, minus, size, free: ok });
    if (r.error) return r;
    const bridges = r.modules.slice(1).map((ref, i) => find(r.modules[i], ref)).filter(Boolean);
    const us = r.modules.map((ref) => { const tb = tables.find(({ id }) => id === ref.tableId); return dot(centre(tb.modules[ref.slot].corners), tableAxes(table.corners).d); });
    const spread = Math.max(...us) - Math.min(...us);
    return {
      ...r, style: r.wiring === 'leapfrog' ? 'leapfrog' : 'daisy', extensions: bridges.length, bridges,
      metres: bridges.reduce((sum, { metres }) => sum + metres, 0), farEnd: spread > EPS && Math.abs(us[0] - us.at(-1)) > spread / 2,
    };
  };
  /** The − cells that give a string by the line rules: beside +, `size` along its line, in its column. */
  const lineMinus = () => {
    const lines = rowLines(row);
    let p = null;
    lines.forEach((line, l) => { const i = line.findIndex((ref) => same(ref, plus)); if (i >= 0) p = [l, i]; });
    if (!p) return [];
    const probes = [p[1] - 1, p[1] + 1, p[1] - size + 1, p[1] + size - 1].map((i) => lines[p[0]][i]);
    lines.forEach((line, l) => { if (l !== p[0]) probes.push(line[p[1]]); });
    const found = probes.filter((ref) => ref && ok(ref.tableId, ref.slot)).map((ref) => [ref, byLines(ref)]).filter(([, r]) => !r.error);
    const full = found.filter(([, r]) => !r.short);
    return [...new Map((full.length ? full : found).map(([ref]) => [refKey(ref), ref])).values()];
  };
  return {
    whole: Boolean(whole),
    minus: () => (whole ? whole.minus(plus) : lineMinus()),
    string(minus, style = 'leapfrog') {
      if (same(plus, minus)) return { error: 'same' };
      const found = whole?.string(plus, minus, style);
      if (found) return { ...found, short: found.modules.length < size };
      const r = byLines(minus);
      return r.error && whole ? { error: 'minus' } : r;
    },
  };
}

/** One string on the tables from + to − (tests and simple callers): the result, or { error: 'plus' | 'minus' | 'count' }. */
export function stringOnTables({ tables, plus, minus, size, wiring = 'leapfrog', live = () => true, free = () => true, around }) {
  const v = joinedTables({ tables, live, free, around });
  if (!v || (size && v.count > size)) return { error: 'count' };
  if (!v.minus(plus).length) return { error: 'plus' };
  return v.string(plus, minus, wiring) || { error: 'minus' };
}

/** Where − may go on the tables once + is set. */
export function minusOptions({ tables, plus, live = () => true, free = () => true, around }) {
  return joinedTables({ tables, live, free, around })?.minus(plus) || [];
}

/* ── one string from whole tables (automatic joining) ─────────────────── */

/**
 * One series string from all the live modules of the selected tables, as the
 * automatic joining makes it: + on the back line of the back table; 'daisy'
 * runs on through every line, 'leapfrog' comes back with − beside +.
 */
export function stringFromTables({ tables, size, wiring = 'daisy', live = () => true, free = () => true, around }) {
  const entries = tables.map((table) => ({
    table, slots: table.modules.flatMap((module, slot) => live(table.id, slot) ? [slot] : []),
  }));
  const count = entries.reduce((sum, { slots }) => sum + slots.length, 0);
  if (entries.length < 2 || entries.some(({ slots }) => !slots.length)) return { error: 'tables' };
  if (count !== size || count < 2 || count > 200) return { error: 'count', count };
  if (entries.some(({ table, slots }) => slots.some((slot) => !free(table.id, slot)))) return { error: 'taken' };
  return virtualTable(tables, live, around).standard(wiring);
}

/** Why `table` cannot join the `picked` ones: 'angle' (not parallel), 'far' (over `reach` metres from all of them), or null. */
export function joinProblem(picked, table, reach = 25) {
  if (!picked.length) return null;
  if (!picked.every((other) => parallel(other, table))) return 'angle';
  const axes = tableAxes(table.corners), own = boundsOf(table.corners, axes);
  return picked.some((other) => {
    const b = boundsOf(other.corners, axes);
    return Math.hypot(Math.max(0, b.u0 - own.u1, own.u0 - b.u1), Math.max(0, b.v0 - own.v1, own.v0 - b.v1)) <= reach;
  }) ? null : 'far';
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
      // the next module of the row, or the one after it as in leapfrog: ordinary module leads,
      // also over a one-column table in between (continuous rows), when no gap on the way is wider than ROW_GAP
      if (Math.abs(A.v0 - B.v0) < ROW_OFFSET) {
        const between = boxes.filter((box) => box !== A && box !== B && Math.abs(box.v0 - A.v0) < ROW_OFFSET
          && box.u0 > left.u1 - EPS && box.u1 < right.u0 + EPS).sort((a, b) => a.u0 - b.u0);
        const chain = [left, ...between, right];
        const gaps = chain.slice(1).map((box, i) => box.u0 - chain[i].u1);
        const widest = Math.max(...gaps);
        if (widest < ROW_GAP + EPS && mr.u0 - ml.u1 < widest + 1.4 * width) return null;
      }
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
