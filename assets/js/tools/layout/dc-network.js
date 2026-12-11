/**
 * DC cable corridors in local metres. Home runs leave a table at the aisle
 * centreline beside it, follow the aisles between the table rows to the row
 * ends, cross the rows there and use the inverter axis and the drawn trenches
 * as main corridors. Wide gaps inside a row (roads, keep-out zones) also cross
 * it. No corridor crosses a table footprint.
 *
 * The work is done in a (u, v) frame: u along the table rows, v across them
 * (front to back). Tables are boxes in that frame.
 */
const EPS = 1e-6;
const SAME_BAND = 0.02;     // m, tables of one row share their front and back edges
const MAX_AISLE = 8;        // m, a wider gap gets a corridor along each table row
const MIN_CROSSING = 1;     // m, the narrowest gap inside a row that a home run crosses
const MAX_EXTENSION = 150;  // m of open ground bridged from the end of a corridor
const CELL = 16;            // m, spatial index cell
const SHRINK = 1e-3;        // m, a corridor may touch a table edge but not enter the table
const ALIGN = 0.3;          // m, corridors closer than this across rows become one straight line

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const cellOf = (x) => Math.floor(x / CELL);

/** A table's outline, or its modules' corners when the table has none. */
const outline = (table) => (table.corners?.length >= 4 ? table.corners : table.modules.flatMap(({ corners }) => corners));

function tableFrame(tables) {
  const corners = tables.map(outline).find((points) => points.length >= 4);
  let tx = 1, ty = 0;
  if (corners) {
    const dx = corners[1][0] - corners[0][0], dy = corners[1][1] - corners[0][1], length = Math.hypot(dx, dy);
    if (length > EPS) { tx = dx / length; ty = dy / length; }
  }
  return {
    toUV: ([x, y]) => [x * tx + y * ty, y * tx - x * ty],
    toXY: ([u, v]) => [u * tx - v * ty, u * ty + v * tx],
  };
}

function boxOf(points) {
  let U1 = Infinity, U2 = -Infinity, V1 = Infinity, V2 = -Infinity;
  for (const [u, v] of points) {
    U1 = Math.min(U1, u); U2 = Math.max(U2, u);
    V1 = Math.min(V1, v); V2 = Math.max(V2, v);
  }
  return { U1, U2, V1, V2 };
}

/** Uniform grid of items with a bounding box. */
function grid() {
  const cells = new Map();
  return {
    add(item, U1, V1, U2, V2) {
      for (let i = cellOf(U1); i <= cellOf(U2); i++) for (let j = cellOf(V1); j <= cellOf(V2); j++) {
        const key = i * 1e6 + j;
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(item);
      }
    },
    query(U1, V1, U2, V2) {
      const found = new Set();
      for (let i = cellOf(U1); i <= cellOf(U2); i++) for (let j = cellOf(V1); j <= cellOf(V2); j++) {
        for (const item of cells.get(i * 1e6 + j) || []) found.add(item);
      }
      return found;
    },
    cells,
  };
}

/** Parameter interval in which segment p + s·d (0 ≤ s ≤ length) lies strictly inside a box. */
function insideBox(p, d, length, box) {
  let lo = 0, hi = length;
  const bounds = [[p[0], d[0], box.U1 + SHRINK, box.U2 - SHRINK], [p[1], d[1], box.V1 + SHRINK, box.V2 - SHRINK]];
  for (const [start, step, min, max] of bounds) {
    if (Math.abs(step) < 1e-12) {
      if (start <= min || start >= max) return null;
      continue;
    }
    let a = (min - start) / step, b = (max - start) / step;
    if (a > b) [a, b] = [b, a];
    lo = Math.max(lo, a);
    hi = Math.min(hi, b);
    if (lo >= hi) return null;
  }
  return [lo, hi];
}

function segment(a, b, kind, width) {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return { a, b, kind, width, length, d: [(b[0] - a[0]) / length, (b[1] - a[1]) / length] };
}

