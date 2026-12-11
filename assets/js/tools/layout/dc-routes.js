/**
 * DC cable routes in local metres, drawn like a PV plant cable plan.
 *
 * - The module interconnections of a string run under the modules, along the
 *   centreline of each module row, straight across the small gap to the next
 *   table of the row, and change level inside the table. A leapfrog string
 *   goes out on the centreline and comes back on a line beside it. Between
 *   table rows they follow the corridors.
 * - The two home-run conductors, + and −, leave from one string end: in a
 *   daisy chain the other one first returns under the table on its own line,
 *   in leapfrog it starts at the neighbouring module. They leave the table
 *   straight out to the nearer long edge and follow the corridor network
 *   (aisle centrelines, row-end crossings, inverter axis, trenches) to the
 *   inverter, never under another table.
 * - Every conductor is drawn on its own lane: the strings that share a
 *   corridor side by side in one order, the + and − of a string next to each
 *   other (+ on the left towards the inverter), a few decimetres apart, and
 *   they end at the inverter's edge like the teeth of a comb.
 * Every length is measured on the routed geometry. The cable to buy (`purchased`,
 * also `metres`) leaves out the module leads: jumper extensions where the leads do
 * not reach, the daisy-chain return conductor and both home runs. `lengths.links`
 * keeps the whole interconnection length for information.
 */
import { corridorNetwork } from './dc-network.js?v=__BUILD__';
import { polylineGeometry } from './polyline.js?v=__BUILD__';
import { bundleLanes, laneShape } from './cable-graphics.js?v=__BUILD__';

const ROW_EPS = 0.01;
const SQUARE_EPS = 0.01; // m, a smaller offset counts as straight
const INVERTER_CLEARANCE = 0.6; // m between an inverter and the interconnections and returns
const UNDER_SPREAD = 0.12;  // m between the parallel cables under a module row
const ADJACENT_GAP = 1;     // m, module leads span a smaller gap to the next table of the row
const DIST_EPS = 1e-8;
const CONDUCTOR_GAP = 0.2;  // m between the drawn conductors of a bundle
const BUNDLE_FILL = 0.6;    // share of a corridor width a bundle may use
const LANE_TURN = 0.3;      // m, length of the shift when a conductor changes lane
const INVERTER_EDGE = 0.4;  // m from the inverter centre, where the conductors end
const contexts = new WeakMap();

const distance = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const better = (a, b) => a.over < b.over || (a.over === b.over && a.cost < b.cost - DIST_EPS);

function pathLength(points) {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += distance(points[i - 1], points[i]);
  return total;
}

/** Drop repeated vertices (and, with widths and keys, the width of each dropped segment and its key). */
function clean(points, widths = null, keys = null) {
  const out = [], kept = [], ids = [];
  points.forEach((point, i) => {
    if (out.length && distance(out.at(-1), point) <= DIST_EPS) return;
    if (out.length && widths) kept.push(widths[i - 1]);
    if (keys) ids.push(keys[i]);
    out.push(point);
  });
  return widths ? { points: out, widths: kept, keys: ids } : out;
}

/**
 * Drop the vertices where a route turns straight back on itself (a return
 * that comes along the corridor its home run then follows back): the route
 * goes on directly. With widths, each kept segment keeps its first width.
 */
function despike({ points, widths }) {
  const out = [], kept = [];
  points.forEach((point, i) => {
    out.push(point);
    if (i) kept.push(widths[i - 1]);
    while (out.length >= 3) {
      const [a, b, c] = out.slice(-3);
      const ab = [b[0] - a[0], b[1] - a[1]], bc = [c[0] - b[0], c[1] - b[1]];
      const cross = ab[0] * bc[1] - ab[1] * bc[0], dot = ab[0] * bc[0] + ab[1] * bc[1];
      if (dot >= 0 || Math.abs(cross) > 1e-9 * Math.hypot(...ab) * Math.hypot(...bc)) break;
      out.splice(-2, 1);
      kept.pop();
      if (distance(out.at(-2), out.at(-1)) <= DIST_EPS) { out.pop(); kept.pop(); }
    }
  });
  return { points: out, widths: kept };
}

/** Drop the inner vertices of straight runs. */
function straighten(points) {
  if (points.length < 3) return points;
  const out = [points[0]];
  for (let i = 1; i + 1 < points.length; i++) {
    const a = out.at(-1), b = points[i], c = points[i + 1];
    const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    const dot = (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]);
    if (Math.abs(cross) > 1e-9 || dot < 0) out.push(b);
  }
  out.push(points.at(-1));
  return out;
}

/** Merge consecutive straight segments that keep the same lane. */
function compactLanes(points, lanes) {
  const out = [points[0]], kept = [];
  for (let i = 0; i < lanes.length; i++) {
    const a = out.at(-1), b = points[i + 1], lane = lanes[i], last = kept.at(-1);
    if (last && last.offset === lane.offset && last.count === lane.count && last.width === lane.width && last.gap === lane.gap) {
      const p = out.at(-2);
      const cross = (a[0] - p[0]) * (b[1] - a[1]) - (a[1] - p[1]) * (b[0] - a[0]);
      const dot = (a[0] - p[0]) * (b[0] - a[0]) + (a[1] - p[1]) * (b[1] - a[1]);
      if (Math.abs(cross) <= 1e-9 && dot > 0) { out[out.length - 1] = b; continue; }
    }
    out.push(b);
    kept.push(lane);
  }
  return { points: out, lanes: kept };
}

