import { numberFormat, t } from '../../i18n.js?v=__BUILD__';
import { brandLogo } from './brand-logo.js?v=__BUILD__';
import { buildXlsx, cellRef, colName, footerText, sheetRef } from './xlsx.js?v=__BUILD__';
import { cableSchedule } from './cable-quantities.js?v=__BUILD__';

const C = {
  lime: 'C8F03C', limeSoft: 'EFF9CF', limeEdge: 'A9CF1F', ink: '141814', ink2: '4B5249',
  line: 'C9CEC3', zebra: 'F4F5F2', ok: '3F6212', warn: 'A11D1D', warnFill: 'FBEAEA',
};
const NUM = { m: '#,##0.0', int: '#,##0' };

const box = { border: 'thin', borderColor: C.line, v: 'center' };
const ROW = {
  data: {}, zebra: { fill: C.zebra },
  sub: { fill: C.limeSoft, bold: true },
  total: { fill: C.lime, bold: true, color: C.ink, border: { top: 'medium', bottom: 'thin', left: 'thin', right: 'thin' }, borderColor: C.limeEdge },
};
const FORMAT = { text: {}, center: { h: 'center' }, m: { numFmt: NUM.m }, int: { numFmt: NUM.int } };
const S = {
  title: { bold: true, size: 16, color: C.ink, v: 'center' },
  line: { size: 10, color: C.ink2, v: 'center' },
  warn: { size: 10, bold: true, color: C.warn, v: 'center' },
  head: { ...box, bold: true, color: C.ink, fill: C.lime, borderColor: C.limeEdge, h: 'center', wrap: true },
};
const cellStyle = (kind, format = 'text', extra = {}) => ({ ...box, ...FORMAT[format], ...ROW[kind], ...extra });
const statusStyle = (kind, ok) => cellStyle(kind, 'text', { h: 'left', indent: 1, wrap: true, ...(ok ? { color: C.ok } : { color: C.warn, fill: C.warnFill }) });
const zebra = (i) => (i % 2 ? 'zebra' : 'data');

const DC_ISSUES = ['incomplete', 'no-inverter', 'lead-too-short', 'manual-unrouted', 'outside-site', 'crosses-table', 'crosses-block'];
const issuesOf = ({ issues, positive, negative }) => (issues.length || (Number.isFinite(positive) && Number.isFinite(negative)) ? issues : ['unknown']);
const dcOk = (item) => !issuesOf(item).length;
const dcStatus = (item) => (dcOk(item) ? t('ly.el.xlsx.ok')
  : issuesOf(item).map((code) => t(DC_ISSUES.includes(code) ? `ly.el.xlsx.dc.${code}` : 'ly.el.xlsx.check')).join(', '));
const inverterStatus = ({ status, issue }) => (status === 'ok' ? t(issue ? `ly.el.xlsx.inv.${issue}` : 'ly.el.xlsx.ok') : t(`ly.el.xlsx.inv.${status}`));
const inverterOk = ({ status, issue }) => status === 'ok' && !issue;

const num = (v) => (Number.isFinite(v) ? v : null);
const sum = (values) => {
  const known = values.filter(Number.isFinite);
  return known.length ? known.reduce((total, v) => total + v, 0) : null;
};
const cell = (v, f, s) => ({ v, ...(f && v !== null && { f }), s });
const range = (col, first, last) => `${cellRef(first, col)}:${cellRef(last, col)}`;
const absRange = (col, first, last) => `$${colName(col)}$${first + 1}:$${colName(col)}$${last + 1}`;
const outside = (sheet, row, col) => `${sheetRef(sheet)}!${cellRef(row, col)}`;
const head = (keys, extra) => ({ cells: keys.map((key) => ({ v: t(`ly.el.xlsx.col.${key}`, extra), s: S.head })), height: 30 });
const blank = (kind) => ({ v: null, s: cellStyle(kind) });

