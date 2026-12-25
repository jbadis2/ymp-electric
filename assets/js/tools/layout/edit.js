/**
 * PV Layout — manual table edits on top of a fill result.
 *
 * Fill places the tables; the user may then delete, move and copy them. The
 * edits are kept apart from the fill, as a small plain-JSON structure:
 *
 *   { del: [id],                 fill tables that were deleted
 *     move: { id: [dx, dy] },    fill tables shifted by dx, dy (local metres)
 *     add: [{ id, src, d }],     copies: fill table `src` shifted by d
 *     n: 1 }                     next copy number
 *
 * A fill table's id is the position of its centre on a 5 cm grid (like the
 * module keys), so it is the same whenever the same fill is computed again;
 * an edit whose table no longer exists is skipped. Copies are named c1, c2 ….
 * Tables only move, never turn or change size, so their geometry is kept
 * exactly. Pure functions, no DOM.
 */
import { boxFits } from './fill.js?v=__BUILD__';
import { roadExclusions } from './road-junctions.js?v=__BUILD__';

const D2R = Math.PI / 180;

export const emptyEdits = () => ({ del: [], move: {}, add: [], n: 1 });

export const hasEdits = (e) => !!e && (e.del.length > 0 || Object.keys(e.move).length > 0 || e.add.length > 0);

/** Edits read from storage or a project file; anything malformed is dropped. */
export function parseEdits(raw) {
  const out = emptyEdits();
  if (!raw || typeof raw !== 'object') return out;
  const isId = (s) => typeof s === 'string' && s.length > 0 && s.length < 40;
  const vec = (d) => Array.isArray(d) && d.length === 2 && d.every(Number.isFinite) ? [Number(d[0]), Number(d[1])] : null;
  if (Array.isArray(raw.del)) out.del = [...new Set(raw.del.filter(isId))].slice(0, 200000);
  if (raw.move && typeof raw.move === 'object') {
    for (const [id, d] of Object.entries(raw.move).slice(0, 200000)) { const v = vec(d); if (isId(id) && v) out.move[id] = v; }
  }
  if (Array.isArray(raw.add)) {
    const seen = new Set();
    for (const a of raw.add.slice(0, 200000)) {
      const d = vec(a?.d);
      if (!a || !isId(a.id) || !isId(a.src) || !d || seen.has(a.id)) continue;
      seen.add(a.id);
      out.add.push({ id: a.id, src: a.src, d });
    }
  }
  const top = out.add.reduce((m, a) => Math.max(m, /^c\d+$/.test(a.id) ? Number(a.id.slice(1)) : 0), 0);
  out.n = Math.max(top + 1, Number.isInteger(raw.n) && raw.n > 0 ? raw.n : 1);
  return out;
}

/** Key of a module: its centre on a 5 cm grid (the same rule as fill.js). */
export const modKey = (corners) => `${Math.round(((corners[0][0] + corners[2][0]) / 2) * 20)}:${Math.round(((corners[0][1] + corners[2][1]) / 2) * 20)}`;

/** Id of a fill table: its centre on a 5 cm grid. */
export function tableId(tb) {
  const c = tb.corners;
  const cx = (c[0][0] + c[1][0] + c[2][0] + c[3][0]) / 4, cy = (c[0][1] + c[1][1] + c[2][1] + c[3][1]) / 4;
  return `t${Math.round(cx * 20)}:${Math.round(cy * 20)}`;
}

/** Gives every fill table its id (in place); returns the list. */
export function assignIds(tables) {
  const seen = new Map();
  for (const tb of tables) {
    let id = tableId(tb);
    const k = seen.get(id) || 0;
    seen.set(id, k + 1);
    if (k) id = `${id}~${k}`;
    tb.id = id;
  }
  return tables;
}

/** A table shifted by d = [dx, dy] metres: same size, rotation and modules. */
export function shiftTable(tb, [dx, dy], id = tb.id) {
  const mv = (c) => c.map(([x, y]) => [x + dx, y + dy]);
  return {
    ...tb,
    id,
    corners: mv(tb.corners),
    modules: tb.modules.map((md) => { const corners = mv(md.corners); return { ...md, key: modKey(corners), corners }; }),
  };
}

