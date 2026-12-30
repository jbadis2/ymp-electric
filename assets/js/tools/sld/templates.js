import { inLanguage, getLang } from '../../i18n.js?v=__BUILD__';
import { pvDesc } from './symbols.js?v=__BUILD__';
import { emptyDoc } from './example.js?v=__BUILD__';

const TEXTS = {
  location: ['ΟΔΟΣ ..., ΔΗΜΟΣ ...', 'STREET ..., CITY ...'],
  site: ['ΘΕΣΗ ..., ΔΗΜΟΣ ...', 'SITE ..., MUNICIPALITY ...'],
  gridLV: ['ΔΙΚΤΥΟ ΧΤ ΔΕΔΔΗΕ\n3/N ~ 400/230 V 50 Hz', 'LV GRID\n3/N ~ 400/230 V 50 Hz'],
  dsoMeter: ['Μετρητής ΔΕΔΔΗΕ\nαμφίδρομος', 'Utility meter\nbidirectional'],
  dsoMeterCT: ['Μετρητής ΔΕΔΔΗΕ, αμφίδρομος\nμέσω Μ/Σ έντασης .../5 A', 'Utility meter, bidirectional\nvia current transformers .../5 A'],
  mainQ: ['Γενικός διακόπτης\n... A / ... kA', 'Main circuit breaker\n... A / ... kA'],
  add: ['Διακόπτης διασύνδεσης (ΑΔΔ)\n... A, με κινητήρα', 'Interface circuit breaker\n... A, motor operated'],
  relayLV: ['Προστασία διασύνδεσης\nEN 50549-1\n27 / 59 / 81 / LoM', 'Interface protection\nEN 50549-1\n27 / 59 / 81 / LoM'],
  mccb: ['MCCB ... A\n... kA', 'MCCB ... A\n... kA'],
  mcb: ['MCB\nC ... A', 'MCB\nC ... A'],
  spdAC: ['Απαγωγός υπερτάσεων\nT1+T2 · Uc ... V', 'Surge protective device\nT1+T2 · Uc ... V'],
  inv: ['Αντιστροφέας\n... kW 3Φ\nEN 50549-1', 'Inverter\n... kW 3-phase\nEN 50549-1'],
  dcQ: ['... A / ... V DC', '... A / ... V DC'],
  panelPV: ['ΠΙΝΑΚΑΣ AC ΦΒ ΣΤΑΘΜΟΥ', 'PV PLANT AC PANEL'],
  panelMain: ['ΓΕΝΙΚΟΣ ΠΙΝΑΚΑΣ', 'MAIN DISTRIBUTION BOARD'],
  panelBackup: ['ΠΙΝΑΚΑΣ ΚΡΙΣΙΜΩΝ ΦΟΡΤΙΩΝ', 'CRITICAL LOADS PANEL'],
  sensor: ['Αισθητήρας ροής ισχύος\nσφάλμα ≤ 1 %', 'Power-flow sensor\nerror ≤ 1 %'],
  link: ['RS485', 'RS485'],
  rcbo: ['... A / 30 mA\nτύπος A', '... A / 30 mA\ntype A'],
  loads: ['Φορτία', 'Loads'],
  critical: ['Κρίσιμα φορτία', 'Critical loads'],
  hybrid: ['Υβριδικός αντιστροφέας\n... kW 3Φ\nEN 50549-1', 'Hybrid inverter\n... kW 3-phase\nEN 50549-1'],
  epsQ: ['Έξοδος EPS\nC ... A', 'EPS output\nC ... A'],
  transfer: ['Μεταγωγικός 1-0-2\n... A (L+N)', 'Changeover 1-0-2\n... A (L+N)'],
  met: ['Κύριος ζυγός γείωσης (ΚΜΓ)', 'Main earthing terminal (MET)'],
  frames: ['Βάσεις ΦΒ', 'PV frames'],
  electrode: ['Γειωτής\nR ... Ω', 'Earth electrode\nR ... Ω'],
  bat: ['Μπαταρία\n... kWh\n... V', 'Battery\n... kWh\n... V'],
  gridMV: ['ΔΙΚΤΥΟ ΜΤ\nΔΕΔΔΗΕ\n3 ~ 50 Hz', 'MV GRID\n3 ~ 50 Hz'],
  gridHV: ['ΣΥΣΤΗΜΑ ΜΕΤΑΦΟΡΑΣ ΑΔΜΗΕ\n3 ~ 50 Hz', 'TRANSMISSION SYSTEM\n3 ~ 50 Hz'],
  k1: ['K1  ΑΦΙΞΗ', 'K1  INCOMING'],
  k2: ['K2  ΜΕΤΡΗΣΗ', 'K2  METERING'],
  k3: ['K3  ΔΙΑΣΥΝΔΕΣΗ (ΑΔΔ)', 'K3  INTERFACE BREAKER'],
  k4: ['K4  ΜΕΤΑΣΧΗΜΑΤΙΣΤΗΣ', 'K4  TRANSFORMER'],
  k4r: ['K4  ΒΡΟΧΟΣ', 'K4  RING'],
  k5r: ['K5  ΒΡΟΧΟΣ', 'K5  RING'],
  k3s: ['K3  ΑΠΟΘΗΚΕΥΣΗ (ΑΔΔ)', 'K3  STORAGE, INTERFACE BREAKER'],
  k4p: ['K4  ΦΒ (ΑΔΔ)', 'K4  PV, INTERFACE BREAKER'],
  term: ['Ακροκιβώτιο\n24 kV', 'Sealing end\n24 kV'],
  sa: ['Απαγωγός\nUc ... kV', 'Arrester\nUc ... kV'],
  cap: ['Ένδειξη\nτάσης', 'Voltage\nindicator'],
  es: ['Γειωτής', 'Earthing\nswitch'],
  tp: ['24 kV / ... A\n... kA', '24 kV / ... A\n... kA'],
  ctM: ['3 Μ/Σ έντασης\n.../5 A κλ. 0,5S', '3 CTs\n.../5 A cl. 0.5S'],
  vtM: ['3 Μ/Σ τάσης\n20/√3 / 0,1/√3 kV\nκλ. 0,5', '3 VTs\n20/√3 / 0.1/√3 kV\ncl. 0.5'],
  meterMV: ['Μετρητής ΔΕΔΔΗΕ, αμφίδρομος\nμε τηλεμέτρηση', 'Utility meter, bidirectional\nremote reading'],
  vtP: ['Μ/Σ τάσης\nπροστασίας', 'Protection\nVTs'],
  cbA: ['Αυτόματος διακόπτης\n24 kV / ... A\n... kA', 'Circuit breaker\n24 kV / ... A\n... kA'],
  ctP: ['Μ/Σ έντασης\n.../... A 5P', 'Protection CTs\n.../... A 5P'],
  ring: ['Τοροειδής\n.../1 A', 'Core-balance\n.../1 A'],
  relU: ['Προστασία διασύνδεσης EN 50549-2\n27 / 59 / 59N / 81U / 81O / 81R', 'Interface protection EN 50549-2\n27 / 59 / 59N / 81U / 81O / 81R'],
  relI: ['Υπερένταση, σφάλμα γης\n50 / 51 / 50N / 51N', 'Overcurrent, earth fault\n50 / 51 / 50N / 51N'],
  relA: ['EN 50549-2\n27 / 59 / 59N / 81\n50 / 51 / 50N / 51N', 'EN 50549-2\n27 / 59 / 59N / 81\n50 / 51 / 50N / 51N'],
  fsw: ['24 kV / ... A\nασφάλειες ... A', '24 kV / ... A\nfuses ... A'],
  tr: ['... kVA\n20/0,4 kV\nuk ... %', '... kVA\n20/0.4 kV\nuk ... %'],
  trIT: ['... kVA\n20 kV / ... V\nuk ... %', '... kVA\n20 kV / ... V\nuk ... %'],
  trAux: ['... kVA\n.../400 V', '... kVA\n.../400 V'],
  acb: ['Γενικός διακόπτης ΧΤ\n... A / ... kA', 'LV main breaker\n... A / ... kA'],
  panelLV: ['ΓΕΝΙΚΟΣ ΠΙΝΑΚΑΣ ΧΤ', 'MAIN LV SWITCHBOARD'],
  invMV: ['Αντιστροφέας\n... kVA\nEN 50549-2\nδιακόπτης DC', 'Inverter\n... kVA\nEN 50549-2\nDC switch'],
  invN: ['Αντιστροφείς\n... × ... kVA\nEN 50549-2', 'Inverters\n... × ... kVA\nEN 50549-2'],
  aux: ['Βοηθητικά\nφορτία', 'Auxiliary\nservices'],
  ppc: ['Ελεγκτής\nπάρκου', 'Plant\ncontroller'],
  rtu: ['Τηλεποπτεία\nπρος Διαχειριστή', 'Telecontrol\nto grid operator'],
  ems: ['Ελεγκτής\nαποθήκευσης (EMS)', 'Storage\ncontroller (EMS)'],
  met2: ['Μετεωρολογικός\nσταθμός', 'Weather\nstation'],
  s1: ['ΥΠΟΣΤΑΘΜΟΣ 1', 'SUBSTATION 1'], s2: ['ΥΠΟΣΤΑΘΜΟΣ 2', 'SUBSTATION 2'], s3: ['ΥΠΟΣΤΑΘΜΟΣ 3', 'SUBSTATION 3'],
  meterS: ['Μετρητής αποθήκευσης\nαμφίδρομος', 'Storage meter\nbidirectional'],
  pcsD: ['... kVA\nEN 50549-2', '... kVA\nEN 50549-2'],
  racks: ['... kWh\n... V DC', '... kWh\n... V DC'],
  pvS: ['ΦΒ σταθμός\n... kWp', 'PV plant\n... kWp'],
  pvSep: ['ΦΒ σταθμός\n... kWp\nΧωριστό σχέδιο', 'PV plant\n... kWp\nSeparate drawing'],
  cvt: ['Μ/Σ τάσης\n150/√3 / 0,1/√3 kV', 'CVT\n150/√3 / 0.1/√3 kV'],
  saH: ['Απαγωγός\n170 kV · Uc ... kV', 'Arrester\n170 kV · Uc ... kV'],
  isoH: ['Αποζεύκτης, γειωτής\n170 kV / ... A', 'Disconnector, earth sw.\n170 kV / ... A'],
  vtH: ['Μ/Σ τάσης μέτρησης\n150/√3 / 0,1/√3 kV\nκλ. 0,2', 'Metering VTs\n150/√3 / 0.1/√3 kV\ncl. 0.2'],
  ctMH: ['Μ/Σ μέτρησης\n.../1 A κλ. 0,2S', 'Metering CTs\n.../1 A cl. 0.2S'],
  meterH: ['Μετρητής 150 kV\nαμφίδρομος', '150 kV meter\nbidirectional'],
  ctH: ['Μ/Σ έντασης\n.../1 A', 'Current transformers\n.../1 A'],
  cbH: ['Αυτόματος διακόπτης SF6\n170 kV / ... A / ... kA', 'SF6 circuit breaker\n170 kV / ... A / ... kA'],
  trH: ['Μ/Σ ισχύος\n.../... MVA\n150/20 kV', 'Power transformer\n.../... MVA\n150/20 kV'],
  ner: ['Αντίσταση ουδετέρου\n... Ω / ... A', 'Neutral resistor\n... Ω / ... A'],
  r21: ['Απόστασης 21', 'Distance 21'],
  r87: ['Διαφορική Μ/Σ 87T', 'Transformer diff. 87T'],
  mvIn: ['Άφιξη 20 kV\n24 kV / ... A\n50 / 51 / 50N / 51N', '20 kV incomer\n24 kV / ... A\n50 / 51 / 50N / 51N'],
  mvOut: ['24 kV / ... A\n50 / 51\n50N / 51N', '24 kV / ... A\n50 / 51\n50N / 51N'],
  ctS: ['.../1 A', '.../1 A'],
  vtB: ['Μ/Σ τάσης\nζυγού', 'Busbar\nVTs'],
  trA: ['Βοηθητικός\n... kVA\n20/0,4 kV', 'Auxiliary\n... kVA\n20/0.4 kV'],
  sw20: ['ΠΙΝΑΚΑΣ ΜΤ 20 kV', '20 kV SWITCHGEAR'],
  pMV: ['ΦΩΤΟΒΟΛΤΑΪΚΟ ΠΑΡΚΟ ... MWp', 'PV PARK ... MWp'],
  tMV: ['ΜΟΝΟΓΡΑΜΜΙΚΟ ΣΧΕΔΙΟ ΣΥΝΔΕΣΗΣ ΣΤΗ ΜΤ', 'SINGLE-LINE DIAGRAM, MV CONNECTION'],
  tRing: ['ΜΟΝΟΓΡΑΜΜΙΚΟ ΣΧΕΔΙΟ, ΒΡΟΧΟΣ ΜΤ', 'SINGLE-LINE DIAGRAM, MV RING'],
  pBess: ['ΣΤΑΘΜΟΣ ΑΠΟΘΗΚΕΥΣΗΣ ... MW / ... MWh', 'STORAGE PLANT ... MW / ... MWh'],
  tBess: ['ΜΟΝΟΓΡΑΜΜΙΚΟ ΣΧΕΔΙΟ, ΣΥΖΕΥΞΗ AC/MV', 'SINGLE-LINE DIAGRAM, AC/MV COUPLED'],
  pHV: ['ΥΠΟΣΤΑΘΜΟΣ ΑΝΥΨΩΣΗΣ 150/20 kV', '150/20 kV STEP-UP SUBSTATION'],
  tHV: ['ΜΟΝΟΓΡΑΜΜΙΚΟ ΣΧΕΔΙΟ ΥΠΟΣΤΑΘΜΟΥ', 'SUBSTATION SINGLE-LINE DIAGRAM'],
  pLV: ['ΦΩΤΟΒΟΛΤΑΪΚΟΣ ΣΤΑΘΜΟΣ ... kWp', 'PV PLANT ... kWp'],
  tLV: ['ΜΟΝΟΓΡΑΜΜΙΚΟ ΣΧΕΔΙΟ ΣΥΝΔΕΣΗΣ ΣΤΗ ΧΤ', 'SINGLE-LINE DIAGRAM, LV CONNECTION'],
  pZE: ['ΦΒ ΑΥΤΟΚΑΤΑΝΑΛΩΣΗΣ ... kWp', 'SELF-CONSUMPTION PV ... kWp'],
  tZE: ['ΜΟΝΟΓΡΑΜΜΙΚΟ ΣΧΕΔΙΟ, ΜΗΔΕΝΙΚΗ ΕΓΧΥΣΗ', 'SINGLE-LINE DIAGRAM, ZERO EXPORT'],
  pHY: ['ΦΒ ... kWp ΜΕ ΑΠΟΘΗΚΕΥΣΗ ... kWh', 'PV ... kWp WITH STORAGE ... kWh'],
  tHY: ['ΜΟΝΟΓΡΑΜΜΙΚΟ ΣΧΕΔΙΟ, ΥΒΡΙΔΙΚΟ ΣΥΣΤΗΜΑ', 'SINGLE-LINE DIAGRAM, HYBRID SYSTEM'],
};

