import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localFrame } from '../assets/js/tools/layout/geo.js';
import { manualElectricalLayers, manualModuleKey, parseManualElectrical, solveManualElectrical } from '../assets/js/tools/layout/manual-electrical.js';
import { buildSldModel } from '../assets/js/tools/layout/sld-model.js';
import { buildSldDXF } from '../assets/js/tools/layout/sld-dxf.js';
import { newSubstation } from '../assets/js/tools/layout/substation.js';
import { createExports } from '../assets/js/tools/layout/exports.js';
import '../assets/js/tools/layout/strings.js?v=__BUILD__';

const origin = [23.9, 38.4];
const frame = localFrame(...origin);
const geo = (point) => frame.toLonLat(...point);
const rect = (x, y, w, h) => [[x,y], [x+w,y], [x+w,y+h], [x,y+h]];
const near = (a, b, tol = 1e-4) => assert.ok(Math.abs(a - b) < tol, `${a} vs ${b}`);
const metadata = { name: 'SLD project', client: 'Client 01', model: 'Module X625', location: 'Athens', designer: 'Engineer', dwg: 'SLD-01', rev: 'B', date: '2026-12-18' };

/** Actual layout and saved-manual-electrical shapes, with deliberately non-contiguous IDs. */
function fixture({ inverterCount = 2, stringCounts = [2, 1], size = (i) => i + 2, wp = 625 } = {}) {
  const inverters = [], strings = [], routes = [], tables = [], mods = [];
  const acPoint = geo([0, -30]);
  for (let i = 0; i < inverterCount; i++) {
    const inverter = i * 7 + 4;
    const x = i * 80 + 20;
    inverters.push({ id: inverter, point: geo([x, 0]), ...(i === 0 && { name: 'West inverter' }) });
    routes.push({ kind: 'ac', inverter, waypoints: [geo([x, -25])] });
    for (let j = 0; j < stringCounts[i]; j++) {
      const id = i * 100 + j * 3 + 6;
      const count = size(j, i);
      const tableId = `table-${id}`;
      const y = 10 + 3 * j;
      const modules = Array.from({ length: count }, (_, slot) => ({
        key: `${tableId}-${slot}`, ref: { tableId, slot, pattern: `2P:${count}` }, center: geo([x + slot * 1.5, y]),
      }));
      mods.push(...modules);
      tables.push({ id: tableId, corners: rect(x - 0.6, y - 0.8, (count - 1) * 1.5 + 1.2, 1.6), modules: modules.map(({ key }, slot) => ({ key, corners: rect(x + slot * 1.5 - 0.6, y - 0.8, 1.2, 1.6) })) });
      strings.push({ id, inverter, modules: modules.map(({ ref }) => ref) });
      routes.push({ kind: 'positive', inverter, string: id, waypoints: [geo([x - 3, y])] });
      routes.push({ kind: 'negative', inverter, string: id, waypoints: [geo([x + count * 1.5 + 2, y + 2])] });
    }
  }
  const layout = { frame, params: { wp }, result: { tables }, mods, moduleByRef: new Map(mods.map((mod) => [manualModuleKey(mod.ref), mod])) };
  return { layout, raw: { v: 1, inverters, strings, routes, acPoint } };
}
function evaluate({ layout, raw }, options = {}) {
  const removed = options.removed ?? new Set();
  const stale = options.stale ?? false;
  const solution = solveManualElectrical({ layout, project: parseManualElectrical(raw), removed, stale, sites: options.sites ?? [] });
  return { ...buildSldModel({ layout, removed, stale, solution, project: metadata }), solution };
}
function blocked(result, issue) {
  assert.equal(result.ready, false);
  assert.equal(result.model, null);
  assert.ok(result.issues.includes(issue), `Expected ${issue}, got ${result.issues.join(', ')}`);
}