const pointOn = (line, t) => [line.a[0] + line.d[0] * t, line.a[1] + line.d[1] * t];

/** Group the tables into rows (bands) with the same front and back edges. */
function tableBands(boxes) {
  const sorted = [...boxes].sort((a, b) => a.V1 - b.V1 || a.V2 - b.V2 || a.U1 - b.U1);
  const bands = [];
  for (const box of sorted) {
    const band = bands.find((item) => Math.abs(item.V1 - box.V1) <= SAME_BAND && Math.abs(item.V2 - box.V2) <= SAME_BAND);
    if (band) band.tables.push(box);
    else bands.push({ V1: box.V1, V2: box.V2, tables: [box] });
  }
  for (const band of bands) {
    band.tables.sort((a, b) => a.U1 - b.U1);
    band.tables.forEach((box, i) => {
      box.band = band;
      box.left = i ? box.U1 - band.tables[i - 1].U2 : Infinity;
      box.right = i + 1 < band.tables.length ? band.tables[i + 1].U1 - box.U2 : Infinity;
    });
  }
  return bands;
}

/** First table of a band whose u-range overlaps [U1, U2]. */
function overlapsU(band, U1, U2) {
  const { tables } = band;
  let low = 0, high = tables.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (tables[mid].U2 <= U1 + SAME_BAND) low = mid + 1;
    else high = mid;
  }
  return low < tables.length && tables[low].U1 < U2 - SAME_BAND;
}

/** The facing row in front of (dir −1) or behind (dir +1) a table, within aisle reach. */
function facing(box, byFront, byBack, dir) {
  const { band } = box;
  if (dir < 0) {
    let low = 0, high = byBack.length;
    while (low < high) { const mid = (low + high) >> 1; if (byBack[mid].V2 <= band.V1 + SAME_BAND) low = mid + 1; else high = mid; }
    for (let j = low - 1; j >= 0 && band.V1 - byBack[j].V2 <= MAX_AISLE; j--) {
      if (byBack[j] !== band && overlapsU(byBack[j], box.U1, box.U2)) return byBack[j];
    }
  } else {
    let low = 0, high = byFront.length;
    while (low < high) { const mid = (low + high) >> 1; if (byFront[mid].V1 < band.V2 - SAME_BAND) low = mid + 1; else high = mid; }
    for (let j = low; j < byFront.length && byFront[j].V1 - band.V2 <= MAX_AISLE; j++) {
      if (byFront[j] !== band && overlapsU(byFront[j], box.U1, box.U2)) return byFront[j];
    }
  }
  return null;
}

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[sorted.length >> 1];
}

/** Stack rows of each table: modules with the same centre across the row. */
function moduleRows(table, box, frame) {
  const items = table.modules.map((module) => {
    const mbox = boxOf(module.corners.map(frame.toUV));
    return { module, u: (mbox.U1 + mbox.U2) / 2, v: (mbox.V1 + mbox.V2) / 2 };
  });
  const levels = [];
  for (const { v } of [...items].sort((a, b) => a.v - b.v)) {
    if (!levels.length || v - levels.at(-1) > 0.05) levels.push(v);
  }
  return items.map((item) => {
    let stack = 0;
    while (stack + 1 < levels.length && item.v > (levels[stack] + levels[stack + 1]) / 2) stack++;
    return { ...item, stack, stacks: levels.length, box };
  });
}

/** Items whose position lies within ALIGN of the first of their group, in groups of two or more. */
function snapGroups(items, position) {
  const sorted = [...items].sort((a, b) => position(a) - position(b));
  const groups = [];
  let group = [];
  for (const item of sorted) {
    if (group.length && position(item) - position(group[0]) > ALIGN) {
      if (group.length > 1) groups.push(group);
      group = [];
    }
    group.push(item);
  }
  if (group.length > 1) groups.push(group);
  return groups;
}

