import { inverterColor } from '../inverter-plan.js?v=__BUILD__';
import { localFrame } from './geo.js?v=__BUILD__';
import { placeInverters } from './electrical.js?v=__BUILD__';
import { dcBundles, pickStringEnds, prepareDCRoutes, traceDCRoutes } from './dc-routes.js?v=__BUILD__';
import { optimizeDCPositions } from './inverter-dc-placement.js?v=__BUILD__';
import { buildACRoutes } from './ac-routes.js?v=__BUILD__';

const GRID = 16;   // m

/**
 * Convert many route vertices from local metres to WGS84: bilinear
 * interpolation between exact conversions on a 16 m grid. The projection is
 * so smooth at that scale that the error stays below 0.01 mm.
 */
function gridConverter(toLonLat) {
  const corners = new Map();
  const corner = (i, j) => {
    const key = i * 1e7 + j;
    if (!corners.has(key)) corners.set(key, toLonLat([i * GRID, j * GRID]));
    return corners.get(key);
  };
  const convert = ([x, y]) => {
    const i = Math.floor(x / GRID), j = Math.floor(y / GRID), fx = x / GRID - i, fy = y / GRID - j;
    const a = corner(i, j), b = corner(i + 1, j), c = corner(i, j + 1), d = corner(i + 1, j + 1);
    return [0, 1].map((k) => (a[k] * (1 - fx) + b[k] * fx) * (1 - fy) + (c[k] * (1 - fx) + d[k] * fx) * fy);
  };
  const lines = new WeakMap();
  return (points) => {
    if (!lines.has(points)) lines.set(points, points.map(convert));
    return lines.get(points);
  };
}

/**
 * Keep the saved electrical inputs and exported geometry in WGS84. Both
 * routers use the same local metric frame as the layout whenever available.
 */
export function solveElectrical({ project, plan, layout, removed, origin, stale = false }) {
  const { axis, spacing, placements, trenches, acPoint, acTrenches, dcModes, dcEnds = {}, moduleLead } = project;
  const reference = origin || axis?.[0] || acPoint || trenches[0]?.[0] || Object.values(placements)[0];
  const frame = layout?.frame || (reference && localFrame(...reference));
  const toLocal = (point) => point ? frame.toLocal(...point) : null;
  const toLonLat = (point) => frame.toLonLat(...point);
  let inverters = placeInverters(plan?.inverters.length || 0, axis, spacing, placements, frame)
    .map((item) => ({ ...item, color: inverterColor(item.inverter) }));
  let positioned = inverters.map(({ inverter, point }) => ({ inverter, point: toLocal(point), locked: Object.hasOwn(placements, inverter) }));
  const assignments = layout?.allocation?.assignments;
  let dc = [], bundles = [];
  if (plan && (axis || positioned.some(({ point }) => point)) && assignments && !stale) {
    const modules = [];
    for (const { id, modules: tableModules } of layout.result.tables) {
      for (const { key, corners } of tableModules) {
        const assignment = assignments.get(key);
        if (!assignment || removed?.has(key)) continue;
        const [a, , b] = corners;
        const point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        modules.push({ ...assignment, key, corners, point, table: id });
      }
    }
    const localAxis = axis?.map(toLocal) || null;
    const ends = Object.fromEntries(Object.entries(dcEnds).map(([key, end]) => [key, end.at ? { ...end, at: toLocal(end.at) } : end]));
    const prepared = prepareDCRoutes({
      plan, modules, modes: dcModes, ends, moduleLead, tables: layout.result.tables,
      axis: localAxis, trenches: trenches.map((line) => line.map(toLocal)),
    });
    if (localAxis) positioned = optimizeDCPositions(localAxis, positioned, prepared, spacing);
    inverters = inverters.map((entry, i) => ({
      ...entry, point: positioned[i].point ? toLonLat(positioned[i].point) : null,
    }));
    const line = gridConverter(toLonLat);
    const traced = traceDCRoutes(prepared, positioned);
    bundles = dcBundles(traced).map(({ points, count }) => ({ points: line(points), count }));
    dc = traced.map((route) => ({
      ...route,
      paths: route.paths.map(({ kind, points }) => ({ kind, points: line(points) })),
      drawing: route.drawing.map((item) => ({
        ...item, points: line(item.points), ...(item.centre ? { centre: line(item.centre) } : {}),
      })),
      ends: route.ends.map(toLonLat),
      ...(route.terminals ? { terminals: { positive: toLonLat(route.terminals.positive), negative: toLonLat(route.terminals.negative) } } : {}),
    }));
  }
  // Saved string ends of strings the plan no longer has.
  const endResets = Object.keys(dcEnds).filter((key) => {
    const [inverter, string] = key.split(':').map(Number);
    return !(string < (plan?.inverters[inverter]?.strings.length ?? 0));
  });
  const ac = buildACRoutes({ trenches: trenches.map((line) => line.map(toLocal)), inverters: positioned, acPoint: toLocal(acPoint), approaches: true, acTrenches })
    .map((route) => ({ ...route, points: route.points.map(toLonLat) }));
  return { inverters, dc, ac, trenches, outlet: acPoint, endResets, bundles };
}