function namesOf(solution) {
  const inverter = (id) => (id == null ? '—' : solution.inverterById?.get(id)?.name || `INV-${id + 1}`);
  const station = (id) => solution.substationById?.get(id)?.name || t('ly.ss.n', { n: id + 1 });
  const destination = ({ station: id, hasDestination }) => (!hasDestination ? '—' : id == null ? t('ly.el.outlet') : station(id));
  const string = (id) => `STR ${id + 1}`;
  return { inverter, destination, string };
}

const LOGO_GAP = 14;
const pixels = (width) => width * 7 + 5;
function header(title, lines, widths) {
  let col = 0;
  for (let x = 0; x < brandLogo.width + LOGO_GAP && col < widths.length - 1; col++) x += pixels(widths[col]);
  const texts = [{ v: title, s: S.title }, ...lines];
  const heights = texts.map((_, i) => (i ? 15 : 24));
  const missing = (brandLogo.height + 6) * 0.75 - heights.reduce((total, h) => total + h, 0);
  const rows = texts.map((text, i) => ({ cells: [...Array(col).fill({}), text], height: heights[i] + Math.max(0, missing) / texts.length }));
  rows.push({ cells: [], height: 6 });
  return {
    rows, merges: texts.map((_, i) => `${cellRef(i, col)}:${cellRef(i, widths.length - 1)}`),
    images: [{ data: brandLogo.data, col: 0, row: 0, width: brandLogo.width, height: brandLogo.height, name: 'PlotVolt' }],
  };
}

const sheetOf = (name, footer, widths, titleRow, extra) => ({
  name, footer, landscape: true, fitWidth: true, printTitles: [titleRow, titleRow], columns: widths.map((width) => ({ width })), ...extra,
});

const DC_WIDTHS = [14, 11, 11, 13, 13, 15, 12, 12, 14, 40];
const DC_COL = { positive: 3, negative: 4, extension: 5, jumpers: 6, jumperMetres: 7, total: 8 };
const LENGTHS = ['positive', 'negative', 'extension', 'jumperMetres'];

