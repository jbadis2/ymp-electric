/**
 * PV Layout 3D: the fence along the plots, as it stands around a solar park: galvanised round posts in
 * concrete feet, welded mesh with its folds, and three strands of barbed wire on arms that lean outwards.
 * Corner and end posts are stouter and braced. Where it stands is fenceSpans / gatedFence (scene-roads.js).
 */
import { lerpPoint } from './terrain.js?v=__BUILD__';
import { rgbBytes } from './scene-kit.js?v=__BUILD__';
import { GATE_POST, gateGaps } from './site-objects.js?v=__BUILD__';
import { fenceSpans, gatedFence } from './scene-roads.js?v=__BUILD__';
import { ROUND, shapesOf } from './scene-shapes.js?v=__BUILD__';

/** Surface types of shader-roads.js. */
const FENCE_KIND = { barbed: 26, mesh: 28 };
const HEIGHT = 2, BAY = 2.5, MAX_POSTS = 3000, FINE_POSTS = 600;   // up to FINE_POSTS every post has its foot in view
const ARM = [0.24, 0.27];                     // m, how far an arm leans out and up
const ZINC = [0.60, 0.635, 0.645], CONCRETE = [0.60, 0.59, 0.56];

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const add = (a, b, k) => [a[0] + b[0] * k, a[1] + b[1] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];

/** The stretches of a plot that carry a fence: [{ a, b, length, ends }], in order around it. */
function stretchesOf(ring, design) {
  const gates = (design.gates || []).filter((gate) => ring.some((a, i) => gateGaps(a, ring[(i + 1) % ring.length], [gate]).length));
  if (gates.length) return gatedFence(ring, design.roads, gates);
  return ring.flatMap((a, i) => {
    const b = ring[(i + 1) % ring.length], length = dist(a, b);
    return fenceSpans(a, b, design.roads).map(([from, to]) => ({
      a: lerpPoint(a, b, from / length), b: lerpPoint(a, b, to / length), length: to - from, ends: [from > 0 ? 'open' : null, to < length ? 'open' : null],
    }));
  });
}

/**
 * The places of the posts of one plot and the bays between them: { posts: [{ p, out, runs, held, stands }], bays: [[post, post, metres]] }.
 * `out` points away from the plot, between two sides at a corner; `runs` are the ways the fence goes from there.
 */
export function fencePosts(stretches, inside, bay) {
  const posts = [], bays = [], known = new Map();
  const post = (p, way, out, held) => {
    const key = `${Math.round(p[0] * 50)},${Math.round(p[1] * 50)}`, same = !held && known.get(key);
    if (same) {
      same.runs.push(way);
      const [one, two] = [same.out, out], k = 1 + dot(one, two);
      if (k > 0.3) same.out = add(one, two, 1).map((value) => value / k);
      return same;
    }
    const made = { p, out, runs: [way], held, stands: !held };
    if (!held) known.set(key, made);
    posts.push(made);
    return made;
  };
  for (const { a, b, length, ends } of stretches) {
    const count = Math.max(1, Math.round(length / bay)), dir = [(b[0] - a[0]) / length, (b[1] - a[1]) / length], back = [-dir[0], -dir[1]];
    const out = [dir[1] * inside, -dir[0] * inside];
    let before = null;
    for (let i = 0; i <= count; i++) {
      // at a gate the mesh is held by the gate's own post
      const held = (i === 0 && ends[0] === 'gate') || (i === count && ends[1] === 'gate');
      const here = post(add(lerpPoint(a, b, i / count), dir, held ? (i ? 1 : -1) * GATE_POST * 0.15 : 0), i < count ? dir : back, out, held);
      if (i && i < count) here.runs.push(back);
      if (before) bays.push([before, here, length / count]);
      before = here;
    }
  }
  // along a curve drawn with short sides a post stands only every so often
  let last = null;
  for (const one of posts) {
    one.end = one.runs.length < 2;
    one.corner = !one.end && dot(one.runs[0], one.runs[1]) > -0.85;
    if (one.stands && !one.end && !one.corner && last && dist(last.p, one.p) < bay * 0.55) one.stands = false;
    if (one.stands) last = one;
  }
  return { posts, bays };
}