test('SLD uses all and only resolved, active modules and committed DC/AC connections', () => {
  const data = fixture();
  const { ready, issues, model, solution } = evaluate(data);
  assert.equal(ready, true);
  assert.deepEqual(issues, []);
  assert.equal(model.moduleWp, 625);
  assert.equal(model.moduleCount, 7);
  near(model.kwp, 4.375);
  assert.equal(model.project.name, metadata.name);
  assert.equal(model.project.model, metadata.model);
  assert.ok(model.outlet.name);
  assert.deepEqual(model.substations, []);
  assert.ok(model.inverters.every((inverter) => inverter.substationId === null && inverter.acKw === null));
  assert.deepEqual(model.inverters.map(({ id, name }) => [id, name]), [[4, 'West inverter'], [11, 'INV-12']]);
  assert.deepEqual(model.inverters.map((i) => i.strings.map(({ id }) => id)), [[6, 9], [106]]);
  assert.deepEqual(model.inverters.map(({ moduleCount }) => moduleCount), [5, 2]);
  for (const inverter of model.inverters) {
    near(inverter.kwp, inverter.moduleCount * model.moduleWp / 1000);
    near(inverter.acMetres, solution.schedule.ac.find((entry) => entry.inverter === inverter.id).total);
    for (const string of inverter.strings) {
      const route = solution.dc.find((entry) => entry.string === string.id);
      assert.equal(string.moduleCount, route.expected);
      near(string.kwp, route.expected * 625 / 1000);
      const cable = solution.schedule.strings.find((entry) => entry.string === string.id);
      near(string.positiveMetres, cable.positive);
      near(string.negativeMetres, cable.negative);
      assert.notEqual(string.positiveMetres, string.negativeMetres, 'individual conductor lengths are retained');
    }
  }
});

test('SLD requires fresh, non-empty layout and valid nominal module power', () => {
  const data = fixture();
  const noLayout = buildSldModel({ layout: null, removed: new Set(), solution: evaluate(data).solution });
  blocked(noLayout, 'no-layout');
  blocked(evaluate(data, { stale: true }), 'stale-layout');
  blocked(evaluate({ ...data, layout: { ...data.layout, params: { wp: 0 } } }), 'invalid-module-power');
  blocked(evaluate(data, { removed: new Set(data.layout.mods.map(({ key }) => key)) }), 'no-modules');
});

test('SLD requires every live module, string, inverter and common AC endpoint', () => {
  const data = fixture();
  const { raw } = data;
  blocked(evaluate({ ...data, raw: { ...raw, acPoint: null } }), 'no-outlet');
  blocked(evaluate({ ...data, raw: { ...raw, inverters: [] } }), 'no-inverters');
  // Removing the string removes its assignments and matching routes via the normal parser.
  const orphaned = { ...data, raw: { ...raw, strings: raw.strings.slice(0, -1) } };
  blocked(evaluate(orphaned), 'unassigned-modules');
  blocked(evaluate({ ...data, raw: { ...raw, strings: raw.strings.map((item, i) => i ? item : { ...item, inverter: null }) } }), 'unassigned-strings');
  blocked(evaluate({ ...data, raw: { ...raw, inverters: [...raw.inverters, { id: 22, point: geo([180, 0]) }] } }), 'empty-inverters');
  const removed = new Set([data.layout.mods[0].key]);
  blocked(evaluate(data, { removed }), 'incomplete-strings');
  // An unused, intentionally removed table is not an export blocker.
  const extra = { key: 'unused-removed', ref: { tableId: 'extra', slot: 0, pattern: '2P:1' }, center: geo([190, 30]) };
  const layout = { ...data.layout,
    mods: [...data.layout.mods, extra],
    result: { tables: [...data.layout.result.tables, { id: 'extra', corners: rect(189, 29, 2, 2), modules: [{ key: extra.key, corners: rect(189, 29, 2, 2) }] }] },
    moduleByRef: new Map([...data.layout.moduleByRef, [manualModuleKey(extra.ref), extra]]),
  };
  blocked(evaluate({ ...data, layout }), 'unassigned-modules');
  const allowed = evaluate({ ...data, layout }, { removed: new Set([extra.key]) });
  assert.equal(allowed.ready, true);
  assert.equal(allowed.model.moduleCount, 7);
});