function dcSheet(schedule, names, lines, footer) {
  const { rows, merges, images } = header(t('ly.el.xlsx.dcTitle'), lines, DC_WIDTHS);
  const headRow = rows.length;
  rows.push(head(['inverter', 'string', 'modules', 'positive', 'negative', 'extension', 'jumpersPcs', 'jumpersM', 'dcTotal', 'status']));
  const start = rows.length;
  const groups = new Map();
  for (const item of [...schedule.strings].sort((a, b) => (a.inverter ?? Infinity) - (b.inverter ?? Infinity) || a.string - b.string)) {
    if (!groups.has(item.inverter)) groups.set(item.inverter, { inverter: item.inverter, items: [] });
    groups.get(item.inverter).items.push(item);
  }
  const valueOf = (item, key) => (key === 'jumperMetres' && !item.jumpers ? null : num(item[key]));
  const metres = (items) => Object.fromEntries(LENGTHS.map((key) => [key, sum(items.map((item) => valueOf(item, key)))]));
  const totals = (kind, items, values, formula) => {
    const at = (col, v, format = 'm') => cell(v, formula(col), cellStyle(kind, format));
    return [
      at(2, sum(items.map(({ modules }) => modules)), 'int'),
      at(DC_COL.positive, values.positive), at(DC_COL.negative, values.negative), at(DC_COL.extension, values.extension),
      at(DC_COL.jumpers, sum(items.map(({ jumpers }) => jumpers)), 'int'), at(DC_COL.jumperMetres, values.jumperMetres),
      at(DC_COL.total, sum(Object.values(values))), blank(kind),
    ];
  };
  for (const group of groups.values()) {
    const { inverter, items } = group, first = rows.length;
    items.forEach((item, i) => {
      const kind = zebra(i), r = rows.length + 1, values = metres([item]);
      rows.push([
        { v: names.inverter(inverter), s: cellStyle(kind, 'center') },
        { v: names.string(item.string), s: cellStyle(kind, 'center') },
        { v: item.modules, s: cellStyle(kind, 'int') },
        ...['positive', 'negative', 'extension'].map((key) => ({ v: values[key], s: cellStyle(kind, 'm') })),
        { v: item.jumpers, s: cellStyle(kind, 'int') }, { v: values.jumperMetres, s: cellStyle(kind, 'm') },
        cell(sum(Object.values(values)), `D${r}+E${r}+F${r}+H${r}`, cellStyle(kind, 'm', { bold: true })),
        { v: dcStatus(item), s: statusStyle(kind, dcOk(item)) },
      ]);
    });
    const last = rows.length - 1;
    Object.assign(group, { row: rows.length, metres: metres(items) });
    rows.push([
      { v: names.inverter(inverter), s: cellStyle('sub', 'center') }, { v: t('ly.el.xlsx.subtotal'), s: cellStyle('sub', 'center') },
      ...totals('sub', items, group.metres, (col) => `SUM(${range(col, first, last)})`),
    ]);
  }
  const end = rows.length - 1, totalRow = rows.length, all = metres(schedule.strings);
  rows.push({ cells: [
    { v: t('ly.el.xlsx.total'), s: cellStyle('total') }, blank('total'),
    ...totals('total', schedule.strings, all, (col) => `SUMIF(${absRange(1, start, end)},"STR *",${absRange(col, start, end)})`),
  ], height: 20 });
  merges.push(`A${totalRow + 1}:B${totalRow + 1}`);
  const name = t('ly.el.xlsx.sheet.dc');
  return {
    name, groups, totalRow,
    sheet: sheetOf(name, footer, DC_WIDTHS, headRow, {
      freeze: { rows: headRow + 1 }, autoFilter: `A${headRow + 1}:J${end + 1}`, merges, images, rows,
    }),
  };
}

const AC_WIDTHS = [16, 20, 24, 13, 14, 15, 14, 14, 40];
const AC_TOTAL = 7;

function acSheet(schedule, names, lines, footer) {
  const { rows, merges, images } = header(t('ly.el.xlsx.acTitle'), lines, AC_WIDTHS);
  const headRow = rows.length;
  rows.push(head(['from', 'to', 'type', 'route', 'vertical', 'term', 'slack', 'acTotal', 'status']));
  const first = rows.length, rowOf = new Map();
  const parts = ['route', 'vertical', 'term', 'slack'];
  [...schedule.ac].sort((a, b) => a.inverter - b.inverter).forEach((row, i) => {
    const kind = zebra(i), r = rows.length + 1, total = num(row.total);
    rowOf.set(row.inverter, rows.length);
    rows.push([
      { v: names.inverter(row.inverter), s: cellStyle(kind, 'center') }, { v: names.destination(row), s: cellStyle(kind) },
      { v: (total !== null && schedule.settings.acType) || '—', s: cellStyle(kind) },
      ...parts.map((key) => ({ v: num(row[key]), s: cellStyle(kind, 'm') })),
      cell(total, `D${r}+E${r}+F${r}+G${r}`, cellStyle(kind, 'm', { bold: true })),
      { v: inverterStatus(row), s: statusStyle(kind, inverterOk(row)) },
    ]);
  });
  const end = rows.length - 1, totalRow = rows.length;
  rows.push({ cells: [
    { v: t('ly.el.xlsx.total'), s: cellStyle('total') }, blank('total'), blank('total'),
    ...[...parts, 'total'].map((key, i) => cell(sum(schedule.ac.map((row) => row[key])), `SUM(${range(3 + i, first, end)})`, cellStyle('total', 'm'))),
    blank('total'),
  ], height: 20 });
  const name = t('ly.el.xlsx.sheet.ac');
  return {
    name, rowOf, totalRow,
    sheet: sheetOf(name, footer, AC_WIDTHS, headRow, {
      freeze: { rows: headRow + 1 }, autoFilter: `A${headRow + 1}:I${end + 1}`, merges, images, rows,
    }),
  };
}