/** Static network of a layout, cached per table list, axis and trenches. */
function buildNetwork(tables, axis, trenches) {
  const frame = tableFrame(tables);
  const boxes = tables.map((table) => ({ ...boxOf(outline(table).map(frame.toUV)), id: table.id }));
  const obstacles = grid();
  boxes.forEach((box) => obstacles.add(box, box.U1, box.V1, box.U2, box.V2));
  const bands = tableBands(boxes);
  const byFront = [...bands].sort((a, b) => a.V1 - b.V1);
  const byBack = [...bands].sort((a, b) => a.V2 - b.V2);
  for (const box of boxes) {
    box.front = facing(box, byFront, byBack, -1);
    box.back = facing(box, byFront, byBack, 1);
  }
  const gaps = boxes.filter(({ front }) => front).map(({ band, front }) => band.V1 - front.V2).filter((gap) => gap > 0.05);
  const typical = median(gaps);
  const clearance = typical ? clamp(typical / 2, 0.4, 1) : 1;
  const lane = typical ? clamp(typical / 7, 0.05, 0.25) : 0.25;

  // Aisle centrelines: shared by the two facing rows, or a perimeter corridor.
  const aisles = new Map();
  const aisle = (v, width, U1, U2) => {
    if (!aisles.has(v)) aisles.set(v, { v, width, spans: [] });
    const item = aisles.get(v);
    item.width = Math.min(item.width, width);
    item.spans.push([U1, U2]);
    return item;
  };
  for (const box of boxes) {
    const { band, front, back } = box;
    box.frontAisle = front
      ? aisle((front.V2 + band.V1) / 2, band.V1 - front.V2, box.U1 - clearance, box.U2 + clearance)
      : aisle(band.V1 - clearance, 2 * clearance, box.U1 - clearance, box.U2 + clearance);
    box.backAisle = back
      ? aisle((band.V2 + back.V1) / 2, back.V1 - band.V2, box.U1 - clearance, box.U2 + clearance)
      : aisle(band.V2 + clearance, 2 * clearance, box.U1 - clearance, box.U2 + clearance);
  }

  const lines = [];
  const clipped = (a, b, kind, width, onPiece = () => {}) => {
    const line = segment(a, b, kind, width);
    if (!(line.length > EPS)) return;
    const blocked = [];
    const candidates = obstacles.query(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1]));
    for (const box of candidates) {
      const hit = insideBox(a, line.d, line.length, box);
      if (hit) blocked.push(hit);
    }
    blocked.sort((x, y) => x[0] - y[0]);
    let start = 0;
    const pieces = [];
    for (const [lo, hi] of [...blocked, [line.length, line.length]]) {
      if (lo - start > 1e-3) pieces.push([start, lo]);
      start = Math.max(start, hi);
    }
    for (const [s, e] of pieces) {
      const piece = segment(pointOn(line, s), pointOn(line, e), kind, width);
      piece.open = [s <= EPS, e >= line.length - EPS];
      lines.push(piece);
      onPiece(piece);
    }
  };

  // An aisle with the inverter axis or a trench running along it inside its gap
  // follows that line: the cables there run in one corridor, not side by side.
  const along = [axis, ...(trenches || [])].flatMap((line) => (line || []).slice(1)
    .map((point, i) => [frame.toUV(line[i]), frame.toUV(point)]))
    .filter(([a, b]) => Math.abs(a[1] - b[1]) < 1e-3 && Math.abs(a[0] - b[0]) > EPS);
  for (const item of aisles.values()) {
    const U1 = Math.min(...item.spans.map(([u]) => u)), U2 = Math.max(...item.spans.map(([, u]) => u));
    const main = along.find(([a, b]) => Math.abs(a[1] - item.v) < item.width / 2 - SHRINK
      && Math.min(Math.max(a[0], b[0]), U2) - Math.max(Math.min(a[0], b[0]), U1) > EPS);
    if (main) item.v = main[0][1];
  }
  // Aisles a few centimetres apart (rows whose edges differ slightly) run on one line.
  for (const group of snapGroups([...aisles.values()], ({ v }) => v)) {
    const v = group.reduce((sum, item) => sum + item.v, 0) / group.length;
    for (const item of group) item.v = v;
  }
  for (const item of aisles.values()) {
    const spans = item.spans.sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const span of spans) {
      if (merged.length && span[0] <= merged.at(-1)[1] + EPS) merged.at(-1)[1] = Math.max(merged.at(-1)[1], span[1]);
      else merged.push([...span]);
    }
    for (const [U1, U2] of merged) clipped([U1, item.v], [U2, item.v], 'aisle', item.width);
  }

  // Row crossings at the row ends and through wide gaps inside a row. Row ends a
  // few centimetres apart from one row to the next cross on one straight line:
  // outwards for the ends of rows, in between when ends and starts meet.
  const crossings = [];
  const crossing = (u, box, side, width = 2 * clearance) => crossings.push({ u, box, side, width });
  for (const band of bands) {
    band.tables.forEach((box, i) => {
      if (!i) crossing(box.U1 - clearance, box, -1);
      const gap = box.right;
      if (gap === Infinity) crossing(box.U2 + clearance, box, 1);
      else if (gap >= 2 * clearance) {
        crossing(box.U2 + clearance, box, 1);
        crossing(band.tables[i + 1].U1 - clearance, band.tables[i + 1], -1);
      } else if (gap >= MIN_CROSSING) crossing((box.U2 + band.tables[i + 1].U1) / 2, box, 0, gap);
    });
  }
  for (const group of snapGroups(crossings.filter(({ side }) => side), ({ u }) => u)) {
    const sides = new Set(group.map(({ side }) => side));
    const us = group.map(({ u }) => u);
    const u = sides.size > 1 ? us.reduce((a, b) => a + b, 0) / us.length : sides.has(1) ? Math.max(...us) : Math.min(...us);
    for (const item of group) item.u = u;
  }
  // A crossing beside the inverter axis or a trench running the same way, within
  // its own corridor width, runs on that line: one corridor, not two side by side.
  const mains = [axis, ...(trenches || [])].flatMap((line) => (line || []).slice(1)
    .map((point, i) => [frame.toUV(line[i]), frame.toUV(point)]))
    .filter(([a, b]) => Math.abs(a[0] - b[0]) < 1e-3 && Math.abs(a[1] - b[1]) > EPS);
  for (const item of crossings) {
    const lo = Math.min(item.box.frontAisle.v, item.box.backAisle.v), hi = Math.max(item.box.frontAisle.v, item.box.backAisle.v);
    const main = mains.find(([a, b]) => Math.abs(a[0] - item.u) < item.width / 2
      && Math.min(Math.max(a[1], b[1]), hi) - Math.max(Math.min(a[1], b[1]), lo) > EPS);
    if (!main) continue;
    // Only where the line stays clear of the tables along the whole crossing.
    const a = [main[0][0], lo], d = [0, 1];
    const blocked = [...obstacles.query(a[0], lo, a[0], hi)].some((box) => insideBox(a, d, hi - lo, box));
    if (!blocked) item.u = main[0][0];
  }
  for (const { u, box, width } of crossings) clipped([u, box.frontAisle.v], [u, box.backAisle.v], 'crossing', width);

  const axisLines = [];
  // The inverter line (a polyline): every segment; only its two ends are open for extensions.
  for (let i = 1; i < (axis?.length || 0); i++) {
    clipped(frame.toUV(axis[i - 1]), frame.toUV(axis[i]), 'axis', 2 * clearance, (piece) => {
      piece.open = [piece.open[0] && i === 1, piece.open[1] && i === axis.length - 1];
      axisLines.push(piece);
    });
  }
  for (const trench of trenches || []) {
    for (let i = 1; i < (trench?.length || 0); i++) clipped(frame.toUV(trench[i - 1]), frame.toUV(trench[i]), 'trench', 2 * clearance);
  }

  const index = grid();
  lines.forEach((line, i) => index.add(i, Math.min(line.a[0], line.b[0]), Math.min(line.a[1], line.b[1]),
    Math.max(line.a[0], line.b[0]), Math.max(line.a[1], line.b[1])));
  extendCorridors(lines, index, obstacles);
  const nodes = intersect(lines, index);
  /** Whether the straight segment p–q enters a table. */
  const crosses = (p, q) => {
    const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (!(length > EPS)) return false;
    const d = [(q[0] - p[0]) / length, (q[1] - p[1]) / length];
    for (const box of obstacles.query(Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1]))) {
      if (insideBox(p, d, length, box)) return true;
    }
    return false;
  };
  /** Whether a point lies on a table (its edge included). */
  const onTable = ([u, v]) => [...obstacles.query(u, v, u, v)]
    .some((box) => u >= box.U1 - 0.01 && u <= box.U2 + 0.01 && v >= box.V1 - 0.01 && v <= box.V2 + 0.01);
  return { frame, boxes, lines, nodes, clearance, lane, axisLines, index, crosses, onTable };
}

