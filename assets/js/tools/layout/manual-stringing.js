const centre = (corners) => [
  corners.reduce((s, p) => s + p[0], 0) / corners.length,
  corners.reduce((s, p) => s + p[1], 0) / corners.length,
];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];

function tableAxes(corners) {
  const e = [corners[1][0] - corners[0][0], corners[1][1] - corners[0][1]];
  const len = Math.hypot(...e) || 1;
  const d = [e[0] / len, e[1] / len];
  return { d, n: [-d[1], d[0]] };
}

function layTable(table) {
  const { d, n } = tableAxes(table.corners);
  const spots = table.modules.map(({ corners }) => { const c = centre(corners); return { across: dot(c, n), along: dot(c, d) }; });
  const [first] = table.modules, reach = first ? first.corners.map((p) => dot(p, n)) : [0, 1];
  const step = (Math.max(...reach) - Math.min(...reach)) / 2;
  let line = -1, edge = -Infinity;
  for (const spot of [...spots].sort((a, b) => a.across - b.across)) {
    if (spot.across - edge > step) { line++; edge = spot.across; }
    spot.line = line;
  }
  return { spots, lines: line + 1 };
}
const placed = new WeakMap();
function placesOf(table) {
  if (!placed.has(table)) placed.set(table, layTable(table));
  return placed.get(table);
}

export function tableLines(table) {
  const { spots, lines } = placesOf(table), rows = Array.from({ length: lines }, () => []);
  spots.forEach(({ line }, slot) => rows[line].push(slot));
  return rows.map((row) => row.sort((a, b) => spots[a].along - spots[b].along));
}

function skipping(cells) {
  const out = [], back = [];
  cells.forEach((cell, i) => (i % 2 ? back : out).push(cell));
  return out.concat(back.reverse());
}

const ROW_GAP = 1;
const ROW_OFFSET = 0.3;
const ROW_JOINT = 0.1;
const EPS = 1e-6;
const parallel = (a, b) => dot(tableAxes(a.corners).d, tableAxes(b.corners).d) > 0.999;

function boundsOf(corners, { d, n }) {
  const us = corners.map((p) => dot(p, d)), vs = corners.map((p) => dot(p, n));
  return { u0: Math.min(...us), u1: Math.max(...us), v0: Math.min(...vs), v1: Math.max(...vs) };
}

function rowBlocks(entries, axes) {
  const blocks = [];
  const items = entries.map((entry) => ({ ...entry, ...boundsOf(entry.table.corners, axes), count: placesOf(entry.table).lines }));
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
      (lines[placesOf(table).spots[slot].line] ||= []).push({ ref: { tableId: table.id, slot }, u: dot(point, axes.d), v: dot(point, axes.n) });
    }
    return { u0: tables[0].u0, v0: tables[0].v0, id: tables[0].table.id, lines: lines.filter(Boolean).map((line) => line.sort((a, b) => a.u - b.u)) };
  }).sort((a, b) => (Math.abs(a.v0 - b.v0) > EPS ? a.v0 - b.v0 : a.u0 - b.u0) || a.id.localeCompare(b.id));
}

function blockRoutes(lines, wiring) {
  const orders = lines.length > 1 ? [lines, [...lines].reverse()] : [lines];
  const alternate = (rows, flip) => rows.flatMap((row, i) => (flip !== Boolean(i % 2) ? [...row].reverse() : row));
  if (wiring !== 'leapfrog') return orders.flatMap((rows) => [false, true].map((flip) => ({ cells: alternate(rows, flip) })));
  if (lines.length % 2 === 0) return orders.flatMap((rows) => [false, true].map((far) => ({ cells: alternate(rows, far), far })));
  return [false, true].flatMap((far) => orders.flatMap((rows) => {
    const loops = rows.map((row) => skipping(far ? [...row].reverse() : row));
    return [true, false].map((flip) => ({ cells: alternate(loops, flip), far }));
  }));
}

const SAME_END = 3;
const MAX_CHAIN_SEARCH = 4;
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

