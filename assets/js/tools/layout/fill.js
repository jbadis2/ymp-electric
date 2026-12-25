/**
 * PV Layout — autofill engine.
 *
 * Works in a local plane in metres (x east, y true north; see geo.js). Rows run
 * across the facing direction (azimuth: 0° south, +90° west, −90° east, as in
 * PVGIS). Each row is a strip of depth a = D·cos β, where D is the depth of the
 * table along the slope (e.g. 2P = two module lengths plus one gap); rows
 * repeat every pitch d (front edge to front edge, horizontal).
 *
 * For every strip the engine finds the stretches where a table fits with the
 * required clearance from the boundary (setback), keep-out zones and roads,
 * then places whole tables along it. Every table is finally checked exactly
 * (all corners inside, distance to every edge), so a table never crosses a
 * boundary or a setback line. The row and column offsets are chosen to fit the
 * most modules. Pure functions, no DOM.
 */

import { roadExclusions } from './road-junctions.js?v=__BUILD__';
import { terrainSpacing } from './terrain-pitch.js?v=__BUILD__';
import { cutStretches, edgesAlongRows, endClearances, fromRoad, siteParts, touching, touchingStarts, worth } from './road-align.js?v=__BUILD__';

const D2R = Math.PI / 180;
const EPS = 1e-7;

/* ── defaults and limits ─────────────────────────────────────────────── */
export const DEFAULTS = {
  modLen: 2.278,     // m, long side of the module
  modWid: 1.134,     // m, short side
  wp: 580,           // W per module
  orient: 'P',       // 'P' portrait (long side up the slope) | 'L' landscape
  stack: 2,          // modules in the depth of a table (1P, 2P …)
  tableMode: 'table',// 'table' fixed tables | 'row' continuous rows
  cols: 14,          // modules along a table
  tilt: 20,          // β, degrees
  azimuth: 0,        // degrees, 0 = south
  pitch: 8,          // d, metres
  autoPitch: true,   // d from the winter-solstice rule of the Pitch Calculator
  terrainPitch: false, // the same rule from the height of the ground under the tables (terrain-pitch.js)
  minGap: 1,         // m, least clear gap between rows with terrainPitch
  gapMod: 0.02,      // m between modules
  gapTable: 0.5,     // m between tables along a row
  setback: 3,        // m from the boundary
  keepout: 1,        // m from keep-out zones
  align: 'grid',     // 'grid' columns aligned across rows | 'free' most tables per row
                     // | 'opt' staggered: every stretch on its own, leftovers take shorter tables
                     // | 'custom' only the permitted total panel counts
  roadAlign: false,  // on top of any of these: the panels beside a road exactly at its clearance (road-align.js)
  tableSizes: null,  // array of permitted total panel counts in custom mode
  minCols: 0,        // shortest table in 'opt' (modules); 0 = half a full table, rounded up
};

export const LIMITS = {
  modLen: { min: 0.3, max: 4 },
  modWid: { min: 0.3, max: 3 },
  wp: { min: 10, max: 2000 },
  stack: { min: 1, max: 6, integer: true },
  cols: { min: 1, max: 200, integer: true },
  tilt: { min: 0, max: 60 },
  azimuth: { min: -180, max: 180 },
  pitch: { min: 0.3, max: 100 },
  gapMod: { min: 0, max: 1 },
  gapTable: { min: 0, max: 50 },
  setback: { min: 0, max: 100 },
  keepout: { min: 0, max: 100 },
  minGap: { min: 0, max: 50 },
};

export const NUMERIC = Object.keys(LIMITS);

export function parseTableSizes(raw, stack) {
  const max = Number.isInteger(stack) && stack >= LIMITS.stack.min && stack <= LIMITS.stack.max
    ? stack * LIMITS.cols.max : 0;
  const values = typeof raw === 'string' ? raw.trim().split(/[\s,;]+/) : raw;
  if (!Array.isArray(values) || !values.length) return null;
  const numbers = [];
  for (const value of values) {
    const n = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
    if (!Number.isInteger(n) || n < 1 || n > max) return null;
    numbers.push(n);
  }
  return [...new Set(numbers)].sort((a, b) => b - a);
}

/** Problems in the numeric inputs: [{ field, code, params }] (empty = ok). */
export function validate(p) {
  const errors = [];
  const custom = p.tableMode !== 'row' && p.align === 'custom';
  for (const f of NUMERIC) {
    if (f === 'pitch' && p.autoPitch) continue;
    if (f === 'minGap' && !p.terrainPitch) continue;
    if (f === 'cols' && (p.tableMode === 'row' || custom)) continue;
    if (f === 'gapTable' && p.tableMode === 'row') continue;
    const v = p[f], lim = LIMITS[f];
    if (typeof v !== 'number' || !Number.isFinite(v)) errors.push({ field: f, code: 'required' });
    else if (v < lim.min || v > lim.max) errors.push({ field: f, code: 'range', params: { min: lim.min, max: lim.max } });
    else if (lim.integer && !Number.isInteger(v)) errors.push({ field: f, code: 'integer' });
  }
  if (custom && !parseTableSizes(p.tableSizes, p.stack)) errors.push({ field: 'tableSizes', code: 'tableSizes' });
  return errors;
}

/* ── table geometry ──────────────────────────────────────────────────── */
/**
 * Dimensions of one table.
 *  ml  module size up the slope     mw  module size along the row
 *  D   table depth along the slope  W   table width along the row
 *  a   horizontal depth of a row (D·cos β)   h  height of the top edge (D·sin β)
 */
export function tableGeom(p) {
  const ml = p.orient === 'L' ? p.modWid : p.modLen;
  const mw = p.orient === 'L' ? p.modLen : p.modWid;
  const custom = p.align === 'custom' && p.tableMode !== 'row' ? parseTableSizes(p.tableSizes, p.stack) : null;
  const cols = p.tableMode === 'row' ? 1 : custom ? Math.ceil(custom[0] / p.stack) : p.cols;
  const D = p.stack * ml + (p.stack - 1) * p.gapMod;
  const W = cols * mw + (cols - 1) * p.gapMod;
  const b = p.tilt * D2R;
  return { ml, mw, cols, D, W, a: D * Math.cos(b), h: D * Math.sin(b), step: W + (p.tableMode === 'row' ? p.gapMod : p.gapTable) };
}