const SUMMARY_WIDTHS = [34, 24, 11, 13, 17, 20, 13, 46];
const DC_ITEMS = { dcPos: 'positive', dcNeg: 'negative', extension: 'extension', jumper: 'jumperMetres' };

function summaryLines(schedule, project, place) {
  const { lead, trench } = schedule.settings, short = numberFormat(0, 2);
  const count = (key, n) => `${t(`ly.el.xlsx.${key}`)}: ${n}`;
  const facts = [
    Number.isFinite(project.kwp) && `${short.format(project.kwp)} kWp`,
    count('inverters', schedule.inverters.length), count('strings', schedule.strings.length),
  ];
  const inputs = [`${t('ly.el.xlsx.a.lead')}: ${short.format(lead)} m`, `${t('ly.el.xlsx.a.trench')}: ${short.format(trench)} m`];
  const flagged = schedule.strings.filter((item) => !dcOk(item)).length;
  const without = (status) => schedule.ac.filter((row) => row.status === status).length;
  const warnings = [['flagged', flagged], ...['ac-missing', 'no-destination'].map((status) => [`inv.${status}`, without(status)])]
    .filter(([, n]) => n).map(([key, n]) => count(key, n));
  return [
    ...place, { v: facts.filter(Boolean).join(' · '), s: S.line }, { v: inputs.join(' · '), s: S.line },
    ...(warnings.length ? [{ v: warnings.join(' · '), s: S.warn }] : []),
  ];
}

