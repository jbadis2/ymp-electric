import { clipGround, lerpPoint } from './terrain.js?v=__BUILD__';
import { unionOutline } from './dxf-geometry.js?v=__BUILD__';
import { rgbBytes, UV } from './scene-kit.js?v=__BUILD__';
import { gateGaps } from './site-objects.js?v=__BUILD__';

const ROAD_KIND = { asphalt: 20, cut: 21, shoulder: 22, paint: 23, boundary: 24 };
const ASPHALT = [0.315, 0.325, 0.33], PAINT = [0.84, 0.85, 0.82], CUT = [0.235, 0.24, 0.24];
const EDGE = [0.78, 0.94, 0.24];
const THICKNESS = 0.03;
const PAINTED_WIDTH = 3.5, TWO_LANES = 5;
const DASH = 2.5, GAP = 1.8;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const add = (a, b, k) => [a[0] + b[0] * k, a[1] + b[1] * k];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

function edgesOf(ring, closed = true) {
  const points = ring.filter((p, i) => (!closed && !i) || dist(p, ring.at(i - 1)) > 1e-4);
  const count = closed ? points.length : points.length - 1;
  return Array.from({ length: Math.max(0, count) }, (_, i) => {
    const a = points[i], b = points[(i + 1) % points.length], length = dist(a, b);
    const dir = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
    return { a, b, dir, length, n: [dir[1], -dir[0]] };
  });
}
function mitre(one, two) {
  const k = 1 + dot(one.n, two.n), sum = [one.n[0] + two.n[0], one.n[1] + two.n[1]];
  return k > 0.35 ? [sum[0] / k, sum[1] / k] : k > 1e-6 ? sum.map((value) => value * 1.7 / Math.sqrt(2 * k)) : one.n;
}

function outline({ outlined, body }) {
  if (outlined) return body;
  if (!body.length) return null;
  const rings = unionOutline(body);
  return rings.length && rings.every(({ closed }) => closed) ? rings.map(({ points }) => points) : null;
}

function slopeAt({ dx, dy, height }, [x, y]) {
  return [(height([x - dx, y]) - height([x + dx, y])) / (2 * dx), (height([x, y - dy]) - height([x, y + dy])) / (2 * dy)]
    .map((value) => Math.round(127.5 + 127.5 * clamp(value, -1, 1)));
}

const layer = ({ vertex, triangles }, terrain) => (ring, lift, rgb, kind, uv = () => UV[0]) => {
  const at = (value, p) => (typeof value === 'function' ? value(p) : value);
  for (const triangle of terrain.trianglesUnder(ring)) {
    const out = clipGround(triangle, ring).map((p) => ({ p: [p[0], p[1], p[2] + at(lift, p)], rgb: at(rgb, p), uv: uv(p) }));
    for (let k = 1; k < out.length - 1; k++) for (const q of [out[0], out[k], out[k + 1]]) vertex(triangles, q.p, q.rgb, false, q.uv, kind);
  }
};