/**
 * Shade-free pitch at solar noon on 21 December (same rule as the Pitch
 * Calculator, flat ground): α = 90° − φ − 23.5°, d = a + h / tan α.
 */
export function autoPitch(p, latitude) {
  const g = tableGeom(p);
  const alpha = 90 - Math.abs(latitude) - 23.5;
  if (alpha <= 1) return NaN;
  return g.a + g.h / Math.tan(alpha * D2R);
}

/* ── polygon helpers ─────────────────────────────────────────────────── */
export function area(poly) {
  let s = 0;
  for (let i = 0, n = poly.length; i < n; i++) {
    const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % n];
    s += x1 * y2 - x2 * y1;
  }
  return Math.abs(s) / 2;
}

export function centroid(poly) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0, n = poly.length; i < n; i++) {
    const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % n];
    const c = x1 * y2 - x2 * y1;
    a += c; cx += (x1 + x2) * c; cy += (y1 + y2) * c;
  }
  if (Math.abs(a) < 1e-12) {
    const n = poly.length;
    return [poly.reduce((s, p) => s + p[0], 0) / n, poly.reduce((s, p) => s + p[1], 0) / n];
  }
  return [cx / (3 * a), cy / (3 * a)];
}

export function pointInPolygon(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function segsCross(a, b, c, d) {
  const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const d1 = o(c, d, a), d2 = o(c, d, b), d3 = o(a, b, c), d4 = o(a, b, d);
  return ((d1 > EPS && d2 < -EPS) || (d1 < -EPS && d2 > EPS)) && ((d3 > EPS && d4 < -EPS) || (d3 < -EPS && d4 > EPS));
}

/** True when two non-adjacent edges of the polygon cross. */
export function selfIntersects(poly) {
  const n = poly.length;
  if (n < 4) return false;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (segsCross(poly[i], poly[(i + 1) % n], poly[j], poly[(j + 1) % n])) return true;
    }
  }
  return false;
}

/** Length of each edge i → i+1. */
export const edgeLengths = (poly) => poly.map((p, i) => {
  const q = poly[(i + 1) % poly.length];
  return Math.hypot(q[0] - p[0], q[1] - p[1]);
});

/**
 * Points inside the polygon: the middle of each stretch on a line half-way
 * between two vertex heights. A concave site, whose centroid may fall
 * outside it, still gets points deep inside each of its parts.
 */
function interiorPoints(poly) {
  const ys = [...new Set(poly.map((q) => q[1]))].sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i + 1 < ys.length; i++) {
    const y = (ys[i] + ys[i + 1]) / 2;
    for (const [a, b] of section(poly, y)) out.push([(a + b) / 2, y]);
  }
  return out;
}

/**
 * Two sites overlap when their interiors meet by more than `tol` (metres);
 * a shared edge or corner is fine. Each site is filled on its own, so
 * overlapping sites would place and count the same modules twice.
 */
export function sitesOverlap(a, b, tol = 0.01) {
  const box = (poly) => poly.reduce((r, [x, y]) => [Math.min(r[0], x), Math.min(r[1], y), Math.max(r[2], x), Math.max(r[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);
  const [ax1, ay1, ax2, ay2] = box(a), [bx1, by1, bx2, by2] = box(b);
  if (Math.min(ax2, bx2) - Math.max(ax1, bx1) <= tol || Math.min(ay2, by2) - Math.max(ay1, by1) <= tol) return false;
  const cr = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const proper = (p1, p2, q1, q2) => {
    const la = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) || 1, lb = Math.hypot(q2[0] - q1[0], q2[1] - q1[1]) || 1;
    const d1 = cr(q1, q2, p1) / lb, d2 = cr(q1, q2, p2) / lb, d3 = cr(p1, p2, q1) / la, d4 = cr(p1, p2, q2) / la;
    return ((d1 > tol && d2 < -tol) || (d1 < -tol && d2 > tol)) && ((d3 > tol && d4 < -tol) || (d3 < -tol && d4 > tol));
  };
  for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) {
    if (proper(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length])) return true;
  }
  const strictlyIn = (pt, poly) => pointInPolygon(pt[0], pt[1], poly)
    && poly.every((q, i) => ptSegDist(pt, q, poly[(i + 1) % poly.length]) > tol);
  const probes = (poly) => {
    const out = poly.map((q, i) => { const r = poly[(i + 1) % poly.length]; return [(q[0] + r[0]) / 2, (q[1] + r[1]) / 2]; });
    const c = centroid(poly);
    if (pointInPolygon(c[0], c[1], poly)) out.push(c);
    return [...poly, ...out, ...interiorPoints(poly)];
  };
  return probes(a).some((pt) => strictlyIn(pt, b)) || probes(b).some((pt) => strictlyIn(pt, a));
}

/* ── interval sets (sorted, disjoint [a, b] pairs) ──────────────────── */
function intersectSets(A, B) {
  const out = [];
  let i = 0, j = 0;
  while (i < A.length && j < B.length) {
    const lo = Math.max(A[i][0], B[j][0]), hi = Math.min(A[i][1], B[j][1]);
    if (hi > lo) out.push([lo, hi]);
    if (A[i][1] < B[j][1]) i++; else j++;
  }
  return out;
}
function subtractInterval(A, lo, hi) {
  if (!(hi > lo)) return A;
  const out = [];
  for (const [a, b] of A) {
    if (hi <= a || lo >= b) { out.push([a, b]); continue; }
    if (lo > a) out.push([a, lo]);
    if (hi < b) out.push([hi, b]);
  }
  return out;
}

/** Cross-section of a polygon with the line v = const (uv frame) → interval set. */
const section = (poly, v) => sectionOf(poly.map((p, i) => [p, poly[(i + 1) % poly.length]]), v);
/** The same from the polygon's edges; those that do not reach the line may be left out. */
function sectionOf(edges, v) {
  const xs = [];
  for (const [[u1, v1], [u2, v2]] of edges) {
    if ((v1 > v) !== (v2 > v)) xs.push(u1 + ((v - v1) * (u2 - u1)) / (v2 - v1));
  }
  xs.sort((p, q) => p - q);
  const out = [];
  for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] > xs[i]) out.push([xs[i], xs[i + 1]]);
  return out;
}

