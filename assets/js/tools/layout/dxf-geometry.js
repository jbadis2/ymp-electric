/**
 * PV Layout — geometry and colour helpers for the DXF export: AutoCAD colour
 * index (ACI) matching, ear-clipping triangulation (SOLID fills in R12), the
 * outline of overlapping rings (road footprints) and the module grid as shared
 * continuous lines (no double edges between adjacent modules).
 */

/* ── AutoCAD colour index ────────────────────────────────────────────── */
const ACI_BASE = [
  null, [255, 0, 0], [255, 255, 0], [0, 255, 0], [0, 255, 255], [0, 0, 255], [255, 0, 255], [255, 255, 255],
  [65, 65, 65], [128, 128, 128],
];
const ACI_GREYS = [51, 80, 105, 130, 190, 255];
const SHADES = [255, 204, 153, 127, 76];

/** RGB of an ACI colour (1–255), the AutoCAD default palette. */
export function aciRgb(index) {
  if (index < 10) return ACI_BASE[index];
  if (index >= 250) return Array(3).fill(ACI_GREYS[index - 250]);
  const hue = (Math.floor(index / 10) - 1) * 15, k = index % 10;
  const v = SHADES[k >> 1], lo = k % 2 ? v / 2 : 0;
  const ramp = (h) => {
    const x = ((h % 360) + 360) % 360;
    const f = x < 60 ? x / 60 : x < 180 ? 1 : x < 240 ? (240 - x) / 60 : 0;
    return Math.floor(lo + (v - lo) * f);
  };
  return [ramp(hue + 120), ramp(hue), ramp(hue - 120)];
}

