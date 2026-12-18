/**
 * PV Layout — the cable report: an Excel workbook built from the electrical
 * solution, in the current UI language. Sheets: summary, DC strings (grouped
 * by inverter with subtotals) and AC. Totals are live formulas with cached values.
 * The DC totals are the cable to buy: the module leads are shown for
 * information only.
 */
import { LOCALES, getLang, t } from '../../i18n.js?v=__BUILD__';
import { buildXlsx, cellRef, footerText, sheetRef } from './xlsx.js?v=__BUILD__';
import { substationSheet } from './substation-report.js?v=__BUILD__';

// YMP palette: lime brand (--brand-lime) with the ink greys of styles.css.
const C = {
  lime: 'C8F03C', limeSoft: 'EFF9CF', limeEdge: 'A9CF1F', ink: '141814', ink2: '4B5249', ink3: '7B8378',
  line: 'C9CEC3', zebra: 'F4F5F2', ok: '3F6212', warn: 'A11D1D', warnFill: 'FBEAEA',
};
const NUM = { m: '#,##0.0', int: '#,##0', kwp: '#,##0.00', date: 'dd/mm/yyyy' };

const box = { border: 'thin', borderColor: C.line, v: 'center' };
const ROW = {
  data: {}, zebra: { fill: C.zebra },
  sub: { fill: C.limeSoft, bold: true },
  total: { fill: C.lime, bold: true, color: C.ink, border: { top: 'medium', bottom: 'thin', left: 'thin', right: 'thin' }, borderColor: C.limeEdge },
};
const FORMAT = { text: {}, center: { h: 'center' }, m: { numFmt: NUM.m }, int: { numFmt: NUM.int } };
const S = {
  title: { bold: true, size: 16, color: C.ink, v: 'center' },
  subtitle: { size: 10, color: C.ink3, v: 'center' },
  head: { ...box, bold: true, color: C.ink, fill: C.lime, borderColor: C.limeEdge, h: 'center', wrap: true },
  label: { ...box, color: C.ink2, fill: C.zebra },
};
/** A table cell style: row kind (data, zebra, sub, total) × format (text, center, m, int). */
const cellStyle = (kind, format = 'text', extra = {}) => ({ ...box, ...FORMAT[format], ...ROW[kind], ...extra });
const statusStyle = (kind, ok) => cellStyle(kind, 'text', { h: 'left', indent: 1, ...(ok ? { color: C.ok } : { color: C.warn, fill: C.warnFill }) });

const DC_ISSUES = ['incomplete', 'no-inverter', 'lead-too-short', 'manual-unrouted', 'outside-site'];
const AC_ISSUES = ['unplaced', 'no-outlet', 'no-trench', 'off-network', 'disconnected'];
const issueText = (net, known, code) => t(known.includes(code) ? `ly.el.xlsx.${net}.${code}` : 'ly.el.xlsx.check');
const dcStatus = (issues) => (issues.length ? issues.map((code) => issueText('dc', DC_ISSUES, code)).join(', ') : t('ly.el.xlsx.ok'));
const acStatus = (issue) => (issue ? issueText('ac', AC_ISSUES, issue) : t('ly.el.xlsx.ok'));

const inverterId = (solution, inverter) => inverter == null ? '—' : solution.inverterById?.get(inverter)?.name || `INV-${inverter + 1}`;
const reportNote = (solution) => t(solution.manual ? 'ly.el.xlsx.noteManual' : 'ly.el.xlsx.note');
const sum = (values) => values.reduce((total, v) => total + (Number.isFinite(v) ? v : 0), 0);
const range = (col, first, last) => `${cellRef(first, col)}:${cellRef(last, col)}`;
/** "3.116 / 3.120": placed / expected modules, grouped in the UI locale. */
const moduleCount = (routes) => {
  const format = new Intl.NumberFormat(LOCALES[getLang()]).format;
  return `${format(sum(routes.map(({ placed }) => placed)))} / ${format(sum(routes.map(({ expected }) => expected)))}`;
};

// DC length columns E–J: module leads (not bought), extensions, return, +, −, DC to buy.
const LENGTHS = ['links', 'extension', 'return', 'positive', 'negative', 'total'];
const FIRST_LENGTH_COL = 4;
const TOTAL_COL = FIRST_LENGTH_COL + LENGTHS.indexOf('total');

