const EPS = 1e-8;
const TRENCH_COST = 0.7;
const OBLIQUE_COST = 1.1;
const FAULT_COST = 100;
const STRAIGHT = 0.1;
const SEARCHES = 12;
const pointIsValid = (point) => Array.isArray(point) && point.length === 2 && point.every(Number.isFinite);
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function project(point, { a, b, length }) {
  const dx = (b[0] - a[0]) / length, dy = (b[1] - a[1]) / length;
  const along = Math.max(0, Math.min(length, (point[0] - a[0]) * dx + (point[1] - a[1]) * dy));
  const near = along <= EPS ? a : length - along <= EPS ? b : [a[0] + along * dx, a[1] + along * dy];
  return { along, point: near, gap: distance(point, near) };
}

function crossing(p, q, { a, b }) {
  const ux = q[0] - p[0], uy = q[1] - p[1], vx = b[0] - a[0], vy = b[1] - a[1], det = ux * vy - uy * vx;
  if (Math.abs(det) < 1e-9 * Math.hypot(ux, uy) * Math.hypot(vx, vy)) return null;
  const t = ((a[0] - p[0]) * vy - (a[1] - p[1]) * vx) / det, s = ((a[0] - p[0]) * uy - (a[1] - p[1]) * ux) / det;
  return t >= 0 && t <= 1 && s >= 0 && s <= 1 ? [p[0] + ux * t, p[1] + uy * t] : null;
}

const planLength = (line) => line.slice(1).reduce((sum, p, i) => sum + distance(p, line[i]), 0);
const tidy = (line) => line.filter((p, i) => !i || distance(p, line[i - 1]) > 1e-6);

function firstX(vertices, x) {
  let low = 0, high = vertices.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (vertices[mid].point[0] < x) low = mid + 1;
    else high = mid;
  }
  return low;
}

function buildNetwork(trenches, tolerance, crossings = false) {
  const nodes = [], segments = [], byPoint = new Map(), junctions = [];
  const searchRadius = tolerance + EPS;
  const nodeAt = (point) => {
    const node = { point, edges: [] };
    nodes.push(node);
    return node;
  };
  const vertexAt = (point) => {
    const key = point.join(',');
    if (!byPoint.has(key)) byPoint.set(key, nodeAt(point));
    return byPoint.get(key);
  };
  const join = (a, b) => {
    if (a === b) return;
    const length = distance(a.point, b.point);
    a.edges.push({ next: b, length });
    b.edges.push({ next: a, length });
  };
  const cut = (segment, hit) => {
    if (hit.along <= EPS) return segment.start;
    if (segment.length - hit.along <= EPS) return segment.end;
    const key = Math.round(hit.along / EPS);
    if (!segment.cuts.has(key)) segment.cuts.set(key, { along: hit.along, node: nodeAt(hit.point) });
    return segment.cuts.get(key).node;
  };
  for (const [trenchIndex, trench] of trenches.entries()) {
    if (!Array.isArray(trench)) continue;
    for (let i = 1; i < trench.length; i++) {
      const a = trench[i - 1], b = trench[i];
      if (!pointIsValid(a) || !pointIsValid(b)) continue;
      const length = distance(a, b);
      if (!(length > EPS) || !Number.isFinite(length)) continue;
      segments.push({
        a, b, length, trenchIndex, start: vertexAt(a), end: vertexAt(b), cuts: new Map(),
        west: Math.min(a[0], b[0]) - searchRadius, east: Math.max(a[0], b[0]) + searchRadius,
        south: Math.min(a[1], b[1]) - searchRadius, north: Math.max(a[1], b[1]) + searchRadius,
      });
    }
  }
  const vertices = [...nodes].sort((a, b) => a.point[0] - b.point[0]);
  for (const segment of segments) {
    const { west, east, south, north, start, end } = segment;
    for (let i = firstX(vertices, west); i < vertices.length && vertices[i].point[0] <= east; i++) {
      const vertex = vertices[i];
      if (vertex === start || vertex === end || vertex.point[1] < south || vertex.point[1] > north) continue;
      const hit = project(vertex.point, segment);
      if (hit.gap <= searchRadius) junctions.push([vertex, cut(segment, hit)]);
    }
  }
  if (crossings) segments.forEach((one, i) => {
    for (const other of segments.slice(i + 1)) {
      if (one.west > other.east || one.east < other.west || one.south > other.north || one.north < other.south) continue;
      const at = crossing(one.a, one.b, other);
      if (at) junctions.push([cut(one, project(at, one)), cut(other, project(at, other))]);
    }
  });
  const attach = (point) => {
    if (!pointIsValid(point)) return [];
    const hits = new Map();
    const [x, y] = point;
    for (const segment of segments) {
      if (x < segment.west || x > segment.east || y < segment.south || y > segment.north) continue;
      const hit = project(point, segment);
      if (hit.gap > searchRadius + EPS) continue;
      const node = cut(segment, hit);
      hits.set(node, distance(point, node.point));
    }
    return [...hits].map(([node, gap]) => ({ node, gap }));
  };
  const finish = () => {
    for (const node of nodes) node.edges.length = 0;
    for (const [a, b] of junctions) join(a, b);
    for (const { start, end, cuts } of segments) {
      let prev = start;
      for (const { node } of [...cuts.values()].sort((a, b) => a.along - b.along)) {
        join(prev, node);
        prev = node;
      }
      join(prev, end);
    }
  };
  return { segments, attach, cut, finish };
}