test('SLD blocks uncommitted DC +/− and AC routes, including automatic pending routes', () => {
  const data = fixture();
  const { raw } = data;
  for (const kind of ['positive', 'negative', 'ac']) {
    const routes = [...raw.routes];
    routes.splice(routes.findIndex((route) => route.kind === kind), 1);
    blocked(evaluate({ ...data, raw: { ...raw, routes } }), kind === 'ac' ? 'missing-ac-routes' : 'missing-dc-routes');
  }
  const pending = raw.routes.map((route) => route.kind === 'positive' && route.string === 6 ? { ...route, automatic: true, pending: true } : route);
  blocked(evaluate({ ...data, raw: { ...raw, routes: pending } }), 'missing-dc-routes');
});

test('SLD is independent of map layer visibility; outside-site routing is reported as a warning', () => {
  const data = fixture();
  const hidden = evaluate({ ...data, raw: { ...data.raw, visible: { dc: false, ac: false, inverters: false } } });
  const drawing = manualElectricalLayers(hidden.solution, { dc: false, ac: false, inverters: false });
  assert.equal(drawing.inverters.length + drawing.dc.length + drawing.ac.length, 0);
  assert.deepEqual(hidden.model, evaluate(data).model);
  const sites = [[geo([19, 9]), geo([22, 9]), geo([22, 12]), geo([19, 12])]];
  const outside = evaluate(data, { sites });
  assert.equal(outside.ready, true);
  assert.ok(outside.warnings.includes('outside-site'));
  assert.ok(outside.model.warnings.includes('outside-site'));
});

/** Parse sections and DXF entities without relying on fixed line offsets. */
function parseDxf(dxf) {
  const lines = dxf.split(/\r?\n/);
  if (lines.at(-1) === '') lines.pop();
  assert.equal(lines.length % 2, 0, 'paired group code and value');
  const pairs = [];
  for (let i = 0; i < lines.length; i += 2) {
    assert.match(lines[i], /^\s*\d+\s*$/);
    pairs.push([Number(lines[i]), lines[i + 1]]);
  }
  assert.deepEqual(pairs.at(-1), [0, 'EOF']);
  const sections = new Map();
  for (let i = 0; i < pairs.length; i++) {
    if (pairs[i][0] === 0 && pairs[i][1] === 'SECTION') {
      assert.equal(pairs[i + 1][0], 2);
      const end = pairs.findIndex((p, j) => j > i && p[0] === 0 && p[1] === 'ENDSEC');
      assert.ok(end > i);
      sections.set(pairs[i + 1][1], pairs.slice(i + 2, end));
      i = end;
    }
  }
  for (const section of ['HEADER', 'TABLES', 'ENTITIES']) assert.ok(sections.has(section));
  const records = (pairs) => {
    const output = [];
    for (const [code, value] of pairs) {
      if (code === 0) output.push({ type: value, g: {} });
      else if (output.length) (output.at(-1).g[code] ??= []).push(value);
    }
    return output;
  };
  const layers = new Set(records(sections.get('TABLES')).filter(({ type }) => type === 'LAYER').map(({ g }) => g[2][0]));
  const entities = records(sections.get('ENTITIES'));
  const labels = entities.filter(({ type }) => type === 'TEXT' || type === 'MTEXT').map(({ g }) => g[1]?.join('') || '');
  const header = {};
  let key;
  for (const [code, value] of sections.get('HEADER')) {
    if (code === 9) { key = value; header[key] = {}; }
    else if (key) header[key][code] = value;
  }
  return { layers, entities, labels, header, pairs };
}
function assertValidGeometry(parsed) {
  const { layers, entities, header } = parsed;
  assert.ok(layers.size >= 4, 'electrically meaningful layers');
  assert.ok(entities.length > 10, 'editable geometry, not an empty drawing');
  const min = [Number(header.$EXTMIN[10]), Number(header.$EXTMIN[20])];
  const max = [Number(header.$EXTMAX[10]), Number(header.$EXTMAX[20])];
  assert.ok(min.every(Number.isFinite) && max.every(Number.isFinite));
  assert.ok(min[0] < max[0] && min[1] < max[1]);
  for (const n of [...min, ...max]) assert.ok(Math.abs(n) < 1e5, 'schematic local coordinates, not EPSG:2100');
  for (const entity of entities) {
    const { type, g } = entity;
    assert.ok(layers.has(g[8]?.[0]), `${type}: undeclared layer ${g[8]}`);
    assert.notEqual(g[67]?.[0], '1', 'no paperspace geometry');
    for (const k of [10, 11, 12, 13]) {
      if (!g[k] || !g[k + 10]) continue;
      assert.equal(g[k].length, g[k + 10].length);
      for (let i = 0; i < g[k].length; i++) {
        const [x, y] = [Number(g[k][i]), Number(g[k + 10][i])];
        // Text alignment point may be an unused origin in an unaligned TEXT entity.
        if (type === 'TEXT' && k === 11 && !Number(g[72]?.[0]) && !Number(g[73]?.[0])) continue;
        assert.ok(x >= min[0] - 0.001 && x <= max[0] + 0.001 && y >= min[1] - 0.001 && y <= max[1] + 0.001, `${type} ${x},${y} outside extents`);
      }
    }
  }
}

