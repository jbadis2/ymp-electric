import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localFrame } from '../assets/js/tools/layout/geo.js';
import { manualElectricalLayers, manualModuleKey, parseManualElectrical, solveManualElectrical } from '../assets/js/tools/layout/manual-electrical.js';
import { renderSheet, sheetCableRows, sheetStationRows } from '../assets/js/tools/layout/sheet.js';
import { keepoutOf, substationLoads } from '../assets/js/tools/layout/substation.js';
import { cableReportWorkbook } from '../assets/js/tools/layout/cable-report.js';
import { setLang, t } from '../assets/js/i18n.js?v=__BUILD__';
import '../assets/js/tools/layout/strings.js';

/* A small plant: two 2P tables of 14 columns, two U-strings to INV-1, INV-2 without strings,
   one 1600 kVA station east of the tables and a trench to it (INV-2 reaches it along the trench). */
const COS = Math.cos(20 * Math.PI / 180);
const MP = 2.278 * COS, A = 2 * MP + 0.02, W = 14 * 1.134 + 13 * 0.02;
const L0 = MP / 2, L1 = MP + 0.02 + MP / 2;
const GEOMETRY = { tilt: 20, mountHeight: 0.8, modLen: 2.278, modWid: 1.134, orient: 'P', gapMod: 0.02 };
const box = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const frame = localFrame(23.9, 38.4);
const geo = (p) => frame.toLonLat(...p);

function plant() {
  const table = (id, y0) => {
    const modules = [];
    for (let line = 0; line < 2; line++) for (let c = 0; c < 14; c++) {
      modules.push({ key: `${id}-${line}-${c}`, corners: box(c * 1.154, y0 + line * (MP + 0.02), 1.134, MP) });
    }
    return { id, corners: box(0, y0, W, A), modules };
  };
  const tables = [table('T1', 0), table('T3', 9)];
  const mods = tables.flatMap((tb) => tb.modules.map((m, slot) => ({
    key: m.key, ref: { tableId: tb.id, slot }, center: geo([(m.corners[0][0] + m.corners[2][0]) / 2, (m.corners[0][1] + m.corners[2][1]) / 2]),
  })));
  return { frame, moduleByRef: new Map(mods.map((m) => [manualModuleKey(m.ref), m])), result: { tables }, params: { ...GEOMETRY, keepout: 1 } };
}
const uString = (id, tableId) => ({
  id, inverter: 0,
  modules: [...Array(14).keys()].reverse().map((c) => ({ tableId, slot: c })).concat([...Array(14).keys()].map((c) => ({ tableId, slot: 14 + c }))),
});
const homeRoute = (string, kind, v) => ({ kind, string, inverter: 0, waypoints: [geo([17, v]), geo([17, 6])] });

function design({ kw, trench = true } = {}) {
  const layout = plant();
  const solution = solveManualElectrical({
    layout,
    project: parseManualElectrical({
      v: 1, strings: [uString(0, 'T1'), uString(1, 'T3')],
      inverters: [{ id: 0, point: geo([20, 6]), ...(kw && { kw }) }, { id: 1, point: geo([20, 20]) }],
      substations: [{ id: 0, point: geo([45, 6]), kva: 1600, clearance: 2 }],
      trenches: trench ? [[geo([20, 6]), geo([45, 6])]] : [],
      routes: [
        homeRoute(0, 'positive', L0), homeRoute(0, 'negative', L1), homeRoute(1, 'positive', 9 + L0), homeRoute(1, 'negative', 9 + L1),
        { kind: 'ac', inverter: 0, waypoints: [] },
      ],
    }),
  });
  return { layout, solution };
}

const fmt = { m1: (v) => v.toFixed(1), int: (v) => String(Math.round(v)), label: t };
const SITE = [geo([-3, -3]), geo([50, -3]), geo([50, 20]), geo([-3, 20])];