export const TEMPLATE_PAIRS = Object.values(TEXTS).filter(([el, en]) => el !== en).map(([el, en]) => ({ el, en }));

const x = (key) => TEXTS[key][getLang() === 'en' ? 1 : 0];

const DC = { cable: 'H1Z2Z2-K', cores: '2', size: '6' };
const P2 = { poles: '2P' }, P3 = { poles: '3P' }, P4 = { poles: '4P' };
const LV = '3/N/PE ~ 400/230 V 50 Hz';

function sketch() {
  const elements = [], wires = [];
  const add = (id, type, px, py, { rot = 0, tag = '', desc = '', params, flip, at } = {}) => {
    const el = { id, type, x: px, y: py, rot, tag, desc, labelOffset: at ? { dx: at[0], dy: at[1] } : null };
    if (flip) el.flip = true;
    if (params) el.params = params;
    elements.push(el);
  };
  const node = (id, px, py) => add(id, 'node', px, py);
  const box = (id, x0, y0, x1, y1, text) => elements.push({ id, type: 'box', x: x0, y: y0, w: x1 - x0, h: y1 - y0, text, rot: 0 });
  const wire = (kind, a, b, { at, ...cable } = {}) => {
    const [ae, ap] = a.split(':'), [be, bp] = b.split(':');
    wires.push({
      id: 'w' + (wires.length + 1), a: { el: ae, port: ap }, b: { el: be, port: bp }, kind,
      label: '', cores: '', size: '', cable: '', length: '', ...cable, labelOffset: at ? { dx: at[0], dy: at[1] } : null,
    });
  };
  const run = (kind, ...ends) => { for (let i = 0; i + 1 < ends.length; i += 2) wire(kind, ends[i], ends[i + 1]); };
  const bus = (id, x0, x1, py, tag = '', desc = '', at) => {
    const taps = (x1 - x0) / 5 + 1;
    if (taps > 40) throw new RangeError(id);
    add(id, 'busbar', x0 + Math.floor((taps - 1) / 2) * 5, py, { params: { taps }, tag, desc, at });
    return (px) => `${id}:p${(px - x0) / 5 + 1}`;
  };
  const met = (px, py, from) => {
    add('met', 'pe_bar', px, py, { params: { taps: 9 }, tag: 'W0', desc: x('met'), at: [-24, -9] });
    add('eb', 'bonding', px - 20, py + 20, { desc: x('frames') });
    add('ee', 'earth', px + 20, py + 20, { desc: x('electrode') });
    wire('pe', from, 'met:p5', { label: 'PE' });
    wire('pe', 'met:p1', 'eb:a');
    wire('pe', 'met:p9', 'ee:a');
  };
  const pv = (id, px, py, tag, strings = 1, at) => {
    const params = { modules: 18, strings, show: strings > 1 ? 1 : 2, outputs: 'common', wp: 0, brand: '' };
    add(id, 'pv_string', px, py, { rot: 180, flip: true, tag, desc: pvDesc(params), params, at });
  };
  return { elements, wires, add, node, box, wire, run, bus, pv, met };
}