test('SLD DXF is deterministic, editable schematic geometry with project and electrical data', () => {
  const { model } = evaluate(fixture());
  const dxf = buildSldDXF(model);
  assert.equal(dxf, buildSldDXF(model));
  const parsed = parseDxf(dxf);
  assertValidGeometry(parsed);
  const labels = parsed.labels.join('\n');
  for (const expected of [metadata.name, metadata.model, 'West inverter', 'INV-12', '625', 'kWp']) assert.ok(labels.includes(expected), expected);
  assert.match(labels, /engineering|verification|not modelled|not modeled/i);
  for (const inverter of model.inverters) {
    assert.ok(labels.includes(`AC ${inverter.acMetres.toFixed(2)} m`), `AC feeder for ${inverter.name}`);
    for (const string of inverter.strings) {
      assert.match(labels, new RegExp(`\\bSTR ${string.id + 1}\\b`));
      assert.ok(labels.includes(`DC+ ${string.positiveMetres.toFixed(2)} m`), `positive run for ${string.id}`);
      assert.ok(labels.includes(`DC- ${string.negativeMetres.toFixed(2)} m`), `negative run for ${string.id}`);
    }
  }
  // Unavailable engineering ratings may only be mentioned as absent, never invented as numeric values.
  assert.doesNotMatch(labels, /\b\d+(?:\.\d+)?\s*(?:kV|V|A|kVA|kW AC|mm2|mm²|MPPT)\b/i);
  assert.ok(parsed.entities.some((e) => ['LINE', 'LWPOLYLINE', 'POLYLINE'].includes(e.type)));
});

test('SLD export scales to a 1 MWp project without losing any inverter or string in DXF', () => {
  const data = fixture({ inverterCount: 10, stringCounts: Array(10).fill(8), size: () => 20 });
  const { ready, model, issues } = evaluate(data);
  assert.equal(ready, true, issues.join(', '));
  assert.equal(model.moduleCount, 1600);
  near(model.kwp, 1000);
  assert.equal(model.inverters.length, 10);
  assert.equal(model.inverters.flatMap(({ strings }) => strings).length, 80);
  const dxf = buildSldDXF(model);
  const parsed = parseDxf(dxf);
  assertValidGeometry(parsed);
  assert.ok(dxf.length < 2_000_000, 'bounded file size at utility scale');
  const labels = parsed.labels.join('\n');
  for (const inverter of model.inverters) assert.ok(labels.includes(inverter.name), inverter.name);
  // Verify exact string identifiers once, as labels, not arbitrary numerical occurrences.
  for (const string of model.inverters.flatMap(({ strings }) => strings)) {
    const actualId = new RegExp(`\\bSTR(?:ING)?[\\s-]*${string.id + 1}\\b`, 'i');
    assert.match(labels, actualId, `String ${string.id + 1}`);
  }
});

