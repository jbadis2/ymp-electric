import { lonLatToMerc } from './geo.js?v=__BUILD__';

const SLOPE_STEP = 1e-7;
const LINE_STEP = 0.001;  // projected metres

/** Split overlapping map segments into stretches carrying the same number of circuits. */
export function sharedManualSegments(routes, toXY = ([lon, lat]) => lonLatToMerc(lon, lat)) {
  const first = routes.find(({ points }) => points.length)?.points[0];
  if (!first) return [];
  const origin = toXY(first);
  const project = (point) => toXY(point).map((value, i) => value - origin[i]);
  const lines = new Map();
  for (const { string, inverter, points } of routes) {
    const circuit = string ?? inverter;
    const projected = points.map(project);
    for (let i = 1; i < projected.length; i++) {
      const a = projected[i - 1], b = projected[i];
      const dx = Math.abs(b[0] - a[0]), dy = Math.abs(b[1] - a[1]);
      if (Math.max(dx, dy) < LINE_STEP) continue;
      const along = dx >= dy * (1 - SLOPE_STEP) ? 0 : 1, across = 1 - along;
      const slope = (b[across] - a[across]) / (b[along] - a[along]);
      const intercept = a[across] - a[along] * slope;
      const key = [along, Math.round(slope / SLOPE_STEP), Math.round(intercept / LINE_STEP)].join(':');
      if (!lines.has(key)) lines.set(key, []);
      const order = a[along] < b[along] ? 1 : -1;
      lines.get(key).push(
        { at: a[along], point: points[i - 1], circuit, change: order },
        { at: b[along], point: points[i], circuit, change: -order },
      );
    }
  }

  const output = [];
  for (const events of lines.values()) {
    events.sort((a, b) => a.at - b.at);
    const active = new Map();
    let tail = null;
    for (let i = 0; i < events.length;) {
      const { at, point } = events[i];
      do {
        const { circuit, change } = events[i++];
        const total = (active.get(circuit) || 0) + change;
        if (total) active.set(circuit, total);
        else active.delete(circuit);
      } while (events[i]?.at === at);

      const next = events[i];
      const count = active.size;
      if (!count) { tail = null; continue; }
      if (!next || next.at - at < LINE_STEP) continue;
      if (tail?.count === count) tail.points[1] = next.point;
      else {
        tail = { points: [point, next.point], count };
        output.push(tail);
      }
    }
  }
  return output;
}
