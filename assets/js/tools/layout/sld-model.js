import { manualModuleKey } from './manual-electrical.js?v=__BUILD__';

const SIDES = ['positive', 'negative'];
const ROUTE_WARNINGS = ['outside-site', 'crosses-block', 'crosses-table'];
const PROJECT_FIELDS = ['name', 'client', 'location', 'designer', 'model', 'dwg', 'rev', 'date'];
const list = (value) => Array.isArray(value) ? value : [];
const idValid = (id) => Number.isInteger(id) && id >= 0;
const positive = (value) => Number.isFinite(value) && value > 0;
const point = (value) => Array.isArray(value) && value.length === 2 && value.every(Number.isFinite);
const samePoint = (a, b) => point(a) && point(b) && a[0] === b[0] && a[1] === b[1];
const nameOf = (item, prefix = 'INV') => (typeof item.name === 'string' && item.name.trim()) || `${prefix}-${item.id + 1}`;
const moduleKey = (ref) => ref && typeof ref.tableId === 'string' && idValid(ref.slot) ? manualModuleKey(ref) : null;

function indexBy(items, field) {
  const result = new Map();
  for (const item of items) {
    const key = item?.[field];
    if (!result.has(key)) result.set(key, []);
    result.get(key).push(item);
  }
  return result;
}

function validRun(route, start, end) {
  const points = list(route?.points);
  return route?.pending !== true && positive(route?.metres) && points.length >= 2 && points.every(point)
    && samePoint(points[0], start) && samePoint(points.at(-1), end);
}

