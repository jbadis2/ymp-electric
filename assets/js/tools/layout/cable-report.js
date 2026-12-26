/**
 * PV Layout — the cable report: an Excel workbook built from the cable schedule
 * (cable-quantities.js), in the current UI language. Sheets: Summary with the
 * purchase list, DC strings, Cable list, Inverters & AC, Substations (when there
 * are stations), Trenches and Assumptions. Every number comes from the one
 * schedule, so the workbook agrees with the map, the selection bar and the DXF.
 * Totals are live formulas with cached values.
 */
import { t } from '../../i18n.js?v=__BUILD__';
import { buildXlsx, cellRef, colName, footerText, sheetRef } from './xlsx.js?v=__BUILD__';
import { substationSheet } from './substation-report.js?v=__BUILD__';
import { objectSheet, storageSheet } from './storage-report.js?v=__BUILD__';
import { cableSchedule } from './cable-quantities.js?v=__BUILD__';

// YMP palette: lime brand (--brand-lime) with the ink greys of styles.css.
const C = {
  lime: 'C8F03C', limeSoft: 'EFF9CF', limeEdge: 'A9CF1F', ink: '141814', ink2: '4B5249', ink3: '7B8378',
  line: 'C9CEC3', zebra: 'F4F5F2', ok: '3F6212', warn: 'A11D1D', warnFill: 'FBEAEA',
};
const NUM = { m: '#,##0.0', int: '#,##0', kwp: '#,##0.00', date: 'dd/mm/yyyy', pct: '0%' };

const box = { border: 'thin', borderColor: C.line, v: 'center' };
const ROW = {
  data: {}, zebra: { fill: C.zebra },
  sub: { fill: C.limeSoft, bold: true },
  total: { fill: C.lime, bold: true, color: C.ink, border: { top: 'medium', bottom: 'thin', left: 'thin', right: 'thin' }, borderColor: C.limeEdge },
};
const FORMAT = { text: {}, center: { h: 'center' }, m: { numFmt: NUM.m }, int: { numFmt: NUM.int }, pct: { numFmt: NUM.pct } };
const S = {
  title: { bold: true, size: 16, color: C.ink, v: 'center' },
  subtitle: { size: 10, color: C.ink3, v: 'center' },
  head: { ...box, bold: true, color: C.ink, fill: C.lime, borderColor: C.limeEdge, h: 'center', wrap: true },
  label: { ...box, color: C.ink2, fill: C.zebra },
  section: { bold: true, color: C.ink, size: 11, v: 'center' },
};
/** A table cell style: row kind (data, zebra, sub, total) × format (text, center, m, int). */
const cellStyle = (kind, format = 'text', extra = {}) => ({ ...box, ...FORMAT[format], ...ROW[kind], ...extra });
const statusStyle = (kind, ok) => cellStyle(kind, 'text', { h: 'left', indent: 1, ...(ok ? { color: C.ok } : { color: C.warn, fill: C.warnFill }) });
const zebra = (i) => (i % 2 ? 'zebra' : 'data');

const DC_ISSUES = ['incomplete', 'no-inverter', 'lead-too-short', 'manual-unrouted', 'outside-site', 'crosses-table'];
const dcStatus = (issues) => (issues.length
  ? issues.map((code) => t(DC_ISSUES.includes(code) ? `ly.el.xlsx.dc.${code}` : 'ly.el.xlsx.check')).join(', ') : t('ly.el.xlsx.ok'));
const inverterStatus = ({ status, issue }) => (status === 'ok' ? (issue ? t('ly.el.xlsx.inv.crosses-table') : t('ly.el.xlsx.ok')) : t(`ly.el.xlsx.inv.${status}`));
const inverterOk = ({ status, issue }) => status === 'ok' && !issue;