/** Distance along a ray to a segment: −1 when it misses, 0 when it already runs along the ray. */
function rayHit(p, d, line) {
  const r = line.d, length = line.length;
  const denom = d[0] * r[1] - d[1] * r[0];
  const qx = line.a[0] - p[0], qy = line.a[1] - p[1];
  if (Math.abs(denom) < 1e-12) {
    if (Math.abs(qx * d[1] - qy * d[0]) > EPS) return -1;
    const s1 = qx * d[0] + qy * d[1];
    const s2 = s1 + length * (r[0] * d[0] + r[1] * d[1]);
    // A collinear corridor that already continues from the ray start covers it.
    if (Math.min(s1, s2) <= EPS && Math.max(s1, s2) > EPS) return 0;
    const near = Math.min(s1, s2);
    return near > EPS ? near : -1;
  }
  const s = (qx * r[1] - qy * r[0]) / denom;
  const t = (qx * d[1] - qy * d[0]) / denom;
  return s > EPS && t >= -EPS && t <= length + EPS ? s : -1;
}

/**
 * Bridge open corridor ends to the next corridor ahead across free ground. An
 * inverter axis or a trench that stops short of the corridors also joins the
 * nearest one beside its free end (along the table frame).
 */
function extendCorridors(lines, index, obstacles) {
  const count = lines.length;
  const added = [];
  const reachOf = (i, p, d) => {
    const q = [p[0] + d[0] * MAX_EXTENSION, p[1] + d[1] * MAX_EXTENSION];
    const U1 = Math.min(p[0], q[0]), V1 = Math.min(p[1], q[1]), U2 = Math.max(p[0], q[0]), V2 = Math.max(p[1], q[1]);
    let reach = MAX_EXTENSION + EPS;
    for (const box of obstacles.query(U1, V1, U2, V2)) {
      const hit = insideBox(p, d, MAX_EXTENSION, box);
      if (hit) reach = Math.min(reach, Math.max(0, hit[0]));
    }
    let best = Infinity;
    for (const j of index.query(U1, V1, U2, V2)) {
      if (j === i) continue;
      const s = rayHit(p, d, lines[j]);
      if (s >= 0 && s < best) best = s;
    }
    return best > EPS && best < reach ? best : 0;
  };
  const extend = (p, d, best, width) => {
    const extension = segment(p, [p[0] + d[0] * best, p[1] + d[1] * best], 'link', width);
    extension.open = [false, false];
    added.push(extension);
  };
  for (let i = 0; i < count; i++) {
    const line = lines[i];
    const fixed = line.kind === 'axis' || line.kind === 'trench';
    for (const end of [0, 1]) {
      if ((fixed || line.kind === 'aisle') && !line.open[end]) continue;
      const p = end ? line.b : line.a, d = end ? line.d : [-line.d[0], -line.d[1]];
      const best = reachOf(i, p, d);
      if (best) extend(p, d, best, line.width);
      if (!fixed) continue;
      let side = null;
      for (const ray of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (Math.abs(ray[0] * line.d[0] + ray[1] * line.d[1]) > 0.999) continue;
        const s = reachOf(i, p, ray);
        if (s && (!side || s < side.s)) side = { ray, s };
      }
      if (side && (!best || side.s < best)) extend(p, side.ray, side.s, line.width);
    }
  }
  for (const line of added) {
    index.add(lines.length, Math.min(line.a[0], line.b[0]), Math.min(line.a[1], line.b[1]),
      Math.max(line.a[0], line.b[0]), Math.max(line.a[1], line.b[1]));
    lines.push(line);
  }
}

