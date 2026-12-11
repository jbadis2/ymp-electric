import { availableInverterSpans, effectiveInverterSpacing } from './electrical.js?v=__BUILD__';
import { polylineGeometry } from './polyline.js?v=__BUILD__';

const EPS = 1e-7;
const clamp = (x, max) => Math.min(max, Math.max(0, x));

function bestFit(jobs, stations, rank) {
  const m = stations.length, parents = [];
  let costs;
  for (const { costAt, samples } of jobs) {
    const next = new Float64Array(m), link = new Int32Array(m);
    let best = -1, j = -1;
    for (let i = 0; i < m; i++) {
      if (costs) while (j < rank[i]) {
        j++;
        if (best < 0 || costs[j] < costs[best]) best = j;
      }
      link[i] = best;
      const local = samples?.[i] ?? costAt(stations[i]);
      next[i] = costs ? (best < 0 ? Infinity : costs[best] + local) : local;
    }
    parents.push(link);
    costs = next;
  }
  let slot = 0;
  for (let i = 1; i < m; i++) if (costs[i] < costs[slot]) slot = i;
  const cost = costs[slot], placed = [];
  if (Number.isFinite(cost)) for (let i = jobs.length - 1; i >= 0; i--) {
    placed.push({ ...jobs[i], station: stations[slot] });
    slot = parents[i][slot];
  }
  return { cost, placed };
}

function* orders(jobs) {
  if (!jobs.length) { yield []; return; }
  for (const item of jobs) {
    for (const rest of orders(jobs.filter((job) => job !== item))) yield [item, ...rest];
  }
}

/**
 * Minimize the string route cost on the user-drawn inverter line (a metric
 * polyline, measured by station along it; see polyline.js). A string
 * choice is { point, cost } or, routed through the corridors, also
 * axis: { station, gap }: its corridor distance `gap` to the axis at `station`.
 * The smallest arrays search all orders; large projects use the order of the
 * individual DC optima. Dynamic programming fits each order on the station
 * grid, and local refinement improves the result within the feasible gaps.
 */
