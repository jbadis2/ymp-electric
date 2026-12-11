/** Portable electrical plan shared by PV Sizing and PV Layout. */
import { LIMITS } from './layout/fill.js?v=__BUILD__';
import { polylineGeometry } from './layout/polyline.js?v=__BUILD__';

export const MAX_PLAN_INVERTERS = 10_000;
export const MAX_PLAN_MODULES = 1_000_000;
export const { min: MIN_PLAN_MODULE_WP, max: MAX_PLAN_MODULE_WP } = LIMITS.wp;

const FORMAT = 'pv-inverter-plan';
const VERSION = 1;
const PALETTE = ['#3878dc', '#dc4d58', '#31aa66', '#efc947', '#9966d8', '#339eb4', '#d4539b', '#8d9d36'];
const EPS = 1e-9;
const TOUCH = 0.01;          // m: gap tolerance between the columns of a continuous row
const COPY_CANDIDATES = 48;  // vacant strings considered for an exact fill of a copied table

/** Validate an imported JSON object and retain only the versioned format's fields. */
export function parseInverterPlan(value) {
  if (value?.ymp !== FORMAT || value.v !== VERSION) return null;
  const { moduleWp, inverters } = value;
  if (!Number.isFinite(moduleWp) || moduleWp < MIN_PLAN_MODULE_WP || moduleWp > MAX_PLAN_MODULE_WP) return null;
  if (!Array.isArray(inverters) || !inverters.length || inverters.length > MAX_PLAN_INVERTERS) return null;

  const normalized = [];
  let panels = 0;
  for (const inverter of inverters) {
    const strings = inverter?.strings;
    if (!Array.isArray(strings) || !strings.length || strings.length > MAX_PLAN_MODULES - panels) return null;
    for (const count of strings) {
      if (!Number.isSafeInteger(count) || count < 1 || count > MAX_PLAN_MODULES - panels) return null;
      panels += count;
    }
    normalized.push({ strings: [...strings] });
  }
  return { ymp: FORMAT, v: VERSION, moduleWp, inverters: normalized };
}

export function inverterPlanPanelCount(plan) {
  let count = 0;
  for (const { strings } of plan.inverters) {
    for (const panels of strings) count += panels;
  }
  return count;
}

/**
 * Assign a validated plan the way a PV designer strings a plant:
 *  - the tables are swept in a serpentine so that every inverter gets one
 *    compact block of neighbouring tables, and inverter n + 1 is next to n;
 *    with an inverter line (options.axis) the blocks are slabs across the line,
 *    in order from its first point to its last (along a polyline: by station),
 *    and a plan smaller than the layout takes the tables nearest the line;
 *  - a string fills a whole table when the sizes allow, runs along one level
 *    of the table and turns at the table end; only odd tables and the table
 *    shared by two inverters carry strings that continue on another table.
 * Panels that do not fit stay unplaced, even when the last string is
 * incomplete. The output reuses the original module keys and coordinates.
 * @param {object} [options]
 * @param {number[][]} [options.axis]  inverter line [[x, y], [x, y], …] (two points or more) in the tables' local metres
 * @returns {{ tables, assignments: Map<string, {inverter, string}>, target, placed }}
 */
export function assignInverterPlan(tables, plan, options = {}) {
  const { assignments, target } = allocate(tables, plan, options);
  return { tables: keepAssigned(tables, assignments), assignments, target, placed: assignments.size };
}

/**
 * Retain the electrical assignment of surviving fill modules when table edits
 * change their keys. Copies fill only vacant string slots: whole strings that
 * fit the copy first, the strings that were nearest to it first.
 */
