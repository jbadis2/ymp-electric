/**
 * PV Layout — the "Substations" sheet of the cable report: each station with its
 * rating, size, inverters, their AC and DC power and the loading; red where the
 * inverters exceed the rating.
 */
import { t } from '../../i18n.js?v=__BUILD__';

const C = { lime: 'C8F03C', limeEdge: 'A9CF1F', ink: '141814', ink3: '7B8378', line: 'C9CEC3', zebra: 'F4F5F2', ok: '3F6212', warn: 'A11D1D', warnFill: 'FBEAEA' };
const box = { border: 'thin', borderColor: C.line, v: 'center' };
const head = { ...box, bold: true, color: C.ink, fill: C.lime, borderColor: C.limeEdge, h: 'center', wrap: true };
const cell = (i, extra = {}) => ({ ...box, ...(i % 2 ? { fill: C.zebra } : {}), ...extra });
const total = { ...box, bold: true, fill: C.lime, borderColor: C.limeEdge };

/**
 * rows: [{ id, name, kva, length, width, height, inverters: [names], ac, dc, estimated, over }]
 * cable: Map station id → { metres, missing }: the AC cable of its inverters, from the cable schedule.
 * Returns the sheet for buildXlsx, or null without substations.
 */
export function substationSheet(rows, footer = '', cable = new Map()) {
  if (!rows?.length) return null;
  const keys = ['name', 'kva', 'length', 'width', 'height', 'count', 'inverters', 'ac', 'dc', 'loading', 'acCable', 'noRoute', 'status'];
  const sheetRows = [
    { cells: [{ v: t('ly.ss.xlsx.title'), s: { bold: true, size: 16, color: C.ink, v: 'center' } }], height: 28 },
    { cells: keys.map((key) => ({ v: t(key === 'height' ? 'ly.st.x.height' : `ly.ss.xlsx.col.${key}`), s: head })), height: 32 },
  ];
  const cableOf = (row) => cable.get(row.id) || { metres: 0, missing: 0 };
  rows.forEach((row, i) => {
    const r = sheetRows.length + 1, { metres, missing } = cableOf(row);
    const status = row.over ? t('ly.ss.over') : row.estimated ? t('ly.ss.xlsx.estimated') : t('ly.ss.xlsx.ok');
    sheetRows.push([
      { v: row.name, s: cell(i, { bold: true }) },
      { v: row.kva, s: cell(i, { numFmt: '#,##0' }) },
      { v: row.length, s: cell(i, { numFmt: '0.0#' }) },
      { v: row.width, s: cell(i, { numFmt: '0.0#' }) },
      { v: row.height, s: cell(i, { numFmt: '0.0#' }) },
      { v: row.inverters.length, s: cell(i, { numFmt: '#,##0' }) },
      { v: row.inverters.join(', '), s: cell(i, { wrap: true }) },
      { v: Math.round(row.ac * 100) / 100, s: cell(i, { numFmt: '#,##0.0', ...(row.estimated && { italic: true, color: C.ink3 }) }) },
      { v: Math.round(row.dc * 100) / 100, s: cell(i, { numFmt: '#,##0.0' }) },
      { v: row.kva > 0 ? row.ac / row.kva : 0, f: `IF(B${r}>0,H${r}/B${r},0)`, s: cell(i, { numFmt: '0%', ...(row.over && { bold: true, color: C.warn }) }) },
      { v: Math.round(metres * 10) / 10, s: cell(i, { numFmt: '#,##0.0' }) },
      { v: missing, s: cell(i, { numFmt: '#,##0', ...(missing && { bold: true, color: C.warn, fill: C.warnFill }) }) },
      { v: status, s: cell(i, row.over ? { color: C.warn, fill: C.warnFill, bold: true } : { color: row.estimated ? C.ink3 : C.ok }) },
    ]);
  });
  const first = 3, last = sheetRows.length;
  const sum = (col, values, format) => ({ v: values, f: `SUM(${col}${first}:${col}${last})`, s: { ...total, numFmt: format } });
  const add = (pick) => rows.reduce((s, row) => s + pick(row), 0);
  sheetRows.push({ cells: [], height: 6 });
  sheetRows.push({ cells: [
    { v: t('ly.ss.xlsx.total'), s: total },
    sum('B', add((row) => row.kva), '#,##0'), { s: total }, { s: total }, { s: total },
    sum('F', add((row) => row.inverters.length), '#,##0'), { s: total },
    sum('H', add((row) => row.ac), '#,##0.0'),
    sum('I', add((row) => row.dc), '#,##0.0'), { s: total },
    sum('K', Math.round(add((row) => cableOf(row).metres) * 10) / 10, '#,##0.0'),
    sum('L', add((row) => cableOf(row).missing), '#,##0'), { s: total },
  ], height: 20 });
  return {
    name: t('ly.ss.xlsx.sheet'), footer, landscape: true, fitWidth: true, freeze: { rows: 2 }, printTitles: [0, 1],
    columns: [14, 11, 10, 10, 10, 11, 36, 12, 12, 10, 13, 12, 28].map((width) => ({ width })), merges: ['A1:M1'], rows: sheetRows,
  };
}