/** Nodes at line ends and crossings; coincident nodes are merged. */
function intersect(lines, index) {
  const xs = [], ys = [], parent = [];
  const make = ([x, y]) => { xs.push(x); ys.push(y); parent.push(parent.length); return parent.length - 1; };
  const find = (n) => { while (parent[n] !== n) { parent[n] = parent[parent[n]]; n = parent[n]; } return n; };
  for (const line of lines) line.entries = [];
  const nodeOn = (line, t) => {
    t = clamp(t, 0, line.length);
    for (const entry of line.entries) if (Math.abs(entry.t - t) <= EPS * 10) return entry.node;
    const node = make(pointOn(line, t));
    line.entries.push({ t, node });
    return node;
  };
  const union = (a, b) => { a = find(a); b = find(b); if (a !== b) parent[b] = a; };
  for (const line of lines) { nodeOn(line, 0); nodeOn(line, line.length); }
  const tested = new Set();
  for (const items of index.cells.values()) {
    for (let x = 0; x < items.length; x++) for (let y = x + 1; y < items.length; y++) {
      const i = Math.min(items[x], items[y]), j = Math.max(items[x], items[y]);
      const key = i * lines.length + j;
      if (tested.has(key)) continue;
      tested.add(key);
      for (const [ti, tj] of crossings(lines[i], lines[j])) union(nodeOn(lines[i], ti), nodeOn(lines[j], tj));
    }
  }
  return { xs, ys, parent, find, count: () => parent.length };
}

