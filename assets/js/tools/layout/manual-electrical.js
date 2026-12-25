/**
 * The manually authored electrical design. Geometry is derived from saved
 * objects and their waypoints, with no placement or route search.
 */
import { inverterColor, MAX_PLAN_INVERTERS, MAX_PLAN_MODULES, parseInverterPlan } from '../inverter-plan.js?v=__BUILD__';
import { parseElectrical } from './electrical.js?v=__BUILD__';
import { segmentWithinSites } from './fill.js?v=__BUILD__';
import { localFrame } from './geo.js?v=__BUILD__';
import { sharedManualSegments } from './manual-route-overview.js?v=__BUILD__';
import { bridgeFinder } from './manual-stringing.js?v=__BUILD__';
import { buildACRoutes } from './ac-routes.js?v=__BUILD__';
import { cableSchedule, conductorLanes, parseCableSettings } from './cable-quantities.js?v=__BUILD__';
import { aroundTables, foreignMetres, laneRoom, tableIndex } from './cable-clearance.js?v=__BUILD__';
import { MAX_SUBSTATIONS, SUBSTATION_LIMITS, parseSubstation, substationGeometry, substationOwners } from './substation.js?v=__BUILD__';

const SIDES = ['positive', 'negative'];
const LAYERS = ['inverters', 'dc', 'ac'];
const MAX_ID = 1e9;
const MAX_WAYPOINTS = 10000;
const validId = (id) => Number.isInteger(id) && id >= 0 && id < MAX_ID;
const list = (value) => Array.isArray(value) ? value : [];
const lonLat = (point) => Array.isArray(point) && point.length === 2 && point.every(Number.isFinite)
  && Math.abs(point[0]) <= 180 && Math.abs(point[1]) <= 90 ? [...point] : null;
const samePoint = (a, b) => a[0] === b[0] && a[1] === b[1];
const dedupeLine = (line) => line.filter((point, i) => !i || !samePoint(point, line[i - 1]));

function parseLine(raw, min) {
  if (!Array.isArray(raw) || raw.length < min || raw.length > MAX_WAYPOINTS) return null;
  const points = raw.map(lonLat);
  if (!points.every(Boolean)) return null;
  const line = dedupeLine(points);
  return line.length >= min ? line : null;
}

export function manualModuleKey({ tableId, slot, pattern = '' }) {
  return JSON.stringify([tableId, slot, pattern]);
}

function parseModule(ref) {
  if (typeof ref?.tableId !== 'string' || !ref.tableId || ref.tableId.length > 100 || !validId(ref.slot)) return null;
  const pattern = typeof ref.pattern === 'string' && ref.pattern.length <= 180 ? ref.pattern : '';
  return { tableId: ref.tableId, slot: ref.slot, ...(pattern && { pattern }) };
}

export function manualRouteKey({ kind, string, inverter }) {
  return kind === 'ac' ? `ac:${inverter}` : `${kind}:${string}`;
}

function terminalRef(string, polarity) {
  return ((polarity === 'positive') !== string.reversed) ? string.modules[0] : string.modules.at(-1);
}

/** Reuse vacant string numbers without changing the IDs of existing strings. */
export function* availableStringIds(taken) {
  for (let id = 0; ; id++) {
    if (!taken.has(id)) yield id;
  }
}