export function addRoads(kit, terrain, design, overlay) {
  const { vertex, triangles } = kit;
  const piece = 4 * Math.min(terrain.dx, terrain.dy), top = overlay + THICKNESS, asphalt = rgbBytes(ASPHALT), cut = rgbBytes(CUT);
  const lay = layer(kit, terrain);
  const strip = ({ a, b, dir, n, length }, from, to, [d0, d1], [h0, h1], rgb, kind, uv = (v) => [0, Math.round(v * 255)]) => {
    const count = Math.max(1, Math.ceil(length / piece)), share = (p) => clamp((dot(sub(p, a), n) - d0) / (d1 - d0), 0, 1);
    let ends = [add(a, from, d1), add(b, to, d1)];
    if (dot(sub(ends[1], ends[0]), dir) <= 0) ends = [lerpPoint(...ends, 0.5), lerpPoint(...ends, 0.5)];
    const near = [add(a, from, d0), add(b, to, d0)];
    for (let i = 0; i < count; i++) {
      const [t0, t1] = [i / count, (i + 1) / count];
      const ring = [lerpPoint(...near, t0), lerpPoint(...near, t1), lerpPoint(...ends, t1), lerpPoint(...ends, t0)];
      lay(ring, (p) => h0 + (h1 - h0) * share(p), rgb, kind, (p) => uv(share(p), p));
    }
  };

  const traced = (design.roadSurfaces || []).map((surface) => ({ ...surface, rings: outline(surface) }));
  const paint = rgbBytes(PAINT), slope = (p) => slopeAt(terrain, p), slopeUv = (_, p) => slope(p);
  const loops = traced.flatMap(({ rings, width }) => (rings || []).map((ring) => {
    const edges = edgesOf(ring), corners = edges.map((edge, i) => mitre(edges[(i + edges.length - 1) % edges.length], edge));
    return { edges, corners, width };
  }));
  const each = (use) => {
    for (const loop of loops) loop.edges.forEach((edge, i) => use(edge, loop.corners[i], loop.corners[(i + 1) % loop.edges.length], loop));
  };
  each((edge, from, to, { width }) => strip(edge, from, to, [-0.05, clamp(width * 0.22, 0.4, 1.1)], [overlay, overlay * 0.55], (p) => [...slope(p), 0], ROAD_KIND.shoulder));
  for (const ring of design.roads) lay(ring, top, asphalt, ROAD_KIND.asphalt, slope);
  each(({ a, b, length }) => {
    const count = Math.max(1, Math.ceil(8 * length / piece));
    for (let i = 0; i < count; i++) {
      const p = lerpPoint(a, b, i / count), q = lerpPoint(a, b, (i + 1) / count), hp = terrain.height(p), hq = terrain.height(q);
      const ring = [[...p, hp], [...q, hq], [...q, hq + top], [...p, hp + top]];
      for (const k of [0, 1, 2, 0, 2, 3]) vertex(triangles, ring[k], cut, false, UV[0], ROAD_KIND.cut);
    }
  });
  each((edge, from, to, { width }) => {
    if (width < PAINTED_WIDTH) return;
    if ((design.roadEnds || []).some((p) => Math.abs(dot(sub(p, edge.a), edge.n)) < 0.05 && dot(sub(p, edge.a), edge.dir) > -0.05 && dot(sub(p, edge.b), edge.dir) < 0.05)) return;
    strip(edge, from, to, [-0.10, -0.22], [top + 0.006, top + 0.006], paint, ROAD_KIND.paint, slopeUv);
  });
  for (const { lines } of traced) for (const { points, width } of lines) if (width >= TWO_LANES) dashes(edgesOf(points, false));

  function dashes(segments) {
    let phase = -GAP / 2;
    for (const segment of segments) for (let at = 0; at < segment.length - 1e-6;) {
      const left = Math.min(segment.length - at, phase < 0 ? -phase : DASH - phase);
      if (phase >= 0 && left > 0.4) {
        const a = add(segment.a, segment.dir, at), b = add(segment.a, segment.dir, at + left);
        strip({ ...segment, a, b, length: left }, segment.n, segment.n, [-0.06, 0.06], [top + 0.006, top + 0.006], paint, ROAD_KIND.paint, slopeUv);
      }
      at += left;
      phase += left;
      if (phase >= DASH - 1e-6) phase = -GAP;
      else if (Math.abs(phase) < 1e-6) phase = 0;
    }
  }
}

export function addSites(kit, terrain, design, overlay) {
  const [w, s, e, n] = terrain.bounds, half = Math.min(12, Math.max(0.5, Math.max(e - w, n - s) / 320)), lift = 2 * overlay + THICKNESS;
  const lay = layer(kit, terrain), rgb = rgbBytes(EDGE), onGround = (p) => [...p, terrain.height(p) + lift], piece = 4 * Math.min(terrain.dx, terrain.dy);
  for (const ring of design.sites) for (const { a, b, dir, n: side, length } of edgesOf(ring)) {
    const steps = Math.ceil(8 * length / piece);
    for (let i = 0; i < steps; i++) kit.line(onGround(lerpPoint(a, b, i / steps)), onGround(lerpPoint(a, b, (i + 1) / steps)), rgb);
    const count = Math.ceil(length / piece);
    for (let i = 0; i < count; i++) {
      const p = add(a, dir, length * i / count), q = add(a, dir, length * (i + 1) / count);
      lay([add(p, side, -half), add(q, side, -half), add(q, side, half), add(p, side, half)], lift, rgb, ROAD_KIND.boundary,
        (point) => [Math.min(255, Math.round(half * 20)), Math.round((dot(sub(point, a), side) / half + 1) * 127.5)]);
    }
  }
}