function finish(s, size, project, title, location = 'location') {
  const d = emptyDoc();
  d.sheet.size = size;
  d.sheet.titleBlock = { ...d.sheet.titleBlock, project: x(project), location: x(location), title: x(title), drawingNo: getLang() === 'en' ? 'E-01' : 'Η-01' };
  d.elements = s.elements;
  d.wires = s.wires;
  return d;
}

function supply(s, xm, xq, meter) {
  s.add('g', 'grid', xm - 40, 0, { rot: 270, desc: x('gridLV'), at: [0, 28] });
  s.add('p1', 'meter_bi', xm, 0, { rot: 270, tag: 'P1', desc: meter });
  s.add('q1', 'breaker', xq, 0, { rot: 270, tag: 'Q1', desc: x('mainQ'), params: P4 });
  s.wire('ac', 'g:a', 'p1:a');
  s.wire('ac', 'p1:b', 'q1:a', { tag: 'W101', cable: 'J1VV-R', cores: '5', size: '…' });
}

function lv3ph() {
  const s = sketch();
  supply(s, -195, -100, x('dsoMeterCT'));
  s.box('bx1', -125, -30, 170, 98, x('panelPV'));
  s.node('n1', -60, 0);
  s.add('q2', 'mccb_motor', 0, 30, { tag: 'Q2', desc: x('add'), params: P4 });
  s.add('f1', 'relay_uf', -60, 30, { tag: 'B1', desc: x('relayLV'), at: [-18, 16] });
  const w1 = s.bus('wa', -80, 115, 55, 'W1', LV, [-60, -9]);
  s.run('ac', 'q1:b', 'n1:n', 'n1:n', 'q2:a', 'n1:n', 'f1:a', 'q2:b', w1(0));
  s.wire('sig', 'f1:trip', 'q2:c');
  [-80, 0, 80].forEach((px, i) => {
    const k = i + 1;
    s.add(`qa${k}`, 'breaker', px, 80, { tag: `Q${k + 2}`, desc: x('mccb'), params: P4 });
    s.add(`t${k}`, 'inverter', px, 130, { rot: 180, tag: `T${k}`, desc: x('inv'), params: { mppt: 2 } });
    s.wire('ac', w1(px), `qa${k}:a`);
    s.wire('ac', `qa${k}:b`, `t${k}:ac`, { cores: '5', size: '…' });
    [[-20, 'dc2'], [20, 'dc1']].forEach(([dx, port], j) => {
      const m = i * 2 + j + 1;
      s.add(`qd${m}`, 'switch_disc', px + dx, 170, { tag: `Q${m + 5}`, desc: x('dcQ'), params: P2 });
      s.pv(`pv${m}`, px + dx, 205, `G${m}`);
      s.wire('dc', `t${k}:${port}`, `qd${m}:a`);
      s.wire('dc', `qd${m}:b`, `pv${m}:out`, DC);
    });
  });
  s.add('f2', 'spd', 110, 80, { tag: 'F1', desc: x('spdAC') });
  s.wire('ac', w1(110), 'f2:a');
  s.met(205, 65, w1(115));
  return finish(s, 'A3', 'pLV', 'tLV');
}