/** Validate project data, including unique panel membership and meaningful route endpoints. */
export function parseManualElectrical(raw = {}) {
  if (raw?.v !== 1) raw = {};
  const inverters = new Map(), strings = new Map(), routes = new Map(), used = new Set(), substations = new Map();
  for (const station of list(raw.substations).slice(0, MAX_SUBSTATIONS)) {
    const parsed = parseSubstation(station);
    if (parsed && !substations.has(parsed.id)) substations.set(parsed.id, parsed);
  }
  const [minKw, maxKw] = SUBSTATION_LIMITS.kw;
  for (const inverter of list(raw.inverters).slice(0, MAX_PLAN_INVERTERS)) {
    if (!validId(inverter?.id) || inverters.has(inverter.id)) continue;
    const point = lonLat(inverter.point);
    if (!point) continue;
    const name = typeof inverter.name === 'string' ? inverter.name.trim().slice(0, 60) : '';
    const kw = Number.isFinite(inverter.kw) && inverter.kw >= minKw && inverter.kw <= maxKw ? Math.round(inverter.kw * 1000) / 1000 : null;
    const substation = substations.has(inverter.substation) ? inverter.substation : null;
    inverters.set(inverter.id, {
      id: inverter.id, point, ...(name && { name }), ...(kw != null && { kw }), ...(substation != null && { substation }),
    });
  }
  for (const string of list(raw.strings).slice(0, MAX_PLAN_MODULES)) {
    if (!validId(string?.id) || strings.has(string.id)) continue;
    const modules = [];
    for (const entry of list(string.modules).slice(0, MAX_PLAN_MODULES)) {
      if (used.size >= MAX_PLAN_MODULES) break;
      const ref = parseModule(entry);
      if (!ref) continue;
      const key = manualModuleKey(ref);
      if (used.has(key)) continue;
      used.add(key);
      modules.push(ref);
    }
    if (modules.length) strings.set(string.id, {
      id: string.id, modules, inverter: inverters.has(string.inverter) ? string.inverter : null, reversed: string.reversed === true,
    });
  }
  const acPoint = lonLat(raw.acPoint);
  for (const route of list(raw.routes)) {
    if (!inverters.has(route?.inverter)) continue;
    const waypoints = parseLine(route.waypoints, 0);
    if (!waypoints) continue;
    const { kind, inverter } = route;
    const key = manualRouteKey(route);
    if (kind === 'ac' && (acPoint || substations.size)) routes.set(key, { kind, inverter, waypoints });
    if (!SIDES.includes(kind)) continue;
    const string = strings.get(route.string);
    if (!string || string.inverter !== inverter) continue;
    const terminal = manualModuleKey(terminalRef(string, kind));
    if (route.terminal != null && route.terminal !== terminal) continue;
    const automatic = route.automatic === true;
    const pending = automatic && route.pending === true;
    // Legacy files did not distinguish routing from drawing. Treat their
    // waypoints as authored until the user expressly recalculates them.
    routes.set(key, {
      kind, inverter, string: string.id, terminal, waypoints: pending ? [] : waypoints,
      ...(automatic && { automatic }), ...(pending && { pending }),
    });
  }
  const nextId = (next, items) => [...items.keys()].reduce((max, id) => Math.max(max, id + 1), validId(next) ? next : 0);
  return {
    v: 1, nextString: availableStringIds(strings).next().value, nextInverter: nextId(raw.nextInverter, inverters),
    strings: [...strings.values()], inverters: [...inverters.values()], acPoint,
    substations: [...substations.values()], nextSubstation: nextId(raw.nextSubstation, substations),
    trenches: list(raw.trenches).slice(0, MAX_WAYPOINTS).map((line) => parseLine(line, 2)).filter(Boolean),
    routes: [...routes.values()], visible: Object.fromEntries(LAYERS.map((key) => [key, raw.visible?.[key] !== false])),
    cable: parseCableSettings(raw.cable),
  };
}

/** Keep the old inputs for recovery, but only migrate authored objects into the live model. */
export function manualElectricalFromProject(project = {}) {
  const legacy = project.legacyElectrical && typeof project.legacyElectrical === 'object'
    ? project.legacyElectrical : project;
  const inverterPlan = parseInverterPlan(legacy.inverterPlan);
  const electrical = legacy.electrical && typeof legacy.electrical === 'object' ? parseElectrical(legacy.electrical) : null;
  const archive = inverterPlan || electrical ? { inverterPlan, electrical } : null;
  const existing = project.manualElectrical?.v === 1;
  const inverters = Object.entries(electrical?.placements || {}).map(([id, point]) => ({ id: Number(id), point }));
  const manual = parseManualElectrical(existing ? project.manualElectrical : {
    v: 1, inverters, acPoint: electrical?.acPoint, trenches: electrical?.trenches, visible: electrical?.visible,
  });
  return { manual, archive, legacyModuleWp: existing ? null : inverterPlan?.moduleWp ?? null };
}