const sum = (values) => values.reduce((total, v) => total + (Number.isFinite(v) ? v : 0), 0);
const range = (col, first, last) => `${cellRef(first, col)}:${cellRef(last, col)}`;
const absRange = (col, first, last) => `$${colName(col)}$${first + 1}:$${colName(col)}$${last + 1}`;
const head = (keys, extra = {}) => keys.map((key) => ({ v: typeof key === 'string' ? t(key, extra) : key.text, s: S.head }));
const num = (v) => (Number.isFinite(v) ? v : null);

/** A SUBTOTAL(9, …) sum: it skips the rows hidden by the filter and the nested subtotals. */
const subtotal = (kind, col, first, last, value, format = 'm') => (last < first
  ? { v: value, s: cellStyle(kind, format) }
  : { v: value, f: `SUBTOTAL(9,${range(col, first, last)})`, s: cellStyle(kind, format) });

/** The names the user sees: inverter, substation, the one AC panel. */
function namesOf(solution) {
  const inverter = (id) => (id == null ? '—' : solution.inverterById?.get(id)?.name || `INV-${id + 1}`);
  const station = (id) => solution.substationById?.get(id)?.name || t('ly.ss.n', { n: id + 1 });
  const destination = ({ station: id, hasDestination }) => (!hasDestination ? '—' : id == null ? t('ly.el.outlet') : station(id));
  const string = (id) => `STR ${id + 1}`;
  return { inverter, station, destination, string };
}

const sheetBase = (name, footer, widths, extra = {}) => ({
  name, footer, landscape: true, fitWidth: true, freeze: { rows: 2 }, printTitles: [0, 1],
  columns: widths.map((width) => ({ width })), ...extra,
});
const titleRow = (key, count) => ({ cells: [{ v: t(key), s: S.title }, ...Array(Math.max(0, count - 1)).fill({})], height: 28 });

/* ── DC strings ────────────────────────────────────────────────────── */

function dcSheet(schedule, names, footer) {
  const keys = ['ly.el.xlsx.col.inverter', 'ly.el.xlsx.col.string', 'ly.el.xlsx.col.modules', 'ly.el.xlsx.col.wiring', 'ly.el.xlsx.col.jumpersPcs',
    'ly.el.xlsx.col.jumpersM', 'ly.el.xlsx.col.extension', 'ly.el.xlsx.col.positive', 'ly.el.xlsx.col.negative', 'ly.el.xlsx.col.dcTotal', 'ly.el.xlsx.col.status'];
  const rows = [titleRow('ly.el.xlsx.dcTitle', 1), { cells: head(keys), height: 34 }];
  const groups = new Map();
  for (const item of [...schedule.strings].sort((a, b) => (a.inverter ?? Infinity) - (b.inverter ?? Infinity) || a.string - b.string)) {
    if (!groups.has(item.inverter)) groups.set(item.inverter, []);
    groups.get(item.inverter).push(item);
  }
  const lengthKeys = ['jumperMetres', 'extension', 'positive', 'negative'];
  const valueOf = (item, key) => (key === 'jumperMetres' ? (item.jumpers ? item.jumperMetres : null) : num(item[key]));
  const subtotals = [];
  for (const [inverter, items] of groups) {
    const first = rows.length;
    items.forEach((item, i) => {
      const kind = zebra(i), r = rows.length + 1;
      const lengths = lengthKeys.map((key) => valueOf(item, key));
      const any = lengths.some((v) => v !== null);
      rows.push([
        { v: names.inverter(inverter), s: cellStyle(kind, 'center') },
        { v: names.string(item.string), s: cellStyle(kind, 'center') },
        { v: item.modules, s: cellStyle(kind, 'int') },
        { v: t(`ly.el.xlsx.wiring.${item.wiring}`), s: cellStyle(kind, 'center') },
        { v: item.jumpers, s: cellStyle(kind, 'int') },
        ...lengths.map((v) => ({ v, s: cellStyle(kind, 'm') })),
        any ? { v: sum(lengths), f: `F${r}+G${r}+H${r}+I${r}`, s: cellStyle(kind, 'm', { bold: true }) } : { v: null, s: cellStyle(kind, 'm', { bold: true }) },
        { v: dcStatus(item.issues), s: statusStyle(kind, !item.issues.length) },
      ]);
    });
    const last = rows.length - 1;
    subtotals.push(rows.length);
    const add = (key) => sum(items.map((item) => valueOf(item, key)));
    rows.push([
      { v: names.inverter(inverter), s: cellStyle('sub', 'center') },
      { v: t('ly.el.xlsx.subtotal'), s: cellStyle('sub', 'center') },
      subtotal('sub', 2, first, last, sum(items.map(({ modules }) => modules)), 'int'), { s: cellStyle('sub') },
      subtotal('sub', 4, first, last, sum(items.map(({ jumpers }) => jumpers)), 'int'),
      ...lengthKeys.map((key, i) => subtotal('sub', 5 + i, first, last, add(key))),
      subtotal('sub', 9, first, last, sum(items.map(({ total }) => total))), { s: cellStyle('sub') },
    ]);
  }
  const end = rows.length - 1;
  rows.push({ cells: [], height: 6 });
  const totalRow = rows.length;
  const all = schedule.strings;
  rows.push({ cells: [
    { v: t('ly.el.xlsx.total'), s: cellStyle('total') }, { s: cellStyle('total') },
    subtotal('total', 2, 2, end, sum(all.map(({ modules }) => modules)), 'int'), { s: cellStyle('total') },
    subtotal('total', 4, 2, end, sum(all.map(({ jumpers }) => jumpers)), 'int'),
    ...lengthKeys.map((key, i) => subtotal('total', 5 + i, 2, end, sum(all.map((item) => valueOf(item, key))))),
    subtotal('total', 9, 2, end, sum(all.map(({ total }) => total))), { s: cellStyle('total') },
  ], height: 20 });
  return {
    sheet: sheetBase(t('ly.el.xlsx.sheet.dc'), footer, [11, 9, 9, 13, 10, 10, 12, 11, 11, 12, 30], {
      merges: ['A1:K1', `A${totalRow + 1}:B${totalRow + 1}`], autoFilter: `A2:K${end + 1}`, rows,
    }),
    totalRow,
  };
}