function zeroExport() {
  const s = sketch();
  supply(s, -170, -75, x('dsoMeter'));
  s.box('bx1', -100, -30, 185, 88, x('panelMain'));
  s.add('b1', 'smart_meter', 0, 25, { flip: true, tag: 'B1', desc: x('sensor') });
  const w1 = s.bus('wa', -60, 130, 45, 'W1', LV, [-55, -9]);
  s.run('ac', 'q1:b', 'b1:a', 'b1:b', w1(0));
  s.add('q2', 'breaker', -60, 70, { tag: 'Q2', desc: x('mcb'), params: P4 });
  s.add('t1', 'inverter', -60, 115, { rot: 180, flip: true, tag: 'T1', desc: x('inv'), params: { mppt: 2 } });
  s.wire('ac', w1(-60), 'q2:a');
  s.wire('ac', 'q2:b', 't1:ac', { cores: '5', size: '…' });
  s.wire('sig', 'b1:com', 't1:com', { label: x('link'), at: [-15, 0] });
  [[-80, 'dc1'], [-40, 'dc2']].forEach(([px, port], j) => {
    s.add(`qd${j + 1}`, 'switch_disc', px, 155, { tag: `Q${j + 3}`, desc: x('dcQ'), params: P2 });
    s.pv(`pv${j + 1}`, px, 185, `G${j + 1}`);
    s.wire('dc', `t1:${port}`, `qd${j + 1}:a`);
    s.wire('dc', `qd${j + 1}:b`, `pv${j + 1}:out`, DC);
  });
  [10, 70].forEach((px, j) => {
    s.add(`fl${j + 1}`, 'rcbo', px, 70, { tag: `F${j + 1}`, desc: x('rcbo') });
    s.add(`l${j + 1}`, 'load', px, 115, { at: [0, 14], desc: x('loads') });
    s.wire('ac', w1(px), `fl${j + 1}:a`);
    s.wire('ac', `fl${j + 1}:b`, `l${j + 1}:a`, { cores: '5' });
  });
  s.add('f3', 'spd', 120, 70, { tag: 'F3', desc: x('spdAC') });
  s.wire('ac', w1(120), 'f3:a');
  s.met(220, 55, w1(130));
  return finish(s, 'A3', 'pZE', 'tZE');
}