function pathsToCollector(collectors, weight = 1) {
  const metres = new Map(), towardCollector = new Map(), queue = [];
  const enqueue = (node, cost) => {
    metres.set(node, cost);
    let i = queue.length;
    queue.push(null);
    while (i > 0) {
      const parent = Math.floor((i - 1) / 2);
      if (queue[parent].cost <= cost) break;
      queue[i] = queue[parent];
      i = parent;
    }
    queue[i] = { node, cost };
  };
  const dequeue = () => {
    const head = queue[0], last = queue.pop();
    if (!queue.length) return head;
    let i = 0;
    while (2 * i + 1 < queue.length) {
      let child = 2 * i + 1;
      if (child + 1 < queue.length && queue[child + 1].cost < queue[child].cost) child++;
      if (last.cost <= queue[child].cost) break;
      queue[i] = queue[child];
      i = child;
    }
    queue[i] = last;
    return head;
  };
  for (const { node, gap } of collectors) enqueue(node, gap);
  while (queue.length) {
    const { node, cost } = dequeue();
    if (cost !== metres.get(node)) continue;
    for (const { next, length } of node.edges) {
      const total = cost + length * weight;
      if (total + EPS < (metres.get(next) ?? Infinity)) {
        towardCollector.set(next, node);
        enqueue(next, total);
      }
    }
  }
  return { metres, towardCollector };
}

const OPEN_GROUND = { axis: null, faults: () => 0, around: () => null };

function entriesOf(point, segment, axis) {
  const { a, b, length } = segment, hit = project(point, segment), dir = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
  const inside = hit.along > EPS && length - hit.along > EPS, end = !inside && hit.gap > EPS;
  const slanted = axis !== null && Math.min(Math.abs(dir[0] * axis[0] + dir[1] * axis[1]), Math.abs(dir[0] * axis[1] - dir[1] * axis[0])) > 1e-3;
  const entries = [{ segment, point: hit.point, gap: hit.gap, end, weight: inside && slanted ? OBLIQUE_COST : 1 }];
  if (slanted) for (const ray of [axis, [-axis[1], axis[0]]]) {
    const det = ray[0] * dir[1] - ray[1] * dir[0], t = ((a[0] - point[0]) * ray[1] - (a[1] - point[1]) * ray[0]) / -det;
    if (!(t > EPS && t < length - EPS)) continue;
    const at = [a[0] + dir[0] * t, a[1] + dir[1] * t];
    entries.push({ segment, point: at, gap: distance(point, at), end: false, weight: 1 });
  }
  return entries;
}

function straightWays(from, to, axis) {
  const dx = to[0] - from[0], dy = to[1] - from[1], along = dx * axis[0] + dy * axis[1], across = dy * axis[0] - dx * axis[1];
  if (Math.min(Math.abs(along), Math.abs(across)) <= STRAIGHT) return [[from, to]];
  return [[from, [from[0] + along * axis[0], from[1] + along * axis[1]], to], [from, [from[0] - across * axis[1], from[1] + across * axis[0]], to]];
}