function sheetOf({ solution, layout }, extra = {}) {
  const drawing = manualElectricalLayers(solution, {});
  const loads = substationLoads(solution.substations, solution.inverters, solution.owners, () => 20);
  const rows = solution.substations.map((station, i) => ({
    id: station.id, name: `SS-${station.id + 1}`, kva: station.kva, inverters: loads[i].inverters.map((id) => `INV-${id + 1}`),
    ac: loads[i].ac, estimated: loads[i].estimated, over: loads[i].over,
  }));
  const electrical = {
    ...drawing,
    substations: drawing.substations.map((station, i) => ({
      ...station, reach: keepoutOf(station, layout.params.keepout), over: rows[i].over, label: `${rows[i].name} · ${station.kva} kVA`,
    })),
  };
  return renderSheet({
    size: 'A3', orient: 'landscape', sites: [SITE], zones: [], pv: [], electrical,
    tx: {
      sub: 'PV layout', dataHead: 'Data', rows: [], legendHead: 'Legend', legend: ['Site', 'Zone', 'Panels'],
      sourcesHead: 'Sources', sources: [], sourceNote: '', block: [['Project', 'Plant']], scaleLbl: 'Scale', stamp: 'Signature',
      inverter: 'Inverter', trench: 'Trenches', ac: 'AC cable', outlet: 'AC panel',
      dcPos: 'DC cable +', dcNeg: 'DC cable −', extension: 'DC extension', acMissing: 'No AC route',
      substation: 'Substation', keepout: 'Keep-out', compartments: ['MV', 'TR', 'LV'],
      cablesHead: 'Cables', cables: sheetCableRows(solution.schedule, fmt),
      stationsHead: 'Substations', stationCols: ['Substation', 'kVA', 'Inverters', 'AC (kW)'], stations: sheetStationRows(rows, fmt),
      stationNote: rows.some(({ over }) => over) ? '! Over the rating' : '',
      ...extra,
    },
  });
}

test('the project sheet draws each substation: footprint, compartments, AC panel, dashed keep-out and label', () => {
  const sheet = sheetOf(design());
  const station = sheet.svg.match(/<g data-layer="substation" data-substation="0">(.+?)<\/g>/)?.[1];
  assert.ok(station, 'a substation group');
  assert.match(station, /data-keepout="2" d="M[^"]+Z" fill="none" stroke="#e5483b"[^>]*stroke-dasharray=/);
  assert.match(station, /fill="#a9aea6"/, 'the transformer compartment');
  assert.match(station, /fill="#ceadf3"/, 'the AC (LV) panel');
  assert.ok(sheet.svg.includes('>SS-1 · 1600 kVA</text>'));
  for (const text of ['>Substation<', '>Keep-out<', '>SUBSTATIONS<', '>INV-1<', '>INV-1, INV-2<']) assert.ok(sheet.svg.includes(text), text);
  // the label goes over the cables: after the AC layer in the drawing order
  assert.ok(sheet.svg.indexOf('>SS-1 · 1600 kVA<') > sheet.svg.indexOf('data-layer="electrical-ac"'));
  // the station is on the sheet even when it stands outside the plot
  const far = design();
  const moved = solveManualElectrical({
    layout: far.layout,
    project: parseManualElectrical({ v: 1, inverters: [{ id: 0, point: geo([20, 6]) }], substations: [{ id: 0, point: geo([120, 6]), kva: 1600 }] }),
  });
  const wide = sheetOf({ solution: moved, layout: far.layout });
  assert.ok(wide.ratio > sheet.ratio, 'the scale opens up to take the station in');
});

test('an over-rated substation is red on the plan and in its table row', () => {
  const sheet = sheetOf(design({ kw: 2000 }));
  assert.match(sheet.svg, /data-substation="0">(?:(?!<\/g>).)*stroke="#b91c1c"/);
  assert.match(sheet.svg, /≈ 20\d\d\.\d !<\/text>/, "AC kW, estimated in part, with the over-rating mark");
  assert.ok(sheet.svg.includes('>! Over the rating</text>'));
});

