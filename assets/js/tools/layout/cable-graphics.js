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

const PARALLEL = 1e-4;

export function laneShape(points, offsets, turn, info = {}) {
  const segments = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i], b = points[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], size = Math.hypot(dx, dy);
    if (size < 1e-9) continue;
    segments.push({ a, size, u: [dx / size, dy / size], o: offsets[i] || 0 });
  }
  if (!segments.length) return points.map((p) => [...p]);
  const at = ({ a, u, o }, along) => [a[0] + u[0] * along - u[1] * o, a[1] + u[1] * along + u[0] * o];
  const lines = [];
  segments.forEach((segment, i) => {
    const previous = segments[i - 1];
    if (previous && previous.u[0] * segment.u[0] + previous.u[1] * segment.u[1] > 0
      && Math.abs(previous.u[0] * segment.u[1] - previous.u[1] * segment.u[0]) < PARALLEL) {
      if (Math.abs(previous.o - segment.o) < 1e-9) return;
      const half = Math.min(turn / 2, previous.size / 2, segment.size / 2);
      const p = at(previous, previous.size - half), q = at(segment, half);
      const size = Math.hypot(q[0] - p[0], q[1] - p[1]);
      lines.push({ p, u: [(q[0] - p[0]) / size, (q[1] - p[1]) / size] });
    }
    lines.push({ p: at(segment, 0), u: segment.u });
  });
  const meet = (l1, l2) => {
    const cross = l1.u[0] * l2.u[1] - l1.u[1] * l2.u[0];
    if (Math.abs(cross) < PARALLEL) return null;
    const t = ((l2.p[0] - l1.p[0]) * l2.u[1] - (l2.p[1] - l1.p[1]) * l2.u[0]) / cross;
    return [l1.p[0] + l1.u[0] * t, l1.p[1] + l1.u[1] * t];
  };
  const along = (line, point) => (point[0] - line.p[0]) * line.u[0] + (point[1] - line.p[1]) * line.u[1];
  const start = at(segments[0], 0);
  const last = segments.at(-1);
  for (let changed = true; changed;) {
    changed = false;
    const corners = lines.slice(1).map((line, i) => meet(lines[i], line));
    for (let i = 1; i + 1 < lines.length; i++) {
      const from = corners[i - 1], to = corners[i];
      if (from && to && along(lines[i], to) < along(lines[i], from) - 1e-9 && meet(lines[i - 1], lines[i + 1])) {
        lines.splice(i, 1);
        info.dropped = true;
        changed = true;
        break;
      }
    }
  }
  const shape = [start];
  for (let i = 1; i < lines.length; i++) {
    const corner = meet(lines[i - 1], lines[i]);
    if (corner) shape.push(corner);
    else shape.push(lines[i].p);
  }
  const end = lines.at(-1), from = shape.at(-1);
  const reach = along(end, from), stop = along(end, at(last, last.size));
  shape.push([end.p[0] + end.u[0] * Math.max(stop, reach + turn / 3), end.p[1] + end.u[1] * Math.max(stop, reach + turn / 3)]);
  return shape;
}

export function acCableShape(projected, lanes, gap, maxWidth) {
  return offsetCable(projected, lanes.map(({ offset, count }) => count > 1 ? offset * Math.min(gap, maxWidth / (count - 1)) : 0), gap);
}