/** Whether the whole segment lies in the union of the sites, including their edges. */
export function segmentWithinSites(a, b, sites) {
  const dx = b[0] - a[0], dy = b[1] - a[1], length = Math.hypot(dx, dy);
  if (length <= EPS) return true;
  const u = dx / length, v = dy / length;
  const spans = [];
  for (const ring of sites) {
    // Turn the segment into [0, length] on the scan line. The cross-section
    // can contain several intervals when a site has a recess.
    const aligned = ring.map(([x, y]) => {
      const rx = x - a[0], ry = y - a[1], across = -rx * v + ry * u;
      return [rx * u + ry * v, Math.abs(across) <= EPS ? 0 : across];
    });
    spans.push(...section(aligned, 0));
    for (let i = 0; i < aligned.length; i++) {
      const [x0, y0] = aligned[i], [x1, y1] = aligned[(i + 1) % aligned.length];
      if (y0 === 0 && y1 === 0) spans.push([Math.min(x0, x1), Math.max(x0, x1)]);
    }
  }
  spans.sort(([a0], [b0]) => a0 - b0);
  let end = 0;
  for (const [lo, hi] of spans) {
    if (lo > end + EPS) return false;
    end = Math.max(end, hi);
    if (end >= length - EPS) return true;
  }
  return false;
}

/** Section of the convex polygon `pts` at line v → [lo, hi] or null. */
function convexSection(pts, v) {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0, n = pts.length; i < n; i++) {
    const [u1, v1] = pts[i], [u2, v2] = pts[(i + 1) % n];
    if ((v1 - v) * (v2 - v) <= 0 && v1 !== v2) {
      const u = u1 + ((v - v1) * (u2 - u1)) / (v2 - v1);
      if (u < lo) lo = u; if (u > hi) hi = u;
    } else if (v1 === v && v2 === v) {
      lo = Math.min(lo, u1, u2); hi = Math.max(hi, u1, u2);
    }
  }
  return lo <= hi ? [lo, hi] : null;
}

/**
 * Points closer than r to the segment AB, on the line v → [lo, hi] or null.
 * The capsule is the band around AB plus two disks at the ends.
 */
function capsuleSection(A, B, r, v) {
  let lo = Infinity, hi = -Infinity;
  for (const P of [A, B]) {
    const dv = v - P[1];
    if (Math.abs(dv) < r) {
      const w = Math.sqrt(r * r - dv * dv);
      lo = Math.min(lo, P[0] - w); hi = Math.max(hi, P[0] + w);
    }
  }
  const du = B[0] - A[0], dv = B[1] - A[1], L = Math.hypot(du, dv);
  if (L > EPS) {
    const nu = (-dv / L) * r, nv = (du / L) * r;
    const s = convexSection([[A[0] + nu, A[1] + nv], [B[0] + nu, B[1] + nv], [B[0] - nu, B[1] - nv], [A[0] - nu, A[1] - nv]], v);
    if (s) { lo = Math.min(lo, s[0]); hi = Math.max(hi, s[1]); }
  }
  return lo < hi ? [lo, hi] : null;
}

/* ── exact checks for one table (axis-aligned box in the uv frame) ──── */
function segBoxCross(A, B, x1, y1, x2, y2) {
  // Liang–Barsky against the open box (shrunk by a hair)
  const e = 1e-6;
  x1 += e; y1 += e; x2 -= e; y2 -= e;
  let t0 = 0, t1 = 1;
  const dx = B[0] - A[0], dy = B[1] - A[1];
  const clip = (p, q) => {
    if (Math.abs(p) < 1e-15) return q >= 0;
    const r = q / p;
    if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
    return true;
  };
  return clip(-dx, A[0] - x1) && clip(dx, x2 - A[0]) && clip(-dy, A[1] - y1) && clip(dy, y2 - A[1]) && t0 <= t1;
}
const ptSegDist = (P, A, B) => {
  const du = B[0] - A[0], dv = B[1] - A[1], L2 = du * du + dv * dv;
  let t = L2 ? ((P[0] - A[0]) * du + (P[1] - A[1]) * dv) / L2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(P[0] - A[0] - t * du, P[1] - A[1] - t * dv);
};
const ptBoxDist = (P, x1, y1, x2, y2) => Math.hypot(Math.max(x1 - P[0], 0, P[0] - x2), Math.max(y1 - P[1], 0, P[1] - y2));
function segBoxDist(A, B, x1, y1, x2, y2) {
  if (segBoxCross(A, B, x1, y1, x2, y2)) return 0;
  let d = Math.min(ptBoxDist(A, x1, y1, x2, y2), ptBoxDist(B, x1, y1, x2, y2));
  for (const C of [[x1, y1], [x2, y1], [x2, y2], [x1, y2]]) d = Math.min(d, ptSegDist(C, A, B));
  return d;
}

function polygonEntersBox(poly, [x1, y1, x2, y2]) {
  if (pointInPolygon((x1 + x2) / 2, (y1 + y2) / 2, poly)) return true;
  for (let i = 0; i < poly.length; i++) {
    const [x, y] = poly[i];
    if (x > x1 + 1e-6 && x < x2 - 1e-6 && y > y1 + 1e-6 && y < y2 - 1e-6) return true;
    if (segBoxCross(poly[i], poly[(i + 1) % poly.length], x1, y1, x2, y2)) return true;
  }
  return false;
}

export function boxFits(box, outer, setback, zones, keepout, roads) {
  const [x1, y1, x2, y2] = box;
  for (const [x, y] of [[x1, y1], [x2, y1], [x2, y2], [x1, y2]]) if (!pointInPolygon(x, y, outer)) return false;
  for (let i = 0, n = outer.length; i < n; i++) {
    const A = outer[i], B = outer[(i + 1) % n];
    if (segBoxCross(A, B, x1, y1, x2, y2)) return false;
    if (setback > 0 && segBoxDist(A, B, x1, y1, x2, y2) < setback - 1e-6) return false;
  }
  for (const z of zones) {
    if (pointInPolygon((x1 + x2) / 2, (y1 + y2) / 2, z)) return false;
    for (const [x, y] of z) if (x > x1 + 1e-6 && x < x2 - 1e-6 && y > y1 + 1e-6 && y < y2 - 1e-6) return false;
    for (let i = 0, n = z.length; i < n; i++) {
      const A = z[i], B = z[(i + 1) % n];
      if (segBoxCross(A, B, x1, y1, x2, y2)) return false;
      if (keepout > 0 && segBoxDist(A, B, x1, y1, x2, y2) < keepout - 1e-6) return false;
    }
  }
  for (const { ring, minU, maxU, minV, maxV } of roads) {
    if (x2 <= minU || x1 >= maxU || y2 <= minV || y1 >= maxV) continue;
    if (polygonEntersBox(ring, box)) return false;
  }
  return true;
}