/** Parameters (metres along each line) where two segments meet. */
function crossings(A, B) {
  const r = A.d, w = B.d;
  const denom = r[0] * w[1] - r[1] * w[0];
  const qx = B.a[0] - A.a[0], qy = B.a[1] - A.a[1];
  const tol = EPS * 10;
  if (Math.abs(denom) < 1e-12) {
    if (Math.abs(qx * r[1] - qy * r[0]) > tol) return [];
    // Collinear: each end that lies on the other segment.
    const along = (p, line) => (p[0] - line.a[0]) * line.d[0] + (p[1] - line.a[1]) * line.d[1];
    const out = [];
    for (const [p, tB] of [[B.a, 0], [B.b, B.length]]) {
      const t = along(p, A);
      if (t >= -tol && t <= A.length + tol) out.push([t, tB]);
    }
    for (const [p, tA] of [[A.a, 0], [A.b, A.length]]) {
      const t = along(p, B);
      if (t >= -tol && t <= B.length + tol) out.push([tA, t]);
    }
    return out;
  }
  const s = (qx * w[1] - qy * w[0]) / denom;
  const t = (qx * r[1] - qy * r[0]) / denom;
  return s >= -tol && s <= A.length + tol && t >= -tol && t <= B.length + tol ? [[s, t]] : [];
}

const cache = new WeakMap();

/**
 * The corridor network of a list of tables (local metres), with the inverter
 * axis and trenches. Cached per table list for the last few axis and trench
 * sets, so that moving an inverter does not rebuild it.
 */
export function corridorNetwork({ tables, axis = null, trenches = [] }) {
  const key = JSON.stringify([axis, trenches]);
  let entries = cache.get(tables);
  if (!entries) { entries = new Map(); cache.set(tables, entries); }
  if (entries.has(key)) return entries.get(key);
  const network = createNetwork(tables, axis, trenches);
  entries.set(key, network);
  if (entries.size > 4) entries.delete(entries.keys().next().value);
  return network;
}