/** The current endpoints of an explicitly selected route. */
export function manualRouteAnchors(solution, { kind, inverter, string }) {
  const endDevice = solution.inverterById.get(inverter);
  if (!endDevice) return null;
  if (kind === 'ac') {
    const end = solution.outletOf ? solution.outletOf(inverter) : solution.outlet;
    return end ? { start: endDevice.point, end } : null;
  }
  const source = solution.stringById.get(string);
  if (!SIDES.includes(kind) || source?.inverter !== inverter || !source.terminals) return null;
  return { start: source.terminals[kind], end: endDevice.point };
}

const bridgeFinders = new WeakMap();   // the tables of a layout → its bridge finder
/**
 * The wiring of a string on the plan: runs of module links, and a bridge (a real
 * cable, with its length) wherever the string goes on to a table out of reach.
 */
function stringWiring(layout, modules, points) {
  const tables = layout?.result?.tables;
  if (tables && !bridgeFinders.has(tables)) bridgeFinders.set(tables, bridgeFinder(tables));
  const find = tables && bridgeFinders.get(tables);
  const links = [], bridges = [];
  let run = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const bridge = find?.(modules[i - 1], modules[i]);
    if (bridge) {
      // the module centres themselves at the ends
      const way = bridge.points.slice(1, -1).map((p) => layout.frame.toLonLat(...p));
      bridges.push({ kind: 'bridge', points: [points[i - 1], ...way, points[i]], metres: bridge.metres, after: i });
      links.push(run);
      run = [];
    }
    run.push(points[i]);
  }
  links.push(run);
  return { links: links.filter((line) => line.length >= 2).map((line) => ({ kind: 'links', points: line })), bridges };
}

