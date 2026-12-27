import { ringHolds } from './ring.js?v=__BUILD__';

const ACI_BASE = [
  null, [255, 0, 0], [255, 255, 0], [0, 255, 0], [0, 255, 255], [0, 0, 255], [255, 0, 255], [255, 255, 255],
  [65, 65, 65], [128, 128, 128],
];
const ACI_GREYS = [51, 80, 105, 130, 190, 255];
const SHADES = [255, 204, 153, 127, 76];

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

export function parseColor(color) {
  const s = String(color || '').trim();
  let m = s.match(/^#([0-9a-f]{6})$/i);
  if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
  m = s.match(/^#([0-9a-f]{3})$/i);
  if (m) return [...m[1]].map((c) => parseInt(c + c, 16));
  m = s.match(/^hsla?\(\s*([\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%/i);
  if (m) {
    const h = Number(m[1]), sat = Number(m[2]) / 100, l = Number(m[3]) / 100;
    const chroma = (1 - Math.abs(2 * l - 1)) * sat;
    const channel = (at) => {
      const away = Math.abs((((h - at) % 360) + 540) % 360 - 180) / 60;
      return Math.round(255 * (l - chroma / 2 + chroma * Math.min(1, Math.max(0, 2 - away))));
    };
    return [channel(0), channel(120), channel(240)];
  }
  return null;
}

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
  for (const edge of edges) if (!edge.used) paths.push(walk(edge, 0));
  return paths;
}

const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
const signedArea = (ring) => ring.reduce((s, p, i) => {
  const q = ring[(i + 1) % ring.length];
  return s + p[0] * q[1] - q[0] * p[1];
}, 0) / 2;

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
      if (cross(a, b, c) <= eps) continue;
      if (fallback < 0) fallback = i;
      const blocked = pts.some((p, j) => j !== i && !same(p, a) && !same(p, c) && inside(p, a, b, c));
      if (!blocked) ear = i;
    }
    const i = ear >= 0 ? ear : fallback;
    if (i < 0) break;
    tris.push([pts[(i + pts.length - 1) % pts.length], pts[i], pts[(i + 1) % pts.length]]);
    pts.splice(i, 1);
  }
  if (pts.length === 3 && cross(pts[0], pts[1], pts[2]) > eps) tris.push([pts[0], pts[1], pts[2]]);
  return tris;
}

const insideRing = ([x, y], ring) => ringHolds(ring, x, y);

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
    const dist = Math.abs(ap[0] * r[1] - ap[1] * r[0]) / Math.sqrt(rr);
    if (dist <= 1e-7) for (const e of [a, b]) out.push(((e[0] - p[0]) * r[0] + (e[1] - p[1]) * r[1]) / rr);
  }
  return out.filter((t) => t > eps && t < 1 - eps);
}

export function unionOutline(rings, eps = 1e-9) {
  let first = null;
  for (const side of SIDES) {
    const out = outlineOnce(rings, eps, side);
    if (out.every(({ closed }) => closed)) return out;
    first ??= out;
  }
  return first;
}
const SIDES = [1e-5, 1e-6, 1e-4, 1e-7, 1e-3];

function outlineOnce(rings, eps, side) {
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
    const [bx0, by0, bx1, by1] = boxes[ri], around = all.filter((k) => bx1 >= boxes[k][0] && bx0 <= boxes[k][2] && by1 >= boxes[k][1] && by0 <= boxes[k][3]);
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length];
      const ts = [0, 1];
      const x0 = Math.min(p[0], q[0]), x1 = Math.max(p[0], q[0]), y0 = Math.min(p[1], q[1]), y1 = Math.max(p[1], q[1]);
      const near = around.filter((k) => x1 >= boxes[k][0] && x0 <= boxes[k][2] && y1 >= boxes[k][1] && y0 <= boxes[k][3]);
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
      const n = [-(q[1] - p[1]) / len, (q[0] - p[0]) / len], d = side;
      for (let k = 1; k < ts.length; k++) {
        if ((ts[k] - ts[k - 1]) * len < 1e-7) continue;
        const at = (t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
        const a = at(ts[k - 1]), b = at(ts[k]), m = at((ts[k - 1] + ts[k]) / 2);
        const left = inUnion([m[0] + n[0] * d, m[1] + n[1] * d]), right = inUnion([m[0] - n[0] * d, m[1] - n[1] * d]);
        if (left !== right) pieces.push(left ? [a, b] : [b, a]);
      }
    });
  });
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