export function assignEditedInverterPlan(baseTables, editedTables, plan, options = {}) {
  const original = allocate(baseTables, plan, options);
  const fillIds = new Set(baseTables.map(({ id }) => id));
  const editedById = new Map(editedTables.map((table) => [table.id, table]));
  const remaining = plan.inverters.map(({ strings }) => [...strings]);
  const anchors = plan.inverters.map(({ strings }) => strings.map(() => ({ x: 0, y: 0, n: 0 })));
  const assignments = new Map();

  for (const base of baseTables) {
    const edited = editedById.get(base.id);
    // applyEdits keeps module order even when a move replaces a module key.
    base.modules.forEach((module, i) => {
      const membership = original.assignments.get(module.key);
      if (!membership) return;
      const [x, y] = moduleCentre(module);
      const anchor = anchors[membership.inverter][membership.string];
      anchor.x += x; anchor.y += y; anchor.n++;
      const survivor = edited?.modules[i];
      if (!survivor) return;
      assignments.set(survivor.key, membership);
      remaining[membership.inverter][membership.string]--;
    });
  }

  const vacant = [];
  remaining.forEach((strings, inverter) => strings.forEach((left, string) => {
    if (left <= 0) return;
    const { x, y, n } = anchors[inverter][string];
    vacant.push({ membership: original.memberships[inverter][string], left, anchor: n ? [x / n, y / n] : null });
  }));

  const tables = [];
  for (const table of editedTables) {
    if (!fillIds.has(table.id)) fillCopy(table, vacant, assignments);
    const modules = table.modules.filter(({ key }) => assignments.has(key));
    if (modules.length) tables.push({ ...table, modules });
  }
  return { tables, assignments, target: original.target, placed: assignments.size };
}

export function inverterColor(index) {
  if (index < PALETTE.length) return PALETTE[index];
  // Spread additional consecutive inverter colours around the colour wheel.
  const hue = ((index * 137.507764) % 360).toFixed(2);
  return `hsl(${hue} 62% ${index % 2 ? 55 : 44}%)`;
}

/* ── allocation ──────────────────────────────────────────────────────── */

function allocate(tables, plan, options) {
  const target = inverterPlanPanelCount(plan);
  const memberships = plan.inverters.map(({ strings }, inverter) => strings.map((_, string) => ({ inverter, string })));
  const frame = rowFrame(tables);
  const units = structureUnits(tables, frame, modalSize(plan));
  const line = axisDirection(options.axis, frame);
  const kept = nearLine(units, line, target), perInverter = target / plan.inverters.length;
  const route = line?.path ? sweepAlong(kept, perInverter, line.path) : sweep(kept, frame, perInverter, line);
  const assignments = new Map();
  const slots = route.map(({ unit, dir }) => ({ order: serpentine(unit.levels, dir), used: 0 }));
  const free = (slot) => slot.order.length - slot.used;
  const place = (slot, membership, count) => {
    for (let i = 0; i < count; i++) assignments.set(slot.order[slot.used++].key, membership);
  };

  let cursor = 0;
  for (const [inverter, { strings }] of plan.inverters.entries()) {
    while (cursor < slots.length && !free(slots[cursor])) cursor++;
    if (cursor === slots.length) break;
    // The block: the next tables in the sweep that hold this inverter's panels.
    const need = strings.reduce((sum, n) => sum + n, 0);
    let end = cursor, room = 0;
    while (end < slots.length && room < need) room += free(slots[end++]);
    // Its last table is shared with the next inverter unless the block is exactly full.
    const whole = room <= need ? end : end - 1;
    const pending = stringClasses(strings);
    for (let k = cursor; k < whole; k++) {
      const picked = exactFill(free(slots[k]), pending);
      if (picked) for (const string of picked) place(slots[k], memberships[inverter][string], strings[string]);
    }
    // The other strings run on through the tables that are left, in sweep order.
    let k = cursor;
    for (const string of pending.flatMap(({ list, next }) => list.slice(next)).sort((a, b) => a - b)) {
      let left = strings[string];
      while (left && k < slots.length) {
        const count = Math.min(left, free(slots[k]));
        place(slots[k], memberships[inverter][string], count);
        left -= count;
        if (!free(slots[k])) k++;
      }
    }
  }
  return { assignments, memberships, target };
}

