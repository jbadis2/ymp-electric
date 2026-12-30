import { HAIR, boxFits } from './fill.js?v=__BUILD__';
import { roadExclusions } from './road-junctions.js?v=__BUILD__';

const D2R = Math.PI / 180;

export const emptyEdits = () => ({ del: [], move: {}, add: [], n: 1 });

export const hasEdits = (e) => !!e && (e.del.length > 0 || Object.keys(e.move).length > 0 || e.add.length > 0);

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

export const modKey = (corners) => `${Math.round(((corners[0][0] + corners[2][0]) / 2) * 20)}:${Math.round(((corners[0][1] + corners[2][1]) / 2) * 20)}`;

export function tableId(tb) {
  const c = tb.corners;
  const cx = (c[0][0] + c[1][0] + c[2][0] + c[3][0]) / 4, cy = (c[0][1] + c[1][1] + c[2][1] + c[3][1]) / 4;
  return `t${Math.round(cx * 20)}:${Math.round(cy * 20)}`;
}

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

export function shiftTable(tb, [dx, dy], id = tb.id) {
  const mv = (c) => c.map(([x, y]) => [x + dx, y + dy]);
  return {
    ...tb,
    id,
    corners: mv(tb.corners),
    modules: tb.modules.map((md) => { const corners = mv(md.corners); return { ...md, key: modKey(corners), corners }; }),
  };
}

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

const bbox = (c) => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of c) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return [x0, y0, x1, y1];
};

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

export function fitChecker(sites, zones, p, roads = [], junctions = true, rules = 3) {
  const A = p.azimuth * D2R;
  const r = [Math.cos(A), -Math.sin(A)], b = [Math.sin(A), Math.cos(A)];
  const toUV = ([x, y]) => [x * r[0] + y * r[1], x * b[0] + y * b[1]];
  const outers = sites.filter((s) => s && s.length >= 3).map((s) => s.map(toUV));
  const zs = (zones || []).filter((z) => z && z.length >= 3).map((z) => z.map(toUV));
  const roadParts = roadExclusions(roads, sites, junctions, rules).map((part) => {
    const ring = part.map(toUV), us = ring.map((q) => q[0]), vs = ring.map((q) => q[1]);
    return { ring, minU: Math.min(...us), maxU: Math.max(...us), minV: Math.min(...vs), maxV: Math.max(...vs) };
  });
  return (corners) => {
    const box = bbox(corners.map(toUV));
    const e = HAIR;
    const inner = [box[0] + e, box[1] + e, box[2] - e, box[3] - e];
    return outers.some((o) => boxFits(inner, o, p.setback, zs, p.keepout, roadParts));
  };
}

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

export const quadInBox = (q, [x0, y0, x1, y1]) => {
  for (let i = 0; i < 8; i += 2) if (q[i] < x0 || q[i] > x1 || q[i + 1] < y0 || q[i + 1] > y1) return false;
  return true;
};
export function quadHitsBox(q, [x0, y0, x1, y1]) {
  if (Math.max(q[0], q[2], q[4], q[6]) < x0 || Math.min(q[0], q[2], q[4], q[6]) > x1
    || Math.max(q[1], q[3], q[5], q[7]) < y0 || Math.min(q[1], q[3], q[5], q[7]) > y1) return false;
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