/** Tables for callers that pass modules only: modules that touch form a table. */
function tablesFromModules(modules) {
  const withCorners = modules.filter((module) => module.corners?.length >= 4);
  if (!withCorners.length) return [];
  const [c0, c1] = withCorners[0].corners;
  const length = distance(c0, c1) || 1;
  const t = [(c1[0] - c0[0]) / length, (c1[1] - c0[1]) / length];
  const toUV = ([x, y]) => [x * t[0] + y * t[1], y * t[0] - x * t[1]];
  const toXY = ([u, v]) => [u * t[0] - v * t[1], u * t[1] + v * t[0]];
  const boxes = withCorners.map((module) => {
    const uv = module.corners.map(toUV);
    return [Math.min(...uv.map((p) => p[0])), Math.min(...uv.map((p) => p[1])), Math.max(...uv.map((p) => p[0])), Math.max(...uv.map((p) => p[1]))];
  });
  const parent = boxes.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const near = (a, b) => a[0] <= b[2] + 0.1 && b[0] <= a[2] + 0.1 && a[1] <= b[3] + 0.1 && b[1] <= a[3] + 0.1;
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    if (near(boxes[i], boxes[j])) parent[find(j)] = find(i);
  }
  const groups = new Map();
  withCorners.forEach((module, i) => {
    const root = find(i);
    if (!groups.has(root)) groups.set(root, { modules: [], box: [Infinity, Infinity, -Infinity, -Infinity] });
    const group = groups.get(root), box = boxes[i];
    group.modules.push(module);
    group.box = [Math.min(group.box[0], box[0]), Math.min(group.box[1], box[1]), Math.max(group.box[2], box[2]), Math.max(group.box[3], box[3])];
  });
  return [...groups.values()].map(({ modules: list, box: [U1, V1, U2, V2] }, id) => ({
    id: `t${id}`, modules: list, corners: [[U1, V1], [U2, V1], [U2, V2], [U1, V2]].map(toXY),
  }));
}

/**
 * Where a module is wired: its table and module row, the long edge its home
 * run leaves by (the nearer one) and the spacing of the cables under it.
 */
function wiringPoint(net, module) {
  const info = net.module(module.key);
  if (!info) return null;
  const { box, stack, stacks } = info;
  const front = stack < stacks / 2;
  const depth = (box.V2 - box.V1) / stacks;
  return {
    key: module.key, centre: module.point, u: info.u, v: info.v, box, stack, front,
    aisle: front ? box.frontAisle : box.backAisle, spread: Math.min(UNDER_SPREAD, 0.08 * depth),
  };
}

/**
 * The cable lines under a module, along its row centreline: 0 the
 * interconnections, −1 the way back of a leapfrog string, +1 the return
 * conductor (towards the edge the home run leaves by).
 */
function underV(point, line) {
  return point.v + (point.front ? -1 : 1) * line * point.spread;
}

/**
 * Path under the tables of one table row, from line va at module a to line vb
 * at module b: along a's line (across the small gap to the next table) and a
 * level change inside the table at b. Null between table rows: that path goes
 * through the corridors.
 */
function underPath(a, va, b, vb) {
  if (a.box.band !== b.box.band) return null;
  return clean([[a.u, va], [b.u, va], [b.u, vb]]);
}

function wiring() {
  const track = ({ point, outer }) => underV(point, outer ? -1 : 0);
  const estimate = (p, q) => Math.abs(p.point.u - q.point.u) + Math.abs(track(p) - track(q));
  return {
    track,
    /** Module interconnection from p to q. */
    link: (p, q) => underPath(p.point, track(p), q.point, track(q)),
    /** Return conductor from terminal p, under the table, to terminal q. */
    back: (p, q) => {
      const path = underPath(p.point, underV(p.point, 1), q.point, underV(q.point, 1));
      return path && clean([[p.point.u, track(p)], ...path]);
    },
    estimate,
  };
}

function orderedRows(points) {
  const sorted = [...points].sort((a, b) => a.v - b.v || a.u - b.u);
  const rows = [];
  for (const point of sorted) {
    const row = rows.at(-1);
    if (row && point.v - row[0].v <= ROW_EPS) row.push(point);
    else rows.push([point]);
  }
  return rows.map((row) => row.sort((a, b) => a.u - b.u));
}

/** A module row wired in series, in either direction. */
function rowOptions(row, measure, tooLong) {
  return [row, [...row].reverse()].map((ordered) => {
    const order = ordered.map((point) => ({ point, outer: false }));
    let links = 0, over = 0;
    for (let i = 1; i < order.length; i++) {
      links += measure.linkLength(order[i - 1], order[i]);
      over += tooLong(order[i - 1].point, order[i].point);
    }
    return { order, first: order[0], last: order.at(-1), links, over };
  });
}

/**
 * Try both monotone directions across the rows, with either entry end per row.
 * The dynamic program first minimizes overlong links, then the cable length:
 * interconnections, plus the return of the second conductor to the first.
 */
function rowTraversal(rows, entry, measure, tooLong) {
  const states = [];
  for (const [i, ends] of rows.entries()) {
    const previousEnds = rows[i - 1], previousStates = states[i - 1];
    states.push(ends.map((end, side) => {
      if (!previousEnds) return { over: side === entry ? end.over : Infinity, cost: end.links };
      const candidates = previousEnds.map((prev, parent) => {
        const base = previousStates[parent];
        return {
          parent, over: base.over + end.over + tooLong(prev.last.point, end.first.point),
          cost: base.cost + end.links + measure.linkLength(prev.last, end.first),
        };
      });
      return better(candidates[1], candidates[0]) ? candidates[1] : candidates[0];
    }));
  }
  const first = rows[0][entry].first;
  const finals = states.at(-1).map((state, side) => ({
    ...state, cost: state.cost + measure.backLength(rows.at(-1)[side].last, first),
  }));
  let endpoint = better(finals[1], finals[0]) ? 1 : 0;
  const { over, cost } = finals[endpoint], path = [];
  for (let i = rows.length - 1; i >= 0; i--) {
    path.push(rows[i][endpoint]);
    endpoint = states[i][endpoint].parent;
  }
  path.reverse();
  const order = path.flatMap((row) => row.order);
  return { over, cost, order, first: order[0], last: order.at(-1) };
}

/**
 * 3SUN B60 installation manual §5.4.2.2, over the whole daisy chain: go out on
 * alternating modules and come back through the rest, on the outer line. The
 * two terminals are neighbours in the chain, side by side at the same end of
 * one module row, also when the string spans several rows or levels.
 */
function leapfrog(chain, measure, tooLong) {
  const points = chain.order.map(({ point }) => point);
  const order = [...points.filter((_, i) => i % 2 === 0).map((point) => ({ point, outer: false })),
    ...points.filter((_, i) => i % 2 === 1).reverse().map((point) => ({ point, outer: true }))];
  let cost = 0, over = 0;
  for (let i = 1; i < order.length; i++) {
    cost += measure.linkLength(order[i - 1], order[i]);
    over += tooLong(order[i - 1].point, order[i].point);
  }
  cost += measure.backLength(order.at(-1), order[0]);
  return { over, cost, order, first: order[0], last: order.at(-1) };
}