const keepAssigned = (tables, assignments) => tables.flatMap((table) => {
  const modules = table.modules.filter(({ key }) => assignments.has(key));
  return modules.length ? [{ ...table, modules }] : [];
});

/** Strings grouped by size, largest first, each class in plan order. */
function stringClasses(strings) {
  const bySize = new Map();
  strings.forEach((size, i) => {
    if (!bySize.has(size)) bySize.set(size, []);
    bySize.get(size).push(i);
  });
  return [...bySize].sort((a, b) => b[0] - a[0]).map(([size, list]) => ({ size, list, next: 0 }));
}

/**
 * Whole strings that fill exactly `room` modules (bounded subset sum over the
 * string sizes). Takes them from the classes and returns their indices, or null.
 */
function exactFill(room, classes) {
  if (room <= 0) return null;
  const reach = new Uint8Array(room + 1), from = new Int32Array(room + 1), used = new Int32Array(room + 1);
  reach[0] = 1;
  for (let c = 0; c < classes.length && !reach[room]; c++) {
    const { size, list, next } = classes[c], available = list.length - next;
    if (!available || size > room) continue;
    used.fill(0);
    for (let x = size; x <= room; x++) {
      if (!reach[x] && reach[x - size] && used[x - size] < available) {
        reach[x] = 1; used[x] = used[x - size] + 1; from[x] = c;
      }
    }
  }
  if (!reach[room]) return null;
  const picked = [];
  for (let x = room; x > 0;) {
    const cls = classes[from[x]];
    picked.push(cls.list[cls.next++]);
    x -= cls.size;
  }
  return picked.sort((a, b) => a - b);
}

/** Vacant strings for a copied table: an exact fill of the copy if any, else nearest whole strings, then parts. */
function fillCopy(table, vacant, assignments) {
  const open = vacant.filter(({ left }) => left > 0);
  if (!open.length) return;
  const [cx, cy] = tableCentre(table);
  const distance = ({ anchor }) => anchor ? Math.hypot(anchor[0] - cx, anchor[1] - cy) : Infinity;
  const ranked = open.map((item) => ({ item, d: distance(item) })).sort((a, b) => a.d - b.d).map(({ item }) => item);
  const order = serpentine(tableLevels(table), 1);
  let used = 0;
  const take = (item, count) => {
    for (let i = 0; i < count; i++) assignments.set(order[used++].key, item.membership);
    item.left -= count;
  };
  const exact = exactSubset(ranked.slice(0, COPY_CANDIDATES), order.length);
  if (exact) {
    for (const item of exact) take(item, item.left);
    return;
  }
  for (const item of ranked) if (item.left <= order.length - used) take(item, item.left);
  for (const item of ranked) if (used < order.length && item.left) take(item, Math.min(item.left, order.length - used));
}

/** Items whose remaining counts add up to `room` exactly (0/1 subset sum, earlier items preferred), in plan order. */
function exactSubset(items, room) {
  const from = new Int32Array(room + 1).fill(-1);
  from[0] = items.length;
  // x runs downwards, so x - size still holds the sums of the earlier items only.
  for (let i = 0; i < items.length && from[room] < 0; i++) {
    const size = items[i].left;
    for (let x = room; x >= size; x--) if (from[x] < 0 && from[x - size] >= 0) from[x] = i;
  }
  if (from[room] < 0) return null;
  const picked = [];
  for (let x = room; x > 0; x -= items[from[x]].left) picked.push(items[from[x]]);
  return picked.sort((p, q) => p.membership.inverter - q.membership.inverter || p.membership.string - q.membership.string);
}

/* ── geometry: structures and the sweep ──────────────────────────────── */