/** PV Layout 3D: the fence along the plots, open where a road passes, closed by its gates; last in the scene, for its mesh is see-through. */
export function addFence(kit, terrain, design) {
  const { vertex, triangles } = kit, { tube, turnedBody } = shapesOf(kit), zinc = rgbBytes(ZINC);
  const plots = design.sites.map((ring) => ({
    stretches: stretchesOf(ring, design), inside: ring.reduce((sum, [x, y], i) => { const [u, v] = ring[(i + 1) % ring.length]; return sum + x * v - u * y; }, 0) < 0 ? -1 : 1,
  }));
  const total = plots.reduce((sum, { stretches }) => stretches.reduce((all, { length }) => all + length, sum), 0);
  const bay = Math.max(BAY, total / MAX_POSTS), fine = total / bay <= FINE_POSTS;
  const veils = [];
  for (const { stretches, inside } of plots) {
    const { posts, bays } = fencePosts(stretches, inside, bay);
    for (const one of posts) {
      const { p, out, runs, held, end, corner } = one, ground = terrain.height(p), strong = end || corner;
      one.ground = ground;
      if (held || !one.stands) continue;
      const F = { o: [...p, ground], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }, r = strong ? 0.042 : 0.028, sides = fine ? 8 : 5;
      tube(F, [[0, 0, -0.2], [0, 0, HEIGHT + 0.02], [out[0] * ARM[0], out[1] * ARM[0], HEIGHT + ARM[1]]], [r, r, r * 0.7], ZINC, ROUND.metal, { sides, caps: fine });
      if (fine) turnedBody(F, [[0.15, -0.25], [0.15, 0.025], [0.12, 0.05], [r * 0.9, 0.055]], CONCRETE, ROUND.concrete, { sides: 10 });
      // braces along the fence, from two thirds of the post down to a foot of their own
      if (strong) for (const way of runs) {
        const reach = 1.35, foot = add(p, way, reach), low = terrain.height(foot) - ground;
        if (!bays.some(([a, b, length]) => (a === one || b === one) && length * 2 > reach)) continue;
        tube(F, [[0, 0, HEIGHT * 0.74], [way[0] * reach, way[1] * reach, low - 0.05]], 0.021, ZINC, ROUND.metal, { sides, caps: false });
        if (fine) turnedBody({ ...F, o: [...foot, ground + low] }, [[0.12, -0.25], [0.12, 0.02], [0.02, 0.04]], CONCRETE, ROUND.concrete, { sides: 10 });
      }
    }
    veils.push(...bays);
  }
  const quad = (points, kind, uv) => { for (const i of [0, 1, 2, 0, 2, 3]) vertex(triangles, points[i], zinc, false, uv[i], kind); };
  for (const [a, b, length] of veils) {
    const up = ({ p, ground }, z) => [...p, ground + z], arm = ({ p, out, ground }, k) => [...add(p, out, ARM[0] * k), ground + HEIGHT + 0.02 + (ARM[1] - 0.02) * k];
    // U counts the wires of the mesh, 5 cm apart, or the barbs of the strands above it; V runs across them
    const count = (step) => { const n = Math.min(127, Math.max(1, Math.round(length / step))) * 2; return [[0, 0], [n, 0], [n, 255], [0, 255]]; };
    quad([up(a, 0.05), up(b, 0.05), up(b, HEIGHT), up(a, HEIGHT)], FENCE_KIND.mesh, count(0.05));
    quad([arm(a, 0), arm(b, 0), arm(b, 1.02), arm(a, 1.02)], FENCE_KIND.barbed, count(0.14));
  }
}