export function optimizeDCPositions(axis, entries, routes, spacing) {
  const line = polylineGeometry(axis);
  if (!line || !(line.length > EPS)) return entries;
  const extent = line.length;
  const project = (point) => line.coordinates(point)[0];
  const lateral = (point) => Math.abs(line.coordinates(point)[1]);
  // After a corner two stations `spacing` apart along the line may be closer in a straight line.
  const corners = line.vertices.length > 2;
  const apart = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) >= spacing - Math.min(EPS, spacing / 1000);
  // Each string: its exit choices. A choice with corridor reach to the axis is
  // measured along the axis plus that reach, otherwise in a straight line.
  const perInverter = new Map();
  for (const { inverter, choices } of routes) {
    if (!choices.length) continue;
    if (!perInverter.has(inverter)) perInverter.set(inverter, []);
    const n = choices.length, x = new Float64Array(n), y = new Float64Array(n), cost = new Float64Array(n), along = new Uint8Array(n);
    choices.forEach((choice, k) => {
      cost[k] = choice.cost;
      if (choice.axis) { x[k] = choice.axis.station; y[k] = choice.axis.gap; along[k] = 1; }
      else { x[k] = project(choice.point); y[k] = lateral(choice.point); }
    });
    perInverter.get(inverter).push({ x, y, cost, along });
  }
  const automatic = entries.filter(({ point, locked }) => point && !locked);
  if (!automatic.length || !automatic.some(({ inverter }) => perInverter.has(inverter))) return entries;
  const fixedPoints = entries.filter(({ point, locked }) => point && locked).map(({ point }) => point);
  const fixed = fixedPoints.map((point) => [project(point), lateral(point)]);
  // The same spacing as the automatic placement: smaller when the axis is too short.
  spacing = effectiveInverterSpacing(extent, spacing, fixed, automatic.length, { line, points: fixedPoints });
  const tolerance = Math.min(EPS, spacing / 1000);
  const allowed = availableInverterSpans(extent, spacing, fixed);
  const divisions = Math.min(1200, Math.max(1, Math.floor(2000000 / automatic.length)), Math.max(1, Math.ceil(extent / 0.1)));
  const step = extent / divisions;
  const values = Array.from({ length: divisions + 1 }, (_, i) => (i * extent) / divisions);
  for (const { point } of automatic) values.push(clamp(project(point), extent));
  for (const [a, b] of allowed) values.push(a, b);
  if (automatic.length <= 64) {
    for (const { inverter } of automatic) for (const string of perInverter.get(inverter) || []) {
      for (const x of string.x) values.push(clamp(x, extent));
    }
  }
  values.sort((x, y) => x - y);
  const stations = [];
  let gap = 0;
  for (const x of values) {
    while (gap < allowed.length && x > allowed[gap][1] + tolerance) gap++;
    if (gap === allowed.length || x < allowed[gap][0] - tolerance) continue;
    if (corners && !fixedPoints.every((point) => apart(line.pointAt(x), point))) continue;
    if (!stations.length || x > stations.at(-1) + tolerance) stations.push(x);
  }
  const m = stations.length;
  if (m < automatic.length) return entries;
  const at = corners ? stations.map(line.pointAt) : null;
  const rank = new Int32Array(m);
  for (let i = 0, j = -1; i < m; i++) {
    while (j + 1 < i && stations[j + 1] <= stations[i] - spacing + tolerance && (!corners || apart(at[j + 1], at[i]))) j++;
    rank[i] = j;
  }

  const independent = automatic.map(({ inverter, point }) => {
    const strings = perInverter.get(inverter) || [];
    const base = clamp(project(point), extent);
    const costAt = (station) => {
      let total = Math.abs(station - base) * 1e-9;
      for (const { x, y, cost, along } of strings) {
        let best = Infinity;
        for (let k = 0; k < x.length; k++) {
          const dx = station - x[k];
          const c = cost[k] + 2 * (along[k] ? Math.abs(dx) + y[k] : Math.hypot(dx, y[k]));
          if (c < best) best = c;
        }
        total += best;
      }
      return total;
    };
    const samples = Float64Array.from(stations, costAt);
    let best = base, min = costAt(base);
    for (let i = 0; i < m; i++) if (samples[i] < min) { min = samples[i]; best = stations[i]; }
    return { inverter, best, costAt, samples };
  }).sort((x, y) => x.best - y.best || x.inverter - y.inverter);

  let fit = bestFit(independent, stations, rank);
  if (independent.length > 1 && independent.length <= 5 && m <= 4096) {
    for (const order of orders(independent)) {
      const next = bestFit(order, stations, rank);
      if (next.cost < fit.cost - EPS) fit = next;
    }
  }
  const jobs = fit.placed;
  if (!jobs.length) return entries;

  // Refine from the best grid fit without allowing swaps or moving locked positions.
  const slots = jobs.sort((x, y) => x.station - y.station);
  for (const job of slots) job.span = allowed.find(([a, b]) => job.station >= a - tolerance && job.station <= b + tolerance);
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < slots.length; i++) {
      const index = pass % 2 ? slots.length - 1 - i : i;
      const job = slots[index];
      const [start, end] = job.span;
      const low = Math.max(start, job.station - step, slots[index - 1] ? slots[index - 1].station + spacing : 0);
      const high = Math.min(end, job.station + step, slots[index + 1] ? slots[index + 1].station - spacing : extent);
      let l = low, r = high;
      for (let n = 0; n < 20 && r - l > 1e-5; n++) {
        const x = l + (r - l) / 3, y = r - (r - l) / 3;
        if (job.costAt(x) <= job.costAt(y)) r = y;
        else l = x;
      }
      const clear = (x) => !corners || [slots[index - 1], slots[index + 1]]
        .every((other) => !other || apart(line.pointAt(x), line.pointAt(other.station)));
      if (low <= high) for (const x of [low, (l + r) / 2, high]) {
        if (clear(x) && job.costAt(x) < job.costAt(job.station)) job.station = x;
      }
    }
  }
  const byInverter = new Map(jobs.map(({ inverter, station }) => [inverter, line.pointAt(station)]));
  return entries.map((entry) => byInverter.has(entry.inverter) ? { ...entry, point: byInverter.get(entry.inverter) } : entry);
}