/** Row direction r and depth direction b of the tables (corner 0 → 1 runs along the row, 0 → 3 up the slope). */
function rowFrame(tables) {
  for (const { corners: c } of tables) {
    if (!c || c.length < 4) continue;
    const dx = c[1][0] - c[0][0], dy = c[1][1] - c[0][1], n = Math.hypot(dx, dy);
    if (!(n > EPS)) continue;
    const r = [dx / n, dy / n];
    const up = (c[3][0] - c[0][0]) * -r[1] + (c[3][1] - c[0][1]) * r[0];
    return { r, b: up < 0 ? [r[1], -r[0]] : [-r[1], r[0]] };
  }
  return { r: [1, 0], b: [0, 1] };
}

const moduleCentre = ({ corners: c }) => [(c[0][0] + c[2][0]) / 2, (c[0][1] + c[2][1]) / 2];

function tableCentre({ corners: c, modules }) {
  const points = c?.length ? c : modules.map(moduleCentre);
  let x = 0, y = 0;
  for (const p of points) { x += p[0]; y += p[1]; }
  return [x / points.length, y / points.length];
}

/** The levels of a table (front level first), each along +r, from the fill's module order. */
function tableLevels({ modules, cols }) {
  const n = Number.isInteger(cols) && cols > 0 && modules.length % cols === 0 ? cols : modules.length;
  const levels = [];
  for (let i = 0; i < modules.length; i += n) levels.push(modules.slice(i, i + n));
  return levels;
}

/** Module order of a structure: the front level towards dir, then back along the next level, and so on. */
function serpentine(levels, dir) {
  const order = [];
  levels.forEach((level, s) => {
    if ((s % 2 === 0) === (dir > 0)) order.push(...level);
    else for (let i = level.length - 1; i >= 0; i--) order.push(level[i]);
  });
  return order;
}

function measure(table, frame) {
  const [x, y] = tableCentre(table);
  const c = table.corners;
  const width = c?.length >= 4 ? Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]) : 0;
  const depth = c?.length >= 4 ? Math.hypot(c[3][0] - c[0][0], c[3][1] - c[0][1]) : 0;
  return { u: x * frame.r[0] + y * frame.r[1], v: x * frame.b[0] + y * frame.b[1], width, depth };
}

/**
 * The structures strings are laid on: the tables themselves, or, for
 * continuous rows (one-column tables), stretches of `segment` columns.
 */
function structureUnits(tables, frame, segment) {
  const units = [];
  const rowMode = tables.length > 1 && tables.every(({ cols }) => cols === 1);
  for (const table of tables) {
    if (!table.modules.length) continue;
    units.push({ ...measure(table, frame), levels: tableLevels(table), size: table.modules.length });
  }
  if (!rowMode || !units.length) return units;

  const rows = clusterRows(units, median(units.map(({ depth }) => depth)) / 2);
  const gaps = rows.flatMap(({ units: row }) => row.slice(1).map((unit, i) => gapBetween(row[i], unit)));
  const touch = (gaps.length ? Math.min(...gaps) : 0) + TOUCH;
  const merged = [];
  for (const { units: row } of rows) {
    let run = [row[0]];
    const flush = () => {
      for (let i = 0; i < run.length; i += segment) merged.push(joinColumns(run.slice(i, i + segment)));
    };
    for (let i = 1; i < row.length; i++) {
      if (gapBetween(row[i - 1], row[i]) <= touch) run.push(row[i]);
      else { flush(); run = [row[i]]; }
    }
    flush();
  }
  return merged;
}

const gapBetween = (a, b) => (b.u - b.width / 2) - (a.u + a.width / 2);

function joinColumns(columns) {
  const first = columns[0], last = columns.at(-1);
  const height = Math.max(...columns.map(({ levels }) => levels.length));
  const levels = Array.from({ length: height }, (_, s) => columns.flatMap(({ levels: l }) => l[s] || []));
  return {
    u: (first.u + last.u) / 2, v: first.v, depth: first.depth,
    width: last.u - first.u + (first.width + last.width) / 2,
    levels, size: columns.reduce((sum, { size }) => sum + size, 0),
  };
}

