/**
 * Plan-view DC cable geometry in local metres. Module centres stand in for
 * terminals. The return follows the row and its cross-row transfers, then the
 * two home-run conductors share the approach to the inverter.
 */
const ROW_EPS = 0.001;
const DIST_EPS = 1e-8;
const length = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];

function orderedRows(modules) {
  const [a, b] = modules.find((mod) => mod.corners?.length >= 2)?.corners || [[0, 0], [1, 0]];
  const tangentialLength = length(a, b) || 1;
  const tangent = [(b[0] - a[0]) / tangentialLength, (b[1] - a[1]) / tangentialLength];
  const normal = [-tangent[1], tangent[0]];
  const projected = modules.map((mod) => ({ mod, across: dot(mod.point, normal), along: dot(mod.point, tangent) }));
  projected.sort((a, b) => a.across - b.across || a.along - b.along);
  const rows = [];
  for (const item of projected) {
    const row = rows.at(-1);
    if (row && item.across - row[0].across <= ROW_EPS) row.push(item);
    else rows.push([item]);
  }
  return rows.map((row) => row.sort((a, b) => a.along - b.along).map(({ mod }) => mod));
}

/**
 * 3SUN B60 installation manual §5.4.2.2: go out on alternating modules and
 * return through the rest of the same row. The series count stays unchanged.
 */
function rowOptions(row, mode, tooLong) {
  return [row, [...row].reverse()].map((ordered) => {
    const order = mode === 'leapfrog'
      ? [...ordered.filter((_, i) => i % 2 === 0), ...ordered.filter((_, i) => i % 2 === 1).reverse()]
      : ordered;
    const first = order[0].point, last = order.at(-1).point;
    let links = 0, over = 0;
    for (let i = 1; i < order.length; i++) {
      const span = length(order[i - 1].point, order[i].point);
      links += span;
      over += tooLong(span);
    }
    return { order, first, last, cost: links + length(first, last), over };
  });
}

const better = (a, b) => a.over < b.over || (a.over === b.over && a.cost < b.cost - DIST_EPS);

/**
 * Try both monotone directions across the rows, with either entry end per row.
 * The dynamic program first minimizes overlong links, then the measured cable
 * lengths. Each row transfer is counted twice because the return follows it.
 */
function rowTraversal(rows, inverter, tooLong) {
  const states = [];
  for (const [i, ends] of rows.entries()) {
    const previousEnds = rows[i - 1], previousStates = states[i - 1];
    states.push(ends.map((end) => {
      if (!previousEnds) {
        return { over: end.over, cost: end.cost + (inverter ? 2 * length(end.first, inverter) : 0) };
      }
      const candidates = previousEnds.map((prev, parent) => {
        const span = length(prev.last, end.first);
        const base = previousStates[parent];
        return { parent, over: base.over + end.over + tooLong(span), cost: base.cost + end.cost + 2 * span };
      });
      return better(candidates[1], candidates[0]) ? candidates[1] : candidates[0];
    }));
  }
  let endpoint = better(states.at(-1)[1], states.at(-1)[0]) ? 1 : 0;
  const score = states.at(-1)[endpoint], path = [];
  for (let i = rows.length - 1; i >= 0; i--) {
    path.push(rows[i][endpoint]);
    endpoint = states[i][endpoint].parent;
  }
  return { ...score, path: path.reverse() };
}

function pathLength(points) {
  let distance = 0;
  for (let i = 1; i < points.length; i++) distance += length(points[i - 1], points[i]);
  return distance;
}

function cablePath(kind, points) {
  return { kind, points: points.filter((point, i) => !i || length(points[i - 1], point) > DIST_EPS) };
}

function traceString(route, assigned, inverter, tooLong) {
  const { expected, placed, mode, issues } = route;
  if (placed !== expected) issues.push('incomplete');
  if (!inverter) issues.push('no-inverter');
  if (placed !== expected) return route;

  const rows = orderedRows(assigned).map((row) => rowOptions(row, mode, tooLong));
  const forward = rowTraversal(rows, inverter, tooLong);
  const backward = rowTraversal([...rows].reverse(), inverter, tooLong);
  const { path, over } = better(backward, forward) ? backward : forward;
  if (over) issues.push('lead-too-short');

  const order = path.flatMap((row) => row.order);
  const points = order.map(({ point }) => point);
  const paths = [cablePath('links', points)];
  if (inverter) {
    const returnPoints = [...path].reverse().flatMap(({ first, last }) => [last, first]);
    paths.push(cablePath('positive', [...returnPoints, inverter]), cablePath('negative', [points[0], inverter]));
  }
  let longestLink = 0;
  for (let i = 1; i < points.length; i++) longestLink = Math.max(longestLink, length(points[i - 1], points[i]));
  for (const { kind, points } of paths) route.lengths[kind] = pathLength(points);
  return {
    ...route,
    paths: paths.filter(({ points }) => points.length >= 2),
    order: order.map(({ key }) => key),
    metres: Object.values(route.lengths).reduce((sum, m) => sum + m, 0),
    longestLink,
  };
}

/** Produce one route per imported string without changing its panel membership. */
export function buildDCRoutes({ plan, modules = [], inverters = [], modes = {}, moduleLead = null }) {
  if (!plan) return [];
  const positions = new Map(inverters.map(({ inverter, point }) => [inverter, point]));
  const groups = new Map();
  for (const module of modules) {
    const key = `${module.inverter}:${module.string}`;
    if (!groups.has(key)) groups.set(key, new Map());
    groups.get(key).set(module.key, module);
  }
  const tooLong = Number.isFinite(moduleLead)
    ? (span) => Number(span > moduleLead + DIST_EPS)
    : () => 0;
  return plan.inverters.flatMap(({ strings }, inverter) => strings.map((expected, string) => {
    const key = `${inverter}:${string}`;
    const assigned = [...(groups.get(key)?.values() || [])];
    const route = {
      inverter, string, expected, placed: assigned.length,
      mode: modes[key] === 'leapfrog' ? 'leapfrog' : 'chain',
      order: [], paths: [], issues: [], metres: 0, longestLink: 0,
      lengths: { links: 0, positive: 0, negative: 0 },
    };
    return traceString(route, assigned, positions.get(inverter), tooLong);
  }));
}
