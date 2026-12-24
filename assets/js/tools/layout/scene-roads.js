import { clipGround, lerpPoint } from './terrain.js?v=__BUILD__';
import { unionOutline } from './dxf-geometry.js?v=__BUILD__';
import { rgbBytes, UV } from './scene-kit.js?v=__BUILD__';

/** Surface types of shader-roads.js. */
const ROAD_KIND = { asphalt: 20, cut: 21, shoulder: 22, paint: 23, boundary: 24, post: 27, mesh: 28 };
const ASPHALT = [0.315, 0.325, 0.33], PAINT = [0.84, 0.85, 0.82], CUT = [0.235, 0.24, 0.24];
const EDGE = [0.78, 0.94, 0.24], ZINC = [0.60, 0.635, 0.635];
const THICKNESS = 0.03;                       // m, asphalt above its shoulder
const PAINTED_WIDTH = 3.5, TWO_LANES = 5;     // m, road width from which there are edge lines and a centre line
const DASH = 2.5, GAP = 1.8;                  // m, the centre line as on the map
const FENCE_HEIGHT = 2, BAY = 2.8, MAX_POSTS = 3000;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const add = (a, b, k) => [a[0] + b[0] * k, a[1] + b[1] * k];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

/** Closed rings without repeated points, each edge with its unit direction and its normal off the asphalt (on the left). */
function edgesOf(ring, closed = true) {
  const points = ring.filter((p, i) => (!closed && !i) || dist(p, ring.at(i - 1)) > 1e-4);
  const count = closed ? points.length : points.length - 1;
  return Array.from({ length: Math.max(0, count) }, (_, i) => {
    const a = points[i], b = points[(i + 1) % points.length], length = dist(a, b);
    const dir = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
    return { a, b, dir, length, n: [dir[1], -dir[0]] };
  });
}
/** The common offset direction of two edges at their corner, scaled so that both stay parallel (limited at sharp corners). */
function mitre(one, two) {
  const k = 1 + dot(one.n, two.n), sum = [one.n[0] + two.n[0], one.n[1] + two.n[1]];
  return k > 0.35 ? [sum[0] / k, sum[1] / k] : k > 1e-6 ? sum.map((value) => value * 1.7 / Math.sqrt(2 * k)) : one.n;
}

/** The rings around the asphalt of a surface, asphalt on their left; null when they cannot be traced. */
function outline({ outlined, body }) {
  if (outlined) return body;
  if (!body.length) return null;
  const rings = unionOutline(body);
  return rings.length && rings.every(({ closed }) => closed) ? rings.map(({ points }) => points) : null;
}

/** The slope of the ground in two bytes, as the ground itself carries it: roads are lit as one soft surface too. */
function slopeAt({ dx, dy, height }, [x, y]) {
  return [(height([x - dx, y]) - height([x + dx, y])) / (2 * dx), (height([x, y - dy]) - height([x, y + dy])) / (2 * dy)]
    .map((value) => Math.round(127.5 + 127.5 * clamp(value, -1, 1)));
}

/** A convex ring laid on the ground: `lift` (metres above it), `rgb` and `uv` may depend on the point. */
const layer = ({ vertex, triangles }, terrain) => (ring, lift, rgb, kind, uv = () => UV[0]) => {
  const at = (value, p) => (typeof value === 'function' ? value(p) : value);
  for (const triangle of terrain.trianglesUnder(ring)) {
    const out = clipGround(triangle, ring).map((p) => ({ p: [p[0], p[1], p[2] + at(lift, p)], rgb: at(rgb, p), uv: uv(p) }));
    for (let k = 1; k < out.length - 1; k++) for (const q of [out[0], out[k], out[k + 1]]) vertex(triangles, q.p, q.rgb, false, q.uv, kind);
  }
};