function summarySheet(schedule, names, project, place, dc, ac, footer) {
  const { rows, merges, images } = header(t('ly.el.xlsx.title'), summaryLines(schedule, project, place), SUMMARY_WIDTHS);
  const { reserve } = schedule.settings;
  const purchase = head(['item', 'type', 'colour', 'pieces', 'installed', 'order'], { r: numberFormat(0, 2).format(reserve) });
  const lines = schedule.purchase.filter(({ installed }) => installed > 1e-9);
  let i = 0;
  const lineRow = (line) => {
    const kind = zebra(i++), r = rows.length + 1, trench = line.item === 'trench';
    const source = trench ? null : line.item === 'ac' ? outside(ac.name, ac.totalRow, AC_TOTAL) : outside(dc.name, dc.totalRow, DC_COL[DC_ITEMS[line.item]]);
    rows.push([
      { v: t(`ly.el.xlsx.item.${line.item}`), s: cellStyle(kind) },
      { v: line.type || '—', s: cellStyle(kind) },
      { v: line.colour ? t(`ly.el.xlsx.colour.${line.colour}`) : '—', s: cellStyle(kind, 'center') },
      { v: line.pieces, s: cellStyle(kind, 'int') },
      cell(line.installed, source, cellStyle(kind, 'm')),
      trench ? { v: null, s: cellStyle(kind, 'int') } : cell(line.order, `ROUNDUP(ROUND(E${r}*(1+${reserve}%),6),0)`, cellStyle(kind, 'int', { bold: true })),
    ]);
  };
  const section = (label, own) => {
    if (!own.length) return;
    const first = rows.length;
    own.forEach(lineRow);
    const last = rows.length - 1;
    const total = (col, key, format) => cell(sum(own.map((line) => line[key])), `SUM(${range(col, first, last)})`, cellStyle('total', format));
    rows.push([{ v: t(label), s: cellStyle('total') }, blank('total'), blank('total'), blank('total'), total(4, 'installed', 'm'), total(5, 'order', 'int')]);
  };
  if (lines.length) {
    rows.push(purchase);
    section('ly.el.xlsx.sumDc', lines.filter(({ item }) => item in DC_ITEMS));
    section('ly.el.xlsx.sumAc', lines.filter(({ item }) => item === 'ac'));
    lines.filter(({ item }) => item === 'trench').forEach(lineRow);
    rows.push({ cells: [], height: 10 });
  }

  const headRow = rows.length;
  rows.push(head(['inverter', 'acTo', 'strings', 'positive', 'negative', 'extJump', 'ac', 'status']));
  const first = rows.length;
  const placed = new Set(schedule.inverters.map(({ inverter }) => inverter));
  const entries = [...schedule.inverters.map(({ inverter }) => inverter), ...[...(dc?.groups.keys() || [])].filter((id) => !placed.has(id))];
  const acOf = new Map(schedule.ac.map((row) => [row.inverter, row]));
  const columns = { strings: [], positive: [], negative: [], extJump: [], ac: [] };
  entries.forEach((id, k) => {
    const kind = zebra(k), route = acOf.get(id), group = dc?.groups.get(id), own = group?.metres || {};
    const flagged = (group?.items || []).filter((item) => !dcOk(item)).length;
    const remarks = [route && !inverterOk(route) && inverterStatus(route), flagged && `${t('ly.el.xlsx.flagged')}: ${flagged}`].filter(Boolean);
    const from = (keys) => cell(sum(keys.map((key) => own[key])),
      keys.filter((key) => Number.isFinite(own[key])).map((key) => outside(dc.name, group.row, DC_COL[key])).join('+'), cellStyle(kind, 'm'));
    const values = {
      strings: { v: group?.items.length || 0, s: cellStyle(kind, 'int') },
      positive: from(['positive']), negative: from(['negative']), extJump: from(['extension', 'jumperMetres']),
      ac: cell(num(route?.total), ac && outside(ac.name, ac.rowOf.get(id), AC_TOTAL), cellStyle(kind, 'm')),
    };
    for (const key of Object.keys(columns)) columns[key].push(values[key].v);
    rows.push([
      { v: names.inverter(id), s: cellStyle(kind, 'center') }, { v: route ? names.destination(route) : '—', s: cellStyle(kind) },
      ...Object.values(values), { v: remarks.join(' · ') || t('ly.el.xlsx.ok'), s: statusStyle(kind, !remarks.length) },
    ]);
  });
  const last = rows.length - 1;
  if (entries.length) {
    rows.push([
      { v: t('ly.el.xlsx.total'), s: cellStyle('total') }, blank('total'),
      ...Object.entries(columns).map(([key, values], c) => cell(sum(values), `SUM(${range(2 + c, first, last)})`, cellStyle('total', key === 'strings' ? 'int' : 'm'))),
      blank('total'),
    ]);
  }
  return sheetOf(t('ly.el.xlsx.sheet.summary'), footer, SUMMARY_WIDTHS, headRow, { gridLines: false, merges, images, rows });
}

const dayText = (d) => [d.getDate(), d.getMonth() + 1, d.getFullYear()].map((n) => String(n).padStart(2, '0')).join('/');

export function cableReportWorkbook(solution, project = {}) {
  const schedule = solution.schedule || cableSchedule({ solution });
  const names = namesOf(solution);
  const date = project.date || new Date();
  const title = t('ly.el.xlsx.title');
  const footer = `&L&8${footerText(project.name ? `${title} · ${project.name}` : title)}&R&8&P / &N`;
  const place = [{ v: [project.name, dayText(date)].filter(Boolean).join(' · '), s: S.line }];
  const dc = schedule.strings.length ? dcSheet(schedule, names, place, footer) : null;
  const ac = schedule.ac.some(({ total }) => Number.isFinite(total)) ? acSheet(schedule, names, place, footer) : null;
  const summary = summarySheet(schedule, names, project, place, dc, ac, footer);
  return { title, creator: 'PlotVolt', date, sheets: [summary, dc?.sheet, ac?.sheet].filter(Boolean) };
}

export const cableReportXlsx = (solution, project) => buildXlsx(cableReportWorkbook(solution, project));