/**
 * The fill tables with the edits applied: deleted ones left out, moved ones
 * shifted, copies added at the end. Unchanged tables are the same objects.
 * Module keys stay unique (a copy dropped onto another table gets suffixed keys).
 * @returns {{ tables, edited: Set<string> }}  edited: ids of moved and copied tables
 */
export function applyEdits(base, edits) {
  const e = edits || emptyEdits();
  const del = new Set(e.del), byId = new Map(base.map((tb) => [tb.id, tb]));
  const tables = [], edited = new Set(), keys = new Set();
  const unique = (tb) => {
    if (!tb.modules.some((md) => keys.has(md.key))) { for (const md of tb.modules) keys.add(md.key); return tb; }
    const modules = tb.modules.map((md) => {
      let key = md.key, i = 1;
      while (keys.has(key)) key = `${md.key}#${i++}`;
      keys.add(key);
      return key === md.key ? md : { ...md, key };
    });
    return { ...tb, modules };
  };
  // the fill's own keys first, so an unchanged table never loses its keys
  for (const tb of base) if (!del.has(tb.id) && !e.move[tb.id]) for (const md of tb.modules) keys.add(md.key);
  for (const tb of base) {
    if (del.has(tb.id)) continue;
    const d = e.move[tb.id];
    if (!d) { tables.push(tb); continue; }
    tables.push(unique(shiftTable(tb, d)));
    edited.add(tb.id);
  }
  for (const a of e.add) {
    const src = byId.get(a.src);
    if (!src) continue;
    tables.push(unique(shiftTable(src, a.d, a.id)));
    edited.add(a.id);
  }
  return { tables, edited };
}

const plus = (a, b) => [a[0] + b[0], a[1] + b[1]];
const clone = (e) => ({ del: [...e.del], move: { ...e.move }, add: e.add.map((a) => ({ ...a })), n: e.n });

/** Moves the tables `ids` (fill tables or copies) by d metres. */
export function moveTables(edits, ids, d) {
  const out = clone(edits);
  const copies = new Map(out.add.map((a) => [a.id, a]));
  for (const id of ids) {
    const c = copies.get(id);
    if (c) c.d = plus(c.d, d);
    else {
      const m = plus(out.move[id] || [0, 0], d);
      if (Math.hypot(m[0], m[1]) < 1e-9) delete out.move[id]; else out.move[id] = m;
    }
  }
  return out;
}

/** Copies the tables `ids` shifted by d metres. @returns {{ edits, ids }} ids of the new tables */
export function copyTables(edits, ids, d) {
  const out = clone(edits);
  const copies = new Map(out.add.map((a) => [a.id, a])), del = new Set(out.del);
  const made = [];
  for (const id of ids) {
    const c = copies.get(id);
    let src, at;
    if (c) { src = c.src; at = plus(c.d, d); }
    else if (!del.has(id)) { src = id; at = plus(out.move[id] || [0, 0], d); }
    else continue;
    const nid = `c${out.n++}`;
    out.add.push({ id: nid, src, d: at });
    made.push(nid);
  }
  return { edits: out, ids: made };
}

/** Deletes the tables `ids`: fill tables are listed as deleted, copies are dropped. */
export function deleteTables(edits, ids) {
  const out = clone(edits);
  const gone = new Set(ids);
  const copyIds = new Set(out.add.map((a) => a.id));
  out.add = out.add.filter((a) => !gone.has(a.id));
  const del = new Set(out.del);
  for (const id of gone) {
    if (copyIds.has(id)) continue;
    del.add(id);
    delete out.move[id];
  }
  out.del = [...del];
  return out;
}

/**
 * Removed-module keys after an edit: a module removed from a table stays removed at the same
 * slot of that table, wherever it stands. `before` and `after` are all the tables; `sources`
 * maps a new copy to the table it was made from.
 */