/** PV Layout 3D: asphalt with gravel shoulders, edge lines and a dashed centre line, all on the ground. */
export function addRoads(kit, terrain, design, overlay) {
  const { vertex, triangles } = kit;
  const piece = 4 * Math.min(terrain.dx, terrain.dy), top = overlay + THICKNESS, asphalt = rgbBytes(ASPHALT), cut = rgbBytes(CUT);
  const lay = layer(kit, terrain);
  /** A strip between two distances from a line; its V runs 0..1 from the first distance to the second, if `uv` says nothing else. */
  const strip = ({ a, b, dir, n, length }, from, to, [d0, d1], [h0, h1], rgb, kind, uv = (v) => [0, Math.round(v * 255)]) => {
    const count = Math.max(1, Math.ceil(length / piece)), share = (p) => clamp((dot(sub(p, a), n) - d0) / (d1 - d0), 0, 1);
    let ends = [add(a, from, d1), add(b, to, d1)];
    if (dot(sub(ends[1], ends[0]), dir) <= 0) ends = [lerpPoint(...ends, 0.5), lerpPoint(...ends, 0.5)];   // a tight inner arc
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
  // the shoulders first: they melt into the grass, the asphalt goes over them
  each((edge, from, to, { width }) => strip(edge, from, to, [-0.05, clamp(width * 0.22, 0.4, 1.1)], [overlay, overlay * 0.55], (p) => [...slope(p), 0], ROAD_KIND.shoulder));
  for (const ring of design.roads) lay(ring, top, asphalt, ROAD_KIND.asphalt, slope);
  each(({ a, b, length }) => {
    // the cut side of the asphalt, in steps that follow the ground
    const count = Math.max(1, Math.ceil(8 * length / piece));
    for (let i = 0; i < count; i++) {
      const p = lerpPoint(a, b, i / count), q = lerpPoint(a, b, (i + 1) / count), hp = terrain.height(p), hq = terrain.height(q);
      const ring = [[...p, hp], [...q, hq], [...q, hq + top], [...p, hp + top]];
      for (const k of [0, 1, 2, 0, 2, 3]) vertex(triangles, ring[k], cut, false, UV[0], ROAD_KIND.cut);
    }
  });
  each((edge, from, to, { width }) => {
    if (width < PAINTED_WIDTH) return;
    // no line across the end of a road
    if ((design.roadEnds || []).some((p) => Math.abs(dot(sub(p, edge.a), edge.n)) < 0.05 && dot(sub(p, edge.a), edge.dir) > -0.05 && dot(sub(p, edge.b), edge.dir) < 0.05)) return;
    strip(edge, from, to, [-0.10, -0.22], [top + 0.006, top + 0.006], paint, ROAD_KIND.paint, slopeUv);
  });
  for (const { lines } of traced) for (const { points, width } of lines) if (width >= TWO_LANES) dashes(edgesOf(points, false));

  function dashes(segments) {
    let phase = -GAP / 2;                     // metres into the dash, below 0 in the gap before it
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

/** PV Layout 3D: the edges of the plots, as a band whose middle the shader draws as a line of steady width. */
export function addSites(kit, terrain, design, overlay) {
  const [w, s, e, n] = terrain.bounds, half = Math.min(12, Math.max(0.5, Math.max(e - w, n - s) / 320)), lift = 2 * overlay + THICKNESS;
  const lay = layer(kit, terrain), rgb = rgbBytes(EDGE), onGround = (p) => [...p, terrain.height(p) + lift], piece = 4 * Math.min(terrain.dx, terrain.dy);
  for (const ring of design.sites) for (const { a, b, dir, n: side, length } of edgesOf(ring)) {
    // a plain line as well, unbroken where the band runs thin in the distance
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

/** Stretches [from, to] of a line of this length that lie on asphalt (convex counter-clockwise rings), joined and in order. */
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

/**
 * The stretches of a plot's edge from a to b that carry a fence, in metres from a: not where there is
 * asphalt on both sides of it. Along a road whose edge lies on it, the fence stands.
 */
export function fenceSpans(a, b, roads) {
  const length = dist(a, b), touch = 0.1, free = [];
  if (!(length > 0.01)) return free;
  const dir = [(b[0] - a[0]) / length, (b[1] - a[1]) / length], n = [-dir[1], dir[0]];
  const [left, right] = [touch, -touch].map((d) => onAsphalt(add(a, n, d), dir, length, roads));
  const covered = left.flatMap(([l0, l1]) => right.map(([r0, r1]) => [Math.max(l0, r0), Math.min(l1, r1)])).filter(([low, high]) => high - low > 0.01);
  let at = 0;
  for (const [low, high] of [...covered.sort((p, q) => p[0] - q[0]), [length + 0.25, length + 0.25]]) {
    if (low - 0.25 - at > 0.6) free.push([at, low - 0.25]);
    at = Math.max(at, high + 0.25);
  }
  return free;
}

/** PV Layout 3D: the fence along the plots, open where a road passes; last, its mesh is see-through. */
export function addFence({ vertex, triangles }, terrain, design) {
  const sides = design.sites.flatMap((ring) => ring.map((a, i) => ({ a, b: ring[(i + 1) % ring.length] })))
    .flatMap(({ a, b }) => fenceSpans(a, b, design.roads).map(([from, to]) => {
      const length = dist(a, b);
      return { a: lerpPoint(a, b, from / length), b: lerpPoint(a, b, to / length), length: to - from, open: [from > 0, to < length] };
    }));
  const bay = Math.max(BAY, sides.reduce((sum, { length }) => sum + length, 0) / MAX_POSTS);
  const zinc = rgbBytes(ZINC), quad = (points, kind, uv) => { for (const i of [0, 1, 2, 0, 2, 3]) vertex(triangles, points[i], zinc, false, uv[i], kind); };
  const stand = (p, over) => [...p, terrain.height(p) + over];
  const bays = [];
  for (const { a, b, length, open } of sides) {
    const count = Math.max(1, Math.round(length / bay)), dir = [(b[0] - a[0]) / length, (b[1] - a[1]) / length], n = [-dir[1], dir[0]];
    for (let i = 0; i <= count; i++) {
      const p = lerpPoint(a, b, i / count), gate = (i === 0 && open[0]) || (i === count && open[1]);
      const half = gate ? 0.06 : 0.03, high = FENCE_HEIGHT + (gate ? 0.18 : 0.06);
      const ring = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => add(add(p, dir, u * half), n, v * half)), ground = terrain.height(p);
      quad(ring.map((q) => [...q, ground + high]), ROAD_KIND.post, UV);
      for (let k = 0; k < 4; k++) {
        const q = ring[k], r = ring[(k + 1) % 4];
        quad([[...q, ground - 0.2], [...r, ground - 0.2], [...r, ground + high], [...q, ground + high]], ROAD_KIND.post, UV);
      }
      if (i) bays.push([lerpPoint(a, b, (i - 1) / count), p, length / count]);
    }
  }
  // welded mesh: U counts its wires, 20 cm apart, V runs over its height
  for (const [a, b, length] of bays) {
    const wires = Math.min(127, Math.max(1, Math.round(length / 0.2))) * 2;
    quad([stand(a, 0.04), stand(b, 0.04), stand(b, FENCE_HEIGHT), stand(a, FENCE_HEIGHT)], ROAD_KIND.mesh, [[0, 0], [wires, 0], [wires, 255], [0, 255]]);
  }
}