/** Where a module's cables join the corridors: straight out from under it to the nearer long edge and its aisle. */
function attachModule(ctx, point) {
  const key = `${point.key}:${point.front}`;
  if (!ctx.ports.has(key)) {
    const hit = ctx.net.exitAt(point.u, underV(point, 0), point.aisle.v) || ctx.net.nearest([point.u, point.aisle.v], 1)[0];
    if (!hit) ctx.ports.set(key, null);
    else {
      ctx.attachments.push(hit);
      ctx.ports.set(key, { index: ctx.attachments.length - 1, hit, width: hit.line.width });
    }
  }
  return ctx.ports.get(key);
}

const attachPoint = ({ line, t }) => [line.a[0] + line.d[0] * t, line.a[1] + line.d[1] * t];

/**
 * The home-run exits of one wiring variant: the pair leaves from the first
 * (−) or the last (+) module. The cost counts the interconnections, the
 * return conductor and both conductors up to the corridor.
 */
function exitChoices(ctx, variant, measure, want = null, swap = false) {
  const { first, last } = variant;
  const choices = [];
  for (const [exit, other, end] of [[first, last, 'first'], [last, first, 'last']]) {
    if (end === 'last' && first === last) break;
    if (want && !want.keys.has(exit.point.key)) continue;
    // The pair leaves from this end: by default the − of the first module or the + of
    // the last; a chosen string end carries the polarity the user gave it.
    const kind = want?.polarity ?? ((end === 'first') !== swap ? 'negative' : 'positive');
    const port = attachModule(ctx, exit.point);
    if (!port) continue;
    const at = attachPoint(port.hit);
    const stub = distance([exit.point.u, measure.track(exit)], at);
    const tail = first === last ? stub : exit.point.box.band === other.point.box.band
      ? distance([exit.point.u, underV(exit.point, 1)], at) : 0;
    choices.push({
      variant, end, exit: kind, attach: port.index, uv: at, point: ctx.net.frame.toXY(at), cost: variant.cost + stub + tail,
    });
  }
  return choices;
}

/**
 * Attach every module whose interconnection or return leaves its row through
 * the corridors, so that the routing graph knows all of their ports.
 */
function attachCrossings(ctx, variant, measure) {
  const { order, first, last } = variant;
  for (let i = 1; i < order.length; i++) {
    if (measure.link(order[i - 1], order[i])) continue;
    attachModule(ctx, order[i - 1].point);
    attachModule(ctx, order[i].point);
  }
  for (const [other, exit] of [[last, first], [first, last]]) {
    if (other === exit || measure.back(other, exit)) continue;
    attachModule(ctx, other.point);
    attachModule(ctx, exit.point);
  }
}

const SIDES = { E: [1, 0], W: [-1, 0], N: [0, 1], S: [0, -1] };
const END_SNAP = 15;        // m, a chosen point farther from every string end no longer picks one
const END_TIE = 0.05;       // m, ends this close along a compass side are equally far

/**
 * The modules where the series chain of a string can start: the first module
 * of each wiring variant (row ends; in 2P/3P the end modules of the outer levels).
 */
function stringEnds(variants) {
  const ends = new Map();
  for (const { first } of variants) ends.set(first.point.key, first.point);
  return [...ends.values()];
}

/**
 * The string ends a saved choice selects (module keys): nearest to a point
 * (local metres), or furthest towards a compass side (ties all kept). Empty
 * when the choice no longer matches the string.
 */
export function pickStringEnds(ends, entry) {
  if (!ends.length || !entry) return new Set();
  if (entry.side) {
    const [dx, dy] = SIDES[entry.side] || [0, 0];
    const reach = (point) => point.centre[0] * dx + point.centre[1] * dy;
    const best = Math.max(...ends.map(reach));
    return new Set(ends.filter((point) => reach(point) >= best - END_TIE).map(({ key }) => key));
  }
  if (!entry.at) return new Set();
  const gap = (point) => distance(point.centre, entry.at);
  const nearest = ends.reduce((best, point) => (gap(point) < gap(best) ? point : best));
  return gap(nearest) <= END_SNAP ? new Set([nearest.key]) : new Set();
}

const AXIS_TIE = 0.5;        // m, string ends this much farther from the axis still face it

/**
 * The string ends that face the inverter axis (module keys): the ones nearest
 * to it, so that a string west of the axis leaves east and one east of it
 * leaves west. Null when every end is as near (rows along the axis).
 */
function facingEnds(ends, line) {
  if (!line || ends.length < 2) return null;
  // A string with ends on both sides of the axis faces it either way.
  const sides = new Set(ends.map((point) => Math.sign(line.coordinates(point.centre)[1])));
  if (sides.size > 1) return null;
  const gap = (point) => Math.abs(line.coordinates(point.centre)[1]);
  const nearest = Math.min(...ends.map(gap));
  const keys = new Set(ends.filter((point) => gap(point) <= nearest + AXIS_TIE).map(({ key }) => key));
  return keys.size < ends.length ? keys : null;
}

/** Network distance from each exit to the inverter axis, for the inverter optimizer. */
function axisReach(ctx, routes, axis) {
  const { net } = ctx;
  if (!axis || !net.axisLines.length) return;
  const graph = net.graph(ctx.attachments);
  // stations along the inverter line (a polyline), in the table frame
  const path = polylineGeometry(axis.map(net.frame.toUV));
  if (!path || !(path.length > DIST_EPS)) return;
  const sources = [];
  for (const line of net.axisLines) for (const { node } of line.entries) sources.push([graph.root(node), 0]);
  ctx.attachments.forEach(({ line }, i) => { if (line.kind === 'axis') sources.push([graph.attached[i], 0]); });
  const targets = new Set(routes.flatMap(({ choices }) => choices.map(({ attach }) => graph.attached[attach])));
  const { dist, origin } = graph.search(sources, targets);
  for (const { choices } of routes) {
    for (const choice of choices) {
      // An exit straight onto the axis (an aisle that runs on it): there.
      const [onAxis, lateral] = path.coordinates(choice.uv);
      if (Math.abs(lateral) < 0.01 && onAxis >= -0.01 && onAxis <= path.length + 0.01) {
        choice.axis = { station: onAxis, gap: 0 };
        continue;
      }
      const node = graph.attached[choice.attach];
      if (!Number.isFinite(dist[node])) continue;
      const root = origin[node];
      const [station] = path.coordinates([graph.xs[root], graph.ys[root]]);
      choice.axis = { station, gap: dist[node] };
    }
  }
}