function hybrid() {
  const s = sketch();
  supply(s, -170, -75, x('dsoMeter'));
  s.box('bx1', -100, -30, 185, 88, x('panelMain'));
  s.box('bx2', -25, 103, 84, 207, x('panelBackup'));
  s.add('b1', 'smart_meter', 0, 25, { flip: true, tag: 'B1', desc: x('sensor') });
  const w1 = s.bus('wa', -60, 135, 45, 'W1', LV, [-55, -9]);
  s.run('ac', 'q1:b', 'b1:a', 'b1:b', w1(0));
  s.add('q2', 'breaker', -60, 70, { tag: 'Q2', desc: x('mcb'), params: P4 });
  s.add('t1', 'hybrid', -60, 125, { rot: 180, flip: true, tag: 'T1', desc: x('hybrid'), params: { mppt: 1 }, at: [-74, 0] });
  s.wire('ac', w1(-60), 'q2:a');
  s.wire('ac', 'q2:b', 't1:ac', { cores: '5' });
  s.wire('sig', 'b1:com', 't1:com', { label: x('link'), at: [-15, 0] });
  s.add('q3', 'breaker', 35, 70, { tag: 'Q3', desc: x('mcb'), params: P4 });
  s.add('q4', 'breaker', 0, 125, { rot: 270, tag: 'Q4', desc: x('epsQ'), params: P4 });
  s.add('q5', 'changeover', 30, 140, { flip: true, tag: 'Q5', desc: x('transfer'), params: P4 });
  const w2 = s.bus('wb', 5, 50, 160, 'W2');
  s.run('ac', w1(35), 'q3:a', 'q3:b', 'q5:a1', 't1:eps', 'q4:a', 'q4:b', 'q5:a2', 'q5:b', w2(30));
  [5, 50].forEach((px, j) => {
    s.add(`fc${j + 1}`, 'rcbo', px, 185, { tag: `F${j + 1}`, desc: x('rcbo') });
    s.add(`lc${j + 1}`, 'load', px, 230, { at: [0, 14], desc: x('critical') });
    s.wire('ac', w2(px), `fc${j + 1}:a`);
    s.wire('ac', `fc${j + 1}:b`, `lc${j + 1}:a`);
  });
  s.add('f3', 'rcbo', 90, 70, { tag: 'F3', desc: x('rcbo') });
  s.add('l3', 'load', 90, 115, { at: [0, 14], desc: x('loads') });
  s.run('ac', w1(90), 'f3:a', 'f3:b', 'l3:a');
  s.add('f4', 'spd', 125, 70, { tag: 'F4', desc: x('spdAC') });
  s.wire('ac', w1(125), 'f4:a');
  s.add('q6', 'switch_disc', -100, 170, { tag: 'Q6', desc: x('dcQ'), params: P2 });
  s.pv('pv1', -100, 200, 'G1');
  s.wire('dc', 't1:pv1', 'q6:a');
  s.wire('dc', 'q6:b', 'pv1:out', DC);
  s.add('q7', 'fuse_sw_disc', -55, 170, { tag: 'Q7', desc: x('dcQ'), params: P2 });
  s.add('c1', 'battery_rack', -55, 230, { tag: 'C1', desc: x('bat') });
  s.run('dc', 't1:bat', 'q7:a', 'q7:b', 'c1:a');
  s.met(220, 55, w1(135));
  return finish(s, 'A3', 'pHY', 'tHY');
}

const RIGHT = { rot: 270 };
const TD = { hv: 'D', lv: 'yn', clock: '11', tap: 'detc' };
const MVW = { cable: 'N2XSY', cores: '3', size: '…' };

function incoming(s) {
  s.box('k1', 63, -30, 188, 102, x('k1'));
  s.add('g', 'grid_mv', -15, 0, { ...RIGHT, desc: x('gridMV'), params: { voltage: '20 kV' } });
  s.add('x1', 'cable_term', 80, 0, { ...RIGHT, tag: 'X1', desc: x('term') });
  s.node('n1', 100, 0);
  s.add('f1', 'surge_mv', 100, 30, { tag: 'F1', desc: x('sa') });
  s.node('n2', 140, 0);
  s.add('p1', 'cap_indicator', 140, 30, { tag: 'P1', desc: x('cap') });
  s.add('q1', 'three_pos', 170, 0, { rot: 90, flip: true, tag: 'Q1', desc: x('tp'), params: P3 });
  s.wire('mv', 'g:a', 'x1:a', { tag: 'W101', ...MVW });
  s.run('mv', 'x1:b', 'n1:n', 'n1:n', 'f1:a', 'n1:n', 'n2:n', 'n2:n', 'p1:a', 'n2:n', 'q1:b');
}

function metering(s, right = 340) {
  s.box('k2', 188, -30, right, 102, x('k2'));
  s.node('n3', 200, 0);
  s.add('q2', 'earth_switch', 200, 30, { tag: 'Q2', params: P3 });
  s.node('n4', 235, 0);
  s.add('b1', 'vt', 235, 30, { tag: 'B1', desc: x('vtM'), params: { fuse: true } });
  s.add('b2', 'ct', 290, 0, { ...RIGHT, flip: true, tag: 'B2', desc: x('ctM') });
  s.add('p2', 'meter_bi', 262.5, 70, { ...RIGHT, tag: 'P2', desc: x('meterMV'), at: [-5, 26] });
  s.run('mv', 'q1:a', 'n3:n', 'n3:n', 'q2:a', 'n3:n', 'n4:n', 'n4:n', 'b1:a', 'n4:n', 'b2:a');
  s.run('sig', 'b1:s', 'p2:a', 'b2:s', 'p2:b');
}

function interfaceCell(s) {
  s.box('k3', 340, -30, 515, 102, x('k3'));
  s.node('n5', 315, 0);
  s.add('q3', 'earth_switch', 315, 30, { tag: 'Q3', params: P3 });
  s.run('mv', 'b2:b', 'n5:n', 'n5:n', 'q3:a');
  s.node('n6', 360, 0);
  s.add('b3', 'vt', 360, 30, { tag: 'B3', desc: x('vtP'), params: { sec: 'od', fuse: true } });
  s.add('q4', 'breaker_wd', 410, 0, { ...RIGHT, tag: 'Q4', desc: x('cbA'), params: P3 });
  s.add('b4', 'ct', 455, 0, { ...RIGHT, flip: true, tag: 'B4', desc: x('ctP') });
  s.add('b5', 'ct_ring', 495, 0, { ...RIGHT, flip: true, tag: 'B5', desc: x('ring') });
  s.add('f2', 'relay_prot', 355, 75, { tag: 'B6', desc: x('relU'), params: { l1: 'U<  U>  U0>', l2: 'f<  f>', l3: 'df/dt' }, at: [-27, 19] });
  s.add('f3', 'relay_prot', 455, 75, { flip: true, tag: 'B7', desc: x('relI'), params: { l1: 'I>  I>>', l2: 'I0>  I0>>', l3: '' }, at: [-22, 19] });
  s.run('mv', 'n5:n', 'n6:n', 'n6:n', 'b3:a', 'n6:n', 'q4:a', 'q4:b', 'b4:a', 'b4:b', 'b5:a');
  s.run('sig', 'b3:s', 'f2:a', 'f2:trip', 'q4:c', 'b4:s', 'f3:a', 'b5:s', 'f3:a', 'f3:trip', 'q4:c');
}

function neutralEarth(s, id, px, py) {
  s.add(`e${id}`, 'earth', px + 30, py + 20);
  s.wire('pe', `${id}:n`, `e${id}:a`);
}