test('SLD project and inverter text safely handles Greek labels and pasted line breaks', () => {
  const { model } = evaluate(fixture());
  model.project.name = 'Φ/Β Δοκιμή';
  model.inverters[0].name = 'INV West\nΚλάδος';
  const parsed = parseDxf(buildSldDXF(model));
  const decoded = parsed.labels.join('\n').replace(/\\U\+([0-9a-f]{4})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  assert.ok(decoded.includes('Φ/Β Δοκιμή'));
  assert.ok(decoded.includes('Κλάδος'));
  assertValidGeometry(parsed);
});

function multiStation() {
  const data = fixture({ inverterCount: 3, stringCounts: [2, 1, 1] });
  const west = { ...newSubstation(3, geo([20, -35]), { kva: 630 }), name: 'West station' };
  const east = { ...newSubstation(8, geo([180, -35]), { kva: 1000 }), name: 'East station' };
  return { ...data, raw: { ...data.raw, acPoint: null, substations: [east, west],
    inverters: data.raw.inverters.map((inverter, i) => ({ ...inverter, ...(i !== 1 && { kw: 125 + 50 * i }), substation: i === 0 ? 8 : undefined })),
  } };
}

test('multi-station SLD respects explicit and nearest-station ownership with real entered nameplates', () => {
  const { model, ready, issues, solution } = evaluate(multiStation());
  assert.equal(ready, true, issues.join(', '));
  assert.equal(model.outlet, null, 'the legacy AC point must not represent a bus for all substations');
  assert.deepEqual(model.substations, [{ id: 3, name: 'West station', kva: 630 }, { id: 8, name: 'East station', kva: 1000 }]);
  assert.deepEqual(model.inverters.map(({ id, substationId, acKw }) => [id, substationId, acKw]), [[4, 8, 125], [11, 3, null], [18, 8, 225]]);
  for (const inverter of model.inverters) {
    const route = solution.ac.find(({ inverter: id }) => id === inverter.id);
    assert.deepEqual(route.points.at(-1), solution.substationById.get(inverter.substationId).panel);
    near(inverter.acMetres, solution.schedule.ac.find(({ inverter: id }) => id === inverter.id).total);
  }
  const parsed = parseDxf(buildSldDXF(model));
  const labels = parsed.labels.join('\n');
  for (const expected of ['West station', 'East station', '630', '1000', '125', '225', 'kVA', 'kW']) assert.ok(labels.includes(expected), expected);
  assert.doesNotMatch(labels, /\b(?:400|690)\s*V\b|\d+\s*kV\b|\d+\s*A\b|\d+\s*mm2\b/i, 'ratings not present in the model must not be invented');
  for (const expected of ['Transformer 630 kVA', 'Transformer 1000 kVA', '125 kW AC', '225 kW AC', 'AC rating not set', 'To SS-4 LV board (see SLD-01)', 'To SS-9 LV board (see SLD-02)']) assert.ok(labels.includes(expected), expected);
  // DXF A3 frames are 420x297 mm, with 20 mm separation. There must be no
  // geometric conductor crossing frame boundaries or wrong inverter on a station overview.
  const pageOf = (x, y) => `${Math.floor(Number(x) / 440)}:${Math.floor(Number(y) / 317)}`;
  const pages = new Map();
  for (const { type, g } of parsed.entities) {
    if (type === 'LINE' && g[8]?.[0] === 'PV-SLD-AC') assert.equal(pageOf(g[10][0], g[20][0]), pageOf(g[11][0], g[21][0]), 'no AC line joins two stations/pages');
    if (type !== 'TEXT') continue;
    const page = pageOf(g[10][0], g[20][0]);
    if (!pages.has(page)) pages.set(page, []);
    pages.get(page).push(g[1][0]);
  }
  const overviews = [...pages.values()].filter((texts) => texts.some((label) => label.includes('AC OVERVIEW')));
  assert.equal(overviews.length, 2);
  for (const station of model.substations) {
    const sheet = overviews.find((texts) => texts.includes(`SS-${station.id + 1} | Substation`));
    assert.ok(sheet, station.name);
    const inverterLabels = sheet.filter((label) => /^INV-\d+\s+\|/.test(label)).map((label) => label.match(/^INV-(\d+)/)[1]);
    assert.deepEqual(inverterLabels.map(Number).sort((a, b) => a - b), model.inverters.filter((inverter) => inverter.substationId === station.id).map((inverter) => inverter.id + 1));
  }
});

test('automatic AC routing via trenches is accepted; disconnected/missing route stays blocked', () => {
  const data = multiStation();
  const routes = data.raw.routes.filter(({ kind }) => kind !== 'ac');
  const trenches = [[geo([0, -20]), geo([200, -20])]];
  const automatic = evaluate({ ...data, raw: { ...data.raw, routes, trenches } });
  assert.equal(automatic.ready, true, automatic.issues.join(', '));
  assert.equal(automatic.solution.ac.length, 3);
  assert.ok(automatic.solution.ac.every(({ automatic }) => automatic));
  assert.deepEqual(automatic.solution.acMissing, []);
  const missing = evaluate({ ...data, raw: { ...data.raw, routes, trenches: [] } });
  assert.equal(missing.solution.acMissing.length, 3);
  blocked(missing, 'missing-ac-routes');
});

test('empty stations block, while real table-crossing warnings do not silently become missing connections', () => {
  const data = multiStation();
  const spare = { ...newSubstation(15, geo([300, -35]), { kva: 400 }), name: 'Spare station' };
  const empty = evaluate({ ...data, raw: { ...data.raw, substations: [...data.raw.substations, spare] } });
  blocked(empty, 'empty-substations');
  const routes = data.raw.routes.map((route) => route.kind === 'ac' && route.inverter === 11
    ? { ...route, waypoints: [geo([100, 10]), geo([105, 10])] } : route);
  const crossing = evaluate({ ...data, raw: { ...data.raw, routes } });
  assert.equal(crossing.ready, true, crossing.issues.join(', '));
  assert.equal(crossing.solution.ac.find(({ inverter }) => inverter === 11).issue, 'crosses-table');
  assert.ok(crossing.warnings.includes('crosses-table'));
});

test('export button toggles with readiness and rechecks the solution before creating only a DXF download', async (context) => {
  const data = multiStation();
  const state = { project: metadata, removed: new Set(), manualElectrical: parseManualElectrical(data.raw) };
  const nodes = new Map(), toasts = [];
  const $ = (id) => {
    if (!nodes.has(id)) nodes.set(id, { addEventListener(_type, click) { this.click = click; } });
    return nodes.get(id);
  };
  let filename, dataPromise, cancelled = 0, recomputed = 0;
  const document = { body: { append() {} }, createElement() { return { click() { filename = this.download; }, remove() {} }; } };
  Object.defineProperty(globalThis, 'document', { value: document, configurable: true });
  context.after(() => { delete globalThis.document; });
  context.mock.method(URL, 'createObjectURL', (blob) => {
    assert.equal(blob.type, 'application/dxf');
    dataPromise = blob.text();
    return 'blob:sld';
  });
  context.mock.method(globalThis, 'setTimeout', () => 0);
  const app = {
    $, state, layout: data.layout, stale: false, toast: (note) => toasts.push(note),
    cancelCalc() { cancelled++; },
    recompute() { recomputed++; this.electricalSolution = solveManualElectrical({ layout: this.layout, project: state.manualElectrical, removed: state.removed, stale: this.stale }); },
  };
  app.recompute();
  const exports = createExports(app);
  const button = $('#ly-x-sld-dxf');
  assert.equal(exports.refreshSingleLineExport().ready, true);
  assert.equal(button.disabled, false);
  exports.invalidateSingleLineExport();
  assert.equal(button.disabled, true);
  assert.equal(exports.refreshSingleLineExport().ready, true);
  button.click();
  assert.match(filename, /^pv-single-line-.*\.dxf$/);
  assertValidGeometry(parseDxf(await dataPromise));
  assert.equal(toasts.length, 0);
  assert.equal(cancelled, 1);
  assert.equal(recomputed, 2);
  // The UI can be stale between changes; a stale enabled flag can never authorize a download.
  state.manualElectrical = parseManualElectrical({ ...data.raw, routes: data.raw.routes.filter(({ kind }) => kind !== 'negative') });
  assert.equal(button.disabled, false);
  filename = null;
  button.click();
  assert.equal(filename, null);
  assert.equal(button.disabled, true);
  assert.equal(toasts.length, 1);
});