/**
 * Solve the fixed wiring within each string and its possible home-run exits.
 * `tables` (local metres, with their modules) give the table edges and the
 * corridors; without them the touching modules form the tables.
 */
export function prepareDCRoutes({
  plan, modules = [], modes = {}, ends = {}, moduleLead = null, tables = null, axis = null, trenches = [],
}) {
  if (!plan) return [];
  const net = corridorNetwork({ tables: tables || tablesFromModules(modules), axis, trenches });
  const ctx = { net, attachments: [], ports: new Map(), reach: Number.isFinite(moduleLead) ? moduleLead : null };
  const geometry = wiring();
  const measure = {
    ...geometry,
    linkLength: (p, q) => { const path = geometry.link(p, q); return path ? pathLength(path) : geometry.estimate(p, q); },
    backLength: (p, q) => {
      if (p === q) return 0;
      const path = geometry.back(p, q);
      return path ? pathLength(path) : geometry.estimate(p, q);
    },
  };
  const groups = new Map();
  for (const module of modules) {
    const key = `${module.inverter}:${module.string}`;
    if (!groups.has(key)) groups.set(key, new Map());
    groups.get(key).set(module.key, module);
  }
  const axisLine = axis ? polylineGeometry(axis) : null;
  const tooLong = Number.isFinite(moduleLead)
    ? (a, b) => Number(distance(a.centre, b.centre) > moduleLead + DIST_EPS)
    : () => 0;
  const routes = plan.inverters.flatMap(({ strings }, inverter) => strings.map((expected, string) => {
    const key = `${inverter}:${string}`;
    const assigned = [...(groups.get(key)?.values() || [])];
    const mode = modes[key] === 'leapfrog' ? 'leapfrog' : 'chain';
    const points = assigned.map((module) => wiringPoint(net, module));
    const variants = [];
    if (assigned.length === expected && expected > 0 && points.every(Boolean)) {
      const rows = orderedRows(points).map((row) => rowOptions(row, measure, tooLong));
      const chains = [rowTraversal(rows, 0, measure, tooLong), rowTraversal(rows, 1, measure, tooLong)];
      if (rows.length > 1) {
        const reversed = [...rows].reverse();
        chains.push(rowTraversal(reversed, 0, measure, tooLong), rowTraversal(reversed, 1, measure, tooLong));
      }
      variants.push(...(mode === 'leapfrog' ? chains.map((chain) => leapfrog(chain, measure, tooLong)) : chains));
    }
    const over = Math.min(...variants.map((variant) => variant.over));
    const kept = variants.filter((variant) => variant.over === over);
    // A string end chosen by the user: the + there (− with swap), the pair leaves from it.
    // { swap: true } alone: the automatic end with + and − exchanged.
    const valid = stringEnds(kept), entry = ends[key];
    const located = !!(entry?.at || entry?.side);
    let swap = entry?.swap === true;
    const keys = located ? pickStringEnds(valid, entry) : new Set();
    // Without one, the terminals face the inverter axis.
    const facing = located ? null : facingEnds(valid, axisLine);
    const want = keys.size ? { keys, polarity: swap ? 'negative' : 'positive' } : facing ? { keys: facing, polarity: null } : null;
    const collect = (filter) => {
      const choices = [];
      for (const variant of kept) {
        attachCrossings(ctx, variant, measure);
        for (const choice of exitChoices(ctx, variant, measure, filter, swap)) {
          const same = choices.findIndex((item) => item.attach === choice.attach && item.exit === choice.exit
            && item.variant[item.end].point.key === choice.variant[choice.end].point.key);
          if (same < 0) choices.push(choice);
          else if (choice.cost < choices[same].cost - DIST_EPS) choices[same] = choice;
        }
      }
      return choices;
    };
    // A saved end that no longer matches is ignored as a whole, its swap included.
    const endReset = located && !keys.size;
    if (endReset) swap = false;
    let choices = collect(want), endSource = keys.size ? 'user' : 'auto';
    if (want && !choices.length) { choices = collect(null); endSource = 'auto'; }
    return {
      inverter, string, expected, placed: assigned.length, mode, variants: kept, choices,
      ends: valid.map(({ centre }) => centre), endSource, endReset, swap,
    };
  }));
  axisReach(ctx, routes, axis);
  contexts.set(routes, { ...ctx, measure });
  return routes;
}

/**
 * Corridor path between two attachments of a graph (null when they are not
 * connected), around the inverters when the corridors allow it.
 */
function corridorPath(graph, from, to, cache) {
  const key = `${from}|${to}`;
  if (!cache.has(key)) {
    const blocked = graph.avoid?.();
    let { dist, via } = graph.search([[from, 0]], new Set([to]), blocked);
    if (blocked && !Number.isFinite(dist[to])) ({ dist, via } = graph.search([[from, 0]], new Set([to])));
    if (!Number.isFinite(dist[to])) cache.set(key, null);
    else {
      const nodes = [to], widths = [];
      for (let node = to; via[node] >= 0;) {
        widths.push(graph.arcWidth[via[node]]);
        node = graph.arcFrom[via[node]];
        nodes.push(node);
      }
      nodes.reverse();
      widths.reverse();
      cache.set(key, { points: nodes.map((node) => [graph.xs[node], graph.ys[node]]), widths });
    }
  }
  return cache.get(key);
}

/** Lane path, or the corridors between two rows (a straight line if they are not connected). */
function rowsPath(ctx, graph, cache, p, vp, q, vq) {
  const a = attachModule(ctx, p.point), b = attachModule(ctx, q.point);
  const start = [p.point.u, vp], end = [q.point.u, vq];
  if (!a || !b || a.index >= graph.ports || b.index >= graph.ports) return [start, end];
  const via = corridorPath(graph, graph.attached[a.index], graph.attached[b.index], cache);
  return clean([start, ...(via ? via.points : [attachPoint(a.hit), attachPoint(b.hit)]), end]);
}

/**
 * Extension cable bought for one jumper of `span` metres: what the module
 * leads cannot reach (the declared lead), or without a declared lead the
 * whole jumper once it leaves the table and its neighbour across a small gap.
 */
function jumperExtension(a, b, under, span, reach) {
  if (reach !== null) return Math.max(0, span - reach);
  if (!under) return span;
  const gap = Math.max(0, b.box.U1 - a.box.U2, a.box.U1 - b.box.U2);
  return a.box === b.box || gap < ADJACENT_GAP ? 0 : span;
}

