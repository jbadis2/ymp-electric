// AC routes on user-drawn trench centrelines, in local metres.
const EPS = 1e-8;
const pointIsValid = (point) => Array.isArray(point) && point.length === 2 && point.every(Number.isFinite);
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function project(point, { a, b, length }) {
  const dx = (b[0] - a[0]) / length, dy = (b[1] - a[1]) / length;
  const along = Math.max(0, Math.min(length, (point[0] - a[0]) * dx + (point[1] - a[1]) * dy));
  const near = along <= EPS ? a : length - along <= EPS ? b : [a[0] + along * dx, a[1] + along * dy];
  return { along, point: near, gap: distance(point, near) };
}

/** Lower bound in a list of trench vertices ordered by easting. */
function firstX(vertices, x) {
  let low = 0, high = vertices.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (vertices[mid].point[0] < x) low = mid + 1;
    else high = mid;
  }
  return low;
}

function buildNetwork(trenches, tolerance) {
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
    // Interior nodes belong to their segment. Crossing lines are connected only by a drawn vertex.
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
  // An endpoint or intermediate vertex close to another trench represents a junction.
  for (const segment of segments) {
    const { west, east, south, north, start, end } = segment;
    for (let i = firstX(vertices, west); i < vertices.length && vertices[i].point[0] <= east; i++) {
      const vertex = vertices[i];
      if (vertex === start || vertex === end || vertex.point[1] < south || vertex.point[1] > north) continue;
      const hit = project(vertex.point, segment);
      if (hit.gap <= searchRadius) junctions.push([vertex, cut(segment, hit)]);
    }
  }
  const attach = (point, nearest = false, allowed = null, trench = null) => {
    if (!pointIsValid(point)) return [];
    const hits = new Map();
    const [x, y] = point;
    let best = nearest ? Infinity : searchRadius;
    const candidates = [];
    for (const segment of segments) {
      if (trench !== null && segment.trenchIndex !== trench) continue;
      if (allowed && !allowed.has(segment.start)) continue;
      if (!nearest && (x < segment.west || x > segment.east || y < segment.south || y > segment.north)) continue;
      const hit = project(point, segment);
      if (nearest && hit.gap < best - EPS) {
        best = hit.gap;
        candidates.length = 0;
      }
      if (hit.gap <= best + EPS) candidates.push({ segment, hit });
    }
    for (const { segment, hit } of candidates) {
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
  return { segments, attach, finish };
}

/** Dijkstra's algorithm, starting at each admissible connection to the collector. */
function pathsToCollector(collectors) {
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
      const total = cost + length;
      if (total + EPS < (metres.get(next) ?? Infinity)) {
        towardCollector.set(next, node);
        enqueue(next, total);
      }
    }
  }
  return { metres, towardCollector };
}

/**
 * Shortest route from every inverter to a shared AC collector. Only an explicitly drawn
 * vertex joins crossing trenches. Terminals attach within tolerance and cannot connect
 * otherwise disjoint branches as cable paths pass through the trench network.
 */
export function buildACRoutes({ trenches = [], inverters = [], acPoint = null, tolerance = 0.25, approaches = false, acTrenches = {} } = {}) {
  if (!inverters.length) return [];
  const blocked = (inverter, issue) => ({ inverter, points: [], metres: null, issue });
  const blockedForAll = (issue) => inverters.map(({ inverter, point }) =>
    blocked(inverter, pointIsValid(point) ? issue : 'unplaced'));
  if (!pointIsValid(acPoint)) return blockedForAll('no-outlet');
  const network = buildNetwork(trenches, Number.isFinite(tolerance) && tolerance >= 0 ? tolerance : 0.25);
  if (!network.segments.length) return blockedForAll('no-trench');
  const collectors = network.attach(acPoint, approaches);
  if (!collectors.length) return blockedForAll('off-network');
  let allowed = null;
  if (approaches) {
    network.finish();
    allowed = pathsToCollector(collectors).metres;
  }
  const routes = inverters.map(({ inverter, point }) => {
    const trench = acTrenches[inverter] ?? null;
    return { inverter, point, trench, entries: network.attach(point, approaches, allowed, trench) };
  });
  network.finish();
  const { metres, towardCollector } = pathsToCollector(collectors);
  return routes.map(({ inverter, point, trench, entries }) => {
    if (!pointIsValid(point)) return blocked(inverter, 'unplaced');
    if (!entries.length) return blocked(inverter, trench === null ? 'off-network' : 'disconnected');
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