export function buildSldModel({ layout, removed = new Set(), stale = false, solution, project = {} } = {}) {
  const issues = new Set(), warnings = new Set();
  const issue = (code) => issues.add(code);
  const blocked = () => ({ ready: false, issues: [...issues], warnings: [...warnings], model: null });
  if (!layout || !(layout.moduleByRef instanceof Map)) { issue('no-layout'); return blocked(); }
  if (stale) { issue('stale-layout'); return blocked(); }

  const active = new Map();
  for (const [ref, mod] of layout.moduleByRef) {
    if (!removed.has(mod.key)) active.set(ref, mod);
  }
  if (!active.size) { issue('no-modules'); return blocked(); }
  const moduleWp = layout.params?.wp;
  if (!positive(moduleWp)) issue('invalid-module-power');

  const inverters = list(solution?.inverters), strings = list(solution?.strings).filter((str) => !(str?.pending > 0));
  const byInverter = new Map();
  for (const inverter of inverters) {
    if (!idValid(inverter?.id) || !point(inverter.point) || byInverter.has(inverter.id)) continue;
    byInverter.set(inverter.id, inverter);
  }
  if (!byInverter.size || byInverter.size !== inverters.length) issue('no-inverters');
  const stations = list(solution?.substations), byStation = new Map();
  for (const station of stations) {
    if (!idValid(station?.id) || !point(station.panel) || !positive(station.kva) || byStation.has(station.id)) continue;
    byStation.set(station.id, station);
  }
  if ((stations.length && byStation.size !== stations.length) || (!stations.length && !point(solution?.outlet))) issue('no-outlet');
  const outletOf = (id) => typeof solution?.outletOf === 'function' ? solution.outletOf(id) : solution?.outlet;

  const assigned = new Set(), stringIds = new Set();
  const stringsByInverter = new Map();
  const dcByString = indexBy(list(solution?.dc), 'string'), acByInverter = indexBy(list(solution?.ac), 'inverter');
  const dcSchedule = indexBy(list(solution?.schedule?.strings), 'string'), acSchedule = indexBy(list(solution?.schedule?.ac), 'inverter');
  for (const str of strings) {
    if (!idValid(str?.id) || stringIds.has(str.id)) { issue('incomplete-strings'); continue; }
    stringIds.add(str.id);
    const refs = list(str.modules), points = list(str.points);
    const incomplete = !refs.length || str.pending !== 0 || !point(str.terminals?.positive)
      || !point(str.terminals?.negative) || points.length !== refs.length;
    if (incomplete) issue('incomplete-strings');
    for (const [i, ref] of refs.entries()) {
      const key = moduleKey(ref), mod = active.get(key);
      if (!key || !mod || assigned.has(key) || !samePoint(points[i], mod.center)) issue('incomplete-strings');
      if (mod) assigned.add(key);
    }
    const inverter = byInverter.get(str.inverter);
    if (!inverter) { issue('unassigned-strings'); continue; }

    const dc = dcByString.get(str.id) || [], run = dc[0];
    const dcIssues = list(run?.issues);
    if (dcIssues.includes('incomplete')) issue('incomplete-strings');
    if (dcIssues.includes('no-inverter')) issue('unassigned-strings');
    for (const code of ROUTE_WARNINGS) {
      if (dcIssues.includes(code) || list(run?.drawing).some((route) => route.issue === code)) warnings.add(code);
    }
    if (dc.length !== 1 || run.inverter !== inverter.id || run.expected !== refs.length || run.placed !== refs.length
      || dcIssues.includes('manual-unrouted') || !SIDES.every((kind) => {
        const paths = list(run?.drawing).filter((route) => route.kind === kind);
        return paths.length === 1 && validRun(paths[0], str.terminals?.[kind], inverter.point)
          && paths[0].inverter === inverter.id && paths[0].string === str.id
          && run.lengths?.[kind] === paths[0].metres;
      })) issue('missing-dc-routes');

    const quantities = dcSchedule.get(str.id) || [], installed = quantities[0];
    if (quantities.length !== 1 || installed.inverter !== inverter.id || !SIDES.every((kind) => positive(installed[kind]))) {
      issue('missing-dc-routes');
    }
    if (!stringsByInverter.has(inverter.id)) stringsByInverter.set(inverter.id, []);
    stringsByInverter.get(inverter.id).push({
      id: str.id, moduleCount: refs.length, kwp: refs.length * moduleWp / 1000,
    });
  }
  if (!assigned.size) issue('unassigned-modules');
  const looseModules = active.size - assigned.size;
  if (looseModules) warnings.add('loose-modules');

  const devices = [], usedStations = new Set();
  for (const inverter of byInverter.values()) {
    const strings = stringsByInverter.get(inverter.id) || [];
    const spare = !strings.length;
    if (spare) warnings.add('empty-inverters');
    const ac = acByInverter.get(inverter.id) || [], route = ac[0];
    const substationId = stations.length ? (solution.owners?.get(inverter.id) ?? inverter.owner ?? null) : null;
    const station = byStation.get(substationId), destination = outletOf(inverter.id);
    if (stations.length ? (!station || !samePoint(destination, station.panel)) : !point(destination)) issue('no-outlet');
    if (station) usedStations.add(station.id);
    if (ROUTE_WARNINGS.includes(route?.issue)) warnings.add(route.issue);
    if (!spare && (ac.length !== 1 || route.kind !== 'ac' || (route.issue && !ROUTE_WARNINGS.includes(route.issue))
      || !validRun(route, inverter.point, destination))) {
      issue('missing-ac-routes');
    }
    const quantities = acSchedule.get(inverter.id) || [], installed = quantities[0];
    if (!spare && (quantities.length !== 1 || installed.status !== 'ok' || installed.station !== substationId || !positive(installed.total))) {
      issue('missing-ac-routes');
    }
    const moduleCount = strings.reduce((sum, item) => sum + item.moduleCount, 0);
    devices.push({
      id: inverter.id, name: nameOf(inverter), moduleCount, kwp: moduleCount * moduleWp / 1000,
      substationId, acKw: positive(inverter.kw) ? inverter.kw : null,
      strings: strings.sort((a, b) => a.id - b.id),
    });
  }
  if ([...byStation.keys()].some((id) => !usedStations.has(id))) issue('empty-substations');
  if (issues.size) return blocked();

  const metadata = {};
  for (const key of PROJECT_FIELDS) {
    const value = project?.[key];
    if (typeof value === 'string' && value.trim()) metadata[key] = value.trim();
  }
  return {
    ready: true, issues: [], warnings: [...warnings],
    model: {
      project: metadata, moduleWp, moduleCount: assigned.size, kwp: assigned.size * moduleWp / 1000, looseModules,
      outlet: stations.length ? null : {},
      substations: [...byStation.values()].map(({ id, name, kva }) => ({ id, name: nameOf({ id, name }, 'SS'), kva })).sort((a, b) => a.id - b.id),
      inverters: devices.sort((a, b) => a.id - b.id), warnings: [...warnings],
    },
  };
}