function followTrenches({ trenches, inverters, acPoint, tolerance, acTrenches, reach }) {
  const { segments, cut, finish } = buildNetwork(trenches, tolerance, true);
  const searches = new Map();
  const wayTo = (from, to, lines, ends, weight = 1) => {
    let best = null;
    const offer = (points, by) => {
      const faults = reach.faults(points, ends), metres = planLength(points), cost = metres * by + (faults > 0.01 ? FAULT_COST * faults : 0);
      if (!best || cost < best.cost - 1e-6) best = { points, metres, cost, faults };
    };
    for (const line of lines) offer(tidy(line), weight);
    const spent = searches.get(from) || 0;
    if (best.faults > 0.01 && spent < SEARCHES) {
      searches.set(from, spent + 1);
      for (const way of reach.around(from, to, ends)) offer(way, 1);
    }
    return best;
  };
  const wayIn = (from, { segment, point, end, weight }) => {
    const axis = reach.axis || [(segment.b[0] - segment.a[0]) / segment.length, (segment.b[1] - segment.a[1]) / segment.length];
    return wayTo(from, point, end ? straightWays(from, point, axis) : [[from, point]], 1, weight);
  };
  let costs = new Map(), toward = new Map();
  const costAt = (segment, along) => {
    let best = { cost: Infinity, node: null };
    for (const [node, at] of [[segment.start, 0], [segment.end, segment.length], ...[...segment.cuts.values()].map((entry) => [entry.node, entry.along])]) {
      const cost = (costs.get(node) ?? Infinity) + TRENCH_COST * Math.abs(at - along);
      if (cost < best.cost - EPS) best = { cost, node };
    }
    return best;
  };
  const costOf = ({ segment, point }) => costAt(segment, project(point, segment).along);
  const contacts = (points) => {
    const found = [];
    for (let i = 1, before = 0; i < points.length; i++) {
      const p = points[i - 1], q = points[i], leg = distance(p, q);
      for (const segment of segments) {
        if (Math.max(p[0], q[0]) < segment.west || Math.min(p[0], q[0]) > segment.east || Math.max(p[1], q[1]) < segment.south || Math.min(p[1], q[1]) > segment.north) continue;
        const at = [crossing(p, q, segment), ...[p, q].filter((x) => project(x, segment).gap < 1e-4), ...[segment.a, segment.b].filter((x) => project(x, { a: p, b: q, length: leg }).gap < 1e-4)];
        for (const point of at) if (point) found.push({ segment, point, leg: i, metres: before + distance(p, point) });
      }
      before += leg;
    }
    return found;
  };
  finish();
  const component = new Map();
  for (const { start } of segments) {
    if (component.has(start)) continue;
    const part = pathsToCollector([{ node: start, gap: 0 }]).metres;
    for (const node of part.keys()) component.set(node, start);
  }
  const sources = new Map();
  const addSource = ({ segment, point }, way) => {
    const node = cut(segment, project(point, segment));
    if ((sources.get(node)?.cost ?? Infinity) > way.cost) sources.set(node, way);
  };
  let home = null;
  for (const entry of segments.flatMap((segment) => entriesOf(acPoint, segment, reach.axis)).sort((a, b) => a.gap - b.gap)) {
    const known = costOf(entry).cost;
    if (entry.gap >= known - 1e-6) continue;
    const way = wayIn(acPoint, entry), part = component.get(entry.segment.start);
    if (way.cost >= known - 1e-6) continue;
    addSource(entry, way);
    const first = way.points.length > 2 && contacts(way.points).filter(({ segment }) => component.get(segment.start) === part).sort((a, b) => a.metres - b.metres)[0];
    if (first && first.metres < way.metres - 1e-6) {
      const points = tidy([...way.points.slice(0, first.leg), first.point]), faults = reach.faults(points, 1);
      addSource(first, { points, metres: first.metres, cost: first.metres + (faults > 0.01 ? FAULT_COST * faults : 0) });
    }
    finish();
    ({ metres: costs, towardCollector: toward } = pathsToCollector([...sources].map(([at, { cost }]) => ({ node: at, gap: cost })), TRENCH_COST));
    home ??= new Set(costs.keys());
  }
  const routeOf = (from, trench) => {
    const entries = segments.filter((segment) => trench === null || (segment.trenchIndex === trench && home.has(segment.start)))
      .flatMap((segment) => entriesOf(from, segment, reach.axis)).map((entry) => ({ ...entry, bound: entry.gap + costOf(entry).cost }))
      .filter(({ bound }) => bound < Infinity).sort((a, b) => a.bound - b.bound);
    let best = null;
    for (const entry of entries) {
      if (best && entry.bound >= best.cost - 1e-6) break;
      const way = wayIn(from, entry), end = costOf(entry), options = [{ points: way.points, open: way.metres, node: end.node, cost: way.cost + end.cost }];
      if (trench === null) for (const { segment, point, leg, metres } of contacts(way.points)) {
        const rest = costAt(segment, project(point, segment).along);
        if (metres + rest.cost >= options[0].cost - 1e-6) continue;
        const points = tidy([...way.points.slice(0, leg), point]), faults = way.faults > 0.01 ? reach.faults(points, 1) : 0;
        options.push({ points, open: metres, node: rest.node, cost: metres + rest.cost + (faults > 0.01 ? FAULT_COST * faults : 0) });
      }
      for (const option of options) if (!best || option.cost < best.cost - 1e-6) best = option;
    }
    if (!best) return null;
    const inTrench = [];
    let last = best.node;
    for (let node = best.node; node; node = toward.get(node)) { inTrench.push(node.point); last = node; }
    const out = sources.get(last), open = best.open + out.metres, points = tidy([...best.points, ...inTrench, ...[...out.points].reverse()]);
    const direct = trench === null && planLength(points) - open < 1e-6;
    if (trench === null && distance(from, acPoint) <= open) {
      const axis = reach.axis || [1, 0], plain = wayTo(from, acPoint, distance(from, acPoint) > EPS ? straightWays(from, acPoint, axis) : [[from, acPoint]], 2);
      if (plain.metres <= open + EPS && plain.faults <= 0.01) return { points: plain.points, metres: plain.metres, direct: true };
    }
    return { points, metres: planLength(points), ...(direct && { direct }) };
  };
  return inverters.map(({ inverter, point }) => {
    if (!pointIsValid(point)) return { inverter, points: [], metres: null, issue: 'unplaced' };
    const route = routeOf(point, acTrenches[inverter] ?? null);
    return route ? { inverter, ...route, issue: null } : { inverter, points: [], metres: null, issue: 'disconnected' };
  });
}