/** Horizontal extent of each convex part of the road inside the row strip. */
function subtractRoads(free, va, vb, roads) {
  for (const { ring, minU, maxU, minV, maxV } of roads) {
    if (vb <= minV || va >= maxV) continue;
    if (va <= minV && vb >= maxV) {
      free = subtractInterval(free, minU, maxU);
    } else {
      let left = Infinity, right = -Infinity;
      for (const [u, v] of ring) {
        if (v < va || v > vb) continue;
        left = Math.min(left, u);
        right = Math.max(right, u);
      }
      for (const v of [va, vb]) {
        const section = convexSection(ring, v);
        if (!section) continue;
        left = Math.min(left, section[0]);
        right = Math.max(right, section[1]);
      }
      free = subtractInterval(free, left, right);
    }
    if (!free.length) break;
  }
  return free;
}

/* ── one strip: where can a table stand? ─────────────────────────────── */
function stripFree(va, vb, outer, setback, zones, keepout) {
  const lo = va + 1e-6, hi = vb - 1e-6;
  // only the edges within the clearance of the strip can matter on its lines
  const near = (poly, r) => {
    const out = [];
    for (let i = 0, m = poly.length; i < m; i++) {
      const A = poly[i], B = poly[(i + 1) % m];
      if (Math.max(A[1], B[1]) + r >= lo && Math.min(A[1], B[1]) - r <= hi) out.push([A, B]);
    }
    return out;
  };
  const outerEdges = near(outer, setback), zoneEdges = zones.map((z) => near(z, keepout));
  const vs = new Set([lo, hi]);
  const n = Math.max(1, Math.ceil((hi - lo) / 0.25));
  for (let i = 1; i < n; i++) vs.add(lo + ((hi - lo) * i) / n);
  const addBreaks = (edges, r) => {
    for (const [A, B] of edges) {
      const cand = [A[1]];
      if (r > 0) {
        const du = B[0] - A[0], dv = B[1] - A[1], L = Math.hypot(du, dv) || 1;
        const off = (du / L) * r;
        cand.push(A[1] + off, A[1] - off, A[1] + r, A[1] - r);
      }
      for (const v of cand) vs.add(Math.min(hi, Math.max(lo, v)));
    }
  };
  addBreaks(outerEdges, setback);
  for (const edges of zoneEdges) addBreaks(edges, keepout);

  let free = null;
  for (const v of vs) {
    let s = sectionOf(outerEdges, v);
    const clear = (edges, r) => {
      if (!(r > 0)) return;
      for (const [A, B] of edges) {
        if (!s.length) return;
        if (Math.max(A[1], B[1]) + r < v || Math.min(A[1], B[1]) - r > v) continue;
        const c = capsuleSection(A, B, r, v);
        if (c) s = subtractInterval(s, c[0], c[1]);
      }
    };
    clear(outerEdges, setback);
    for (const edges of zoneEdges) {
      for (const [a, b] of sectionOf(edges, v)) s = subtractInterval(s, a, b);
      clear(edges, keepout);
    }
    free = free ? intersectSets(free, s) : s;
    if (!free.length) break;
  }
  return free || [];
}

/* ── placement of tables along the free stretches ───────────────────── */
/**
 * Two stretches of a row with less than `gap` between them (a thin zone, a notch of the boundary) are
 * placed separately, so the space that is missing comes off the one with more to spare. An end that
 * stands at a road (p.roadAlign) stays, unless only the tip of a road, narrower than `road`, comes between; stretches shorter than the `least` table hold nothing.
 */
function keepGaps(stretches, { gap, step, least, onColumns, road }) {
  const out = stretches.filter(({ a, b }) => b - a >= least - 1e-9).map((s) => ({ ...s }));
  const spare = ({ a, b }) => (b - a + gap + 1e-9) % step;
  for (let i = 1; i < out.length; i++) {
    const A = out[i - 1], B = out[i], missing = gap - (B.a - A.b);
    if (missing <= 1e-9 || (A.right && B.left && B.a - A.b >= road - 1e-6)) continue;
    if (onColumns && !A.left && !A.right && !B.left && !B.right) continue;   // common columns keep the gap
    if (A.right || (!B.left && spare(B) > spare(A))) B.a += missing;
    else A.b -= missing;
  }
  return out;
}

function placeRow(free, W, step, align, u0) {
  const out = [];
  for (const [a, b] of free) {
    if (b - a < W - 1e-9) continue;
    if (align === 'free') {
      const k = Math.floor((b - a - W) / step + 1e-9) + 1;
      const start = a + (b - a - (W + (k - 1) * step)) / 2;     // centred in the stretch
      for (let j = 0; j < k; j++) out.push(start + j * step);
    } else {
      let j = Math.ceil((a - u0) / step - 1e-9);
      for (let u = u0 + j * step; u + W <= b + 1e-9; u = u0 + (++j) * step) out.push(u);
    }
  }
  return out;
}

/** Best common column offset for aligned tables (one table starts at a stretch start). */
function bestColumnOffset(rows, W, step) {
  const cands = new Set([0]);
  for (const r of rows) for (const [a] of r.free) cands.add(((a % step) + step) % step);
  let best = 0, bestN = -1;
  for (const u0 of cands) {
    let n = 0;
    for (const r of rows) {
      for (const [a, b] of r.free) {
        if (b - a < W) continue;
        const j0 = Math.ceil((a - u0) / step - 1e-9), j1 = Math.floor((b - W - u0) / step + 1e-9);
        if (j1 >= j0) n += j1 - j0 + 1;
      }
    }
    if (n > bestN) { bestN = n; best = u0; }
  }
  return best;
}

/* ── 'opt': staggered rows, shorter tables in the leftovers ─────────── */
/** Shortest table the 'opt' layout may place, in modules along the row. */
export function minTableCols(p) {
  const cols = tableGeom(p).cols, m = Number(p.minCols);
  return Number.isInteger(m) && m >= 1 ? Math.min(m, cols) : Math.ceil(cols / 2);
}

/** Width along the row of a table of c modules. */
const widthOf = (g, gapMod, c) => c * g.mw + (c - 1) * gapMod;