/** Project route and marker data into the layers selected for display/export. */
export function electricalLayers(solution, visible = {}) {
  if (!solution) return { inverters: [], outlet: null, dc: [], ac: [] };
  return {
    inverters: visible.inverters === false ? [] : solution.inverters
      .filter(({ point }) => point).map(({ inverter, point, color }) => ({ inverter, point, color })),
    outlet: visible.ac === false ? null : solution.outlet,
    // Interconnections and the return conductor (with its `polarity`) under the
    // tables, then the + and − home runs of each string, each on its own lane.
    dc: visible.dc === false ? [] : solution.dc.flatMap(({ inverter, string, paths, drawing }) => (drawing || paths)
      .map((item) => ({ inverter, string, ...item }))),
    // Corridor stretches of the home runs with the number of string circuits on each.
    bundles: visible.dc === false ? [] : solution.bundles || [],
    ac: visible.ac === false ? [] : solution.ac.filter(({ points }) => points.length >= 2)
      .map(({ inverter, points }) => ({ inverter, points })),
    // The + and − terminal modules of each wired string.
    terminals: visible.dc === false ? [] : solution.dc.filter(({ terminals, paths }) => terminals && paths.length)
      .flatMap(({ inverter, string, terminals }) => ['positive', 'negative']
        .map((polarity) => ({ inverter, string, polarity, point: terminals[polarity] }))),
  };
}

/**
 * The string end (module centre, [lon, lat]) that a saved choice selects —
 * { at: [lon, lat] } or { side: 'W'|'E'|'N'|'S' } — for a route of the
 * solution, as the routing picks it; null when it selects none. For a preview
 * while the user picks.
 */
export function resolveStringEnd(route, entry) {
  const ends = route?.ends || [];
  if (!ends.length || !entry) return null;
  const frame = localFrame(...ends[0]);
  const points = ends.map((point, key) => ({ key, centre: frame.toLocal(...point) }));
  const keys = [...pickStringEnds(points, entry.at ? { ...entry, at: frame.toLocal(...entry.at) } : entry)];
  if (!keys.length) return null;
  // Among equally good ends, the one the route uses now.
  const current = route.terminals?.[entry.swap ? 'negative' : 'positive'];
  const same = current && keys.find((key) => ends[key][0] === current[0] && ends[key][1] === current[1]);
  return [...ends[same ?? keys[0]]];
}

const csvCell = (value) => `"${String(value ?? '').replaceAll('"', '""')}"`;
const metres = (value) => value == null ? '' : value.toFixed(2);

/**
 * One row per DC string and one row per AC inverter to collector route. The
 * DC total is the cable to buy: the module leads (links_m) are left out.
 */
export function electricalCsv(solution, excel = null) {
  const rows = [[
    'network', 'inverter', 'string', 'mode', 'expected_modules', 'placed_modules',
    'links_m', 'extension_m', 'return_m', 'positive_m', 'negative_m', 'total_m', 'status',
  ]];
  for (const route of solution.dc) {
    const { inverter, string, mode, expected, placed, lengths, issues } = route;
    const incomplete = issues.includes('incomplete');
    const withoutInverter = incomplete || issues.includes('no-inverter');
    const wired = (value) => (incomplete ? '' : metres(value));
    const routed = (value) => (withoutInverter ? '' : metres(value));
    rows.push([
      'DC', inverter + 1, string + 1, mode, expected, placed, wired(lengths.links), wired(lengths.extension),
      routed(lengths.return), routed(lengths.positive), routed(lengths.negative), routed(route.metres),
      issues.join('|') || 'ok',
    ]);
  }
  for (const route of solution.ac) {
    rows.push(['AC', route.inverter + 1, '', '', '', '', '', '', '', '', '', metres(route.metres), route.issue || 'ok']);
  }
  if (!excel) return rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
  return excelCsv(rows, solution, excel);
}

/**
 * The same table for Excel with the user's regional settings: `;` between
 * columns, the decimal comma, translated headers and words, numbers left
 * unquoted so they stay numbers, totals at the end and a UTF-8 BOM so Greek
 * text opens correctly.
 */
function excelCsv(rows, solution, { headers, words = {}, total = 'Total', decimal = ',', sep = ';' }) {
  const num = (v) => (v === '' || v == null ? '' : String(v).replace('.', decimal));
  const sum = (list) => list.reduce((a, r) => a + (Number.isFinite(r) ? r : 0), 0);
  const cell = (v, i) => (i >= 4 && i <= 11 && v !== '' && Number.isFinite(Number(v)) ? num(v) : csvCell(words[v] ?? v));
  const body = rows.slice(1).map((row) => row.map(cell).join(sep));
  const dc = solution.dc.filter((r) => !r.issues.includes('incomplete') && !r.issues.includes('no-inverter'));
  const totals = [
    ['DC', ...['links', 'extension', 'return', 'positive', 'negative'].map((key) => sum(dc.map((r) => r.lengths[key]))), sum(dc.map((r) => r.metres))],
    ['AC', '', '', '', '', '', sum(solution.ac.map((r) => r.metres))],
  ].map(([net, ...m]) => [csvCell(`${total} ${net}`), '', '', '', '', '', ...m.map((v) => (v === '' ? '' : num(v.toFixed(2))))].join(sep));
  return '\uFEFF' + [(headers || rows[0]).map(csvCell).join(sep), ...body, '', ...totals].join('\r\n') + '\r\n';
}