export function buildACRoutes({ trenches = [], inverters = [], acPoint = null, tolerance = 0.25, approaches = false, acTrenches = {}, reach = OPEN_GROUND } = {}) {
  if (!inverters.length) return [];
  const blocked = (inverter, issue) => ({ inverter, points: [], metres: null, issue });
  const blockedForAll = (issue) => inverters.map(({ inverter, point }) =>
    blocked(inverter, pointIsValid(point) ? issue : 'unplaced'));
  if (!pointIsValid(acPoint)) return blockedForAll('no-outlet');
  const snap = Number.isFinite(tolerance) && tolerance >= 0 ? tolerance : 0.25;
  const network = buildNetwork(trenches, snap);
  if (!network.segments.length) return blockedForAll('no-trench');
  if (approaches) return followTrenches({ trenches, inverters, acPoint, tolerance: snap, acTrenches, reach });
  const collectors = network.attach(acPoint);
  if (!collectors.length) return blockedForAll('off-network');
  const routes = inverters.map(({ inverter, point }) => ({ inverter, point, entries: network.attach(point) }));
  network.finish();
  const { metres, towardCollector } = pathsToCollector(collectors);
  return routes.map(({ inverter, point, entries }) => {
    if (!pointIsValid(point)) return blocked(inverter, 'unplaced');
    if (!entries.length) return blocked(inverter, 'off-network');
    let nearest = null, length = Infinity;
    for (const { node, gap } of entries) {
      const total = gap + (metres.get(node) ?? Infinity);
      if (total < length) {
        nearest = node;
        length = total;
      }
    }
    if (!nearest) return blocked(inverter, 'disconnected');
    const points = [point];
    for (let node = nearest; node; node = towardCollector.get(node)) {
      if (distance(points.at(-1), node.point) > EPS) points.push(node.point);
    }
    if (distance(points.at(-1), acPoint) > EPS) points.push(acPoint);
    return { inverter, points, metres: length, issue: null };
  });
}