/* ── Cable list ────────────────────────────────────────────────────── */

function cableSheet(schedule, names, footer) {
  const keys = ['ly.el.xlsx.col.tag', 'ly.el.xlsx.col.kind', 'ly.el.xlsx.col.from', 'ly.el.xlsx.col.to', 'ly.el.xlsx.col.route', 'ly.el.xlsx.col.vertical',
    'ly.el.xlsx.col.term', 'ly.el.xlsx.col.slack', 'ly.el.xlsx.col.sum', 'ly.el.xlsx.col.type', 'ly.el.xlsx.col.colour'];
  const rows = [titleRow('ly.el.xlsx.cablesTitle', 1), { cells: head(keys), height: 34 }];
  const ends = (cable) => {
    const str = cable.string == null ? '' : names.string(cable.string);
    if (cable.kind === 'dc+') return [`${str} +`, names.inverter(cable.inverter)];
    if (cable.kind === 'dc-') return [`${str} −`, names.inverter(cable.inverter)];
    if (cable.kind === 'ac') return [names.inverter(cable.inverter), names.destination({ station: cable.station, hasDestination: true })];
    return [str, str];
  };
  schedule.cables.forEach((cable, i) => {
    const kind = zebra(i), r = rows.length + 1, [from, to] = ends(cable);
    const parts = cable.kind === 'jumper' ? [null, null, null, null] : [cable.route, cable.vertical, cable.term, cable.slack];
    rows.push([
      { v: cable.tag, s: cellStyle(kind, 'text', { bold: true }) },
      { v: t(`ly.el.xlsx.kind.${cable.kind}`), s: cellStyle(kind, 'center') },
      { v: from, s: cellStyle(kind) }, { v: to, s: cellStyle(kind) },
      ...parts.map((v) => ({ v: num(v), s: cellStyle(kind, 'm') })),
      cable.kind === 'jumper' ? { v: cable.total, s: cellStyle(kind, 'm', { bold: true }) }
        : { v: cable.total, f: `E${r}+F${r}+G${r}+H${r}`, s: cellStyle(kind, 'm', { bold: true }) },
      { v: cable.type || '—', s: cellStyle(kind) },
      { v: cable.colour ? t(`ly.el.xlsx.colour.${cable.colour}`) : '—', s: cellStyle(kind, 'center') },
    ]);
  });
  const first = 2, end = rows.length - 1;
  rows.push({ cells: [], height: 6 });
  const totalRow = rows.length;
  rows.push({ cells: [
    { v: t('ly.el.xlsx.total'), s: cellStyle('total') }, ...Array(7).fill({ s: cellStyle('total') }),
    subtotal('total', 8, first, end, sum(schedule.cables.map(({ total }) => total))), { s: cellStyle('total') }, { s: cellStyle('total') },
  ], height: 20 });
  return {
    sheet: sheetBase(t('ly.el.xlsx.sheet.cables'), footer, [14, 12, 16, 16, 11, 11, 12, 10, 11, 18, 10], {
      merges: ['A1:K1'], autoFilter: `A2:K${end + 1}`, rows,
    }),
    first, end,
  };
}

