import { SYMBOLS, pvDesc } from './symbols.js?v=__BUILD__';
import { symLabel } from './strings.js?v=__BUILD__';
import { TEMPLATE_PAIRS } from './templates.js?v=__BUILD__';
import { getLang } from '../../i18n.js?v=__BUILD__';

const TXT = {
  el: {
    project: 'ΦΩΤΟΒΟΛΤΑΪΚΟΣ ΣΤΑΘΜΟΣ 10 kWp (ΠΑΡΑΔΕΙΓΜΑ)', location: 'ΟΔΟΣ ..., ΔΗΜΟΣ ...',
    title: 'ΜΟΝΟΓΡΑΜΜΙΚΟ ΣΧΕΔΙΟ ΣΥΝΔΕΣΗΣ', emptyTitle: 'ΜΟΝΟΓΡΑΜΜΙΚΟ ΣΧΕΔΙΟ', drawingNo: 'Η-01',
    panel: 'ΠΙΝΑΚΑΣ AC',
    q: 'Διακόπτης-αποζεύκτης DC\n... A / ... V', inv: 'Αντιστροφέας\n... kW 3Φ', q3: 'Αυτόματος διακόπτης\nC ... A 4P',
    f1: 'Διαφορικός\n... A / 30 mA τύπος A', f2: 'Απαγωγός υπερτάσεων\nT2 · Uc 275 V', p1: 'Μετρητής ΔΕΔΔΗΕ\nαμφίδρομος',
    grid: 'ΔΙΚΤΥΟ ΧΤ ΔΕΔΔΗΕ\n3/N ~ 400/230 V 50 Hz',
  },
  en: {
    project: 'PV PLANT 10 kWp (EXAMPLE)', location: 'STREET ..., CITY ...',
    title: 'SINGLE-LINE DIAGRAM OF THE CONNECTION', emptyTitle: 'SINGLE-LINE DIAGRAM', drawingNo: 'E-01',
    panel: 'AC PANEL',
    q: 'DC switch-disconnector\n... A / ... V', inv: 'Inverter\n... kW 3-phase', q3: 'Circuit breaker\nC ... A 4P',
    f1: 'RCD\n... A / 30 mA type A', f2: 'Surge protective device\nT2 · Uc 275 V', p1: 'Utility meter\nbidirectional',
    grid: 'LV GRID\n3/N ~ 400/230 V 50 Hz',
  },
};

export function exampleDoc() {
  const x = TXT[getLang()];
  const el = (id, type, px, py, rot, tag, desc) => ({ id, type, x: px, y: py, rot, tag, desc, labelOffset: null });
  const wire = (id, a, b, kind, cable = {}) => {
    const [ae, ap] = a.split(':');
    const [be, bp] = b.split(':');
    return { id, a: { el: ae, port: ap }, b: { el: be, port: bp }, kind, label: '', cores: '', size: '', cable: '', length: '', ...cable, labelOffset: null };
  };
  const dcCable = { cable: 'H1Z2Z2-K', cores: '2', size: '6' };
  const pv = { modules: 18, strings: 1, show: 2, outputs: 'common', wp: 0, brand: '' };
  const pvText = pvDesc(pv);
  return {
    version: 3,
    lang: getLang(),
    sheet: {
      size: 'A3',
      orient: 'landscape',
      titleBlock: { project: x.project, location: x.location, title: x.title, author: '', date: '', drawingNo: x.drawingNo, rev: '0', scale: '-', sheetNo: '1/1' },
    },
    elements: [
      { id: 'box1', type: 'box', x: 225, y: 105, w: 95, h: 85, text: x.panel, rot: 0 },
      { ...el('pv1', 'pv_string', 95, 110, 270, 'G1', pvText), params: { ...pv } },
      { ...el('pv2', 'pv_string', 95, 170, 270, 'G2', pvText), params: { ...pv } },
      el('q1', 'switch_disc', 150, 110, 270, 'Q1', x.q),
      el('q2', 'switch_disc', 150, 170, 270, 'Q2', x.q),
      { ...el('inv1', 'inverter', 200, 140, 270, 'T1', x.inv), params: { mppt: 2 } },
      el('q3', 'breaker', 250, 140, 270, 'Q3', x.q3),
      el('n1', 'node', 270, 140, 0, '', ''),
      el('f1', 'rcd', 295, 140, 270, 'F1', x.f1),
      el('f2', 'spd', 270, 165, 0, 'F2', x.f2),
      el('p1', 'meter_bi', 340, 140, 270, 'P1', x.p1),
      el('g1', 'grid', 385, 140, 90, '', x.grid),
    ],
    wires: [
      wire('w1', 'pv1:out', 'q1:a', 'dc', dcCable),
      wire('w2', 'pv2:out', 'q2:a', 'dc', dcCable),
      wire('w3', 'q1:b', 'inv1:dc2', 'dc'),
      wire('w4', 'q2:b', 'inv1:dc1', 'dc'),
      wire('w5', 'inv1:ac', 'q3:a', 'ac', { cores: '5', size: '6' }),
      wire('w6', 'q3:b', 'n1:n', 'ac'),
      wire('w7', 'n1:n', 'f1:a', 'ac'),
      wire('w8', 'n1:n', 'f2:a', 'ac'),
      wire('w9', 'f1:b', 'p1:a', 'ac'),
      wire('w10', 'p1:b', 'g1:a', 'ac', { cable: 'NYY', cores: '5', size: '16' }),
    ],
  };
}

export function emptyDoc() {
  const x = TXT[getLang()];
  const d = exampleDoc();
  d.elements = [];
  d.wires = [];
  d.sheet.titleBlock = { project: '', location: '', title: x.emptyTitle, author: '', date: '', drawingNo: '', rev: '0', scale: '-', sheetNo: '1/1' };
  return d;
}

const PAIRS = [...Object.keys(TXT.en).filter((key) => key !== 'drawingNo').map((key) => ({ el: TXT.el[key], en: TXT.en[key] })),
  { el: 'ΠΙΝΑΚΑΣ', en: 'PANEL' }, { el: 'Κείμενο', en: 'Text' }];
export function localTexts(doc) {
  const to = getLang();
  if (doc.lang === to) return doc;
  const from = to === 'en' ? 'el' : 'en', written = new Map([...TEMPLATE_PAIRS, ...PAIRS].map((pair) => [pair[from], pair[to]]));
  const known = (text) => written.get(text) ?? text;
  for (const e of doc.elements) {
    if (typeof e.text === 'string') e.text = known(e.text);
    if (typeof e.desc !== 'string') continue;
    if (SYMBOLS[e.type]?.autoDesc) { e.desc = pvDesc(e.params); continue; }
    const [first, ...rest] = known(e.desc).split('\n');
    e.desc = [SYMBOLS[e.type] && first === symLabel(e.type, from) ? symLabel(e.type, to) : first, ...rest].join('\n');
  }
  const block = doc.sheet?.titleBlock;
  for (const key of Object.keys(block || {})) if (key !== 'drawingNo') block[key] = known(block[key]);
  doc.lang = to;
  return doc;
}