/** The lengths shown for a DC string; blank when the route cannot be trusted (as in the CSV). */
function dcLengths({ issues, lengths, metres, mode }) {
  const incomplete = issues.includes('incomplete');
  const noInverter = incomplete || issues.includes('no-inverter');
  return {
    links: incomplete ? null : lengths.links,
    // manual strings: the cable between joined tables, blank where there is none
    extension: incomplete ? null : lengths.extension ?? (mode === 'manual' ? null : 0),
    return: noInverter || mode === 'manual' ? null : lengths.return ?? 0,
    positive: noInverter ? null : lengths.positive,
    negative: noInverter ? null : lengths.negative,
    total: incomplete || (noInverter && mode !== 'manual') ? null : metres,
  };
}
/** Module leads: shown in grey, they are not part of the cable to buy. */
const leadStyle = (kind, format) => cellStyle(kind, format, { color: C.ink3, italic: true });

/** Column sums of DC lengths; null where no string has a value. */
function lengthTotals(routes) {
  const values = routes.map(dcLengths);
  return Object.fromEntries(LENGTHS.map((key) => {
    const column = values.map((v) => v[key]).filter((v) => v !== null);
    return [key, column.length ? sum(column) : null];
  }));
}

function groupByInverter(dc) {
  const groups = new Map();
  for (const route of [...dc].sort((a, b) => a.inverter - b.inverter || a.string - b.string)) {
    if (!groups.has(route.inverter)) groups.set(route.inverter, []);
    groups.get(route.inverter).push(route);
  }
  return groups;
}

/** A SUBTOTAL(9, …) sum: it skips the rows hidden by the filter and the nested subtotals. */
const subtotalCell = (kind, col, first, last, value) => (value === null || last < first
  ? { v: value, s: cellStyle(kind, 'm') }
  : { v: value, f: `SUBTOTAL(9,${range(col, first, last)})`, s: cellStyle(kind, 'm') });

/* ── DC strings ────────────────────────────────────────────────────── */

function dcSheet(solution, name, footer) {
  const header = ['inverter', 'string', 'mode', 'placed', ...LENGTHS, 'status']
    .map((key) => ({ v: t(`ly.el.xlsx.col.${key}`), s: S.head }));
  const title = [{ v: t('ly.el.xlsx.dcTitle'), s: S.title }, {}, {}, {}, {}, { v: reportNote(solution), s: { ...S.subtitle, h: 'right', wrap: true } }];
  const rows = [{ cells: title, height: 28 }, { cells: header, height: 46 }];
  const subtotals = new Map();
  for (const [inverter, routes] of groupByInverter(solution.dc)) {
    const first = rows.length;
    routes.forEach((route, i) => {
      const kind = i % 2 ? 'zebra' : 'data';
      const values = dcLengths(route);
      rows.push([
        { v: inverterId(solution, inverter), s: cellStyle(kind, 'center') },
        { v: `STR ${route.string + 1}`, s: cellStyle(kind, 'center') },
        { v: t(route.mode === 'manual' ? 'ly.el.xlsx.manual' : route.mode === 'leapfrog' ? 'ly.el.xlsx.leapfrog' : 'ly.el.chain'), s: cellStyle(kind) },
        { v: `${route.placed} / ${route.expected}`, s: cellStyle(kind, 'center') },
        ...LENGTHS.map((key) => ({
          v: values[key], s: key === 'links' ? leadStyle(kind, 'm') : cellStyle(kind, 'm', key === 'total' ? { bold: true } : {}),
        })),
        { v: dcStatus(route.issues), s: statusStyle(kind, !route.issues.length) },
      ]);
    });
    const last = rows.length - 1;
    const totals = lengthTotals(routes);
    subtotals.set(inverter, { row: rows.length, totals, routes });
    rows.push([
      { v: inverterId(solution, inverter), s: cellStyle('sub', 'center') },
      { v: t('ly.el.xlsx.subtotal'), s: cellStyle('sub', 'center') },
      { s: cellStyle('sub') },
      { v: moduleCount(routes), s: cellStyle('sub', 'center') },
      ...LENGTHS.map((key, i) => subtotalCell('sub', FIRST_LENGTH_COL + i, first, last, totals[key])),
      { s: cellStyle('sub') },
    ]);
  }
  const filterEnd = rows.length - 1;
  const totals = lengthTotals(solution.dc);
  rows.push({ cells: [], height: 6 });
  const totalRow = rows.length;
  rows.push({ cells: [
    { v: t('ly.el.xlsx.total'), s: cellStyle('total') }, { s: cellStyle('total') }, { s: cellStyle('total') },
    { v: moduleCount(solution.dc), s: cellStyle('total', 'center') },
    ...LENGTHS.map((key, i) => subtotalCell('total', FIRST_LENGTH_COL + i, 2, filterEnd, totals[key])),
    { s: cellStyle('total') },
  ], height: 20 });
  return {
    sheet: {
      name, footer, landscape: true, freeze: { rows: 2 }, printTitles: [0, 1],
      columns: [11, 9, 13, 16, 14, 13, 12, 11, 11, 14, 32].map((width) => ({ width })),
      merges: ['A1:E1', 'F1:K1', `A${totalRow + 1}:C${totalRow + 1}`],
      autoFilter: `A2:K${filterEnd + 1}`,
      rows,
    },
    subtotals, totalRow, totals,
  };
}

