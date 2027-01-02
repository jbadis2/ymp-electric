import { t } from '../../i18n.js?v=__BUILD__';
import { buildXlsx } from '../layout/xlsx.js?v=__BUILD__';
import { brandLogo } from '../layout/brand-logo.js?v=__BUILD__';

const C = { lime: 'C8F03C', edge: 'A9CF1F', ink: '141814', ink2: '4B5249', line: 'C9CEC3', zebra: 'F4F5F2', ok: '3F6212', bad: 'A11D1D', badFill: 'FBEAEA' };
const box = { border: 'thin', borderColor: C.line, v: 'center' };
const WIDTHS = [26, 14, 14, 14, 14, 16];
const ROWS_TOP = 4;

function sheet(name, part, project) {
  const line = (v, s) => ({ v, s });
  const info = [
    line(name, { bold: true, size: 16, color: C.ink, v: 'center' }),
    line([project.name, project.day].filter(Boolean).join(' · '), { size: 10, color: C.ink2, v: 'center' }),
    line(`${t('cb.x.size')}: ${part.size} · ${part.type} · ${t('cb.x.limit')}: ${part.limit}`, { size: 11, bold: true, color: C.ink, v: 'center' }),
  ];
  const rows = info.map((cell, i) => ({ cells: [{}, {}, cell], height: i ? 18 : 24 }));
  rows.push({ cells: [], height: 6 });
  rows.push({
    cells: ['cable', 'length', 'amps', 'volts', 'drop', 'ok'].map((key) => ({ v: t(`cb.plan.${key}`), s: { ...box, bold: true, color: C.ink, fill: C.lime, borderColor: C.edge, h: 'center', wrap: true } })),
    height: 30,
  });
  part.list.forEach((item, i) => {
    const s = { ...box, ...(i % 2 && { fill: C.zebra }) };
    rows.push([
      { v: item.name, s }, { v: item.metres, s: { ...s, numFmt: '#,##0.0' } }, { v: item.ib, s: { ...s, numFmt: '0.0' } },
      { v: item.volts, s: { ...s, numFmt: '0.00' } }, { v: item.percent, s: { ...s, numFmt: '0.00' } },
      { v: t(item.ok ? 'cb.plan.good' : 'cb.plan.bad'), s: { ...s, h: 'center', color: item.ok ? C.ok : C.bad, ...(!item.ok && { fill: C.badFill }) } },
    ]);
  });
  const first = ROWS_TOP + 2, last = first + part.list.length - 1;
  const total = { ...box, bold: true, fill: C.lime, borderColor: C.edge };
  rows.push([
    { v: t('cb.plan.metres'), s: total }, { v: part.metres, f: `SUM(B${first}:B${last})${part.runs > 1 ? `*${part.runs}` : ''}`, s: { ...total, numFmt: '#,##0.0' } },
    ...Array(4).fill({ v: null, s: total }),
  ]);
  return {
    name: part.sheet, landscape: false, fitWidth: true, printTitles: [ROWS_TOP, ROWS_TOP], freeze: { rows: ROWS_TOP + 1 },
    columns: WIDTHS.map((width) => ({ width })), merges: info.map((_, i) => `C${i + 1}:F${i + 1}`), rows,
    images: [{ data: brandLogo.data, col: 0, row: 0, width: brandLogo.width, height: brandLogo.height, name: 'PlotVolt' }],
  };
}

export function cableSizesXlsx(parts, project) {
  return buildXlsx({ title: t('cb.x.title'), creator: 'PlotVolt', sheets: parts.map((part) => sheet(part.title, part, project)) });
}