export function stringFromTables({ tables, size, wiring = 'daisy', live = () => true, free = () => true }) {
  const entries = tables.map((table) => ({
    table, slots: table.modules.flatMap((module, slot) => live(table.id, slot) ? [slot] : []),
  }));
  const count = entries.reduce((sum, { slots }) => sum + slots.length, 0);
  if (entries.length < 2 || entries.some(({ slots }) => !slots.length)) return { error: 'tables' };
  if (count !== size || count < 2 || count > 200) return { error: 'count', count };
  if (entries.some(({ table, slots }) => slots.some((slot) => !free(table.id, slot)))) return { error: 'taken' };
  const axes = tableAxes([...tables].sort((a, b) => a.id.localeCompare(b.id))[0].corners);
  const blocks = rowBlocks(entries, axes).map(({ lines }) => blockRoutes(lines, wiring));
  return { modules: shortestChain(blocks).flatMap(({ cells }) => cells.map(({ ref }) => ref)) };
}

const LANE = 0.15;
const CROSSING = 1000;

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
      if (gap < ROW_GAP + EPS && Math.abs(A.v0 - B.v0) < ROW_OFFSET && mr.u0 - ml.u1 < gap + 1.4 * width) return null;
      const between = (box) => Math.abs(box.v0 - left.v0) < ROW_JOINT && Math.abs(box.v1 - left.v1) < ROW_JOINT && box.u1 - box.u0 < 1.4 * width
        && Math.abs(box.u0 - left.u1) < ROW_JOINT && Math.abs(right.u0 - box.u1) < ROW_JOINT;
      if (Math.abs(A.v0 - B.v0) < ROW_JOINT && ml.u1 > left.u1 - EPS && mr.u0 < right.u0 + EPS && Math.abs(p[1] - q[1]) < ROW_JOINT && near.some(between)) return null;
      const middle = (left.u1 + right.u0) / 2;
      if (left.u1 - ml.u1 < 1.4 * width && mr.u0 - right.u0 < 1.4 * width) paths.push([p, [middle, p[1]], [middle, q[1]], q]);
    }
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
    if (end < 0) for (const i of tree) dead[i] = 1;
    while (end >= 0) {
      const from = parent[end], next = mate[from];
      mate[end] = from;
      mate[from] = end;
      end = next;
    }
  }
}

const EXCHANGE = 10;
const MIXED = 1000;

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
  let budget = 0;
  const exchange = (a, open, gain, chain) => {
    for (const c of near[open]) {
      const rest = gain - costOf(open, c);
      if (rest < 0.01 || budget-- < 0) return false;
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

const NEAREST = 7;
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

export function shorterLinks(items, place, near, gain = 1) {
  const pieces = [];
  const apart = (a, b) => { const p = place(a), q = place(b); return Math.hypot(p.x - q.x, p.y - q.y); };
  items.forEach((item, i) => {
    const last = items[i - 1];
    if (i && (place(last).table === place(item).table || apart(last, item) <= near)) pieces.at(-1).push(item);
    else pieces.push([item]);
  });
  if (pieces.length < 2) return items;
  const ends = pieces.map((piece) => [[piece[0], piece.at(-1)], [piece.at(-1), piece[0]]]);
  let costs = [0, 0];
  const from = [];
  for (let i = 1; i < pieces.length; i++) {
    const ways = [0, 1].map((way) => [0, 1].map((before) => costs[before] + apart(ends[i - 1][before][1], ends[i][way][0])));
    from.push(ways.map(([a, b]) => (b < a - EPS ? 1 : 0)));
    costs = ways.map(([a, b]) => Math.min(a, b));
  }
  const now = pieces.slice(1).reduce((sum, piece, i) => sum + apart(pieces[i].at(-1), piece[0]), 0);
  if (now - Math.min(...costs) <= gain) return items;
  let way = costs[1] < costs[0] - EPS ? 1 : 0;
  const out = [];
  for (let i = pieces.length - 1; i >= 0; i--) {
    out.unshift(...(way ? [...pieces[i]].reverse() : pieces[i]));
    if (i) way = from[i - 1][way];
  }
  return out;
}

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
    const step = (value) => Math.round(value * 10);
    all.sort((a, b) => step(a.v0) - step(b.v0) || a.u0 - b.u0);
    const items = all.filter(({ open }) => open);
    for (const item of items) {
      item.front = !all.some((other) => other.v1 < item.v0 + EPS && item.v0 - other.v1 < reach && other.u0 < item.u1 - EPS && other.u1 > item.u0 + EPS);
    }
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