/** Resolve authored connections against the displayed panels and measure committed polylines. */
export function solveManualElectrical({ project = parseManualElectrical(), layout = null, removed = new Set(), origin = null, stale = false, sites = [], geometry = null } = {}) {
  const inverters = project.inverters.map((entry) => ({ ...entry, inverter: entry.id, color: inverterColor(entry.id) }));
  const inverterById = new Map(inverters.map((entry) => [entry.id, entry]));
  const stringByModule = new Map();
  const strings = project.strings.map((string) => {
    const points = string.modules.map((ref) => {
      const key = manualModuleKey(ref);
      stringByModule.set(key, string.id);
      const module = !stale && layout?.moduleByRef?.get(key);
      return module && !removed.has(module.key) ? module.center : null;
    });
    const pending = points.filter((point) => !point).length;
    const terminals = pending ? null : {
      positive: string.reversed ? points.at(-1) : points[0],
      negative: string.reversed ? points[0] : points.at(-1),
    };
    return { ...string, points, pending, terminals };
  });
  const stringById = new Map(strings.map((entry) => [entry.id, entry]));
  // Each inverter feeds the AC panel of its substation; without substations, the one AC panel.
  const stations = project.substations || [];
  const owners = substationOwners(project.inverters, stations);
  const substations = stations.map((station) => ({
    ...station, ...substationGeometry(station),
    inverters: project.inverters.filter(({ id }) => owners.get(id) === station.id).map(({ id }) => id),
  }));
  const substationById = new Map(substations.map((station) => [station.id, station]));
  const outletOf = (id) => (substations.length ? substationById.get(owners.get(id))?.panel ?? null : project.acPoint);
  for (const entry of inverters) entry.owner = owners.get(entry.id) ?? null;
  const solution = {
    manual: true, inverters, inverterById, strings, stringById, stringByModule, outlet: project.acPoint, trenches: project.trenches,
    substations, substationById, owners, outletOf,
  };

  const reference = origin || inverters[0]?.point || project.acPoint || stations[0]?.point;
  const frame = layout?.frame || (reference && localFrame(...reference));
  const toLocal = (point) => frame.toLocal(...point);
  const boundaries = frame ? sites.map((ring) => ring.map(toLocal)) : [];
  const tables = !stale && frame && layout?.result?.tables ? layout.result.tables : [];
  const index = tables.length ? tableIndex(tables, { continuous: layout.params?.tableMode === 'row' }) : null;
  // a DC cable runs only under the tables of its own string (cable-clearance.js)
  const tablesOfString = (id) => new Set((stringById.get(id)?.modules || []).map(({ tableId }) => tableId));
  const crossesTable = (local, own) => Boolean(index) && foreignMetres(local, index, own || undefined, { along: !own }) > 0.01;
  const dcRoutes = new Map(), ac = [], segmentRoutes = [];
  for (const route of project.routes) {
    if (route.pending) continue;
    const anchor = manualRouteAnchors(solution, route);
    if (!anchor) continue;
    const points = dedupeLine([anchor.start, ...route.waypoints, anchor.end]);
    if (points.length < 2) continue;
    const local = points.map(toLocal);
    const spans = local.slice(1);
    const metres = spans.reduce((sum, [x, y], i) => sum + Math.hypot(x - local[i][0], y - local[i][1]), 0);
    const outside = route.kind !== 'ac' && boundaries.length
      && spans.some((point, i) => !segmentWithinSites(local[i], point, boundaries));
    const crosses = !outside && crossesTable(local, route.kind === 'ac' ? null : tablesOfString(route.string));
    const issue = outside ? 'outside-site' : crosses ? 'crosses-table' : null;
    const path = { ...route, points, metres, ...(issue && { issue }), ...(index && route.kind !== 'ac' && { room: laneRoom(local, index) }) };
    if (route.kind === 'ac') ac.push({ ...path, issue: crosses ? 'crosses-table' : null });
    else {
      if (!dcRoutes.has(route.string)) dcRoutes.set(route.string, []);
      dcRoutes.get(route.string).push(path);
      segmentRoutes.push(path);
    }
  }
  // AC with no route drawn: along the drawn trenches to the inverter's own panel; else flagged, never a silent 0
  const acMissing = [];
  if (frame) {
    const drawn = new Set(ac.map(({ inverter }) => inverter));
    const groups = new Map();
    for (const entry of inverters) {
      const end = outletOf(entry.id);
      if (drawn.has(entry.id) || !end) continue;
      const key = end.join(',');
      if (!groups.has(key)) groups.set(key, { end, inverters: [] });
      groups.get(key).inverters.push(entry);
    }
    const trenches = project.trenches.map((line) => line.map(toLocal));
    for (const { end, inverters: group } of groups.values()) {
      let found = trenches.length ? buildACRoutes({
        trenches, inverters: group.map(({ id, point }) => ({ inverter: id, point: toLocal(point) })), acPoint: toLocal(end), approaches: true,
      }) : [];
      if (index) found = aroundTables(found, { tables, index, sites: boundaries, trenches });
      for (const entry of group) {
        const route = found.find(({ inverter }) => inverter === entry.id);
        if (route && !route.issue && route.points.length >= 2) {
          const points = dedupeLine([entry.point, ...route.points.slice(1, -1).map((p) => frame.toLonLat(...p)), end]);
          ac.push({ kind: 'ac', inverter: entry.id, points, metres: route.metres, automatic: true, issue: crossesTable(route.points, null) ? 'crosses-table' : null });
        } else acMissing.push({ inverter: entry.id, points: [entry.point, end] });
      }
    }
  }
  const lanes = conductorLanes(strings);
  const dc = strings.map(({ id, modules, points, pending, terminals, inverter }) => {
    const drawn = (dcRoutes.get(id) || []).map((route) => (lanes.has(id) ? { ...route, lane: lanes.get(id)[route.kind], spread: lanes.get(id).spread } : route));
    const { links, bridges } = pending ? { links: [], bridges: [] } : stringWiring(layout, modules, points);
    for (const bridge of bridges) if (crossesTable(bridge.points.map(toLocal), tablesOfString(id))) bridge.issue = 'crosses-table';
    const drawing = [...links, ...bridges, ...drawn];
    for (const { points: line } of bridges) segmentRoutes.push({ string: id, inverter, points: line });
    const total = (routes) => (routes.length ? routes.reduce((sum, route) => sum + route.metres, 0) : null);
    const length = (kind) => drawn.find((route) => route.kind === kind)?.metres ?? null;
    const issues = [];
    if (pending) issues.push('incomplete');
    else if (inverter == null) issues.push('no-inverter');
    else if (drawn.length < SIDES.length) issues.push('manual-unrouted');
    if (drawn.some(({ issue }) => issue === 'outside-site')) issues.push('outside-site');
    if ([...bridges, ...drawn].some(({ issue }) => issue === 'crosses-table')) issues.push('crosses-table');
    return {
      inverter, string: id, mode: 'manual', expected: modules.length, placed: modules.length - pending,
      drawing, terminals, issues,
      lengths: { links: null, extension: total(bridges), return: null, positive: length('positive'), negative: length('negative') },
      metres: total([...bridges, ...drawn]),   // the cable to buy
    };
  });
  // The committed DC polylines were constructed in this same metric plane.
  const bundles = sharedManualSegments(segmentRoutes, (point) => frame.toLocal(...point));
  const solved = { ...solution, dc, ac, acMissing, bundles, acBundles: sharedManualSegments(ac) };
  const params = layout?.params || {};
  solved.schedule = cableSchedule({
    solution: solved, frame: frame || null, tables,
    geometry: { ...pickGeometry(params), ...(geometry || {}) }, settings: project.cable,
  });
  return solved;
}
const GEOMETRY_KEYS = ['tilt', 'mountHeight', 'modLen', 'modWid', 'orient', 'gapMod'];
const pickGeometry = (params) => Object.fromEntries(GEOMETRY_KEYS.filter((key) => params[key] != null).map((key) => [key, params[key]]));

