/**
 * DC cable routes in local metres, drawn like a PV plant cable plan.
 *
 * - The module interconnections of a string run under the modules, along the
 *   centreline of each module row, straight across the small gap to the next
 *   table of the row, and change level inside the table. A leapfrog string
 *   goes out on the centreline and comes back on a line beside it. Between
 *   table rows they follow the corridors.
 * - The two home-run conductors leave together from one string end: the
 *   other conductor first returns under the table on its own line. The pair
 *   leaves the table straight out to the nearer long edge and follows the
 *   corridor network (aisle centrelines, row-end crossings, inverter axis,
 *   trenches) to the inverter. It never passes under another table.
 * - Home runs that share a corridor are drawn side by side in bundled lanes.
 * Every length is measured on the routed geometry. The cable to buy (`purchased`,
 * also `metres`) leaves out the module leads: jumper extensions where the leads do
 * not reach, the daisy-chain return conductor and both home runs. `lengths.links`
 * keeps the whole interconnection length for information.
 */
import { corridorNetwork } from './dc-network.js?v=__BUILD__';
import { bundleLanes, offsetCable } from './cable-graphics.js?v=__BUILD__';

const ROW_EPS = 0.01;
const SQUARE_EPS = 0.01; // m, a smaller offset counts as straight
const INVERTER_CLEARANCE = 0.6; // m between an inverter and the interconnections and returns
const UNDER_SPREAD = 0.12;  // m between the parallel cables under a module row
const ADJACENT_GAP = 1;     // m, module leads span a smaller gap to the next table of the row
const DIST_EPS = 1e-8;
const BUNDLE_GAP = 0.12;    // m between the drawn home runs of a bundle
const BUNDLE_FILL = 0.6;    // share of a corridor width a bundle may use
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
    if (last && last.offset === lane.offset && last.count === lane.count && last.width === lane.width) {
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

/**
 * 3SUN B60 installation manual §5.4.2.2: go out on alternating modules and
 * return through the rest of the same row, on the outer lane. The series
 * count stays unchanged.
 */
function rowOptions(row, mode, measure, tooLong) {
  return [row, [...row].reverse()].map((ordered) => {
    const order = mode === 'leapfrog'
      ? [...ordered.filter((_, i) => i % 2 === 0).map((point) => ({ point, outer: false })),
        ...ordered.filter((_, i) => i % 2 === 1).reverse().map((point) => ({ point, outer: true }))]
      : ordered.map((point) => ({ point, outer: false }));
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
    const kind = want ? want.polarity : (end === 'first') !== swap ? 'negative' : 'positive';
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

/** Network distance from each exit to the inverter axis, for the inverter optimizer. */
function axisReach(ctx, routes, axis) {
  const { net } = ctx;
  if (!axis || !net.axisLines.length) return;
  const graph = net.graph(ctx.attachments);
  const a = net.frame.toUV(axis[0]), b = net.frame.toUV(axis[1]);
  const length = distance(a, b);
  if (!(length > DIST_EPS)) return;
  const d = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
  const sources = [];
  for (const line of net.axisLines) for (const { node } of line.entries) sources.push([graph.root(node), 0]);
  ctx.attachments.forEach(({ line }, i) => { if (line.kind === 'axis') sources.push([graph.attached[i], 0]); });
  const targets = new Set(routes.flatMap(({ choices }) => choices.map(({ attach }) => graph.attached[attach])));
  const { dist, origin } = graph.search(sources, targets);
  for (const { choices } of routes) {
    for (const choice of choices) {
      const node = graph.attached[choice.attach];
      if (!Number.isFinite(dist[node])) continue;
      const root = origin[node];
      const station = (graph.xs[root] - a[0]) * d[0] + (graph.ys[root] - a[1]) * d[1];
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
      const rows = orderedRows(points).map((row) => rowOptions(row, mode, measure, tooLong));
      variants.push(rowTraversal(rows, 0, measure, tooLong), rowTraversal(rows, 1, measure, tooLong));
      if (rows.length > 1) {
        const reversed = [...rows].reverse();
        variants.push(rowTraversal(reversed, 0, measure, tooLong), rowTraversal(reversed, 1, measure, tooLong));
      }
    }
    const over = Math.min(...variants.map((variant) => variant.over));
    const kept = variants.filter((variant) => variant.over === over);
    // A string end chosen by the user: the + there (− with swap), the pair leaves from it.
    // { swap: true } alone: the automatic end with + and − exchanged.
    const valid = stringEnds(kept), entry = ends[key];
    const located = !!(entry?.at || entry?.side);
    let swap = entry?.swap === true;
    const keys = located ? pickStringEnds(valid, entry) : new Set();
    const want = keys.size ? { keys, polarity: swap ? 'negative' : 'positive' } : null;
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
    const endReset = located && !want;
    if (endReset) swap = false;
    let choices = collect(want), endSource = want ? 'user' : 'auto';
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
    keys.push(ids.inverter + 0.5);
    widths.push(2 * ctx.net.clearance);
  }
  points.push(inverterUV);
  keys.push(ids.inverter);
  widths.push(2 * ctx.net.clearance);
  return { ...clean(points, widths, keys), exit };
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
      port: graph.N + index, inverter: graph.N + prepared.length + route.inverter,
    });
    const other = otherEnd;
    const back = returnGeometry(ctx, graph, cache, other, pair.exit);
    return { route: base, links, extension, pair, back, exit: choice.exit };
  });

  const bundled = traced.filter(({ pair }) => pair);
  const lanes = bundleLanes(bundled.map(({ route, pair }) => ({ points: pair.points, keys: pair.keys, group: route.inverter })));
  bundled.forEach((item, i) => {
    item.lanes = lanes[i].lanes.map((lane, k) => ({ ...lane, width: item.pair.widths[k] }));
  });

  const toXY = (points) => points.map(net.frame.toXY);
  return traced.map(({ route, links, extension, pair, back, exit, lanes: pairLanes }) => {
    if (!links) return route;
    const lengths = { links: pathLength(links), extension, return: 0, positive: 0, negative: 0 };
    const drawing = [{ kind: 'links', points: toXY(links) }];
    const paths = [{ kind: 'links', points: drawing[0].points }];
    if (pair) {
      // The pair conductor from the exit; the other one returns under the table first
      // (a daisy chain), or leaves from the adjacent end module (leapfrog: no return).
      const home = pathLength(pair.points), returned = pathLength(back);
      // The other conductor joins the pair route at its first corridor node.
      const joined = back.length
        ? returned + distance(back.at(-1), pair.points[1]) + home - distance(pair.points[0], pair.points[1]) : home;
      lengths.return = route.mode === 'leapfrog' ? 0 : returned;
      lengths[exit] = home;
      lengths[exit === 'positive' ? 'negative' : 'positive'] = joined - lengths.return;
      const shared = toXY(straighten(pair.points));
      const behind = back.length ? toXY(straighten(clean([...back, ...pair.points.slice(1)]))) : shared;
      paths.push({ kind: 'positive', points: exit === 'positive' ? shared : behind },
        { kind: 'negative', points: exit === 'negative' ? shared : behind });
      const offsets = pairLanes.map(({ offset, count, width }) => (count > 1
        ? offset * Math.min(BUNDLE_GAP, (BUNDLE_FILL * width) / (count - 1)) : 0));
      if (back.length >= 2) drawing.push({ kind: 'return', points: toXY(back) });
      const compact = compactLanes(pair.points, pairLanes);
      drawing.push({
        kind: 'pair', points: toXY(straighten(offsetCable(pair.points, offsets, 0.3))),
        centre: toXY(compact.points), lanes: compact.lanes,
      });
    }
    const purchased = lengths.extension + lengths.return + lengths.positive + lengths.negative;
    return {
      ...route, exit: pair ? exit : null,
      paths: paths.filter(({ points }) => points.length >= 2),
      drawing: drawing.filter(({ points }) => points.length >= 2),
      lengths, purchased, metres: purchased,
    };
  });
}

export function buildDCRoutes({ inverters = [], ...inputs }) {
  return traceDCRoutes(prepareDCRoutes(inputs), inverters);
}