/**
 * Table lengths (modules) for one free stretch of length L: as many full
 * tables as fit, then the leftover takes one shorter table. When that table
 * would be shorter than minCols, the last full table and the leftover share
 * the length as two tables. Continuous rows take every module that fits.
 * Fewer tables mean fewer gaps, so this is the most modules a stretch holds.
 */
function packSizes(L, g, p, minCols) {
  const unit = g.mw + p.gapMod;
  if (p.tableMode === 'row') return new Array(Math.max(0, Math.floor((L + p.gapMod) / unit + 1e-9))).fill(1);
  const sizes = [];
  if (L < widthOf(g, p.gapMod, minCols) - 1e-9) return sizes;
  const k = L >= g.W - 1e-9 ? Math.floor((L - g.W) / g.step + 1e-9) + 1 : 0;
  for (let i = 0; i < k; i++) sizes.push(g.cols);
  const rest = k ? L - k * g.step : L;
  const c = Math.min(g.cols - 1, Math.floor((rest + p.gapMod) / unit + 1e-9));
  if (c >= minCols) sizes.push(c);
  else if (c >= 1 && k && g.cols + c - minCols >= minCols) { sizes[k - 1] = g.cols + c - minCols; sizes.push(minCols); }
  return sizes;
}

/**
 * Places the tables of one stretch, each checked exactly with fits(u1, u2).
 * The group is centred (then flush left, flush right); a table that does not
 * fit at an end of the stretch is shortened from that end, down to minCols.
 * The plain centred full tables of 'free' are the last fallback, so a stretch
 * never holds fewer modules than with 'free'.
 * @returns {{u:number, c:number}[]}
 */
function placeRun({ a, b, sizes }, g, p, minCols, fits) {
  const gap = p.tableMode === 'row' ? p.gapMod : p.gapTable;
  const total = sizes.reduce((s, c) => s + widthOf(g, p.gapMod, c), 0) + (sizes.length - 1) * gap;
  const target = sizes.reduce((s, c) => s + c, 0);
  const unit = g.mw + p.gapMod;
  const lowest = p.tableMode === 'row' ? 1 : minCols;
  const attempt = (start, list) => {
    const out = [];
    let u = start, n = 0;
    list.forEach((c0, i) => {
      const w0 = widthOf(g, p.gapMod, c0);
      let item = fits(u, u + w0) ? { u, c: c0 } : null;
      const first = i === 0, last = i === list.length - 1;
      for (let c = c0 - 1; !item && c >= lowest && (first || last); c--) {
        if (last && fits(u, u + widthOf(g, p.gapMod, c))) item = { u, c };
        else if (first && fits(u + (c0 - c) * unit, u + w0)) item = { u: u + (c0 - c) * unit, c };
      }
      if (item) { out.push(item); n += item.c; }
      u += w0 + gap;
    });
    return { out, n };
  };
  let best = null;
  const slack = b - a - total;
  for (const start of [a + slack / 2, a, b - total]) {
    const r = attempt(start, sizes);
    if (!best || r.n > best.n) best = r;
    if (best.n === target) return best.out;
  }
  // 'free': whole tables only, centred
  const k = b - a >= g.W - 1e-9 ? Math.floor((b - a - g.W) / g.step + 1e-9) + 1 : 0;
  if (k) {
    const w = g.W + (k - 1) * g.step;
    const r = attempt(a + (b - a - w) / 2, new Array(k).fill(g.cols));
    if (r.n > best.n) best = r;
  }
  return best.out;
}

const customCols = (panels, p) => Math.ceil(panels / p.stack);
const customWidth = (panels, g, p) => widthOf(g, p.gapMod, customCols(panels, p));

/**
 * Share a packing table across every free stretch. A table contributes its
 * width plus one gap, and a stretch gets the last gap back as extra capacity.
 * The dynamic program finds the minimum width for each attainable panel count.
 */
function customPacker(allowed, g, p) {
  const gcd = (a, b) => b ? gcd(b, a % b) : a;
  const factor = allowed.reduce(gcd);
  const choices = allowed.map((panels) => ({ units: panels / factor, width: customWidth(panels, g, p) + p.gapTable }));
  const density = Math.max(...choices.map(({ units, width }) => units / width));
  const widths = [0], steps = [0], counts = [0];
  return (length) => {
    const budget = length + p.gapTable + 1e-9;
    const limit = Math.floor(budget * density);
    for (let n = widths.length; n <= limit; n++) {
      let width = Infinity, step = 0, count = Infinity;
      for (const choice of choices) {
        const prev = n - choice.units;
        if (prev < 0 || !Number.isFinite(widths[prev])) continue;
        const candidate = widths[prev] + choice.width;
        const tables = counts[prev] + 1;
        if (candidate < width - 1e-9 || (Math.abs(candidate - width) <= 1e-9 && tables < count)) {
          width = candidate;
          step = choice.units;
          count = tables;
        }
      }
      widths.push(width);
      steps.push(step);
      counts.push(count);
    }
    let n = limit;
    while (widths[n] > budget) n--;
    const order = [];
    while (n > 0) {
      const step = steps[n];
      order.push(step * factor);
      n -= step;
    }
    return order;
  };
}

function placeCustomRun({ a, b, sizes }, g, p, allowed, fits) {
  const total = sizes.reduce((n, size) => n + customWidth(size, g, p), (sizes.length - 1) * p.gapTable);
  const target = sizes.reduce((n, size) => n + size, 0);
  let best = [], bestCount = 0;
  for (const start of [a + (b - a - total) / 2, a, b - total]) {
    const placed = [];
    let count = 0, u = start;
    for (const [i, panels] of sizes.entries()) {
      const width = customWidth(panels, g, p), end = u + width;
      let size = panels, at = u;
      if (!fits(u, end)) {
        size = 0;
        for (const candidate of allowed) {
          if (candidate >= panels) continue;
          const shorter = customWidth(candidate, g, p);
          if (i === sizes.length - 1 && fits(u, u + shorter)) { size = candidate; break; }
          if (i === 0 && fits(end - shorter, end)) { size = candidate; at = end - shorter; break; }
        }
      }
      if (size) {
        placed.push({ u: at, c: customCols(size, p), panels: size });
        count += size;
      }
      u = end + p.gapTable;
    }
    if (count === target) return placed;
    if (count > bestCount) { best = placed; bestCount = count; }
  }
  return best;
}