test('the sheet draws + and − 0.10 m apart and strings 0.25 m apart, and an inverter without AC as a loose end', () => {
  const sheet = sheetOf(design({ trench: false }));
  const end = (kind, string) => {
    const d = sheet.svg.match(new RegExp(`data-cable="${kind === '+' ? '\\+' : '-'}" data-inverter="0" data-string="${string}" d="([^"]+)"`))?.[1];
    assert.ok(d, `${kind} of STR ${string + 1}`);
    return d.match(/(-?[\d.]+) (-?[\d.]+)$/).slice(1).map(Number);
  };
  const laneMm = Math.max(1000 / sheet.ratio, 2.6);
  // the last segment runs east to the inverter: the lanes are apart in paper y
  assert.ok(Math.abs(Math.abs(end('+', 0)[1] - end('-', 0)[1]) - 0.10 * laneMm) < 0.02);
  assert.ok(Math.abs(Math.abs(end('+', 1)[1] - end('+', 0)[1]) - 0.25 * laneMm) < 0.02);
  assert.equal((sheet.svg.match(/data-cable="/g) || []).length, 4);
  // INV-2 has an AC destination but no route: a short loose end beside it, no line that looks like a cable to the panel
  const [, x0, y0, x1, y1] = sheet.svg.match(/<g data-layer="electrical-acMissing"><path d="M([\d.]+) ([\d.]+)L([\d.]+) ([\d.]+)"[^>]*\/><circle [^>]*\/><\/g>/).map(Number);
  assert.ok(Math.hypot(x1 - x0, y1 - y0) < 3, 'mm on paper');
  for (const text of ['>DC cable +<', '>DC cable −<', '>No AC route<', '>AC cable<']) assert.ok(sheet.svg.includes(text), text);
  assert.doesNotMatch(sheet.svg, /data-layer="electrical-dc"[^>]*>[^]*?#865b15[^]*?data-cable/, 'no shared bundle in the old DC colour');
});

test('the cable totals of the sheet are the schedule\'s purchase list and the Excel\'s', () => {
  const built = design();
  const { schedule } = built.solution;
  setLang('en');
  const rows = sheetCableRows(schedule, fmt);
  const book = cableReportWorkbook(built.solution, { name: 'Test' });
  const summary = book.sheets[0];
  const cells = (row) => (Array.isArray(row) ? row : row.cells);
  const excel = (label) => cells(summary.rows.find((row) => cells(row)[0]?.v === label));
  const lines = schedule.purchase.filter(({ installed }) => installed > 1e-9);
  assert.ok(lines.length >= 4, 'DC +, DC −, jumpers, AC and the trench');
  for (const line of lines) {
    const label = t(`ly.el.xlsx.item.${line.item}`);
    const row = rows.find(([name]) => name === label);
    assert.ok(row, label);
    const [installed, order] = [excel(label)[4].v, excel(label)[6].v];
    assert.equal(installed, line.installed);
    assert.equal(order, line.order);
    assert.equal(row[1], line.item === 'trench' ? `${installed.toFixed(1)} m` : `${installed.toFixed(1)} / ${order} m`);
  }
  // the DC total: the Excel's «DC total» row
  const dc = lines.filter(({ item }) => ['dcPos', 'dcNeg', 'extension', 'jumper'].includes(item));
  const total = rows.find(([name]) => name === t('ly.el.xlsx.sumDc'));
  const xTotal = excel(t('ly.el.xlsx.sumDc'));
  assert.equal(total[1], `${xTotal[4].v.toFixed(1)} / ${xTotal[6].v} m`);
  assert.equal(xTotal[6].v, dc.reduce((n, { order }) => n + order, 0));
  // and the sheet prints them
  const sheet = sheetOf(built);
  for (const [, value] of rows) assert.ok(sheet.svg.includes(`>${value}</text>`), value);
  assert.ok(sheet.svg.includes('>CABLES</text>'));
  setLang('el');
  // an empty schedule prints no cable rows
  assert.deepEqual(sheetCableRows(null, fmt), []);
});

test('every new sheet string has a Greek and an English text', () => {
  const keys = ['ly.p.invStrings', 'ly.p.inverter', 'ly.p.dc', 'ly.p.extension', 'ly.p.acMissing', 'ly.p.substation', 'ly.p.keepout',
    'ly.p.ss.mv', 'ly.p.ss.tr', 'ly.p.ss.lv', 'ly.p.cables'];
  for (const lang of ['el', 'en']) {
    setLang(lang);
    for (const key of keys) assert.notEqual(t(key, { r: 5 }), key, `${lang}: ${key}`);
  }
  setLang('el');
});

test('a long substation list keeps to the panel: the rows that fit, over-rated first, and «+ N»', () => {
  const rows = Array.from({ length: 14 }, (_, i) => ({ name: `SS-${i + 1}`, kva: 1000, inverters: ['INV-1'], ac: i === 12 ? 1200 : 500, estimated: false, over: i === 12 }));
  const { solution, layout } = design();
  const sheet = sheetOf({ solution, layout }, { stations: sheetStationRows(rows, fmt) });
  assert.ok(sheet.svg.includes('>SS-13</text>'), 'the over-rated station is listed');
  assert.ok(sheet.svg.includes('>+ 5</text>'));
  assert.ok(!sheet.svg.includes('>SS-14</text>'));
});