function createNetwork(tables, axis, trenches) {
  const base = buildNetwork(tables, axis, trenches);
  const { frame, boxes, lines, lane, clearance } = base;
  const modules = new Map();
  tables.forEach((table, i) => {
    for (const item of moduleRows(table, boxes[i], frame)) modules.set(item.module.key, item);
  });

  /**
   * Where a cable leaving a table at u (lane v) meets the network on its way
   * across to the aisle at v = aisle: the first corridor it crosses, usually
   * the aisle centreline itself. { line, t, gap } or null.
   */
  function exitAt(u, v, aisle) {
    const length = Math.abs(aisle - v);
    if (!(length > EPS)) return null;
    const p = [u, v], d = [0, Math.sign(aisle - v)];
    let best = null;
    for (const i of base.index.query(u, Math.min(v, aisle), u, Math.max(v, aisle))) {
      const line = lines[i];
      const gap = rayHit(p, d, line);
      if (gap <= 0 || gap > length + EPS || (best && gap >= best.gap)) continue;
      const at = [u, v + d[1] * gap];
      best = { line, t: clamp((at[0] - line.a[0]) * line.d[0] + (at[1] - line.a[1]) * line.d[1], 0, line.length), gap };
    }
    return best;
  }

  /**
   * The nearest points of the nearest corridor lines that a straight stub
   * reaches without entering a table; the nearest point at all when no such
   * stub exists (a point inside a table).
   */
  function nearest(point, count = 3) {
    const found = [];
    for (const line of lines) {
      const t = clamp((point[0] - line.a[0]) * line.d[0] + (point[1] - line.a[1]) * line.d[1], 0, line.length);
      const [x, y] = pointOn(line, t);
      found.push({ line, t, gap: Math.hypot(point[0] - x, point[1] - y), at: [x, y] });
    }
    found.sort((a, b) => a.gap - b.gap);
    const free = [];
    for (const hit of found.slice(0, 4 * count)) {
      if (free.length === count) break;
      if (!base.crosses(point, hit.at)) free.push(hit);
    }
    return (free.length ? free : found.slice(0, 1)).map(({ at, ...hit }) => hit);
  }

  return {
    frame, lane, clearance, lines, axisLines: base.axisLines,
    module: (key) => modules.get(key),
    exitAt, nearest, crosses: base.crosses, onTable: base.onTable,
    graph: (attachments) => buildGraph(base, attachments),
  };
}

/** Routable graph with the given attachment points as extra nodes. */
function buildGraph(base, attachments) {
  const { lines, nodes } = base;
  const xs = [...nodes.xs], ys = [...nodes.ys];
  const extra = new Map();
  const attached = new Int32Array(attachments.length);
  attachments.forEach(({ line, t }, i) => {
    let node = -1;
    for (const entry of line.entries) if (Math.abs(entry.t - t) <= EPS * 10) { node = nodes.find(entry.node); break; }
    if (node < 0) {
      if (!extra.has(line)) extra.set(line, []);
      const list = extra.get(line);
      const same = list.find((entry) => Math.abs(entry.t - t) <= EPS * 10);
      if (same) node = same.node;
      else {
        const [x, y] = pointOn(line, t);
        node = xs.length;
        xs.push(x); ys.push(y);
        list.push({ t, node });
      }
    }
    attached[i] = node;
  });
  const from = [], to = [], length = [], width = [];
  for (const line of lines) {
    const entries = [...line.entries.map(({ t, node }) => ({ t, node: nodes.find(node) })), ...(extra.get(line) || [])]
      .sort((a, b) => a.t - b.t);
    for (let i = 1; i < entries.length; i++) {
      const a = entries[i - 1], b = entries[i];
      if (a.node === b.node) continue;
      from.push(a.node); to.push(b.node); length.push(b.t - a.t); width.push(line.width);
    }
  }
  const N = xs.length, M = from.length * 2;
  const offsets = new Int32Array(N + 1);
  for (let i = 0; i < from.length; i++) { offsets[from[i] + 1]++; offsets[to[i] + 1]++; }
  for (let i = 0; i < N; i++) offsets[i + 1] += offsets[i];
  const fill = offsets.slice(0, N);
  const arcTo = new Int32Array(M), arcFrom = new Int32Array(M), arcLength = new Float64Array(M), arcWidth = new Float64Array(M);
  for (let i = 0; i < from.length; i++) {
    for (const [a, b] of [[from[i], to[i]], [to[i], from[i]]]) {
      const k = fill[a]++;
      arcFrom[k] = a; arcTo[k] = b; arcLength[k] = length[i]; arcWidth[k] = width[i];
    }
  }
  /** Arcs that pass within `radius` of one of the points (1), for a search that avoids them. */
  const near = (points, radius) => {
    const blocked = new Uint8Array(M);
    for (let k = 0; k < M; k++) {
      const ax = xs[arcFrom[k]], ay = ys[arcFrom[k]], bx = xs[arcTo[k]], by = ys[arcTo[k]];
      const dx = bx - ax, dy = by - ay, d2 = dx * dx + dy * dy;
      for (const [px, py] of points) {
        const s = d2 > 0 ? clamp(((px - ax) * dx + (py - ay) * dy) / d2, 0, 1) : 0;
        if (Math.hypot(ax + dx * s - px, ay + dy * s - py) < radius) { blocked[k] = 1; break; }
      }
    }
    return blocked;
  };
  return {
    N, xs, ys, arcFrom, arcWidth, attached, root: nodes.find, near,
    search: (sources, targets, blocked = null) => search({ N, offsets, arcTo, arcLength }, sources, targets, blocked),
  };
}