function onAsphalt(a, dir, length, roads) {
  const spans = [];
  for (const ring of roads) {
    let low = 0, high = length;
    for (let i = 0; i < ring.length && low < high; i++) {
      const p = ring[i], side = sub(ring[(i + 1) % ring.length], p), n = [-side[1], side[0]], d = dot(sub(a, p), n), k = dot(dir, n);
      if (Math.abs(k) < 1e-9) { if (d < 0) high = -1; } else if (k > 0) low = Math.max(low, -d / k); else high = Math.min(high, -d / k);
    }
    if (high - low > 1e-3) spans.push([low, high]);
  }
  const joined = [];
  for (const [low, high] of spans.sort((p, q) => p[0] - q[0])) {
    const last = joined.at(-1);
    if (last && low <= last[1] + 0.05) last[1] = Math.max(last[1], high); else joined.push([low, high]);
  }
  return joined;
}

function openings(a, b, roads) {
  const length = dist(a, b), touch = 0.1;
  const dir = [(b[0] - a[0]) / length, (b[1] - a[1]) / length], n = [-dir[1], dir[0]];
  const [left, right] = [touch, -touch].map((d) => onAsphalt(add(a, n, d), dir, length, roads));
  return left.flatMap(([l0, l1]) => right.map(([r0, r1]) => [Math.max(l0, r0), Math.min(l1, r1)])).filter(([low, high]) => high - low > 0.01)
    .sort((p, q) => p[0] - q[0]);
}

export function fenceSpans(a, b, roads) {
  const length = dist(a, b), free = [];
  if (!(length > 0.01)) return free;
  let at = 0;
  for (const [low, high] of [...openings(a, b, roads), [length + 0.25, length + 0.25]]) {
    if (low - 0.25 - at > 0.6) free.push([at, low - 0.25]);
    at = Math.max(at, high + 0.25);
  }
  return free;
}

const BESIDE = 12;

export function gatedFence(ring, roads, gates) {
  const sides = [];
  let whole = 0;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length], length = dist(a, b);
    if (length > 0.01) { sides.push({ a, b, length, from: whole }); whole += length; }
  });
  const join = (list, near) => {
    const out = [];
    for (const [low, high] of list.sort((p, q) => p[0] - q[0])) {
      if (out.length && low <= out.at(-1)[1] + near) out.at(-1)[1] = Math.max(out.at(-1)[1], high); else out.push([low, high]);
    }
    if (out.length > 1 && out[0][0] + whole <= out.at(-1)[1] + near) { const [, high] = out.shift(); out.at(-1)[1] = high + whole; }
    return out;
  };
  const stretches = (of) => sides.flatMap((side) => of(side).map(([low, high]) => [side.from + low, side.from + high]));
  const doors = gates.flatMap((gate) => join(stretches(({ a, b }) => gateGaps(a, b, [gate])), 0.05));
  let open = join(stretches(({ a, b }) => openings(a, b, roads)), 0.05).map(([low, high]) => [low - 0.25, high + 0.25]);
  for (const [g0, g1] of doors) open = open.flatMap(([low, high]) => {
    const shift = [-whole, 0, whole].find((k) => low + k < g1 + 0.6 && high + k > g0 - 0.6);
    if (shift === undefined) return [[low, high]];
    const left = g0 - low - shift, right = high + shift - g1;
    return [...(left > BESIDE ? [[low, g0 - shift]] : []), ...(right > BESIDE ? [[g1 - shift, high]] : [])];
  });
  const out = [], taken = [...doors.map((span) => ({ span, kind: 'gate' })), ...open.map((span) => ({ span, kind: 'open' }))];
  for (const { a, b, length, from } of sides) {
    const here = taken.flatMap(({ span: [low, high], kind }) => [-whole, 0, whole].map((k) => ({ low: low + k - from, high: high + k - from, kind })))
      .filter(({ low, high }) => high > 0 && low < length).sort((p, q) => p.low - q.low);
    let at = 0, before = null;
    for (const { low, high, kind } of [...here, { low: length, high: length, kind: null }]) {
      if (low - at > (before === 'open' || kind === 'open' ? 0.6 : 0.02)) out.push({ a: lerpPoint(a, b, at / length), b: lerpPoint(a, b, low / length), length: low - at, ends: [before, kind] });
      if (high > at) { at = high; before = kind; }
    }
  }
  return out;
}
