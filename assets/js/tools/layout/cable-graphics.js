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
function cableShape(points, offsets, transition) {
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
  return cableShape(projected, lanes.map(({ offset, count }) => count > 1 ? offset * Math.min(gap, maxWidth / (count - 1)) : 0), gap);
}