/* ── Inverters & AC ────────────────────────────────────────────────── */

function inverterSheet(schedule, names, footer) {
  const keys = ['ly.el.xlsx.col.inverter', 'ly.el.xlsx.col.to', 'ly.el.xlsx.col.route', 'ly.el.xlsx.col.vertical', 'ly.el.xlsx.col.term',
    'ly.el.xlsx.col.slack', 'ly.el.xlsx.col.acTotal', 'ly.el.xlsx.col.type', 'ly.el.xlsx.col.status'];
  const rows = [titleRow('ly.el.xlsx.invTitle', 1), { cells: head(keys), height: 34 }];
  [...schedule.ac].sort((a, b) => a.inverter - b.inverter).forEach((row, i) => {
    const kind = zebra(i), r = rows.length + 1, measured = Number.isFinite(row.total);
    rows.push([
      { v: names.inverter(row.inverter), s: cellStyle(kind, 'center') },
      { v: names.destination(row), s: cellStyle(kind) },
      ...[row.route, row.vertical, row.term, row.slack].map((v) => ({ v: num(v), s: cellStyle(kind, 'm') })),
      measured ? { v: row.total, f: `C${r}+D${r}+E${r}+F${r}`, s: cellStyle(kind, 'm', { bold: true }) } : { v: null, s: cellStyle(kind, 'm', { bold: true }) },
      { v: measured ? schedule.settings.acType || '—' : '—', s: cellStyle(kind) },
      { v: inverterStatus(row), s: statusStyle(kind, inverterOk(row)) },
    ]);
  });
  const end = rows.length - 1;
  rows.push({ cells: [], height: 6 });
  const totalRow = rows.length;
  rows.push({ cells: [
    { v: t('ly.el.xlsx.total'), s: cellStyle('total') }, { s: cellStyle('total') },
    ...[2, 3, 4, 5, 6].map((col) => subtotal('total', col, 2, end, sum(schedule.ac.map((row) => row[['route', 'vertical', 'term', 'slack', 'total'][col - 2]])))),
    { s: cellStyle('total') }, { s: cellStyle('total') },
  ], height: 20 });
  return {
    sheet: sheetBase(t('ly.el.xlsx.sheet.inverters'), footer, [14, 18, 11, 11, 12, 10, 12, 18, 30], {
      merges: ['A1:I1'], autoFilter: `A2:I${end + 1}`, rows,
    }),
    totalRow,
  };
}

/* ── Trenches ──────────────────────────────────────────────────────── */