export function followRemoved(removed, before, after, sources = new Map()) {
  const out = new Set(removed), slots = new Map();
  for (const tb of before) {
    const gone = tb.modules.flatMap((md, slot) => (removed.has(md.key) ? [slot] : []));
    if (gone.length) slots.set(tb.id, gone);
    for (const slot of gone) out.delete(tb.modules[slot].key);
  }
  for (const tb of after) {
    for (const slot of slots.get(sources.get(tb.id) ?? tb.id) || []) if (tb.modules[slot]) out.add(tb.modules[slot].key);
  }
  return out;
}

/* ── geometry checks ─────────────────────────────────────────────────── */
const bbox = (c) => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of c) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return [x0, y0, x1, y1];
};

/** Two convex quads overlap by more than tol (metres)? Touching is fine. */
export function quadsOverlap(a, b, tol = 0.01) {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length];
      const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (L < 1e-12) continue;
      const nx = -(q[1] - p[1]) / L, ny = (q[0] - p[0]) / L;
      let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
      for (const [x, y] of a) { const s = x * nx + y * ny; if (s < a0) a0 = s; if (s > a1) a1 = s; }
      for (const [x, y] of b) { const s = x * nx + y * ny; if (s < b0) b0 = s; if (s > b1) b1 = s; }
      if (Math.min(a1, b1) - Math.max(a0, b0) <= tol) return false;
    }
  }
  return true;
}

/**
 * A check of one table against the sites (inside, with the setback), the
 * keep-out zones (with their clearance) and the roads — the same exact test
 * fill() uses. Everything in local metres. @returns (corners) => boolean
 */
export function fitChecker(sites, zones, p, roads = [], junctions = true) {
  const A = p.azimuth * D2R;
  const r = [Math.cos(A), -Math.sin(A)], b = [Math.sin(A), Math.cos(A)];
  const toUV = ([x, y]) => [x * r[0] + y * r[1], x * b[0] + y * b[1]];
  const outers = sites.filter((s) => s && s.length >= 3).map((s) => s.map(toUV));
  const zs = (zones || []).filter((z) => z && z.length >= 3).map((z) => z.map(toUV));
  const roadParts = roadExclusions(roads, sites, junctions).map((part) => {
    const ring = part.map(toUV), us = ring.map((q) => q[0]), vs = ring.map((q) => q[1]);
    return { ring, minU: Math.min(...us), maxU: Math.max(...us), minV: Math.min(...vs), maxV: Math.max(...vs) };
  });
  return (corners) => {
    const box = bbox(corners.map(toUV));
    // a hair inside, so a table resting exactly on its setback line passes
    const e = 1e-6;
    const inner = [box[0] + e, box[1] + e, box[2] - e, box[3] - e];
    return outers.some((o) => boxFits(inner, o, p.setback, zs, p.keepout, roadParts));
  };
}

/**
 * Edited tables in conflict: overlapping another table, or not fitting
 * (outside the sites or their setback, in a zone or on a road).
 * @param {object[]} tables   all tables (local metres), with ids
 * @param {Set<string>} edited ids to check
 * @param {(corners) => boolean} [fits]
 * @returns {Set<string>}
 */
export function findConflicts(tables, edited, fits = null) {
  const out = new Set();
  if (!edited.size) return out;
  const boxes = tables.map((tb) => bbox(tb.corners));
  let cell = 0;
  tables.forEach((tb, i) => { if (edited.has(tb.id)) cell = Math.max(cell, boxes[i][2] - boxes[i][0], boxes[i][3] - boxes[i][1]); });
  cell = Math.max(cell, 1);
  const grid = new Map();
  const cells = ([x0, y0, x1, y1], fn) => {
    for (let gx = Math.floor(x0 / cell); gx <= Math.floor(x1 / cell); gx++) {
      for (let gy = Math.floor(y0 / cell); gy <= Math.floor(y1 / cell); gy++) fn(`${gx}:${gy}`);
    }
  };
  // only the cells the edited tables touch are filled
  const want = new Set();
  tables.forEach((tb, i) => { if (edited.has(tb.id)) cells(boxes[i], (k) => want.add(k)); });
  tables.forEach((tb, i) => cells(boxes[i], (k) => { if (want.has(k)) { if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); } }));
  tables.forEach((tb, i) => {
    if (!edited.has(tb.id)) return;
    if (fits && !fits(tb.corners)) { out.add(tb.id); return; }
    const near = new Set();
    cells(boxes[i], (k) => { for (const j of grid.get(k) || []) if (j !== i) near.add(j); });
    for (const j of near) {
      const a = boxes[i], b = boxes[j];
      if (a[2] <= b[0] || b[2] <= a[0] || a[3] <= b[1] || b[3] <= a[1]) continue;
      if (quadsOverlap(tb.corners, tables[j].corners)) { out.add(tb.id); break; }
    }
  });
  return out;
}