/** Visibility-filtered input shared by the map, the printed plan and DXF. */
export function manualElectricalLayers(solution, visible = {}) {
  return {
    manual: true,
    inverters: visible.inverters === false ? [] : solution.inverters,
    outlet: visible.ac === false ? null : solution.outlet,
    dc: visible.dc === false ? [] : solution.dc.flatMap(({ inverter, string, drawing }) =>
      drawing.map(({ kind, points, issue, lane, spread, room }) => ({ inverter, string, kind, points, ...(issue && { issue }), ...(lane != null && { lane, spread, room }) }))),
    risers: visible.dc === false ? [] : solution.schedule?.risers || [],
    jumpers: visible.dc === false ? [] : solution.schedule?.jumpers || [],
    // the installed length of each home run and AC cable, where its tag goes
    cableTags: (solution.schedule?.cables || []).filter(({ kind, tagAt }) => tagAt && (kind === 'ac' ? visible.ac !== false : ['dc+', 'dc-'].includes(kind) && visible.dc !== false))
      .map(({ kind, inverter, string, station, total, tagAt }) => ({ kind, inverter, string, station, total, at: tagAt })),
    bundles: visible.dc === false ? [] : solution.bundles,
    terminals: visible.dc === false ? [] : solution.dc.flatMap(({ inverter, string, terminals }) =>
      terminals ? SIDES.map((polarity) => ({ inverter, string, polarity, point: terminals[polarity] })) : []),
    ac: visible.ac === false ? [] : solution.ac,
    acMissing: visible.ac === false ? [] : solution.acMissing || [],
    acBundles: visible.ac === false ? [] : solution.acBundles,
    // the stations are buildings and keep panels off: always on the plan
    substations: (solution.substations || []).map(({ id, name, kva, clearance, corners, panel, walls, point, rotation, length, width, height, inverters }) => ({
      id, name, kva, clearance, corners, panel, walls, point, rotation, length, width, height, inverters,
    })),
    trenches: visible.ac === false ? [] : solution.trenches,
    // the number of each string, in the middle of its modules
    stringLabels: visible.dc === false ? [] : solution.strings.filter(({ pending, points }) => !pending && points.length)
      .map(({ id, inverter, points }) => ({
        string: id, inverter,
        point: [points.reduce((s, p) => s + p[0], 0) / points.length, points.reduce((s, p) => s + p[1], 0) / points.length],
      })),
  };
}