function mvPv() {
  const s = sketch();
  incoming(s);
  metering(s);
  interfaceCell(s);
  s.box('k4', 515, -30, 610, 142, x('k4'));
  s.add('q5', 'mv_fuse_switch', 550, 40, { tag: 'Q5', desc: x('fsw'), params: P3 });
  s.node('n7', 550, 75);
  s.add('q6', 'earth_switch', 585, 95, { tag: 'Q6', params: P3 });
  s.add('x2', 'cable_term', 550, 105, { tag: 'X2', desc: x('term') });
  s.run('mv', 'b5:b', 'q5:a', 'q5:b', 'n7:n', 'n7:n', 'q6:a', 'n7:n', 'x2:a');
  s.add('t1', 'transformer_vg', 330, 185, { tag: 'T1', desc: x('tr'), params: TD });
  s.wire('mv', 'x2:b', 't1:a', { tag: 'W102', ...MVW });
  neutralEarth(s, 't1', 330, 185);
  s.box('lv', 225, 212, 475, 301, x('panelLV'));
  s.add('q7', 'breaker', 330, 230, { tag: 'Q7', desc: x('acb') });
  const w1 = s.bus('w1', 240, 435, 255, 'W1', LV, [-75, -11]);
  s.run('ac', 't1:b', 'q7:a', 'q7:b', w1(330));
  [240, 300, 360].forEach((px, i) => {
    const k = i + 1;
    s.add(`qa${k}`, 'breaker', px, 280, { tag: `Q${k + 7}`, desc: x('mccb') });
    s.add(`v${k}`, 'inverter', px, 335, { rot: 180, flip: true, tag: `T${k + 1}`, desc: x('invMV'), params: { mppt: 1 } });
    s.pv(`pv${k}`, px, 365, `G${k}`, 12, [-55, 47]);
    s.wire('ac', w1(px), `qa${k}:a`);
    s.wire('ac', `qa${k}:b`, `v${k}:ac`, { tag: `W${110 + k}` });
    s.wire('dc', `v${k}:dc1`, `pv${k}:out`);
  });
  s.add('f4', 'spd_type', 400, 280, { tag: 'F2', params: { type: 'T1+T2' } });
  s.add('q11', 'breaker', 435, 280, { tag: 'Q11', desc: x('mccb') });
  s.add('l1', 'load', 435, 335, { desc: x('aux'), at: [0, 10] });
  s.run('ac', w1(400), 'f4:a', w1(435), 'q11:a', 'q11:b', 'l1:a');
  s.add('k10', 'rtu', 150, 300, { tag: 'K10', desc: x('rtu') });
  s.add('k11', 'ppc', 150, 335, { tag: 'K11', desc: x('ppc'), at: [-45, 0] });
  s.add('k12', 'weather', 150, 370, { tag: 'B8', desc: x('met2') });
  s.run('sig', 'k10:b', 'k11:a', 'k11:b', 'k12:a', 'k11:r', 'v1:com', 'k11:r', 'v2:com', 'k11:r', 'v3:com');
  return finish(s, 'A2', 'pMV', 'tMV', 'site');
}

function mvRing() {
  const s = sketch();
  incoming(s);
  metering(s);
  interfaceCell(s);
  s.box('k4', 515, -30, 575, 105, x('k4r'));
  s.box('k5', 575, -30, 640, 105, x('k5r'));
  const w1 = s.bus('w1', 515, 600, 0, 'W1', '20 kV', [-68, -11]);
  s.wire('mv', 'b5:b', w1(515));
  [[540, 2], [600, 3]].forEach(([px, k]) => {
    s.add(`q${k + 3}`, 'three_pos', px, 45, { tag: `Q${k + 3}`, desc: x('tp'), params: P3 });
    s.add(`x${k}`, 'cable_term', px, 95, { tag: `X${k}`, desc: x('term') });
    s.run('mv', w1(px), `q${k + 3}:a`, `q${k + 3}:b`, `x${k}:a`);
  });
  [110, 310, 510].forEach((px, i) => {
    const k = i + 1, q = (n) => `q${k}${n}`, tag = (n) => `Q${k}${n}`;
    s.box(`s${k}`, px - 75, 158, px + 75, 345, x(`s${k}`));
    const w = s.bus(`w1${k}`, px - 45, px + 45, 215, `W1${k}`, '20 kV', [-66, -11]);
    [[-45, 1], [45, 2]].forEach(([dx, n]) => {
      s.add(q(n), 'three_pos', px + dx, 190, { rot: 180, flip: true, tag: tag(n), desc: x('tp'), params: P3 });
      s.wire('mv', `${q(n)}:a`, w(px + dx));
    });
    s.add(q(3), 'mv_fuse_switch', px, 240, { tag: tag(3), desc: x('fsw'), params: P3 });
    s.add(`t${k}`, 'transformer_vg', px, 285, { tag: `T${k}`, desc: x('tr'), params: TD });
    neutralEarth(s, `t${k}`, px, 285);
    s.add(q(4), 'breaker', px, 325, { tag: tag(4), desc: x('acb') });
    s.add(`v${k}`, 'inverter', px, 375, { rot: 180, flip: true, tag: `T${k}1`, desc: x('invN'), params: { mppt: 1 } });
    s.pv(`pv${k}`, px, 405, `G${k}`, 12);
    s.run('mv', w(px), `${q(3)}:a`, `${q(3)}:b`, `t${k}:a`);
    s.run('ac', `t${k}:b`, `${q(4)}:a`, `${q(4)}:b`, `v${k}:ac`);
    s.wire('dc', `v${k}:dc1`, `pv${k}:out`);
  });
  s.wire('mv', 'q11:b', 'x2:b', { tag: 'W102', ...MVW, at: [0, 7.5] });
  s.wire('mv', 'q12:b', 'q21:b', { tag: 'W103', ...MVW });
  s.wire('mv', 'q22:b', 'q31:b', { tag: 'W104', ...MVW });
  s.wire('mv', 'q32:b', 'x3:b', { tag: 'W105', ...MVW });
  return finish(s, 'A2', 'pMV', 'tRing', 'site');
}

