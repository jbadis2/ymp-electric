/** Offset each independent circuit on the trench spans shared with other circuits. */
export function trenchCableLanes(routes) {
  const spans = new Map(), ordered = [...routes].sort((a, b) => a.inverter - b.inverter);
  const edges = ordered.map(({ points }, cable) => {
    const keys = points.map(([x, y]) => `${x},${y}`);
    return keys.slice(1).map((to, i) => {
      const from = keys[i], key = from < to ? `${from}|${to}` : `${to}|${from}`;
      if (!spans.has(key)) spans.set(key, { from, cables: new Map() });
      const span = spans.get(key);
      if (!span.cables.has(cable)) span.cables.set(cable, span.cables.size);
      return { span, reverse: span.from !== from };
    });
  });
  return ordered.map((route, i) => ({
    ...route,
    lanes: edges[i].map(({ span, reverse }) => ({
      offset: (span.cables.get(i) - (span.cables.size - 1) / 2) * (reverse ? -1 : 1),
      count: span.cables.size,
    })),
  }));
}

/** Shift drawing geometry only, leaving the measured route on its centreline. */
export function offsetCable(points, offsets, transition) {
  if (offsets.every((offset) => offset === 0)) return points;
  const shape = [points[0]];
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i], b = points[i + 1];
    const dx = b[0] - a[0], dy = b[1] - a[1], length = Math.hypot(dx, dy);
    if (length < 1e-8) continue;
    const ux = dx / length, uy = dy / length, offset = offsets[i];
    const trim = Math.min(length / 3, Math.max(transition, Math.abs(offset)));
    const lead = (x, y, d) => [x + ux * d - uy * offset, y + uy * d + ux * offset];
    shape.push(lead(...a, trim), lead(...b, i === points.length - 2 ? 0 : -trim));
  }
  return shape;
}

export function acCableShape(projected, lanes, gap, maxWidth) {
  return offsetCable(projected, lanes.map(({ offset, count }) => count > 1 ? offset * Math.min(gap, maxWidth / (count - 1)) : 0), gap);
}

const turn = (from, at, to) => {
  const dx = at[0] - from[0], dy = at[1] - from[1], ex = to[0] - at[0], ey = to[1] - at[1];
  return Math.atan2(dx * ey - dy * ex, dx * ex + dy * ey);
};

/**
 * Lanes for cables that share spans of a corridor network. Shared spans have
 * identical vertices, or identical vertex `keys` when a route gives them. On
 * every span the cables are ordered so that two cables running together never
 * cross: the order follows the side on which they part ahead, or else the side
 * from which they joined. Routes with the same `group` converge (one shortest-
 * path tree) and never part ahead. A cable keeps one lane along each straight
 * corridor. Each route gets lanes[i] = { offset, count } for its segment i;
 * offset is in lane units, left of its direction of travel.
 */
export function bundleLanes(routes) {
  const keys = routes.map(({ points, keys: own }) => own || points.map(([x, y]) => `${x},${y}`));
  const spans = new Map();
  const lanes = routes.map(({ points }) => points.slice(1).map(() => ({ offset: 0, count: 1 })));
  keys.forEach((list, route) => {
    for (let i = 0; i + 1 < list.length; i++) {
      const a = list[i], b = list[i + 1];
      if (a === b) continue;
      const forward = a < b, key = forward ? `${a}|${b}` : `${b}|${a}`;
      let cables = spans.get(key);
      if (!cables) spans.set(key, cables = []);
      cables.push({ route, i, forward });
    }
  });
  // Index of a cable's vertex `step` vertices ahead of (dir 1) or behind (dir −1) the span end.
  const vertex = ({ route, i, forward }, step, dir) => {
    const index = forward === (dir > 0) ? i + 1 + step : i - step;
    return index >= 0 && index < keys[route].length ? index : -1;
  };
  const part = (p, q, dir) => {
    if (dir > 0 && routes[p.route].group != null && routes[p.route].group === routes[q.route].group) return 0;
    const kp = keys[p.route], kq = keys[q.route];
    for (let step = 1; ; step++) {
      const ip = vertex(p, step, dir), iq = vertex(q, step, dir);
      if (ip >= 0 && iq >= 0 && kp[ip] === kq[iq]) continue;
      if (ip < 0 && iq < 0) return 0;
      const points = routes[p.route].points;
      const at = points[vertex(p, step - 1, dir)], from = points[vertex(p, step - 2, dir)];
      const ap = ip < 0 ? 0 : turn(from, at, points[ip]);
      const aq = iq < 0 ? 0 : turn(from, at, routes[q.route].points[iq]);
      if (Math.abs(ap - aq) < 1e-9) return 0;
      return (ap > aq ? 1 : -1) * dir;
    }
  };
  for (const cables of spans.values()) {
    if (cables.length > 1) cables.sort((p, q) => part(p, q, 1) || part(p, q, -1) || q.route - p.route);
  }
  for (const corridor of corridors(spans, routes).values()) {
    const order = corridorOrder(corridor);
    const count = order.size;
    for (const { cables, flip } of corridor) {
      for (const cable of cables) {
        const offset = (order.get(cable.route) - (count - 1) / 2) * (flip ? -1 : 1);
        lanes[cable.route][cable.i] = { offset: (cable.forward ? offset : -offset) || 0, count };
      }
    }
  }
  return routes.map((route, i) => ({ ...route, lanes: lanes[i] }));
}

/**
 * Spans grouped by the straight line they lie on, each with its position
 * along the line and whether its direction is opposite to the line's.
 */
function corridors(spans, routes) {
  const groups = new Map();
  for (const cables of spans.values()) {
    const { route, i, forward } = cables[0], points = routes[route].points;
    const from = points[forward ? i : i + 1], to = points[forward ? i + 1 : i];
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    let dx = (to[0] - from[0]) / length, dy = (to[1] - from[1]) / length;
    const flip = dx < -1e-9 || (Math.abs(dx) <= 1e-9 && dy < 0);
    if (flip) { dx = -dx; dy = -dy; }
    const key = `${Math.round(Math.atan2(dy, dx) * 1e6)}:${Math.round((dx * from[1] - dy * from[0]) * 1e3)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ cables, flip, at: ((from[0] + to[0]) * dx + (from[1] + to[1]) * dy) / 2 });
  }
  return groups;
}

/**
 * One lane per cable along a whole straight corridor, so that a cable keeps
 * its place while others join or leave. The span orders (right to left) are
 * merged along the corridor; a joining cable goes next to its neighbour.
 */
function corridorOrder(corridor) {
  corridor.sort((a, b) => a.at - b.at);
  // Doubly linked list of routes, right to left.
  const left = new Map(), right = new Map(), head = {};
  left.set(head, head); right.set(head, head);
  const insertBefore = (route, next) => {
    const previous = right.get(next);
    left.set(previous, route); right.set(route, previous);
    left.set(route, next); right.set(next, route);
  };
  for (const { cables, flip } of corridor) {
    const list = (flip ? [...cables].reverse() : cables).map(({ route }) => route);
    list.forEach((route, k) => {
      if (left.has(route)) return;
      if (k > 0) { insertBefore(route, left.get(list[k - 1])); return; }
      const next = list.find((other) => left.has(other));
      insertBefore(route, next === undefined ? head : next);
    });
  }
  const order = new Map();
  for (let route = left.get(head); route !== head; route = left.get(route)) order.set(route, order.size);
  return order;
}