/**
 * Fill the boundary with tables.
 * @param {number[][]} boundary  local metres [[x, y], …]
 * @param {number[][][]} zones   keep-out polygons, local metres
 * @param {object} p             inputs (see DEFAULTS); p.pitch must be final
 * @param {{points:number[][],width:number,offset:number}[]} roads  centerlines in local metres, one offset per side
 * @param {number[][][]} roadBoundaries  all site boundaries for consistent road end cuts
 * @param {boolean} junctions    keep panels off the rounded corners where roads meet too
 * @param {{terrain:object, latitude:number}|null} ground  heights in the same local metres, for p.terrainPitch
 * @returns {{ tables, frame, geom, rows }}
 *   tables: [{ row, cols, corners: [[x,y]×4], modules: [{ key, corners }] }]
 *   (cols: module slots across that table; custom sizes may leave some empty;
 *   with p.terrainPitch also pitch, the distance to the row in front)
 */
export function fill(boundary, zones, p, roads = [], roadBoundaries = [boundary], junctions = true, ground = null) {
  const g = tableGeom(p);
  const A = p.azimuth * D2R;
  const r = [Math.cos(A), -Math.sin(A)];          // along the row
  const b = [Math.sin(A), Math.cos(A)];           // towards the back of the row (away from the sun)
  const toUV = ([x, y]) => [x * r[0] + y * r[1], x * b[0] + y * b[1]];
  const toXY = (u, v) => [u * r[0] + v * b[0], u * r[1] + v * b[1]];
  const frame = { r, b, toUV, toXY };
  const empty = { tables: [], frame, geom: g, rows: 0 };
  const custom = p.align === 'custom' && p.tableMode !== 'row';
  const allowed = custom ? parseTableSizes(p.tableSizes, p.stack) : null;
  if (custom && !allowed) return empty;
  if (!boundary || boundary.length < 3 || !(p.pitch >= g.a - 1e-9) || !(g.a > 0) || !(g.W > 0)) return empty;

  const outer = boundary.map(toUV);
  const zs = (zones || []).filter((z) => z && z.length >= 3).map((z) => z.map(toUV));
  const roadParts = [...roadExclusions(roads, roadBoundaries, junctions), ...(p.roadAlign ? endClearances(roads) : [])].map((part) => {
    const ring = part.map(toUV), us = ring.map((point) => point[0]), vs = ring.map((point) => point[1]);
    return { ring, minU: Math.min(...us), maxU: Math.max(...us), minV: Math.min(...vs), maxV: Math.max(...vs) };
  });
  const vMin = Math.min(...outer.map((q) => q[1])) + p.setback;
  const vMax = Math.max(...outer.map((q) => q[1])) - p.setback;
  if (vMax - vMin < g.a) return empty;

  // Row offset: try evenly spaced starts within one pitch, keep the one with most tables.
  const opt = p.align === 'opt' || p.align === 'custom';
  const packCustom = custom ? customPacker(allowed, g, p) : null;
  const minCols = minTableCols(p);
  const phases = Math.min(24, Math.max(1, Math.ceil(p.pitch / 0.25)));
  // The free stretches are ranked first (cheap, ~99.9 % exact); the exact
  // per-table check then runs only on the three best phases ('opt': on every
  // phase that could still beat the best, counting modules).
  const cands = [];
  const openAt = (v) => stripFree(v, v + g.a, outer, p.setback, zs, p.keepout);
  const clearOfRoads = (open, v) => (roadParts.length && open.length ? subtractRoads(open, v, v + g.a, roadParts) : open);
  const freeAt = (v) => clearOfRoads(openAt(v), v);
  const fitsAt = (v) => (u1, u2) => boxFits([u1, v, u2, v + g.a], outer, p.setback, zs, p.keepout, roadParts);
  const least = custom ? Math.min(...allowed.map((panels) => customWidth(panels, g, p))) : opt ? widthOf(g, p.gapMod, p.tableMode === 'row' ? 1 : minCols) : g.W;
  const spaced = (stretches) => keepGaps(stretches, {
    gap: p.tableMode === 'row' ? p.gapMod : p.gapTable, step: g.step, least, onColumns: !opt && p.align !== 'free',
    road: Math.min(...roads.map(({ width }) => width)),
  });
  const spacedAt = (v) => spaced(freeAt(v).map(([a, b]) => ({ a, b })));
  const rowsFrom = (v0) => {
    const rows = [];
    for (let v = v0; v + g.a <= vMax + 1e-9; v += p.pitch) {
      const free = spacedAt(v).map(({ a, b }) => [a, b]);
      if (free.length) rows.push({ v, free });
    }
    return rows;
  };
  const panelsOf = (items) => items.reduce((sum, { c, panels = p.stack * c }) => sum + panels, 0);
  const toRoads = p.roadAlign && roadParts.length > 0, edges = toRoads ? edgesAlongRows(roadParts) : [];
  const stretchesAt = (v) => {
    const open = openAt(v);
    return spaced(cutStretches(open, clearOfRoads(open, v), edges, v, g.a));
  };
  if (p.terrainPitch) return onTerrain();
  if (toRoads) return alongRoads();
  for (let k = 0; k < phases; k++) {
    const v0 = vMin + (p.pitch * k) / phases;
    const rows = rowsFrom(v0);
    let rough = 0;
    if (opt) {
      const placed = rows.map((row) => {
        const runs = [];
        for (const [a, b] of row.free) {
          const sizes = custom ? packCustom(b - a) : packSizes(b - a, g, p, minCols);
          if (!sizes.length) continue;
          runs.push({ a, b, sizes });
          for (const c of sizes) rough += c;
        }
        return { v: row.v, runs };
      });
      cands.push({ rough, placed });
    } else {
      const u0 = p.align === 'free' ? 0 : bestColumnOffset(rows, g.W, g.step);
      const placed = rows.map((row) => {
        const us = placeRow(row.free, g.W, g.step, p.align, u0);
        rough += us.length;
        return { v: row.v, us };
      });
      cands.push({ rough, placed });
    }
    if (p.pitch / phases < 1e-9) break;
  }
  cands.sort((x, y) => y.rough - x.rough);
  let best = null;
  for (const c of opt ? cands : cands.slice(0, 3)) {
    if (best && c.rough <= best.count) break;
    let count = 0;
    const placed = c.placed.map((row) => {
      const fits = fitsAt(row.v);
      const items = [];
      if (opt) {
        for (const run of row.runs) {
          const tables = custom ? placeCustomRun(run, g, p, allowed, fits) : placeRun(run, g, p, minCols, fits);
          for (const item of tables) { items.push(item); count += custom ? item.panels : item.c; }
        }
      } else {
        for (const u of row.us) if (fits(u, u + g.W)) { items.push({ u, c: g.cols }); count++; }
      }
      return { v: row.v, items };
    });
    if (!best || count > best.count) best = { count, placed };
  }

  return build(best.placed);

  /** Tables and modules in local x, y. */
  function build(placedRows) {
    const tables = [];
    const cb = Math.cos(p.tilt * D2R);
    let rowIdx = 0;
    for (const row of placedRows) {
      if (!row.items.length) continue;
      for (const { u, pitch, c: cols, panels = p.stack * cols } of row.items) {
        const box = (u1, v1, u2, v2) => [toXY(u1, v1), toXY(u2, v1), toXY(u2, v2), toXY(u1, v2)];
        const modules = [];
        for (let s = 0; s < p.stack; s++) {
          const v1 = row.v + s * (g.ml + p.gapMod) * cb, v2 = v1 + g.ml * cb;
          for (let c = 0; c < cols && modules.length < panels; c++) {
            const u1 = u + c * (g.mw + p.gapMod), u2 = u1 + g.mw;
            const corners = box(u1, v1, u2, v2);
            const cx = (corners[0][0] + corners[2][0]) / 2, cy = (corners[0][1] + corners[2][1]) / 2;
            modules.push({ key: `${Math.round(cx * 20)}:${Math.round(cy * 20)}`, corners });
          }
        }
        // Custom sizes may leave the end of the last row empty.
        tables.push({ row: rowIdx, cols, corners: box(u, row.v, u + widthOf(g, p.gapMod, cols), row.v + g.a), modules, ...(pitch && { pitch }) });
      }
      rowIdx++;
    }
    return { tables, frame, geom: g, rows: rowIdx };
  }

  /** The tables of the row at v by the alignment: without `exact` only by the free stretches. */
  function itemsAt(v, u0, exact) {
    if (toRoads) return stretchesAt(v).flatMap((stretch) => itemsIn(stretch, v, u0, exact));
    return spacedAt(v).flatMap((stretch) => itemsIn(stretch, v, u0, exact));
  }
  /** The tables of one stretch: from the road where one cuts it, else as the alignment puts them. */
  function itemsIn({ a, b, left, right }, v, u0, exact) {
    const fits = exact ? fitsAt(v) : () => true;
    if (!opt) {
      if (left || right) {
        const count = b - a < g.W - 1e-9 ? 0 : Math.floor((b - a - g.W) / g.step + 1e-9) + 1;
        return fromRoad({ a, b, left, right }, new Array(count).fill(g.cols), { width: () => g.W, gap: g.step - g.W, fits })
          .map(({ u, size }) => ({ u, c: size }));
      }
      return placeRow([[a, b]], g.W, g.step, p.align, u0).filter((u) => fits(u, u + g.W)).map((u) => ({ u, c: g.cols }));
    }
    const sizes = custom ? packCustom(b - a) : packSizes(b - a, g, p, minCols);
    if (!sizes.length) return [];
    if (!left && !right) return custom ? placeCustomRun({ a, b, sizes }, g, p, allowed, fits) : placeRun({ a, b, sizes }, g, p, minCols, fits);
    sizes.sort((x, y) => y - x);
    if (custom) {
      return fromRoad({ a, b, left, right }, sizes, {
        width: (panels) => customWidth(panels, g, p), gap: p.gapTable, fits, shorter: (panels) => allowed.filter((other) => other < panels),
      }).map(({ u, size }) => ({ u, c: customCols(size, p), panels: size }));
    }
    const fewest = p.tableMode === 'row' ? 1 : minCols;
    return fromRoad({ a, b, left, right }, sizes, {
      width: (cols) => widthOf(g, p.gapMod, cols), gap: p.tableMode === 'row' ? p.gapMod : p.gapTable, fits,
      shorter: (cols) => Array.from({ length: Math.max(0, cols - fewest) }, (_, i) => cols - 1 - i),
    }).map(({ u, size }) => ({ u, c: size }));
  }

  /**
   * p.roadAlign with one pitch: the start of the rows with the most panels, and in each part of the site
   * that lies along a road the start that puts a row at the road. Across a road narrower than the
   * space between two rows the pitch counts, not the road, so no row stands in the shade of another.
   * Parts whose rows would come closer than the pitch, out of line, take one start: rows are never broken.
   */
  function alongRoads() {
    const rowsAt = (v0, u0, exact, only = () => true) => {
      const rows = [];
      for (let v = v0 - Math.floor((v0 - vMin) / p.pitch + 1e-9) * p.pitch; v + g.a <= vMax + 1e-9; v += p.pitch) {
        const items = stretchesAt(v).filter((stretch) => only(v, stretch))
          .flatMap((stretch) => itemsIn(stretch, v, u0, exact));
        if (items.length) rows.push({ v, items });
      }
      return rows;
    };
    const total = (rows) => rows.reduce((sum, { items }) => sum + panelsOf(items), 0);
    const columnsFrom = (v0) => (opt || p.align === 'free' ? 0 : bestColumnOffset(rowsFrom(v0), g.W, g.step));
    let base = null;
    const starts = Array.from({ length: phases }, (_, k) => {
      const v0 = vMin + (p.pitch * k) / phases, u0 = columnsFrom(v0);
      return { v0, u0, rough: total(rowsAt(v0, u0, false)) };
    }).sort((x, y) => y.rough - x.rough);
    for (const { v0, u0 } of starts.slice(0, 3)) {
      const rows = rowsAt(v0, u0, true), count = total(rows);
      if (!base || count > base.count) base = { v0, u0, rows, count };
    }
    const touchingAt = touchingStarts(edges, g.a, p.pitch);
    if (!touchingAt.length) return build(base.rows);
    const parts = siteParts(freeAt, vMin, vMax - g.a, least), perMetre = p.stack / (g.mw + p.gapMod);
    const group = Array.from({ length: Math.max(1, parts.count) }, (_, i) => i);
    let byRow, taken;
    const outOfShade = ({ v, items }) => {
      const near = [];
      for (const row of byRow.values()) if (Math.abs(row.v - v) > 1e-6 && Math.abs(row.v - v) < p.pitch - 1e-6) near.push(...row.items);
      return { v, items: near.length ? items.filter(({ u, c }) => {
        const end = u + widthOf(g, p.gapMod, c) - 0.01;
        return !near.some((other) => other.u < end && other.u + widthOf(g, p.gapMod, other.c) - 0.01 > u);
      }) : items };
    };
    const place = (part) => {
      const only = (v, stretch) => group[parts.partOf(v, stretch)] === part;
      let best = null;
      const inLine = taken.length, candidates = [base.v0, ...taken, ...touchingAt];
      for (const [i, v0] of candidates.entries()) {
        const rows = rowsAt(v0, base.u0, true, only).map(outOfShade).filter(({ items }) => items.length);
        const length = rows.reduce((sum, { v, items }) => sum + items.reduce((s, { u, c }) => s + touching(edges, u, u + widthOf(g, p.gapMod, c), v, g.a), 0), 0);
        const score = worth(total(rows), length, perMetre);
        if ((i <= inLine || length > 0) && (!best || score > best.score + 1e-6)) best = { score, rows, v0 };
      }
      if (!taken.includes(best.v0)) taken.push(best.v0);
      for (const { v, items } of best.rows) {
        const key = Math.round(v * 1e4), row = byRow.get(key) || { v, items: [], parts: new Set() };
        row.items.push(...items);
        row.parts.add(part);
        byRow.set(key, row);
      }
    };
    let rows, broken;
    do {
      byRow = new Map();
      taken = [];
      for (const part of new Set(group)) place(part);
      rows = [...byRow.values()].sort((x, y) => x.v - y.v);
      broken = rows.findIndex(({ v }, i) => i && v - rows[i - 1].v < p.pitch - 1e-3);
      if (broken > 0) {
        const [first, ...others] = new Set([...rows[broken - 1].parts, ...rows[broken].parts]);
        group.forEach((part, i) => { if (others.includes(part)) group[i] = first; });
      }
    } while (broken > 0);
    for (const { items } of rows) items.sort((x, y) => x.u - y.u);
    return build(rows);
  }

  /**
   * p.terrainPitch: each row stands as close to those in front of it as the ground under
   * its least favourable table allows (terrain-pitch.js), so rows are always straight.
   * The starts are ranked with quick heights, then the best three (with continuous rows, the best) are placed exactly.
   */
  function onTerrain() {
    const spacing = ground && terrainSpacing(ground, p, g, toXY);
    if (!spacing) return empty;
    const place = ({ v0, u0 }, exact) => {
      const placed = spacing({ v0, vMax, exact, itemsAt: (v, precise) => itemsAt(v, u0, precise), width: ({ c }) => widthOf(g, p.gapMod, c) });
      return { placed, count: placed.reduce((sum, { items }) => sum + panelsOf(items), 0) };
    };
    const starts = Array.from({ length: phases }, (_, k) => {
      const v0 = vMin + (p.pitch * k) / phases;
      const start = { v0, u0: opt || p.align === 'free' ? 0 : bestColumnOffset(rowsFrom(v0), g.W, g.step) };
      return { ...start, rough: place(start, false).count };
    }).sort((x, y) => y.rough - x.rough);
    let top = null;
    for (const start of starts.slice(0, p.tableMode === 'row' ? 1 : 3)) {
      const result = place(start, true);
      if (!top || result.count > top.count) top = result;
    }
    return build(top.placed);
  }
}