/* ── AC ────────────────────────────────────────────────────────────── */

function acSheet(solution, name, footer) {
  const header = ['inverter', 'length', 'status'].map((key) => ({ v: t(`ly.el.xlsx.col.${key}`), s: S.head }));
  const rows = [{ cells: [{ v: t('ly.el.xlsx.acTitle'), s: S.title }], height: 28 }, { cells: header, height: 22 }];
  const byInverter = new Map();
  [...solution.ac].sort((a, b) => a.inverter - b.inverter).forEach((route, i) => {
    const kind = i % 2 ? 'zebra' : 'data';
    byInverter.set(route.inverter, { row: rows.length, metres: route.issue ? null : route.metres });
    rows.push([
      { v: inverterId(solution, route.inverter), s: cellStyle(kind, 'center') },
      { v: route.issue ? null : route.metres, s: cellStyle(kind, 'm', { bold: true }) },
      { v: acStatus(route.issue), s: statusStyle(kind, !route.issue) },
    ]);
  });
  const filterEnd = rows.length - 1;
  const total = sum([...byInverter.values()].map(({ metres }) => metres));
  rows.push({ cells: [], height: 6 });
  const totalRow = rows.length;
  rows.push({ cells: [
    { v: t('ly.el.xlsx.total'), s: cellStyle('total') },
    subtotalCell('total', 1, 2, filterEnd, total),
    { s: cellStyle('total') },
  ], height: 20 });
  return {
    sheet: {
      name, footer, landscape: true, freeze: { rows: 2 }, printTitles: [0, 1],
      columns: [14, 14, 40].map((width) => ({ width })),
      merges: ['A1:C1'], autoFilter: `A2:C${filterEnd + 1}`, rows,
    },
    byInverter, totalRow, total,
  };
}

/* ── summary ───────────────────────────────────────────────────────── */