function storageFeeder(s, px, k, [ct, q, rel, es, term], w) {
  const id = (n) => `h${k}${n}`;
  s.add(id('ct'), 'ct', px, 35, { flip: true, tag: ct, desc: x('ctP') });
  s.add(id('q'), 'breaker_wd', px, 80, { tag: q, desc: x('cbA'), params: P3 });
  s.add(id('r'), 'relay_prot', px - 45, 80, { tag: rel, desc: x('relA'), params: { l1: 'U<  U>  U0>', l2: 'f<  f>  df/dt', l3: 'I>  I0>' }, at: [-27, 19] });
  s.node(id('n'), px, 110);
  s.add(id('es'), 'earth_switch', px + 20, 135, { tag: es, params: P3 });
  s.add(id('x'), 'cable_term', px, 145, { tag: term, desc: x('term'), at: [-33, 0] });
  s.run('mv', w(px), `${id('ct')}:a`, `${id('ct')}:b`, `${id('q')}:a`, `${id('q')}:b`, `${id('n')}:n`, `${id('n')}:n`, `${id('es')}:a`, `${id('n')}:n`, `${id('x')}:a`);
  s.run('sig', 'b3:s', `${id('r')}:a`, `${id('ct')}:s`, `${id('r')}:a`, `${id('r')}:trip`, `${id('q')}:c`);
}

function bess() {
  const s = sketch();
  incoming(s);
  metering(s, 326);
  s.box('k3', 326, -30, 447, 160, x('k3s'));
  s.box('k4', 447, -30, 560, 160, x('k4p'));
  const w1 = s.bus('w1', 310, 505, 0, 'W1', '20 kV', [-50, -11]);
  s.add('q3', 'earth_switch', 310, 30, { tag: 'Q3', params: P3 });
  s.add('b3', 'vt', 340, 30, { tag: 'B3', desc: x('vtP'), params: { sec: 'od', fuse: true } });
  s.run('mv', 'b2:b', w1(310), w1(310), 'q3:a', w1(340), 'b3:a');
  storageFeeder(s, 405, 1, ['B4', 'Q4', 'B6', 'Q5', 'X2'], w1);
  storageFeeder(s, 505, 2, ['B5', 'Q6', 'B7', 'Q7', 'X3'], w1);
  s.add('t1', 'transformer_vg', 230, 190, { tag: 'T1', desc: x('trIT'), params: { ...TD, lv: 'y', neutral: false } });
  s.wire('mv', 'h1x:b', 't1:a', { tag: 'W102', ...MVW });
  s.add('t2', 'transformer_vg', 505, 190, { tag: 'T2', desc: x('tr'), params: TD });
  neutralEarth(s, 't2', 505, 190);
  s.add('g1', 'pv_station', 505, 225, { tag: 'G1', desc: x('pvSep') });
  s.wire('mv', 'h2x:b', 't2:a', { tag: 'W103', ...MVW });
  s.run('ac', 't2:b', 'g1:a');
  s.box('lv', 110, 247, 385, 335, x('panelLV'));
  s.add('p3', 'meter_bi', 230, 225, { tag: 'P3', desc: x('meterS') });
  s.add('q8', 'breaker', 230, 265, { tag: 'Q8', desc: x('acb') });
  const w2 = s.bus('w2', 130, 325, 285, 'W2', '3 ~ ... V 50 Hz IT', [-85, -11]);
  s.run('ac', 't1:b', 'p3:a', 'p3:b', 'q8:a', 'q8:b', w2(230));
  [130, 230].forEach((px, i) => {
    const k = i + 1;
    s.add(`qp${k}`, 'breaker', px, 310, { tag: `Q${k + 8}`, desc: x('mccb') });
    s.add(`v${k}`, 'pcs', px, 360, { tag: `T${k + 2}`, desc: x('pcsD') });
    s.add(`qd${k}`, 'fuse_sw_disc', px, 395, { tag: `Q${k + 10}`, desc: x('dcQ'), params: P2 });
    s.add(`c${k}`, 'battery_rack', px, 435, { flip: true, tag: `C${k}`, desc: x('racks'), params: { racks: 4 } });
    s.run('ac', w2(px), `qp${k}:a`, `qp${k}:b`, `v${k}:ac`);
    s.run('dc', `v${k}:dc`, `qd${k}:a`, `qd${k}:b`, `c${k}:a`);
    s.wire('sig', 'k11:r', `v${k}:com`);
    s.wire('sig', 'k11:b', `c${k}:com`);
  });
  s.add('b6', 'imd', 180, 310, { tag: 'B8' });
  s.wire('ac', w2(180), 'b6:a');
  s.add('f4', 'spd_type', 280, 310, { tag: 'F2', params: { type: 'T1+T2' } });
  s.add('q13', 'breaker', 325, 310, { tag: 'Q13', desc: x('mccb') });
  s.add('t5', 'transformer_vg', 325, 360, { tag: 'T5', desc: x('trAux'), params: { ...TD, tap: 'none' } });
  neutralEarth(s, 't5', 325, 360);
  s.add('u1', 'ups', 325, 400, { tag: 'T6' });
  s.add('l1', 'load', 325, 440, { desc: x('aux'), at: [0, 10] });
  s.run('ac', w2(280), 'f4:a', w2(325), 'q13:a', 'q13:b', 't5:a', 't5:b', 'u1:a', 'u1:b', 'l1:a');
  s.add('k10', 'rtu', 50, 325, { tag: 'K10', desc: x('rtu') });
  s.add('k11', 'ppc', 50, 360, { tag: 'K11', desc: x('ems'), at: [-59, 0] });
  s.wire('sig', 'k10:b', 'k11:a');
  return finish(s, 'A2', 'pBess', 'tBess', 'site');
}