/** '#rrggbb', '#rgb' or 'hsl(h s% l%)' (the inverter palette) to [r, g, b]. */
export function parseColor(color) {
  const s = String(color || '').trim();
  let m = s.match(/^#([0-9a-f]{6})$/i);
  if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
  m = s.match(/^#([0-9a-f]{3})$/i);
  if (m) return [...m[1]].map((c) => parseInt(c + c, 16));
  m = s.match(/^hsla?\(\s*([\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%/i);
  if (m) {
    const h = Number(m[1]), sat = Number(m[2]) / 100, l = Number(m[3]) / 100;
    const a = sat * Math.min(l, 1 - l);
    const f = (n) => { const k = (n + h / 30) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
    return [f(0), f(8), f(4)];
  }
  return null;
}

/** Nearest chromatic ACI colour (10–249, perceptually weighted RGB distance). */
export function nearestAci(color, fallback = 7) {
  const rgb = parseColor(color);
  if (!rgb) return fallback;
  let best = fallback, dist = Infinity;
  for (let i = 10; i < 250; i++) {
    const [r, g, b] = aciRgb(i);
    const rm = (rgb[0] + r) / 2, dr = rgb[0] - r, dg = rgb[1] - g, db = rgb[2] - b;
    const d = (2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db;
    if (d < dist) { dist = d; best = i; }
  }
  return best;
}

/** A slightly lighter colour of the same hue: the pastel shade, or one step brighter. */
export function lighterAci(index) {
  if (index < 10 || index >= 250) return index;
  const k = index % 10;
  return k % 2 ? (k >= 3 ? index - 2 : index) : index + 1;
}

/* ── paths ─────────────────────────────────────────────────────────── */
/**
 * A path without repeated vertices and without the inner vertices of straight
 * runs (deviation up to eps metres): every straight stretch becomes one
 * segment. Closed rings also lose a closing duplicate and a straight seam.
 */
export function simplifyPath(points, closed = false, eps = 1e-5) {
  const out = [];
  for (const p of points) if (!out.length || Math.hypot(p[0] - out.at(-1)[0], p[1] - out.at(-1)[1]) > eps) out.push(p);
  if (closed && out.length > 1 && Math.hypot(out[0][0] - out.at(-1)[0], out[0][1] - out.at(-1)[1]) <= eps) out.pop();
  const straight = (a, b, c) => {
    const ux = c[0] - a[0], uy = c[1] - a[1], len = Math.hypot(ux, uy);
    if (len <= eps) return false;
    const along = ((b[0] - a[0]) * ux + (b[1] - a[1]) * uy) / len;
    return along > 0 && along < len && Math.abs((b[0] - a[0]) * uy - (b[1] - a[1]) * ux) / len <= eps;
  };
  for (let changed = true; changed && out.length > (closed ? 3 : 2);) {
    changed = false;
    for (let i = closed ? 0 : 1; i < (closed ? out.length : out.length - 1); i++) {
      const n = out.length;
      if (straight(out[(i + n - 1) % n], out[i], out[(i + 1) % n])) { out.splice(i, 1); changed = true; i--; }
    }
  }
  return out;
}

/* ── cable routes ────────────────────────────────────────────────────── */
/**
 * Loose segments [[a, b]] joined into continuous paths. Where more than two
 * meet, the two that run straight on stay one path and the rest end there, so
 * a trunk is a single polyline with its branches attached to it. Two that arrive
 * from the same side are two cables, not a path that turns back on itself.
 */
export function joinSegments(segments, tol = 0.002) {
  const key = ([x, y]) => `${Math.round(x / tol)},${Math.round(y / tol)}`;
  const nodes = new Map(), seen = new Set(), edges = [];
  for (const [a, b] of segments) {
    const ka = key(a), kb = key(b), id = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
    if (ka === kb || seen.has(id)) continue;
    seen.add(id);
    const edge = { ends: [a, b], keys: [ka, kb], next: [null, null], used: false };
    edges.push(edge);
    [ka, kb].forEach((k, side) => {
      if (!nodes.has(k)) nodes.set(k, []);
      nodes.get(k).push({ edge, side });
    });
  }
  const away = ({ edge, side }) => {
    const [p, q] = [edge.ends[side], edge.ends[1 - side]], length = Math.hypot(q[0] - p[0], q[1] - p[1]);
    return [(q[0] - p[0]) / length, (q[1] - p[1]) / length];
  };
  for (const at of nodes.values()) {
    const pairs = [];
    for (let i = 0; i < at.length; i++) for (let j = i + 1; j < at.length; j++) {
      const p = away(at[i]), q = away(at[j]), bend = p[0] * q[0] + p[1] * q[1];
      if (bend < (at.length === 2 ? 0.999 : -0.999)) pairs.push({ bend, i, j });
    }
    pairs.sort((p, q) => p.bend - q.bend);
    const taken = new Set();
    for (const { i, j } of pairs) {
      if (taken.has(i) || taken.has(j)) continue;
      taken.add(i).add(j);
      at[i].edge.next[at[i].side] = at[j];
      at[j].edge.next[at[j].side] = at[i];
    }
  }
  const walk = (edge, side) => {
    const points = [edge.ends[side]];
    for (let at = { edge, side }; at && !at.edge.used;) {
      at.edge.used = true;
      points.push(at.edge.ends[1 - at.side]);
      at = at.edge.next[1 - at.side];
    }
    return points;
  };
  const paths = [];
  for (const edge of edges) for (const side of [0, 1]) if (!edge.used && !edge.next[side]) paths.push(walk(edge, side));
  for (const edge of edges) if (!edge.used) paths.push(walk(edge, 0));   // closed loops
  return paths;
}

/* ── triangulation ───────────────────────────────────────────────────── */
const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
const signedArea = (ring) => ring.reduce((s, p, i) => {
  const q = ring[(i + 1) % ring.length];
  return s + p[0] * q[1] - q[0] * p[1];
}, 0) / 2;

/** Drops repeated and collinear vertices (and a closing duplicate). */
function cleanRing(ring, eps) {
  let pts = ring.filter((p, i) => Math.hypot(p[0] - ring[(i + 1) % ring.length][0], p[1] - ring[(i + 1) % ring.length][1]) > eps);
  let changed = true;
  while (changed && pts.length > 3) {
    changed = false;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i + pts.length - 1) % pts.length], b = pts[i], c = pts[(i + 1) % pts.length];
      const len = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
      if (Math.abs(cross(a, b, c)) / len <= eps) { pts.splice(i, 1); changed = true; break; }
    }
  }
  return pts;
}

/**
 * Ear clipping of a simple ring (convex or concave, either orientation).
 * Returns triangles [[a, b, c]], counter-clockwise.
 */
export function triangulate(ring, eps = 1e-9) {
  let pts = cleanRing(ring, eps);
  if (pts.length < 3) return [];
  if (signedArea(pts) < 0) pts = pts.slice().reverse();
  const tris = [];
  const inside = (p, a, b, c) => cross(a, b, p) >= -eps && cross(b, c, p) >= -eps && cross(c, a, p) >= -eps;
  const same = (p, q) => p[0] === q[0] && p[1] === q[1];
  let guard = pts.length * pts.length + 10;
  while (pts.length > 3 && guard-- > 0) {
    let ear = -1, fallback = -1;
    for (let i = 0; i < pts.length && ear < 0; i++) {
      const a = pts[(i + pts.length - 1) % pts.length], b = pts[i], c = pts[(i + 1) % pts.length];
      if (cross(a, b, c) <= eps) continue;                       // reflex or flat
      if (fallback < 0) fallback = i;
      const blocked = pts.some((p, j) => j !== i && !same(p, a) && !same(p, c) && inside(p, a, b, c));
      if (!blocked) ear = i;
    }
    const i = ear >= 0 ? ear : fallback;                         // degenerate input: clip the first convex corner
    if (i < 0) break;
    tris.push([pts[(i + pts.length - 1) % pts.length], pts[i], pts[(i + 1) % pts.length]]);
    pts.splice(i, 1);
  }
  if (pts.length === 3 && cross(pts[0], pts[1], pts[2]) > eps) tris.push([pts[0], pts[1], pts[2]]);
  return tris;
}

/* ── outline of overlapping rings ─────────────────────────────────────── */
function insideRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Parameters along p→q where the segment a→b touches or crosses it (0 < t < 1). */
function cutsOn(p, q, a, b, eps) {
  const r = [q[0] - p[0], q[1] - p[1]], s = [b[0] - a[0], b[1] - a[1]];
  const rr = r[0] * r[0] + r[1] * r[1];
  const den = r[0] * s[1] - r[1] * s[0];
  const ap = [a[0] - p[0], a[1] - p[1]];
  const out = [];
  if (Math.abs(den) > eps * Math.sqrt(rr * (s[0] * s[0] + s[1] * s[1]))) {
    const t = (ap[0] * s[1] - ap[1] * s[0]) / den, u = (ap[0] * r[1] - ap[1] * r[0]) / den;
    if (u >= -eps && u <= 1 + eps) out.push(t);
  } else {
    // parallel: the other segment's ends, when they lie on this line
    const dist = Math.abs(ap[0] * r[1] - ap[1] * r[0]) / Math.sqrt(rr);
    if (dist <= 1e-7) for (const e of [a, b]) out.push(((e[0] - p[0]) * r[0] + (e[1] - p[1]) * r[1]) / rr);
  }
  return out.filter((t) => t > eps && t < 1 - eps);
}

/**
 * Boundary of the union of simple rings (e.g. the overlapping footprints of a
 * road bend): every edge is split where other edges meet it, and a piece is
 * kept when the union is on exactly one side of it. Returns closed rings
 * (counter-clockwise outer boundaries) and, if a chain does not close, open
 * polylines: [{ points, closed }].
 */
export function unionOutline(rings, eps = 1e-9) {
  const list = rings.map((r) => cleanRing(r, 1e-7)).filter((r) => r.length >= 3);
  if (!list.length) return [];
  const [ox, oy] = list[0][0];
  const local = list.map((r) => r.map(([x, y]) => [x - ox, y - oy]));
  const pad = 1e-4;
  const boxes = local.map((r) => {
    const xs = r.map((p) => p[0]), ys = r.map((p) => p[1]);
    return [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad];
  });
  const all = local.map((_, i) => i);
  const pieces = [];
  local.forEach((ring, ri) => {
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length];
      const ts = [0, 1];
      const x0 = Math.min(p[0], q[0]), x1 = Math.max(p[0], q[0]), y0 = Math.min(p[1], q[1]), y1 = Math.max(p[1], q[1]);
      const near = all.filter((k) => x1 >= boxes[k][0] && x0 <= boxes[k][2] && y1 >= boxes[k][1] && y0 <= boxes[k][3]);
      const inUnion = (pt) => near.some((k) => insideRing(pt, local[k]));
      for (const oi of near) {
        const other = local[oi];
        for (let j = 0; j < other.length; j++) {
          if (oi === ri && (j === i || j === (i + 1) % ring.length || (j + 1) % other.length === i)) continue;
          const a = other[j], b = other[(j + 1) % other.length];
          if (Math.max(a[0], b[0]) < x0 - pad || Math.min(a[0], b[0]) > x1 + pad
            || Math.max(a[1], b[1]) < y0 - pad || Math.min(a[1], b[1]) > y1 + pad) continue;
          ts.push(...cutsOn(p, q, a, b, eps));
        }
      }
      ts.sort((x, y) => x - y);
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const n = [-(q[1] - p[1]) / len, (q[0] - p[0]) / len], d = 1e-5;
      for (let k = 1; k < ts.length; k++) {
        if ((ts[k] - ts[k - 1]) * len < 1e-7) continue;
        const at = (t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
        const a = at(ts[k - 1]), b = at(ts[k]), m = at((ts[k - 1] + ts[k]) / 2);
        const left = inUnion([m[0] + n[0] * d, m[1] + n[1] * d]), right = inUnion([m[0] - n[0] * d, m[1] - n[1] * d]);
        if (left !== right) pieces.push(left ? [a, b] : [b, a]);   // union on the left
      }
    });
  });
  // chain the pieces end to start (keys rounded to 0.1 mm)
  const key = ([x, y]) => `${Math.round(x * 1e4)},${Math.round(y * 1e4)}`;
  const seen = new Set(), from = new Map();
  for (const piece of pieces) {
    const id = `${key(piece[0])}>${key(piece[1])}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const k = key(piece[0]);
    if (!from.has(k)) from.set(k, []);
    from.get(k).push(piece);
  }
  const used = new Set(), out = [];
  // Almost collinear edges leave a sliver too thin to test: carry on at the nearest piece, up to 2 cm on.
  const nearestStart = (at, first) => {
    let best = null, reach = 0.02;
    const gap = (p) => Math.hypot(p[0] - at[0], p[1] - at[1]);
    for (const pc of pieces) if (!used.has(pc) && gap(pc[0]) < reach) { best = pc; reach = gap(pc[0]); }
    return gap(first) < reach ? first : best;
  };
  for (const start of [...from.values()].flat()) {
    if (used.has(start)) continue;
    used.add(start);
    const pts = [start[0], start[1]];
    let closed = false;
    for (;;) {
      const k = key(pts.at(-1));
      if (k === key(pts[0])) { pts.pop(); closed = true; break; }
      const next = (from.get(k) || []).find((pc) => !used.has(pc)) || nearestStart(pts.at(-1), pts[0]);
      if (!next) break;
      if (next === pts[0]) { pts.pop(); closed = true; break; }
      used.add(next);
      pts.push(next[1]);
    }
    const clean = closed ? cleanRing(pts, 1e-6) : pts;
    if (clean.length >= 2) out.push({ points: clean.map(([x, y]) => [x + ox, y + oy]), closed });
  }
  return out;
}

/* ── module grid ─────────────────────────────────────────────────────── */
/** Clusters sorted values whose total spread stays within tol; value → cluster midpoint. */
function snapper(values, tol) {
  const sorted = [...new Set(values)].sort((a, b) => a - b), map = new Map();
  for (let i = 0; i < sorted.length;) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] - sorted[i] <= tol) j++;
    const mid = (sorted[i] + sorted[j]) / 2;
    for (let k = i; k <= j; k++) map.set(sorted[k], mid);
    i = j + 1;
  }
  return (v) => map.get(v);
}

/**
 * Merges collinear segments on one line: [{ from, to, group }] → runs where
 * each stretch belongs to the lowest group covering it, touching runs joined.
 */
function mergeRuns(segs, eps) {
  const events = [];
  for (const { from, to, group } of segs) if (to - from > eps) events.push([from, 1, group], [to, -1, group]);
  events.sort((p, q) => p[0] - q[0]);
  const active = new Map(), runs = [];
  const lowest = () => { let g = Infinity; for (const [k, n] of active) if (n > 0 && k < g) g = k; return g; };
  for (let i = 0; i < events.length;) {
    const x = events[i][0];
    for (; i < events.length && events[i][0] === x; i++) active.set(events[i][2], (active.get(events[i][2]) || 0) + events[i][1]);
    const next = events[i]?.[0];
    const group = lowest();
    if (next === undefined || group === Infinity || next - x <= eps) continue;
    const last = runs.at(-1);
    if (last && last.group === group && x - last.to <= eps) last.to = next;
    else runs.push({ from: x, to: next, group });
  }
  return runs;
}

/**
 * Modules grouped by the direction of their front edge (a line direction,
 * 0…π); each group gets the mean direction as its axis. Within a site the
 * projection turns parallel rows by a few µrad, so tol only has to absorb
 * that; a table turned by more keeps its own axis instead of being boxed
 * into a neighbour's (which would turn its edges into steps). 0 and π are
 * the same direction.
 */
function orientations(modules, tol = 1e-4) {
  const items = modules.filter((m) => m.corners.length === 4).map((m) => {
    const [a, b] = m.corners;
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    return { m, ang: ((ang % Math.PI) + Math.PI) % Math.PI };
  }).sort((p, q) => p.ang - q.ang);
  const groups = [];
  for (const it of items) {
    const g = groups.at(-1);
    if (g && it.ang - g.items.at(-1).ang <= tol && it.ang - g.items[0].ang <= 10 * tol) g.items.push(it);
    else groups.push({ items: [it] });
  }
  if (groups.length > 1 && Math.PI - items.at(-1).ang + items[0].ang <= tol) {
    const wrap = groups.pop().items.map((it) => ({ ...it, ang: it.ang - Math.PI }));
    groups[0].items = wrap.concat(groups[0].items);
  }
  return groups.map(({ items: list }) => ({
    angle: list.reduce((sum, it) => sum + it.ang, 0) / list.length,
    mods: list.map((it) => it.m),
  }));
}

/**
 * The module outlines as one clean line work: modules of the same orientation
 * are snapped to a shared grid (gaps up to tol between neighbours collapse to
 * one line on the middle of the gap), and every grid line is written once as a
 * continuous segment. Half-cut lines across the long side join up the same way.
 * modules: [{ corners: [[x, y] × 4] (front-left, front-right, back-right,
 * back-left), group }] → { edges: [{ a, b, group }], splits: [{ a, b, group }] }
 */
export function moduleGrid(modules, tol = 0.05) {
  const edges = [], splits = [];
  for (const { angle, mods } of orientations(modules)) {
    const U = [Math.cos(angle), Math.sin(angle)], V = [-U[1], U[0]];
    const [ox, oy] = mods[0].corners[0];
    const rects = mods.map(({ corners, group }) => {
      const us = corners.map(([x, y]) => (x - ox) * U[0] + (y - oy) * U[1]);
      const vs = corners.map(([x, y]) => (x - ox) * V[0] + (y - oy) * V[1]);
      const r = { u0: Math.min(...us), u1: Math.max(...us), v0: Math.min(...vs), v1: Math.max(...vs), group };
      return { ...r, uLong: r.u1 - r.u0 > r.v1 - r.v0 };
    });
    // bands: rows of modules whose v-ranges touch (within tol); each band snaps on its own
    rects.sort((p, q) => p.v0 - q.v0);
    const bands = [];
    for (const r of rects) {
      const band = bands.at(-1);
      if (band && r.v0 - band.top <= tol) { band.rects.push(r); band.top = Math.max(band.top, r.v1); } else bands.push({ top: r.v1, rects: [r] });
    }
    const point = (u, v) => [ox + U[0] * u + V[0] * v, oy + U[1] * u + V[1] * v];
    const H = new Map(), Vt = new Map(), S = new Map();
    const add = (map, key, seg) => { if (!map.has(key)) map.set(key, []); map.get(key).push(seg); };
    for (const { rects: rs } of bands) {
      const su = snapper(rs.flatMap((r) => [r.u0, r.u1]), tol), sv = snapper(rs.flatMap((r) => [r.v0, r.v1]), tol);
      for (const r of rs) {
        const u0 = su(r.u0), u1 = su(r.u1), v0 = sv(r.v0), v1 = sv(r.v1), g = r.group;
        add(H, v0, { from: u0, to: u1, group: g }); add(H, v1, { from: u0, to: u1, group: g });
        add(Vt, u0, { from: v0, to: v1, group: g }); add(Vt, u1, { from: v0, to: v1, group: g });
        if (r.uLong) add(S, `u${(u0 + u1) / 2}`, { from: v0, to: v1, group: g });
        else add(S, `v${(v0 + v1) / 2}`, { from: u0, to: u1, group: g });
      }
    }
    const eps = 1e-6;
    for (const [v, segs] of H) for (const r of mergeRuns(segs, eps)) edges.push({ a: point(r.from, v), b: point(r.to, v), group: r.group });
    for (const [u, segs] of Vt) for (const r of mergeRuns(segs, eps)) edges.push({ a: point(u, r.from), b: point(u, r.to), group: r.group });
    // the half-cut line crosses the long side half-way; neighbours' halves join up
    for (const [k, segs] of S) {
      const at = Number(k.slice(1));
      for (const r of mergeRuns(segs, eps)) {
        splits.push(k[0] === 'u'
          ? { a: point(at, r.from), b: point(at, r.to), group: r.group }
          : { a: point(r.from, at), b: point(r.to, at), group: r.group });
      }
    }
  }
  return { edges, splits };
}

/**
 * The panels of one table as equal rectangles that share their edges: the
 * table keeps its true size and is divided evenly, so the clearance between
 * panels does not show as a second line beside every edge. Panels that do not
 * sit on a regular grid keep their own corners.
 * table: { corners, modules: [{ corners }] } → [corners], in module order
 */
export function panelCells({ corners: [origin, along, , across], modules }) {
  const axis = (end, from, to) => {
    const d = [end[0] - origin[0], end[1] - origin[1]], length = Math.hypot(...d), dir = [d[0] / length, d[1] / length];
    const at = (p) => (p[0] - origin[0]) * dir[0] + (p[1] - origin[1]) * dir[1];
    const spans = modules.map(({ corners }) => [at(corners[from]), at(corners[to])]);
    const size = spans.length ? spans[0][1] - spans[0][0] : 0;
    const starts = spans.map(([a]) => a).sort((a, b) => a - b);
    const pitch = starts.slice(1).reduce((min, a, i) => (a - starts[i] > size / 2 ? Math.min(min, a - starts[i]) : min), Infinity);
    const gap = Number.isFinite(pitch) ? pitch - size : 0;
    const count = Math.max(1, Math.round((length + gap) / (size + gap)));
    return { dir, length, count, gap, spans };
  };
  if (!modules.length) return [];
  const u = axis(along, 0, 1), v = axis(across, 0, 3);
  const regular = (a) => a.spans.map(([from, to]) => {
    const i = Math.floor(((from + to) / 2 / a.length) * a.count);
    const lo = (a.length * i) / a.count, hi = (a.length * (i + 1)) / a.count, slack = a.gap + 0.005;
    return i >= 0 && i < a.count && Math.abs(from - lo) <= slack && Math.abs(to - hi) <= slack ? [lo, hi] : null;
  });
  const columns = regular(u), lines = regular(v);
  const point = (a, b) => [origin[0] + u.dir[0] * a + v.dir[0] * b, origin[1] + u.dir[1] * a + v.dir[1] * b];
  return modules.map(({ corners }, i) => {
    if (!columns[i] || !lines[i]) return corners;
    const [u0, u1] = columns[i], [v0, v1] = lines[i];
    return [point(u0, v0), point(u1, v0), point(u1, v1), point(u0, v1)];
  });
}

/**
 * Continuous rows are filled one column at a time, each its own table. Columns
 * standing a panel gap apart become one table again, so the whole row divides
 * evenly. Other tables pass through.
 */
export function joinColumns(tables, gap = 0.05) {
  const cell = (v) => Math.round(v / gap / 2), starts = new Map();
  const single = tables.filter(({ cols }) => cols === 1);
  for (const table of single) starts.set(table.corners[0].map(cell).join(':'), table);
  const near = ([x, y], [a, b]) => Math.hypot(x - a, y - b) <= gap;
  const next = (table) => {
    const [x, y] = table.corners[1].map(cell);
    for (const dx of [0, -1, 1]) for (const dy of [0, -1, 1]) {
      const other = starts.get(`${x + dx}:${y + dy}`);
      if (other && other !== table && near(other.corners[0], table.corners[1]) && near(other.corners[3], table.corners[2])) return other;
    }
    return null;
  };
  const followed = new Set(single.map(next));
  const out = tables.filter(({ cols }) => cols !== 1), used = new Set();
  for (const first of [...single.filter((table) => !followed.has(table)), ...single]) {
    if (used.has(first)) continue;
    const run = [];
    for (let table = first; table && !used.has(table); table = next(table)) { used.add(table); run.push(table); }
    const [a, , , d] = first.corners, [, b, c] = run.at(-1).corners;
    out.push({ corners: [a, b, c, d], modules: run.flatMap(({ modules }) => modules) });
  }
  return out;
}