/** The interconnections of a string and the extension cable they need. */
function wiringGeometry(ctx, graph, cache, variant) {
  const { measure } = ctx;
  const links = [[variant.first.point.u, measure.track(variant.first)]];
  let extension = 0;
  for (let i = 1; i < variant.order.length; i++) {
    const p = variant.order[i - 1], q = variant.order[i];
    const under = measure.link(p, q);
    const path = under || rowsPath(ctx, graph, cache, p, measure.track(p), q, measure.track(q));
    extension += jumperExtension(p.point, q.point, under, pathLength(path), ctx.reach);
    links.push(...path.slice(1));
  }
  return { points: clean(links), extension };
}

/** Return conductor from the other terminal to the exit, joining the pair at the corridor. */
function returnGeometry(ctx, graph, cache, other, exit) {
  if (other === exit) return [];
  const path = ctx.measure.back(other, exit);
  if (path) return path;
  const port = attachModule(ctx, exit.point);
  const join = port ? attachPoint(port.hit) : [exit.point.u, exit.point.aisle.v];
  return clean([...rowsPath(ctx, graph, cache, other, ctx.measure.track(other), exit, exit.point.aisle.v).slice(0, -1), join]);
}

/**
 * Pair centreline from the exit port to the inverter, with the corridor width
 * of each segment and a key per vertex (graph node, or unique port/inverter).
 */
function pairGeometry(ctx, graph, result, choice, inverterUV, ids) {
  const exit = choice.variant[choice.end];
  const port = [exit.point.u, ctx.measure.track(exit)];
  const start = graph.attached[choice.attach];
  const points = [port, [graph.xs[start], graph.ys[start]]], keys = [ids.port, start];
  const widths = [ctx.ports.get(`${exit.point.key}:${exit.point.front}`).width];
  if (result && Number.isFinite(result.dist[start])) {
    for (let node = start; result.via[node] >= 0;) {
      widths.push(graph.arcWidth[result.via[node]]);
      node = graph.arcFrom[result.via[node]];
      points.push([graph.xs[node], graph.ys[node]]);
      keys.push(node);
    }
  } else {
    // Not connected: square off towards the inverter.
    points.push([inverterUV[0], points[1][1]]);
    keys.push(ids.port + 0.5);
    widths.push(2 * ctx.net.clearance);
  }
  // The stub into the inverter is square too: it keeps the last corridor's
  // direction and turns once, on the side that stays clear of the tables.
  const last = points.at(-1), before = points.at(-2);
  if (Math.abs(inverterUV[0] - last[0]) > SQUARE_EPS && Math.abs(inverterUV[1] - last[1]) > SQUARE_EPS) {
    const along = Math.abs(last[0] - before[0]) >= Math.abs(last[1] - before[1]);
    const corners = [[inverterUV[0], last[1]], [last[0], inverterUV[1]]];
    if (!along) corners.reverse();
    const clear = corners.find((corner) => !ctx.net.crosses(last, corner) && !ctx.net.crosses(corner, inverterUV)) || corners[0];
    points.push(clear);
    // One corner per inverter and approach: cables that share it share its lanes.
    keys.push(ids.corner(`${ids.inverter}:${keys.at(-1)}:${clear.map((c) => c.toFixed(3))}`));
    widths.push(2 * ctx.net.clearance);
  }
  points.push(inverterUV);
  keys.push(ids.inverter);
  widths.push(2 * ctx.net.clearance);
  unjog(points);
  return { ...clean(points, widths, keys), exit };
}

/**
 * Remove the short sideways steps (under LANE_TURN) between two parallel legs
 * of a route, a port a few centimetres beside a corridor say: one of the two
 * legs moves over, the first or last leg (out of the table, into the
 * inverter) before a corridor, else the shorter one. Every run is then one
 * straight segment. In place; the step leaves a repeated vertex.
 */
function unjog(points) {
  for (let i = 1; i + 2 < points.length; i++) {
    const a = points[i - 1], b = points[i], c = points[i + 1], d = points[i + 2];
    const step = distance(b, c);
    if (step < DIST_EPS || step >= LANE_TURN) continue;
    const ab = distance(a, b), cd = distance(c, d);
    if (ab < DIST_EPS || cd < DIST_EPS) continue;
    const parallel = ((b[0] - a[0]) * (d[0] - c[0]) + (b[1] - a[1]) * (d[1] - c[1])) / (ab * cd);
    const cross = Math.abs((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])) / (ab * step);
    if (parallel < 1 - 1e-9 || cross < 1 - 1e-6) continue;
    const jump = [c[0] - b[0], c[1] - b[1]];
    // The inverter point never moves.
    const moveFirst = i === 1 || i + 3 === points.length || ab <= cd;
    if (moveFirst) for (const k of [i - 1, i]) points[k] = [points[k][0] + jump[0], points[k][1] + jump[1]];
    else for (const k of [i + 1, i + 2]) points[k] = [points[k][0] - jump[0], points[k][1] - jump[1]];
  }
}

function chooseExit(route, result, graph, inverterUV) {
  let best = null, bestCost = Infinity;
  for (const choice of route.choices) {
    const reach = result?.dist[graph.attached[choice.attach]];
    const cost = choice.cost + 2 * (Number.isFinite(reach) ? reach : 1e6 + distance(choice.uv, inverterUV));
    if (cost < bestCost - DIST_EPS) { best = choice; bestCost = cost; }
  }
  return best;
}