function trenchSheet(schedule, footer) {
  const keys = ['ly.el.xlsx.col.trench', 'ly.el.xlsx.col.length', 'ly.el.xlsx.col.dcMax', 'ly.el.xlsx.col.acMax', 'ly.el.xlsx.col.depth'];
  const rows = [titleRow('ly.el.xlsx.trenchTitle', 1), { cells: head(keys), height: 34 }];
  schedule.trenches.forEach((trench, i) => {
    const kind = zebra(i);
    rows.push([
      { v: t('ly.el.trench.n', { n: trench.index + 1 }), s: cellStyle(kind, 'center') },
      { v: trench.length, s: cellStyle(kind, 'm', { bold: true }) },
      { v: trench.dc, s: cellStyle(kind, 'int') }, { v: trench.ac, s: cellStyle(kind, 'int') },
      { v: trench.depth, s: cellStyle(kind, 'text', { numFmt: '0.00' }) },
    ]);
  });
  const end = rows.length - 1;
  rows.push({ cells: [], height: 6 });
  const totalRow = rows.length;
  rows.push({ cells: [
    { v: t('ly.el.xlsx.trenchTotal'), s: cellStyle('total') },
    subtotal('total', 1, 2, end, schedule.trenchTotal), { s: cellStyle('total') }, { s: cellStyle('total') }, { s: cellStyle('total') },
  ], height: 20 });
  rows.push({ cells: [], height: 8 });
  rows.push([{ v: t('ly.el.xlsx.ground'), s: S.label }, { v: schedule.groundWithoutTrench, s: cellStyle('data', 'm', { bold: true }) }]);
  return {
    sheet: sheetBase(t('ly.el.xlsx.sheet.trenches'), footer, [40, 12, 16, 16, 11], {
      merges: ['A1:E1'], ...(schedule.trenches.length && { autoFilter: `A2:E${end + 1}` }), rows,
    }),
    totalRow,
  };
}

/* ── Assumptions ───────────────────────────────────────────────────── */

function assumptionSheet(schedule, footer) {
  const { settings: s, geometry: g, constants: c } = schedule;
  const rows = [titleRow('ly.el.xlsx.assumeTitle', 1), { cells: head(['ly.el.xlsx.col.param', 'ly.el.xlsx.col.value', 'ly.el.xlsx.col.explain']), height: 22 }];
  const metres = (v) => ({ v, s: cellStyle('data', 'text', { numFmt: '0.00 "m"', h: 'right' }) });
  const text = (v) => ({ v, s: cellStyle('data', 'text', { h: 'right' }) });
  const section = (key) => rows.push({ cells: [{ v: t(key), s: { ...S.section, fill: C.limeSoft } }, { s: { fill: C.limeSoft } }, { s: { fill: C.limeSoft } }], height: 20 });
  const line = (key, value, explain = `${key}.x`) => rows.push([
    { v: t(key), s: cellStyle('data') }, value, { v: t(explain), s: cellStyle('data', 'text', { wrap: true, color: C.ink2 }) },
  ]);
  section('ly.el.xlsx.sec.inputs');
  line('ly.el.xlsx.a.lead', metres(s.lead));
  line('ly.el.xlsx.a.trench', metres(s.trench));
  line('ly.el.xlsx.a.reserve', { v: s.reserve / 100, s: cellStyle('data', 'pct', { h: 'right' }) });
  line('ly.el.xlsx.a.dcType', text(s.dcType || '—'), 'ly.el.xlsx.a.type.x');
  line('ly.el.xlsx.a.acType', text(s.acType || '—'), 'ly.el.xlsx.a.type.x');
  section('ly.el.xlsx.sec.project');
  line('ly.el.xlsx.a.h0', metres(g.mountHeight), 'ly.el.xlsx.a.project.x');
  line('ly.el.xlsx.a.tilt', { v: g.tilt, s: cellStyle('data', 'text', { numFmt: '0.#"°"', h: 'right' }) }, 'ly.el.xlsx.a.project.x');
  section('ly.el.xlsx.sec.constants');
  line('ly.el.xlsx.a.snake', { v: c.snake, s: cellStyle('data', 'pct', { h: 'right' }) });
  line('ly.el.xlsx.a.boxEdge', metres(c.boxEdge));
  line('ly.el.xlsx.a.jumperSlack', metres(c.jumperSlack));
  line('ly.el.xlsx.a.jumperMin', text(`${c.jumperMin.toFixed(1)} / ${c.jumperStep.toFixed(1)} m`));
  line('ly.el.xlsx.a.invHeight', metres(c.invHeight));
  line('ly.el.xlsx.a.panelHeight', metres(c.panelHeight));
  line('ly.el.xlsx.a.termDC', metres(c.termInvDC));
  line('ly.el.xlsx.a.termAC', text(`${c.termInvAC.toFixed(1)} / ${c.termPanel.toFixed(1)} m`));
  line('ly.el.xlsx.a.band', metres(c.trenchBand));
  line('ly.el.xlsx.a.gap', metres(c.structureGap));
  section('ly.el.xlsx.sec.formulas');
  for (const key of ['dc', 'ext', 'jumper', 'ac', 'order']) line(`ly.el.xlsx.f.${key}`, { s: cellStyle('data') });
  rows.push({ cells: [], height: 8 });
  rows.push([{ v: t('ly.el.xlsx.flat'), s: S.subtitle }]);
  return sheetBase(t('ly.el.xlsx.sheet.assumptions'), footer, [40, 14, 60], { merges: ['A1:C1', `A${rows.length}:C${rows.length}`], rows });
}