/**
 * The smallest clear distances an edited table leaves, where they are under those of the fill:
 * `side` to the next table of its row, `front` to the row before or behind it. Null: as asked.
 * @param {object} p  parameters of the fill   @param {number} depth  of a table on plan (tableGeom().a)
 */
export function closeTables(tables, edited, p, depth) {
  const out = { side: null, front: null };
  if (!edited.size) return out;
  const A = p.azimuth * D2R, cos = Math.cos(A), sin = Math.sin(A);
  const boxes = tables.map((tb) => bbox(tb.corners.map(([x, y]) => [x * cos - y * sin, x * sin + y * cos])));
  const least = (key, distance, asked) => {
    if (distance > -0.01 && distance < asked - 0.01 && (out[key] === null || distance < out[key])) out[key] = Math.max(0, distance);
  };
  const gap = p.tableMode === 'row' ? p.gapMod : p.gapTable;
  const pitchOf = (i) => tables[i].pitch ?? p.pitch;
  const reach = tables.reduce((most, _, i) => Math.max(most, pitchOf(i)), 0) - depth;
  // from the front rows to the back ones, so only the tables within reach are compared
  const order = tables.map((_, i) => i).sort((i, j) => boxes[i][1] - boxes[j][1]);
  order.forEach((i, at) => {
    const a = boxes[i], moved = edited.has(tables[i].id);
    for (let k = at + 1; k < order.length && boxes[order[k]][1] - a[3] < reach; k++) {
      const j = order[k], b = boxes[j];
      if (!moved && !edited.has(tables[j].id)) continue;
      const along = Math.max(a[0], b[0]) - Math.min(a[2], b[2]), across = b[1] - Math.min(a[3], b[3]);
      if (across < -0.01) least('side', along, gap);
      else if (along < -0.01) least('front', across, pitchOf(j) - depth);
    }
  });
  return out;
}

/* ── selection (screen or Mercator boxes) ────────────────────────────── */
/** quad = Float64Array/array [x0, y0, … x3, y3]; box = [x0, y0, x1, y1] with x0 < x1, y0 < y1 */
export const quadInBox = (q, [x0, y0, x1, y1]) => {
  for (let i = 0; i < 8; i += 2) if (q[i] < x0 || q[i] > x1 || q[i + 1] < y0 || q[i + 1] > y1) return false;
  return true;
};
export function quadHitsBox(q, [x0, y0, x1, y1]) {
  if (Math.max(q[0], q[2], q[4], q[6]) < x0 || Math.min(q[0], q[2], q[4], q[6]) > x1
    || Math.max(q[1], q[3], q[5], q[7]) < y0 || Math.min(q[1], q[3], q[5], q[7]) > y1) return false;
  // separating axis: the box axes are covered above; the quad's own edge normals remain
  const bx = [x0, x1, x1, x0], by = [y0, y0, y1, y1];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const nx = -(q[j * 2 + 1] - q[i * 2 + 1]), ny = q[j * 2] - q[i * 2];
    if (!nx && !ny) continue;
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (let k = 0; k < 4; k++) {
      const s = q[k * 2] * nx + q[k * 2 + 1] * ny; if (s < a0) a0 = s; if (s > a1) a1 = s;
      const u = bx[k] * nx + by[k] * ny; if (u < b0) b0 = u; if (u > b1) b1 = u;
    }
    if (a1 < b0 || b1 < a0) return false;
  }
  return true;
}