/** Produce one route per imported string without changing its panel membership. */
export function traceDCRoutes(prepared, inverters) {
  const ctx = contexts.get(prepared);
  const positions = new Map(inverters.map(({ inverter, point }) => [inverter, point]));
  if (!ctx) return prepared.map(({ choices, variants, endReset, swap, ...route }) => ({
    ...route, issues: ['no-inverter'], order: [], paths: [], drawing: [], metres: 0, longestLink: 0,
    lengths: { links: 0, extension: 0, return: 0, positive: 0, negative: 0 }, purchased: 0,
  }));
  const { net } = ctx;
  const attachments = [...ctx.attachments], sources = new Map();
  for (const [inverter, point] of positions) {
    if (!point) continue;
    const uv = net.frame.toUV(point);
    sources.set(inverter, { uv, hits: net.nearest(uv, 3).map((hit) => {
      attachments.push(hit);
      return { index: attachments.length - 1, gap: hit.gap };
    }) });
  }
  const graph = net.graph(attachments);
  // Ports are numbered before the inverter attachments of this graph.
  graph.ports = ctx.attachments.length;
  // Interconnections and returns between rows keep clear of the inverters.
  const stations = [...sources.values()].map(({ uv }) => uv);
  let blocked;
  graph.avoid = () => (blocked ??= stations.length ? graph.near(stations, INVERTER_CLEARANCE) : null);
  const cache = new Map();
  const results = new Map();
  const corners = new Map(), firstCorner = graph.N + prepared.length + 1e6;
  const corner = (name) => {
    if (!corners.has(name)) corners.set(name, firstCorner + corners.size);
    return corners.get(name);
  };
  for (const [inverter, { hits }] of sources) {
    const targets = new Set(prepared.filter((route) => route.inverter === inverter)
      .flatMap(({ choices }) => choices.map(({ attach }) => graph.attached[attach])));
    if (!targets.size || !hits.length) continue;
    results.set(inverter, graph.search(hits.map(({ index, gap }) => [graph.attached[index], gap]), targets));
  }

  const traced = prepared.map((route, index) => {
    const { choices, variants, endReset, swap, ...rest } = route;
    const issues = [], lengths = { links: 0, extension: 0, return: 0, positive: 0, negative: 0 };
    const source = sources.get(route.inverter);
    if (route.placed !== route.expected) issues.push('incomplete');
    if (!source) issues.push('no-inverter');
    if (endReset) issues.push('end-reset');
    const empty = { ...rest, issues, order: [], paths: [], drawing: [], metres: 0, purchased: 0, longestLink: 0, lengths };
    if (!variants.length) return { route: empty };
    const result = results.get(route.inverter);
    const choice = source && choices.length ? chooseExit(route, result, graph, source.uv) : null;
    let variant = choice?.variant || variants[0];
    if (!choice) for (const item of variants) if (better(item, variant)) variant = item;
    if (variant.over) issues.push('lead-too-short');
    const { points: links, extension } = wiringGeometry(ctx, graph, cache, variant);
    let longestLink = 0;
    for (let i = 1; i < variant.order.length; i++) {
      longestLink = Math.max(longestLink, distance(variant.order[i - 1].point.centre, variant.order[i].point.centre));
    }
    // Terminals: the pair end carries the polarity of its choice, the other end the other one.
    const exitEnd = choice ? variant[choice.end] : variant.first;
    const otherEnd = exitEnd === variant.first ? variant.last : variant.first;
    const minusAtExit = choice ? choice.exit === 'negative' : !swap;
    const [plus, minus] = minusAtExit ? [otherEnd, exitEnd] : [exitEnd, otherEnd];
    const terminals = { positive: plus.point.centre, negative: minus.point.centre };
    const base = { ...empty, order: variant.order.map(({ point }) => point.key), longestLink, terminals };
    if (!choice) return { route: base, links, extension };
    const pair = pairGeometry(ctx, graph, result, choice, source.uv, {
      port: graph.N + index, inverter: graph.N + prepared.length + route.inverter, corner,
    });
    const other = otherEnd;
    // Terminals in different table rows: the other conductor is a home run of its
    // own, out of its row straight to the inverter, not back past it to the first one.
    const port = other !== pair.exit && !ctx.measure.back(other, pair.exit) ? attachModule(ctx, other.point) : null;
    if (port && port.index < graph.ports) {
      const own = pairGeometry(ctx, graph, result, { variant, end: other === variant.first ? 'first' : 'last', attach: port.index }, source.uv, {
        port: graph.N + prepared.length + index + 0.5, inverter: graph.N + prepared.length + route.inverter, corner,
      });
      return { route: base, links, extension, pair, back: [], own, exit: choice.exit };
    }
    const back = returnGeometry(ctx, graph, cache, other, pair.exit);
    return { route: base, links, extension, pair, back, exit: choice.exit };
  });

  const bundled = traced.filter(({ pair }) => pair);
  splitAtJunctions(bundled.map(({ pair }) => pair));
  // Spans are shared by position: graph nodes that coincide (an axis end and an
  // inverter attachment, say) are one place for the lanes.
  const place = ([u, v]) => `${u.toFixed(3)},${v.toFixed(3)}`;
  // The two conductors of each string, each from its own terminal: a daisy
  // chain's return under the table is the start of the other home run, drawn
  // and bought with it; in leapfrog it starts at the neighbouring module.
  const wires = bundled.flatMap((item) => ['positive', 'negative'].map((kind) => {
    const { pair, back, own } = item;
    if (kind !== item.exit && own) return { item, kind, points: own.points, widths: own.widths };
    if (kind === item.exit || !back.length) return { item, kind, points: pair.points, widths: pair.widths };
    const lead = back.slice(1).map(() => 2 * net.clearance);
    return { item, kind, ...despike(clean([...back, ...pair.points.slice(1)], [...lead, ...pair.widths])) };
  }));
  splitAtJunctions(wires);
  // Every conductor in its own lane; the strings of an inverter converge.
  const lanes = bundleLanes(wires.map(({ item, points }) => ({ points, keys: points.map(place), group: item.route.inverter })));
  wires.forEach((wire, i) => {
    wire.lanes = lanes[i].lanes.map((lane, k) => ({
      ...lane, width: wire.widths[k],
      gap: lane.count > 1 ? Math.min(CONDUCTOR_GAP, (BUNDLE_FILL * wire.widths[k]) / (lane.count - 1)) : 0,
    }));
  });
  for (const item of bundled) item.conductors = [];
  for (const wire of wires) wire.item.conductors.push(conductorBase(wire.kind, wire.points, wire.lanes));
  // At each inverter, the comb of every approach ends clear of the bundles that arrive across it.
  // The AC cable leaves an inverter along a trench through it: the combs end clear of it.
  const acLines = new Map();
  for (const [inverter, { uv }] of sources) {
    acLines.set(inverter, net.lines.filter(({ kind, a, d, length }) => {
      if (kind !== 'trench') return false;
      const t = Math.min(length, Math.max(0, (uv[0] - a[0]) * d[0] + (uv[1] - a[1]) * d[1]));
      return distance(uv, [a[0] + d[0] * t, a[1] + d[1] * t]) < 0.05;
    }).map(({ d }) => ({ dir: d, half: 0, end: uv })));
  }
  combEnds(bundled, acLines);
  const toXY = (points) => points.map(net.frame.toXY);
  const bundles = circuitBundles(wires
    .filter(({ item, kind }) => kind === item.exit || item.own)
    .map(({ item, points }) => ({ circuit: item, keys: points.map(place) })))
    .map(({ points, count }) => ({ points: toXY(points), count }));
  const output = traced.map(({ route, links, extension, pair, back, own, exit, conductors }) => {
    if (!links) return route;
    const lengths = { links: pathLength(links), extension, return: 0, positive: 0, negative: 0 };
    const drawing = [{ kind: 'links', points: toXY(links) }];
    const paths = [{ kind: 'links', points: drawing[0].points }];
    if (pair) {
      // The pair conductor from the exit; the other one returns under the table first
      // (a daisy chain), or leaves from the adjacent end module (leapfrog: no return).
      const home = pathLength(pair.points), returned = pathLength(back);
      // The other conductor joins the pair route at its first corridor node, or has its own.
      const joined = own ? pathLength(own.points) : back.length
        ? returned + distance(back.at(-1), pair.points[1]) + home - distance(pair.points[0], pair.points[1]) : home;
      lengths.return = route.mode === 'leapfrog' ? 0 : returned;
      lengths[exit] = home;
      lengths[exit === 'positive' ? 'negative' : 'positive'] = joined - lengths.return;
      const shared = toXY(straighten(pair.points));
      const behind = own ? toXY(straighten(own.points))
        : back.length ? toXY(straighten(clean([...back, ...pair.points.slice(1)]))) : shared;
      paths.push({ kind: 'positive', points: exit === 'positive' ? shared : behind },
        { kind: 'negative', points: exit === 'negative' ? shared : behind });
      // Each conductor is drawn from its own terminal: a daisy chain's other one
      // first returns under the table, in leapfrog it starts at the neighbouring module.
      for (const conductor of conductors) drawing.push(conductorDrawing(conductor, toXY, net.onTable));
    }
    const purchased = lengths.extension + lengths.return + lengths.positive + lengths.negative;
    return {
      ...route, exit: pair ? exit : null,
      paths: paths.filter(({ points }) => points.length >= 2),
      drawing: drawing.filter(({ points }) => points.length >= 2),
      lengths, purchased, metres: purchased,
    };
  });
  bundlesOf.set(output, bundles);
  return output;
}