/* ── Summary ───────────────────────────────────────────────────────── */

function summarySheet(solution, schedule, names, project, refs, footer) {
  const rows = [
    { cells: [{ v: t('ly.el.xlsx.title'), s: S.title }], height: 30 },
    { cells: project.name ? [{ v: project.name, s: S.subtitle }] : [], height: project.name ? 18 : 8 },
  ];
  const merges = ['A1:G1', 'A2:G2'];
  const value = (format, extra = {}) => cellStyle('data', format, { h: 'left', bold: true, ...extra });
  const info = (label, cell) => {
    merges.push(`B${rows.length + 1}:C${rows.length + 1}`);
    rows.push([{ v: t(label), s: S.label }, cell, { s: value('text') }]);
  };
  rows.push({ cells: [], height: 8 });
  if (project.name) info('ly.el.xlsx.project', { v: project.name, s: value('text') });
  info('ly.el.xlsx.date', { v: project.date, s: value('text', { numFmt: NUM.date }) });
  if (Number.isFinite(project.modules)) info('ly.el.xlsx.modules', { v: project.modules, s: value('int') });
  if (Number.isFinite(project.wp)) info('ly.el.xlsx.moduleWp', { v: project.wp, s: value('int') });
  if (Number.isFinite(project.kwp)) info('ly.el.xlsx.kwp', { v: project.kwp, s: value('text', { numFmt: NUM.kwp }) });
  info('ly.el.xlsx.inverters', { v: schedule.inverters.length, s: value('int') });
  if (solution.substations?.length) info('ly.el.xlsx.substations', { v: solution.substations.length, s: value('int') });
  info('ly.el.xlsx.strings', { v: schedule.strings.length, s: value('int') });
  const flagged = schedule.strings.filter(({ issues }) => issues.length).length;
  info('ly.el.xlsx.flagged', { v: flagged, s: value('int', flagged ? { color: C.warn } : {}) });

  // the purchase list: one row per cable type and colour, with the reserve and the metres to order
  const r = schedule.settings.reserve;
  rows.push({ cells: [], height: 12 });
  rows.push({ cells: [{ v: t('ly.el.xlsx.purchase'), s: S.section }], height: 20 });
  rows.push({ cells: head(['ly.el.xlsx.col.item', 'ly.el.xlsx.col.type', 'ly.el.xlsx.col.colour', 'ly.el.xlsx.col.pieces',
    'ly.el.xlsx.col.installed', 'ly.el.xlsx.col.reserve', 'ly.el.xlsx.col.order'], { r }), height: 32 });
  const cableRef = (col) => `${sheetRef(refs.cables.name)}!${absRange(col, refs.cables.first, Math.max(refs.cables.first, refs.cables.end))}`;
  const kindOf = { dcPos: 'dc+', dcNeg: 'dc-', extension: 'extension', jumper: 'jumper', ac: 'ac' };
  const purchaseRow = (line, kind) => {
    const n = rows.length + 1;
    const installed = line.item === 'trench'
      ? { v: line.installed, f: `${sheetRef(refs.trenches.name)}!B${refs.trenches.totalRow + 1}` }
      : { v: line.installed, f: `SUMIF(${cableRef(1)},"${t(`ly.el.xlsx.kind.${kindOf[line.item]}`)}",${cableRef(8)})` };
    rows.push([
      { v: t(`ly.el.xlsx.item.${line.item}`), s: cellStyle(kind) },
      { v: line.type || '—', s: cellStyle(kind) },
      { v: line.colour ? t(`ly.el.xlsx.colour.${line.colour}`) : '—', s: cellStyle(kind, 'center') },
      { v: line.pieces, s: cellStyle(kind, 'int') },
      { ...installed, s: cellStyle(kind, 'm') },
      line.item === 'trench' ? { v: null, s: cellStyle(kind, 'm') } : { v: line.reserve, f: `E${n}*${r / 100}`, s: cellStyle(kind, 'm') },
      line.item === 'trench' ? { v: line.order, f: `E${n}`, s: cellStyle(kind, 'm', { bold: true }) }
        : { v: line.order, f: `ROUNDUP(E${n}+F${n},0)`, s: cellStyle(kind, 'int', { bold: true }) },
    ]);
    return n;
  };
  const lines = schedule.purchase.filter(({ installed }) => installed > 1e-9);
  const dcRows = [], acRows = [];
  let i = 0;
  for (const line of lines.filter(({ item }) => ['dcPos', 'dcNeg', 'extension', 'jumper'].includes(item))) dcRows.push(purchaseRow(line, zebra(i++)));
  for (const line of lines.filter(({ item }) => item === 'ac')) acRows.push(purchaseRow(line, zebra(i++)));
  for (const line of lines.filter(({ item }) => item === 'trench')) purchaseRow(line, zebra(i++));
  const totalRow = (label, lineRows, items) => {
    const pick = (key) => sum(items.map((line) => line[key]));
    const cell = (col, cached, format) => ({ v: cached, ...(lineRows.length && { f: lineRows.map((n) => `${colName(col)}${n}`).join('+') }), s: cellStyle('total', format) });
    rows.push({ cells: [
      { v: t(label), s: cellStyle('total') }, { s: cellStyle('total') }, { s: cellStyle('total') }, { s: cellStyle('total') },
      cell(4, pick('installed'), 'm'), cell(5, pick('reserve'), 'm'), cell(6, pick('order'), 'int'),
    ], height: 20 });
  };
  totalRow('ly.el.xlsx.sumDc', dcRows, lines.filter(({ item }) => ['dcPos', 'dcNeg', 'extension', 'jumper'].includes(item)));
  totalRow('ly.el.xlsx.sumAc', acRows, lines.filter(({ item }) => item === 'ac'));

  // per inverter
  rows.push({ cells: [], height: 12 });
  rows.push({ cells: [{ v: t('ly.el.xlsx.perInverter'), s: S.section }], height: 20 });
  rows.push({ cells: head(['ly.el.xlsx.col.inverter', 'ly.el.xlsx.col.acTo', 'ly.el.xlsx.col.strings', 'ly.el.xlsx.col.modules',
    'ly.el.xlsx.col.positive', 'ly.el.xlsx.col.negative', 'ly.el.xlsx.col.extJump', 'ly.el.xlsx.col.ac', 'ly.el.xlsx.col.status']), height: 32 });
  const first = rows.length;
  const acOf = new Map(schedule.ac.map((row) => [row.inverter, row]));
  schedule.inverters.forEach((row, k) => {
    const kind = zebra(k), ac = acOf.get(row.inverter) || row;
    rows.push([
      { v: names.inverter(row.inverter), s: cellStyle(kind, 'center') },
      { v: names.destination(row), s: cellStyle(kind) },
      { v: row.strings, s: cellStyle(kind, 'int') }, { v: row.modules, s: cellStyle(kind, 'int') },
      { v: row.positive, s: cellStyle(kind, 'm') }, { v: row.negative, s: cellStyle(kind, 'm') }, { v: row.extJump, s: cellStyle(kind, 'm') },
      { v: num(row.ac), s: cellStyle(kind, 'm') },
      { v: inverterStatus(ac), s: statusStyle(kind, inverterOk(ac)) },
    ]);
  });
  const last = rows.length - 1;
  const column = (col, format, cached) => ({ v: cached, ...(last >= first && { f: `SUM(${range(col, first, last)})` }), s: cellStyle('total', format) });
  const inv = schedule.inverters;
  rows.push({ cells: [
    { v: t('ly.el.xlsx.total'), s: cellStyle('total') }, { s: cellStyle('total') },
    column(2, 'int', sum(inv.map(({ strings }) => strings))), column(3, 'int', sum(inv.map(({ modules }) => modules))),
    column(4, 'm', sum(inv.map(({ positive }) => positive))), column(5, 'm', sum(inv.map(({ negative }) => negative))),
    column(6, 'm', sum(inv.map(({ extJump }) => extJump))), column(7, 'm', sum(inv.map(({ ac }) => ac))), { s: cellStyle('total') },
  ], height: 20 });
  rows.push({ cells: [], height: 8 });
  merges.push(`A${rows.length + 1}:I${rows.length + 1}`);
  rows.push({ cells: [{ v: t('ly.el.xlsx.noteLengths'), s: S.subtitle }], height: 18 });
  return {
    name: t('ly.el.xlsx.sheet.summary'), footer, landscape: true, fitWidth: true, gridLines: false,
    columns: [34, 20, 10, 9, 14, 13, 14, 12, 30].map((width) => ({ width })), merges, rows,
  };
}