/** Units grouped into rows (by depth position), each row sorted along r. */
function clusterRows(units, tolerance) {
  const sorted = [...units].sort((a, b) => a.v - b.v || a.u - b.u);
  const rows = [];
  for (const unit of sorted) {
    const row = rows.at(-1);
    if (row && unit.v - row.v <= tolerance) row.units.push(unit);
    else rows.push({ v: unit.v, units: [unit] });
  }
  for (const row of rows) row.units.sort((a, b) => a.u - b.u);
  return rows;
}

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/** The most frequent string length (the longer one on a tie). */
function modalSize(plan) {
  const counts = new Map();
  for (const { strings } of plan.inverters) for (const n of strings) counts.set(n, (counts.get(n) || 0) + 1);
  let best = 1, most = 0;
  for (const [n, count] of counts) if (count > most || (count === most && n > best)) { best = n; most = count; }
  return best;
}

/**
 * Inverter line in the row frame: end points [u, v] and direction { du, dv }, or null without a
 * usable line. A line with corners also has `path`, its polyline geometry in the row frame.
 */
function axisDirection(axis, frame) {
  if (!Array.isArray(axis) || axis.length < 2) return null;
  const toFrame = ([x, y]) => [x * frame.r[0] + y * frame.r[1], x * frame.b[0] + y * frame.b[1]];
  if (axis.length > 2) {
    const path = polylineGeometry(axis.map((point) => (Array.isArray(point) ? toFrame(point) : null)));
    if (!path || !(path.length > EPS)) return null;
    if (path.vertices.length > 2) {
      const [start, end] = [path.vertices[0], path.vertices.at(-1)];
      return { start, end, du: end[0] - start[0], dv: end[1] - start[1], path };
    }
    axis = [axis[0], axis.at(-1)];
  }
  const [a, b] = axis;
  const dx = b?.[0] - a?.[0], dy = b?.[1] - a?.[1];
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || !(Math.hypot(dx, dy) > EPS)) return null;
  const [start, end] = [toFrame(a), toFrame(b)];
  return { start, end, du: end[0] - start[0], dv: end[1] - start[1] };
}

/** Distance from [u, v] to the segment a–b. */
function segmentGap(u, v, [au, av], [bu, bv]) {
  const du = bu - au, dv = bv - av, length2 = du * du + dv * dv;
  const t = length2 ? Math.min(1, Math.max(0, ((u - au) * du + (v - av) * dv) / length2)) : 0;
  return Math.hypot(u - au - t * du, v - av - t * dv);
}

/**
 * When the plan needs fewer panels than the layout holds, the structures
 * nearest the inverter line (along its length and across it) are kept.
 */
function nearLine(units, line, target) {
  let capacity = 0;
  for (const { size } of units) capacity += size;
  if (!line || capacity <= target) return units;
  const corners = line.path?.vertices || [line.start, line.end];
  const distance = ({ u, v }) => {
    let best = Infinity;
    for (let i = 1; i < corners.length; i++) best = Math.min(best, segmentGap(u, v, corners[i - 1], corners[i]));
    return best;
  };
  const ranked = units.map((unit) => ({ unit, d: distance(unit) }))
    .sort((a, b) => a.d - b.d || a.unit.v - b.unit.v || a.unit.u - b.unit.u);
  const kept = [];
  let room = 0;
  for (const { unit } of ranked) {
    if (room >= target) break;
    kept.push(unit);
    room += unit.size;
  }
  return kept;
}

/**
 * Visiting order along an inverter line with corners: the structures in order of their station on
 * the line (their projection on it), cut into slabs of about one inverter each. The slabs are
 * visited across the line, alternately one way and back, so that consecutive inverters stay next
 * to each other; each structure is strung in the direction of the line there.
 */