/**
 * Removed modules that still apply after a new fill. Module keys are positions,
 * so a module of a different layout can land on the spot of one removed earlier;
 * a removal is kept only where the same table (same modules) stands again.
 * Without the previous tables (a reopened project), a removal is kept where a
 * module still stands.
 */
export function carryRemoved(removed, tables, previous = null) {
  const tableOf = (list) => {
    const map = new Map();
    for (const t of list) {
      const id = t.modules.map((m) => m.key).join(' ');
      for (const m of t.modules) map.set(m.key, id);
    }
    return map;
  };
  const now = tableOf(tables), before = previous && tableOf(previous);
  const out = new Set();
  for (const k of removed) if (now.has(k) && (!before || before.get(k) === now.get(k))) out.add(k);
  return out;
}

/**
 * "96 × 28 + 6 × 14": tables grouped by the modules they hold, largest first.
 * sizes: [[modules per table, tables]] as summary() gives them.
 */
export function tableBreakdown(sizes, fmt = String) {
  return sizes.map(([n, count]) => `${fmt(count)} × ${fmt(n)}`).join(' + ');
}

/** Totals for a filled layout, skipping removed modules. */
export function summary(result, p, removed = new Set(), boundary = null) {
  let modules = 0, tables = 0;
  const lines = new Map();       // plot → where its rows stand, also of tables moved or copied by hand
  const bySize = new Map();
  const [from, to] = result.tables[0]?.corners || [[0, 0], [1, 0]], along = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const lineOf = ([x, y]) => (y * (to[0] - from[0]) - x * (to[1] - from[1])) / along;
  for (const t of result.tables) {
    let n = 0;
    for (const m of t.modules) if (!removed.has(m.key)) n++;
    if (n) {
      tables++;
      bySize.set(n, (bySize.get(n) || 0) + 1);
      const plot = /^(.*):/.exec(t.row)?.[1] ?? '';      // results.js names a row "plot:row"
      if (!lines.has(plot)) lines.set(plot, []);
      lines.get(plot).push(lineOf(t.corners[0]));
    }
    modules += n;
  }
  const g = result.geom;
  let rows = 0;
  for (const list of lines.values()) {
    let at = -Infinity;
    for (const v of list.sort((x, y) => x - y)) if (v - at > g.a / 2) { rows++; at = v; }
  }
  const site = boundary && boundary.length >= 3 ? area(boundary) : 0;
  return {
    modules,
    tables,
    // [[modules per table, tables]], largest tables first (live modules only)
    tableSizes: [...bySize].sort((x, y) => y[0] - x[0]),
    rows,
    kwp: (modules * p.wp) / 1000,
    siteArea: site,
    gcr: p.pitch > 0 ? g.D / p.pitch : NaN,
    rowGap: p.pitch - g.a,
    moduleArea: modules * p.modLen * p.modWid,
  };
}