/* ── workbook ──────────────────────────────────────────────────────── */

/**
 * solution: the electrical solution, with its cable schedule (solveManualElectrical).
 * project: { name, modules, wp, kwp, date, substations, storage } — any of them may be missing.
 */
export function cableReportWorkbook(solution, project = {}) {
  const schedule = solution.schedule || cableSchedule({ solution });
  const names = namesOf(solution);
  const date = project.date || new Date();
  const title = t('ly.el.xlsx.title');
  const footer = `&L&8${footerText(project.name ? `${title} · ${project.name}` : title)}&R&8&P / &N`;
  const dc = dcSheet(schedule, names, footer);
  const cables = cableSheet(schedule, names, footer);
  const inverters = inverterSheet(schedule, names, footer);
  const trenches = trenchSheet(schedule, footer);
  const refs = {
    cables: { name: cables.sheet.name, first: cables.first, end: cables.end },
    trenches: { name: trenches.sheet.name, totalRow: trenches.totalRow },
  };
  const summary = summarySheet(solution, schedule, names, { ...project, date }, refs, footer);
  // the AC cable of each station, and its inverters without an AC route
  const cable = new Map();
  for (const row of schedule.ac) {
    if (row.station == null) continue;
    const entry = cable.get(row.station) || { metres: 0, missing: 0 };
    entry.metres += Number.isFinite(row.total) ? row.total : 0;
    if (row.status === 'ac-missing') entry.missing++;
    cable.set(row.station, entry);
  }
  const stations = substationSheet(project.substations, footer, cable), storage = storageSheet(project.storage, footer), objects = objectSheet(project.storage, footer);
  return {
    title, creator: 'YMP Electric', date,
    sheets: [summary, dc.sheet, cables.sheet, inverters.sheet, ...(stations ? [stations] : []), ...(storage ? [storage] : []), ...(objects ? [objects] : []), trenches.sheet, assumptionSheet(schedule, footer)],
  };
}

export const cableReportXlsx = (solution, project) => buildXlsx(cableReportWorkbook(solution, project));