function sweepAlong(units, perInverter, path) {
  const items = units.map((unit) => {
    const [station, lateral] = path.coordinates([unit.u, unit.v]);
    return { unit, station, lateral };
  }).sort((a, b) => a.station - b.station || a.lateral - b.lateral);
  const route = [];
  let slab = [], room = 0, forward = true;
  const flush = () => {
    slab.sort((a, b) => (forward ? a.lateral - b.lateral : b.lateral - a.lateral) || a.station - b.station);
    for (const { unit, station } of slab) route.push({ unit, dir: path.tangentAt(station)[0] < 0 ? -1 : 1 });
    slab = [];
    room = 0;
    forward = !forward;
  };
  for (const item of items) {
    slab.push(item);
    room += item.unit.size;
    if (room >= perInverter - EPS) flush();
  }
  if (slab.length) flush();
  return route;
}

/**
 * Visiting order of the structures, each with its direction along the row.
 *  - A line across the rows: row after row along the line (slabs across it).
 *  - Otherwise bands of columns, swept row by row in a serpentine. Without a
 *    line a band is about as wide as a square inverter block; with a line
 *    along the rows it holds about one inverter, and the bands follow the line.
 */
function sweep(units, frame, perInverter, axis) {
  if (!units.length) return [];
  const rows = clusterRows(units, median(units.map(({ depth }) => depth)) / 2);
  const route = [];
  const visit = (row, dir) => {
    if (dir > 0) for (const unit of row) route.push({ unit, dir });
    else for (let i = row.length - 1; i >= 0; i--) route.push({ unit: row[i], dir });
  };

  if (axis && Math.abs(axis.dv) >= Math.abs(axis.du)) {
    (axis.dv < 0 ? [...rows].reverse() : rows).forEach(({ units: row }, i) => visit(row, i % 2 ? -1 : 1));
    return route;
  }

  const gaps = rows.flatMap(({ units: row }) => row.slice(1).map((unit, i) => gapBetween(row[i], unit)))
    .filter((gap) => gap >= -EPS);
  const width = median(units.map((unit) => unit.width));
  const step = Math.max(width + median(gaps.filter((gap) => gap < width)), EPS);
  let uMin = Infinity, uMax = -Infinity, capacity = 0;
  for (const { u, size } of units) { uMin = Math.min(uMin, u); uMax = Math.max(uMax, u); capacity += size; }
  const columns = (uMax - uMin) / step + 1;
  const perBlock = perInverter / (capacity / units.length);          // structures per inverter
  const pitch = rows.length > 1 ? median(rows.slice(1).map(({ v }, i) => v - rows[i].v)) : median(units.map(({ depth }) => depth));
  const blockColumns = axis ? perBlock / (units.length / columns) : Math.sqrt((perBlock * pitch) / step);
  const count = Math.min(Math.ceil(columns), Math.max(1, Math.round(columns / Math.max(1, blockColumns))));
  const bandWidth = (columns * step) / count;
  const bands = Array.from({ length: count }, () => []);
  for (const { v, units: row } of rows) {
    let current = -1;
    for (const unit of row) {
      const band = Math.min(count - 1, Math.max(0, Math.floor((unit.u - uMin + step / 2) / bandWidth)));
      if (band !== current) { bands[band].push({ v, units: [] }); current = band; }
      bands[band].at(-1).units.push(unit);
    }
  }
  const sigma = axis && axis.du < 0 ? -1 : 1;
  let last = -Infinity;
  for (const band of sigma > 0 ? bands : [...bands].reverse()) {
    if (!band.length) continue;
    // Enter each band at the end nearer to where the previous one finished.
    const upwards = Math.abs(band[0].v - last) <= Math.abs(band.at(-1).v - last);
    (upwards ? band : [...band].reverse()).forEach(({ units: row }, i) => visit(row, i % 2 ? -sigma : sigma));
    last = upwards ? band.at(-1).v : band[0].v;
  }
  return route;
}