/**
 * Dijkstra from several sources ([node, initial cost]), skipping blocked
 * arcs. Stops once every target node is settled. Returns the distances, the
 * arc used to reach each node and the source each node was reached from.
 */
function search({ N, offsets, arcTo, arcLength }, sources, targets = null, blocked = null) {
  const dist = new Float64Array(N).fill(Infinity);
  const via = new Int32Array(N).fill(-1);
  const origin = new Int32Array(N).fill(-1);
  const done = new Uint8Array(N);
  let heapCost = new Float64Array(64), heapNode = new Int32Array(64), size = 0;
  const push = (node, cost) => {
    if (size === heapCost.length) {
      const c = new Float64Array(size * 2), n = new Int32Array(size * 2);
      c.set(heapCost); n.set(heapNode); heapCost = c; heapNode = n;
    }
    let i = size++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heapCost[p] <= cost) break;
      heapCost[i] = heapCost[p]; heapNode[i] = heapNode[p]; i = p;
    }
    heapCost[i] = cost; heapNode[i] = node;
  };
  const pop = () => {
    const node = heapNode[0];
    const cost = heapCost[--size], last = heapNode[size];
    let i = 0;
    while (2 * i + 1 < size) {
      let c = 2 * i + 1;
      if (c + 1 < size && heapCost[c + 1] < heapCost[c]) c++;
      if (cost <= heapCost[c]) break;
      heapCost[i] = heapCost[c]; heapNode[i] = heapNode[c]; i = c;
    }
    heapCost[i] = cost; heapNode[i] = last;
    return node;
  };
  for (const [node, cost] of sources) {
    if (cost < dist[node]) { dist[node] = cost; origin[node] = node; push(node, cost); }
  }
  let remaining = targets ? targets.size : Infinity;
  if (targets) for (const node of targets) if (node < 0) remaining--;
  while (size && remaining > 0) {
    const node = pop();
    if (done[node]) continue;
    done[node] = 1;
    if (targets?.has(node)) remaining--;
    const base = dist[node];
    for (let k = offsets[node]; k < offsets[node + 1]; k++) {
      if (blocked?.[k]) continue;
      const next = arcTo[k], cost = base + arcLength[k];
      if (cost < dist[next] - 1e-12) { dist[next] = cost; via[next] = k; origin[next] = origin[node]; push(next, cost); }
    }
  }
  return { dist, via, origin };
}