function hvSubstation() {
  const s = sketch(), row = { ...RIGHT, flip: true };
  s.add('g', 'grid_mv', -15, 0, { ...RIGHT, desc: x('gridHV'), params: { voltage: '150 kV' } });
  s.node('n1', 40, 0);
  s.add('f1', 'surge_mv', 40, 30, { tag: 'F1', desc: x('saH') });
  s.add('q1', 'isolator_es', 115, 0, { ...row, tag: 'Q1', desc: x('isoH'), params: { side: 'a', poles: '3P' } });
  s.node('n2', 160, 0);
  s.add('b1', 'vt', 160, 30, { tag: 'B1', desc: x('vtH') });
  s.add('b2', 'ct', 215, 0, { ...row, tag: 'B2', desc: x('ctMH') });
  s.add('p1', 'meter_bi', 187.5, 70, { ...RIGHT, tag: 'P1', desc: x('meterH'), at: [-5, 26] });
  s.add('b3', 'ct', 255, 0, { ...row, tag: 'B3', desc: x('ctH') });
  s.node('n3', 300, 0);
  s.add('b4', 'vt_cap', 300, 30, { flip: true, tag: 'B4', desc: x('cvt') });
  s.add('q2', 'breaker_release', 350, 0, { ...RIGHT, tag: 'Q2', desc: x('cbH'), params: P3 });
  s.node('n4', 385, 0);
  s.add('f2', 'surge_mv', 385, 30, { tag: 'F2', desc: x('saH') });
  s.add('b5', 'ct', 440, 0, { ...row, tag: 'B5', desc: x('ctH') });
  s.add('t1', 'transformer_vg', 500, 40, { tag: 'T1', desc: x('trH'), params: { hv: 'D', lv: 'yn', clock: '1', tap: 'oltc' } });
  s.run('mv', 'g:a', 'n1:n', 'n1:n', 'f1:a', 'n1:n', 'q1:a', 'q1:b', 'n2:n', 'n2:n', 'b1:a', 'n2:n', 'b2:a', 'b2:b', 'b3:a', 'b3:b', 'n3:n', 'n3:n', 'b4:a', 'n3:n', 'q2:a', 'q2:b', 'n4:n', 'n4:n', 'f2:a', 'n4:n', 'b5:a', 'b5:b', 't1:a');
  s.run('sig', 'b1:s', 'p1:a', 'b2:s', 'p1:b');
  s.add('r21', 'relay_iu', 275, 80, { tag: 'B11', desc: x('r21'), params: { fn: 'Z<', dir: 'rev' }, at: [-27, 19] });
  s.add('r87', 'relay_diff', 445, 80, { flip: true, tag: 'B12', desc: x('r87'), at: [-22, 19] });
  s.run('sig', 'b3:s', 'r21:a', 'b4:s', 'r21:u', 'r21:trip', 'q2:c', 'b5:s', 'r87:a2', 'r87:trip', 'q2:c');
  s.add('r1', 'neutral_resistor', 540, 45, { ...RIGHT, tag: 'R1', desc: x('ner'), at: [0, 19] });
  s.add('e1', 'earth', 580, 65);
  s.wire('ac', 't1:n', 'r1:a');
  s.wire('pe', 'r1:b', 'e1:a');
  s.box('sw', 382, 101, 645, 293, x('sw20'));
  s.add('b6', 'ct', 500, 80, { flip: true, tag: 'B6', desc: x('ctH') });
  s.node('n5', 500, 105);
  s.add('f3', 'surge_mv', 575, 130, { tag: 'F3', desc: x('sa') });
  s.add('q3', 'breaker_wd', 500, 135, { tag: 'Q3', desc: x('mvIn'), params: P3 });
  const w1 = s.bus('w1', 405, 600, 165, 'W1', '20 kV', [-187, -11]);
  s.run('mv', 't1:b', 'b6:a', 'b6:b', 'n5:n', 'n5:n', 'f3:a', 'n5:n', 'q3:a', 'q3:b', w1(500));
  s.run('sig', 'b6:s', 'r87:a', 'r87:trip', 'q3:c');
  s.add('b7', 'vt', 405, 195, { tag: 'B7', desc: x('vtB'), params: { sec: 'od', fuse: true } });
  s.wire('mv', w1(405), 'b7:a');
  [450, 500, 550].forEach((px, i) => {
    const k = i + 1;
    s.add(`qf${k}`, 'breaker_wd', px, 195, { tag: `Q${k + 3}`, desc: x('mvOut'), params: P3 });
    s.add(`bf${k}`, 'ct', px, 235, { tag: `B${k + 7}`, desc: x('ctS') });
    s.node(`nf${k}`, px, 255);
    s.add(`ef${k}`, 'earth_switch', px + 20, 275, { tag: `Q${k + 7}`, params: P3 });
    s.add(`xf${k}`, 'cable_term', px, 275, { tag: `X${k}`, at: [-19, 0] });
    s.add(`gf${k}`, 'pv_station', px, 325, { tag: `G${k}`, desc: x('pvS') });
    s.run('mv', w1(px), `qf${k}:a`, `qf${k}:b`, `bf${k}:a`, `bf${k}:b`, `nf${k}:n`, `nf${k}:n`, `ef${k}:a`, `nf${k}:n`, `xf${k}:a`);
    s.wire('mv', `xf${k}:b`, `gf${k}:a`, { tag: `W${100 + k}` });
  });
  s.add('q7', 'mv_fuse_switch', 600, 195, { tag: 'Q7', desc: x('fsw'), params: P3 });
  s.add('xf4', 'cable_term', 600, 275, { tag: 'X4' });
  s.add('t2', 'transformer_vg', 600, 325, { tag: 'T2', desc: x('trA'), params: { ...TD, tap: 'none' } });
  neutralEarth(s, 't2', 600, 325);
  s.add('l1', 'load', 600, 365, { desc: x('aux'), at: [0, 10] });
  s.run('mv', w1(600), 'q7:a', 'q7:b', 'xf4:a');
  s.wire('mv', 'xf4:b', 't2:a', { tag: 'W104' });
  s.wire('ac', 't2:b', 'l1:a');
  return finish(s, 'A2', 'pHV', 'tHV', 'site');
}

const DEFS = [
  ['lv_3ph', 'ΦΒ σταθμός ΧΤ έως 100 kW', 'LV PV plant up to 100 kW', lv3ph],
  ['zero_export', 'ΦΒ αυτοκατανάλωσης, μηδενική έγχυση', 'Self-consumption PV, zero export', zeroExport],
  ['hybrid', 'ΦΒ με μπαταρία και εφεδρεία (EPS)', 'PV with battery and backup (EPS)', hybrid],
  ['mv_pv', 'ΦΒ πάρκο ΜΤ με έναν υποσταθμό', 'MV PV park with one substation', mvPv],
  ['mv_ring', 'ΦΒ πάρκο ΜΤ με βρόχο υποσταθμών', 'MV PV park with a ring of substations', mvRing],
  ['bess', 'Σταθμός αποθήκευσης (BESS) στη ΜΤ', 'Battery storage plant (BESS), MV', bess],
  ['hv_substation', 'Υποσταθμός ανύψωσης 150/20 kV', '150/20 kV step-up substation', hvSubstation],
];

export const TEMPLATES = DEFS.map(([id, el, en, make]) => ({ id, el, en, build: (lang = getLang()) => inLanguage(lang, make) }));