const bundlesOf = new WeakMap();

/**
 * The corridor stretches the home runs of the routes use, with the number of
 * string circuits each carries: [{ points (local metres), count }], straight
 * runs that carry one count merged. For labels such as "8×".
 */
export const dcBundles = (routes) => bundlesOf.get(routes) || [];

function circuitBundles(routes) {
  const spans = new Map(), at = new Map();
  for (const { circuit, keys } of routes) {
    for (let i = 1; i < keys.length; i++) {
      const a = keys[i - 1], b = keys[i];
      if (a === b) continue;
      const key = a < b ? `${a}|${b}` : `${b}|${a}`;
      if (!spans.has(key)) {
        const span = { ends: a < b ? [a, b] : [b, a], circuits: new Set() };
        spans.set(key, span);
        for (const end of span.ends) { if (!at.has(end)) at.set(end, []); at.get(end).push(span); }
      }
      spans.get(key).circuits.add(circuit);
    }
  }
  const point = (key) => key.split(',').map(Number);
  const direction = (from, to) => {
    const [ax, ay] = point(from), [bx, by] = point(to), size = Math.hypot(bx - ax, by - ay);
    return [(bx - ax) / size, (by - ay) / size];
  };
  const used = new Set(), out = [];
  // From node `end` of a run arriving along `dir`: the single span that goes on straight with the same count.
  const next = (span, end, dir) => {
    const list = at.get(end);
    if (list.length !== 2) return null;
    const other = list[0] === span ? list[1] : list[0];
    if (used.has(other) || other.circuits.size !== span.circuits.size) return null;
    const far = other.ends[0] === end ? other.ends[1] : other.ends[0];
    const [dx, dy] = direction(end, far);
    return Math.abs(dx - dir[0]) < 1e-6 && Math.abs(dy - dir[1]) < 1e-6 ? [other, far] : null;
  };
  for (const span of spans.values()) {
    if (used.has(span)) continue;
    used.add(span);
    const chain = [...span.ends];
    for (const forward of [true, false]) {
      let current = span;
      for (;;) {
        const end = forward ? chain.at(-1) : chain[0], before = forward ? chain.at(-2) : chain[1];
        const step = next(current, end, direction(before, end));
        if (!step) break;
        used.add(step[0]);
        current = step[0];
        if (forward) chain.push(step[1]); else chain.unshift(step[1]);
      }
    }
    out.push({ points: [point(chain[0]), point(chain.at(-1))], count: span.circuits.size });
  }
  return out;
}

/**
 * Add to every straight segment of the routes the vertices of the other routes
 * that lie on it, so that routes running together share the same spans (and
 * lanes) whatever junctions they pass or end at.
 */
function splitAtJunctions(routes) {
  const CELL_SIZE = 8, ON = 1e-3;
  const cells = new Map();
  const cell = (x, y) => `${Math.floor(x / CELL_SIZE)},${Math.floor(y / CELL_SIZE)}`;
  for (const { points } of routes) {
    for (const point of points) {
      const key = cell(...point);
      if (!cells.has(key)) cells.set(key, new Map());
      cells.get(key).set(`${point[0].toFixed(3)},${point[1].toFixed(3)}`, point);
    }
  }
  const onSegment = (a, b) => {
    const size = distance(a, b), ux = (b[0] - a[0]) / size, uy = (b[1] - a[1]) / size, found = [];
    const steps = Math.ceil(size / CELL_SIZE) + 1, seen = new Set();
    for (let k = 0; k <= steps; k++) {
      const x = a[0] + ((b[0] - a[0]) * k) / steps, y = a[1] + ((b[1] - a[1]) * k) / steps;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        const key = cell(x + i * CELL_SIZE, y + j * CELL_SIZE);
        if (seen.has(key)) continue;
        seen.add(key);
        for (const point of cells.get(key)?.values() || []) {
          const along = (point[0] - a[0]) * ux + (point[1] - a[1]) * uy;
          const off = Math.abs((point[1] - a[1]) * ux - (point[0] - a[0]) * uy);
          if (off < ON && along > ON && along < size - ON) found.push([along, point]);
        }
      }
    }
    found.sort((p, q) => p[0] - q[0]);
    return found.filter(([along], i) => !i || along - found[i - 1][0] > ON).map(([, point]) => point);
  };
  for (const route of routes) {
    const points = [route.points[0]], widths = [];
    for (let i = 1; i < route.points.length; i++) {
      const a = route.points[i - 1], b = route.points[i];
      const extra = distance(a, b) > 2 * ON ? onSegment(a, b) : [];
      for (const point of [...extra, b]) { points.push(point); widths.push(route.widths[i - 1]); }
    }
    route.points = points;
    route.widths = widths;
  }
}