function summarySheet(solution, project, dc, ac, footer) {
  const ref = (sheet, col, row) => `${sheetRef(sheet)}!${cellRef(row, col)}`;
  const rows = [
    { cells: [{ v: t('ly.el.xlsx.title'), s: S.title }], height: 30 },
    { cells: project.name ? [{ v: project.name, s: S.subtitle }] : [], height: project.name ? 18 : 8 },
    { cells: [], height: 8 },
  ];
  const merges = ['A1:E1', 'A2:E2'];
  const value = (format, extra = {}) => cellStyle('data', format, { h: 'left', bold: true, ...extra });
  const info = (label, cell) => {
    merges.push(`B${rows.length + 1}:C${rows.length + 1}`);
    rows.push([{ v: t(label), s: S.label }, cell, { s: value('text') }]);
  };
  info('ly.el.xlsx.date', { v: project.date, s: value('text', { numFmt: NUM.date }) });
  if (Number.isFinite(project.modules)) info('ly.el.xlsx.modules', { v: project.modules, s: value('int') });
  if (Number.isFinite(project.wp)) info('ly.el.xlsx.moduleWp', { v: project.wp, s: value('int') });
  if (Number.isFinite(project.kwp)) info('ly.el.xlsx.kwp', { v: project.kwp, s: value('text', { numFmt: NUM.kwp }) });
  const inverters = [...new Set([...solution.inverters, ...solution.dc, ...solution.ac]
    .map(({ inverter }) => inverter).filter(Number.isInteger))].sort((a, b) => a - b);
  info('ly.el.xlsx.inverters', { v: inverters.length, s: value('int') });
  info('ly.el.xlsx.strings', { v: solution.dc.length, s: value('int') });
  const flagged = solution.dc.filter(({ issues }) => issues.length).length;
  info('ly.el.xlsx.flagged', { v: flagged, s: value('int', flagged ? { color: C.warn } : {}) });

  // cable totals, linked to the grand total rows of the other sheets
  rows.push({ cells: [], height: 10 });
  rows.push({ cells: [{ v: t('ly.el.xlsx.cable'), s: { ...S.head, h: 'left' } }, { v: t('ly.el.xlsx.col.length'), s: S.head }], height: 22 });
  const lengthRow = (label, style, cached, formula) => rows.push([
    { v: t(label), s: style('text') }, { v: cached ?? 0, f: formula, s: style('m') },
  ]);
  LENGTHS.slice(0, -1).forEach((key, i) => lengthRow(
    `ly.el.xlsx.${key}`, (format) => (key === 'links' ? leadStyle : cellStyle)(i % 2 ? 'zebra' : 'data', format),
    dc.totals[key], ref(dc.sheet.name, FIRST_LENGTH_COL + i, dc.totalRow),
  ));
  lengthRow('ly.el.xlsx.dcTotal', (format) => cellStyle('sub', format), dc.totals.total, ref(dc.sheet.name, TOTAL_COL, dc.totalRow));
  lengthRow('ly.el.xlsx.acTotal', (format) => cellStyle('sub', format), ac.total, ref(ac.sheet.name, 1, ac.totalRow));
  merges.push(`A${rows.length + 1}:E${rows.length + 1}`);
  rows.push({ cells: [{ v: reportNote(solution), s: S.subtitle }], height: 18 });

  // per inverter
  rows.push({ cells: [], height: 10 });
  rows.push({ cells: ['inverter', 'strings', 'modules', 'dc', 'ac'].map((key) => ({ v: t(`ly.el.xlsx.col.${key}`), s: S.head })), height: 22 });
  const first = rows.length;
  inverters.forEach((inverter, i) => {
    const kind = i % 2 ? 'zebra' : 'data';
    const group = dc.subtotals.get(inverter);
    const acRoute = ac.byInverter.get(inverter);
    rows.push([
      { v: inverterId(solution, inverter), s: cellStyle(kind, 'center') },
      { v: group?.routes.length ?? 0, s: cellStyle(kind, 'int') },
      { v: sum(group?.routes.map(({ placed }) => placed) || []), s: cellStyle(kind, 'int') },
      group && group.totals.total !== null ? { v: group.totals.total, f: ref(dc.sheet.name, TOTAL_COL, group.row), s: cellStyle(kind, 'm') } : { s: cellStyle(kind, 'm') },
      acRoute?.metres != null ? { v: acRoute.metres, f: ref(ac.sheet.name, 1, acRoute.row), s: cellStyle(kind, 'm') } : { s: cellStyle(kind, 'm') },
    ]);
  });
  const last = rows.length - 1;
  const column = (col, format, cached) => ({ v: cached, f: last >= first ? `SUM(${range(col, first, last)})` : undefined, s: cellStyle('total', format) });
  const groups = [...dc.subtotals.values()];
  rows.push({ cells: [
    { v: t('ly.el.xlsx.total'), s: cellStyle('total') },
    column(1, 'int', solution.dc.length),
    column(2, 'int', sum(solution.dc.map(({ placed }) => placed))),
    column(3, 'm', sum(groups.map(({ totals }) => totals.total))),
    column(4, 'm', ac.total),
  ], height: 20 });

  return {
    name: t('ly.el.xlsx.sheet.summary'), footer, landscape: true, gridLines: false,
    columns: [34, 13, 13, 14, 14].map((width) => ({ width })), merges, rows,
  };
}

/* ── workbook ──────────────────────────────────────────────────────── */

/**
 * solution: the electrical solution (dc, ac, inverters).
 * project: { name, modules, wp, kwp, date, substations } — any of them may be missing.
 */
export function cableReportWorkbook(solution, project = {}) {
  const date = project.date || new Date();
  const title = t('ly.el.xlsx.title');
  const footer = `&L&8${footerText(project.name ? `${title} · ${project.name}` : title)}&R&8&P / &N`;
  const dc = dcSheet(solution, t('ly.el.xlsx.sheet.dc'), footer);
  const ac = acSheet(solution, t('ly.el.xlsx.sheet.ac'), footer);
  const summary = summarySheet(solution, { ...project, date }, dc, ac, footer);
  const stations = substationSheet(project.substations, footer);
  return { title, creator: 'YMP Electric', date, sheets: [summary, dc.sheet, ac.sheet, ...(stations ? [stations] : [])] };
}

export const cableReportXlsx = (solution, project) => buildXlsx(cableReportWorkbook(solution, project));