/**
 * One home-run conductor on its own lane: along the string's bundle lane, on
 * the left (+) or the right (−) of it towards the inverter, ending at the
 * inverter's edge. `lead` replaces the start of the route when the conductor
 * does not start at the exit module. `points` are shifted by metres for the
 * plan and DXF; `centre` and `lanes` (in conductor units, with their spacing
 * `gap` in metres) let a screen drawing shift them by pixels.
 */
function conductorBase(kind, route, routeLanes) {
  const { points, widths: lanes } = clean(route, routeLanes);
  const hub = points.at(-1);
  // An inverter beside the corridor, closer than its own edge: the conductors end
  // along the corridor instead of turning across the bundle into it.
  const [a, b, c] = points.slice(-3);
  const turns = c && Math.abs((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])) > DIST_EPS;
  if (turns && distance(b, c) <= INVERTER_EDGE + LANE_TURN) {
    points.pop();
    lanes.pop();
  }
  // The final straight run, its direction and the conductor's distance from its centreline.
  const along = (i) => { const size = distance(points[i - 1], points[i]); return [(points[i][0] - points[i - 1][0]) / size, (points[i][1] - points[i - 1][1]) / size]; };
  const dir = along(points.length - 1);
  let run = 0;
  for (let i = points.length - 1; i > 0; i--) {
    const [ex, ey] = along(i);
    if (Math.abs(ex - dir[0]) > 1e-6 || Math.abs(ey - dir[1]) > 1e-6) break;
    run += distance(points[i - 1], points[i]);
  }
  const { offset, gap } = lanes.at(-1);
  return { kind, points, lanes, dir, run, side: Math.abs(offset * gap), cut: INVERTER_EDGE, hub };
}

const COMB_MARGIN = 0.25;   // m between a comb and a bundle that arrives across it

/**
 * Where the conductors end at each inverter: at its edge, and when bundles
 * arrive from several sides, each comb short of the bundles that arrive across
 * it, so that no bundle cuts through another one.
 */
function combEnds(items, acLines = new Map()) {
  const byInverter = new Map();
  for (const { route, conductors } of items) {
    if (!byInverter.has(route.inverter)) byInverter.set(route.inverter, []);
    byInverter.get(route.inverter).push(...conductors);
  }
  for (const [inverter, conductors] of byInverter) {
    // The half width of each approach: all teeth of one comb end on one line.
    const near = (a, b) => distance(a.points.at(-1), b.points.at(-1)) < 1;
    for (const conductor of conductors) {
      conductor.half = Math.max(...conductors.filter((other) => near(conductor, other)
        && conductor.dir[0] * other.dir[0] + conductor.dir[1] * other.dir[1] > 1 - 1e-6).map(({ side }) => side));
    }
    for (const conductor of conductors) {
      const end = conductor.points.at(-1);
      for (const other of conductors) {
        // Clear of the other bundle's lane at any angle between the two approaches.
        const sin = Math.abs(conductor.dir[0] * other.dir[1] - conductor.dir[1] * other.dir[0]);
        if (sin < 0.3 || distance(end, other.points.at(-1)) >= 1) continue;
        const cos = Math.abs(conductor.dir[0] * other.dir[0] + conductor.dir[1] * other.dir[1]);
        conductor.cut = Math.max(conductor.cut, (other.half + COMB_MARGIN) / sin + (conductor.half * cos) / sin);
      }
      for (const { dir, end: at } of acLines.get(inverter) || []) {
        const sin = Math.abs(conductor.dir[0] * dir[1] - conductor.dir[1] * dir[0]);
        if (sin < 0.3 || distance(end, at) >= 1) continue;
        const cos = Math.abs(conductor.dir[0] * dir[0] + conductor.dir[1] * dir[1]);
        conductor.cut = Math.max(conductor.cut, COMB_MARGIN / sin + (conductor.half * cos) / sin);
      }
    }
  }
}

/**
 * The drawing of one conductor (from conductorBase): the comb at the inverter,
 * every conductor ending at its cut on its own lane when it arrives on a
 * straight run long enough for that.
 */
function conductorDrawing({ kind, points: base, lanes: baseLanes, dir: [dx, dy], run, cut: wanted, hub }, toXY, onTable = () => false) {
  const points = [...base], lanes = [...baseLanes];
  for (let cut = run > INVERTER_EDGE + LANE_TURN ? Math.min(wanted, run - LANE_TURN) : 0; cut > 0;) {
    const end = points.at(-1), size = distance(points.at(-2), end);
    if (size > cut + DIST_EPS) { points[points.length - 1] = [end[0] - dx * cut, end[1] - dy * cut]; cut = 0; }
    else { points.pop(); lanes.pop(); cut -= size; }
  }
  const shifted = laneShape(points, lanes.map(({ offset, gap }) => offset * gap), LANE_TURN);
  const compact = compactLanes(points, lanes);
  // From the end of its lane every conductor goes straight into the inverter's
  // centre, where they all terminate together.
  const drawn = straighten(despike({ points: clean([...shifted, hub]), widths: [] }).points);
  // `under`: the leading vertices on the tables, where a daisy chain's return
  // runs under the modules before its home run leaves the table.
  let under = 0;
  while (under < drawn.length - 1 && onTable(drawn[under]) && onTable(drawn[under + 1])) under++;
  return {
    kind, points: toXY(drawn), centre: toXY(compact.points), lanes: compact.lanes, ...(under ? { under: under + 1 } : {}),
  };
}

export function buildDCRoutes({ inverters = [], ...inputs }) {
  return traceDCRoutes(prepareDCRoutes(inputs), inverters);
}
