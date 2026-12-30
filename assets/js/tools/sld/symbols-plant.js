import { L, P, R, C, D, T, S, arc, dcMark, acMark, earthMark, ports2, blade, qSwitchDisc, qBreaker, arrowFilled } from './prims.js?v=__BUILD__';

const dash = { dashed: true };
const link = (x1, y1, x2, y2) => L(x1, y1, x2, y2, dash);
const up = (id, x, y, k) => ({ id, x, y, d: 'up', ...(k ? { k } : {}) });
const down = (id, x, y, k) => ({ id, x, y, d: 'down', ...(k ? { k } : {}) });
const left = (id, x, y, k = 'sig') => ({ id, x, y, d: 'left', ...(k ? { k } : {}) });
const right = (id, x, y, k = 'sig') => ({ id, x, y, d: 'right', ...(k ? { k } : {}) });

const move = (prims, dx, dy) => prims.map((q) => {
  switch (q.t) {
    case 'line': return { ...q, x1: q.x1 + dx, y1: q.y1 + dy, x2: q.x2 + dx, y2: q.y2 + dy };
    case 'circle': case 'dot': return { ...q, cx: q.cx + dx, cy: q.cy + dy };
    case 'text': return { ...q, x: q.x + dx, y: q.y + dy };
    default: return { ...q, pts: q.pts.map(([x, y]) => [x + dx, y + dy]) };
  }
});

const SIG4 = (w, h) => [up('a', 0, -h, 'sig'), down('b', 0, h, 'sig'), left('l', -w, 0), right('r', w, 0)];
const box4 = (w, h, prims) => ({ bbox: [-w, -h, w, h], ports: SIG4(w, h), prims: [R(-w, -h, 2 * w, 2 * h), ...prims] });

const makeContact = () => [L(0, -15, 0, -5), ...blade()];
const breakContact = () => [L(0, -15, 0, -5), L(0, -5, 4.5, -5), L(0, 15, 0, 4), L(0, 4, 4.5, -6)];
const MAKE_X = -2, BREAK_X = 1.8;

const antenna = (x, y) => [L(x, y, x, y - 6), L(x, y - 3, x - 2, y - 6), L(x, y - 3, x + 2, y - 6)];
const lightArrows = (x, y) => [...arrowFilled(x - 4, y - 4, x, y, 1.4), ...arrowFilled(x - 4, y - 1, x, y + 3, 1.4)];
const clockHands = (x, y) => [L(x - 1.8, y, x, y), L(x, y, x, y - 2.2)];

const surgeBox = (y) => [R(-3, y, 6, 10), S([[-1.2, y + 2.4], [1.2, y + 2.4], [0, y + 5.6]])];

const surgeType = { key: 'type', el: 'Τύπος (EN 61643)', en: 'Type (EN 61643)', type: 'select', options: [['T1', 'Τύπος 1', 'Type 1'], ['T1+T2', 'Τύπος 1+2', 'Type 1+2'], ['T2', 'Τύπος 2', 'Type 2'], ['T3', 'Τύπος 3', 'Type 3']] };

const moduleAt = (cx, top) => [R(cx - 3, top, 6, 10), L(cx - 3, top + 10, cx, top + 6.5), L(cx, top + 6.5, cx + 3, top + 10)];

const bandConverter = (inMark, outMark, text) => [
  R(-8, -11, 16, 16), L(-8, 5, 8, -11), ...inMark(-4, -7), ...outMark(4, 1),
  R(-8, 5, 16, 5), T(0, 7.6, 2, text), L(0, -15, 0, -11), L(0, 10, 0, 15),
];

const consumer = (prims, half) => ({
  bbox: [-half, -15, half, 5], ports: [up('a', 0, -15, 'ac')],
  prims: [L(0, -15, 0, -5), R(-half, -5, 2 * half, 10), ...prims],
});

function inputXs(n) {
  const start = -Math.floor((n - 1) / 2) * 5;
  return Array.from({ length: n }, (_, i) => start + i * 5);
}

function buildCombiner(p) {
  const xs = inputXs(p.inputs), first = xs[0], last = xs[xs.length - 1];
  const x0 = Math.min(-10, first - 5), x1 = last + (p.spd ? 15 : 5);
  const prims = [R(x0, -15, x1 - x0, 30, dash)];
  xs.forEach((x, i) => {
    prims.push(T(x + 0.8, -17.6, 1.5, String(i + 1), 'left'));
    prims.push(L(x, -20, x, p.monitoring ? -6.1 : -2));
    if (p.fuses) prims.push(R(x - 1, -13.5, 2, 5));
    if (p.monitoring) prims.push(C(x, -4.5, 1.6), T(x, -4.5, 1.6, 'A'), L(x, -2.9, x, -2));
    if (p.monitoring && i) prims.push(link(xs[i - 1] + 1.6, -4.5, x - 1.6, -4.5));
  });
  prims.push(L(Math.min(first, 0), -2, p.spd ? last + 8 : Math.max(last, 0), -2));
  if (p.disconnector) {
    prims.push(L(0, -2, 0, 0.5), L(-1.9, 0.5, 1.9, 0.5), C(0, 1.75, 1.25), L(0, 20, 0, 12), L(0, 12, -4.75, 2.5));
  } else prims.push(L(0, -2, 0, 20));
  if (p.spd) {
    const sx = last + 8;
    prims.push(L(sx, -2, sx, 2.2), R(sx - 2, 1, 4, 7), S([[sx - 0.9, 2.2], [sx + 0.9, 2.2], [sx, 4.6]]), L(sx, 8, sx, 10), ...move(earthMark(0, 0), sx, 10));
  }
  const ports = [...xs.map((x, i) => up('in' + (i + 1), x, -20, 'dc')), down('out', 0, 20, 'dc')];
  if (p.monitoring) {
    prims.push(P([[first - 1.6, -4.5], [x0 + 1.5, -4.5], [x0 + 1.5, 0], [x0, 0]], false, dash));
    ports.push(left('com', x0, 0));
  }
  return { bbox: [x0, -20, x1, 20], ports, prims };
}

function buildRack(p) {
  const prims = [R(-10, -15, 20, 30, dash)];
  if (p.fuse) prims.push(L(0, -20, 0, 5), R(-1.5, -13, 3, 7));
  else prims.push(L(0, -20, 0, 5));
  if (p.racks > 1) prims.push(T(-6.6, 8.8, 2, `${p.racks}×`));
  prims.push(L(-4, 5, 4, 5), L(-2.4, 6.6, 2.4, 6.6), link(0, 6.6, 0, 11), L(-4, 11, 4, 11), L(-2.4, 12.6, 2.4, 12.6));
  prims.push(T(5.5, 3.6, 2, '+'));
  const ports = [up('a', 0, -20, 'dc')];
  if (p.bms) {
    prims.push(R(2.5, -2, 6, 4), T(5.5, 0, 1.8, 'BMS'), link(8.5, 0, 10, 0));
    ports.push(right('com', 10, 0));
  }
  return { bbox: [-10, -20, 10, 15], ports, prims };
}

function buildRelease(p) {
  const uv = p.kind === 'uv';
  return {
    bbox: [-15, -15, 2, 15], ports: [...ports2(), left('c', -15, 0)],
    prims: [...qBreaker(), ...blade(), link(MAKE_X, 0, -7.5, 0), R(-13.5, -2, 6, 4), L(-15, 0, -13.5, 0), ...(uv ? [T(-10.5, 0, 2, 'U<')] : [])],
  };
}

function buildAux(p) {
  const sig = [up('a', 0, -15, 'sig'), down('b', 0, 15, 'sig')];
  if (p.kind === 'nc') return { bbox: [-1, -15, 5, 15], ports: sig, prims: breakContact() };
  if (p.kind === 'co') {
    return {
      bbox: [-5, -15, 6, 15], ports: [...sig, up('c', 5, -15, 'sig')],
      prims: [L(0, -15, 0, -8), P([[0, -8], [-3, -8], [-3, -5]]), P([[5, -15], [5, -5], [1.5, -5]]), L(0, 15, 0, 4), L(0, 4, 3.6, -6)],
    };
  }
  return { bbox: [-5, -15, 1, 15], ports: sig, prims: makeContact() };
}

function buildDelay(p) {
  const nc = p.kind === 'nc_on' || p.kind === 'nc_off';
  const off = p.kind === 'no_off' || p.kind === 'nc_off';
  const bx = (y) => (nc ? 0.45 * (4 - y) : -0.5 * (4 - y));
  const start = off ? -8.5 : -9.96;
  const prims = [...(nc ? breakContact() : makeContact()), off ? arc(-11, 0, 2.5, -90, 90) : arc(-7.5, 0, 2.5, 90, 270)];
  prims.push(L(off ? -8.54 : start, -0.45, bx(-0.45), -0.45), L(off ? -8.54 : start, 0.45, bx(0.45), 0.45));
  return { bbox: [-11, -15, nc ? 5 : 1, 15], ports: [up('a', 0, -15, 'sig'), down('b', 0, 15, 'sig')], prims };
}

function buildPush(p) {
  const nc = p.kind === 'nc';
  return {
    bbox: [-10, -15, nc ? 5 : 1, 15], ports: [up('a', 0, -15, 'sig'), down('b', 0, 15, 'sig')],
    prims: [...(nc ? breakContact() : makeContact()), link(nc ? BREAK_X : MAKE_X, 0, -10, 0), P([[-8.6, -1.5], [-10, -1.5], [-10, 1.5], [-8.6, 1.5]])],
  };
}

function buildInstrument(p) {
  return {
    bbox: [-5, -10, 5, 10], ports: ports2(10),
    prims: [C(0, 0, 5), T(0, 0, p.unit.length > 3 ? 2 : p.unit.length > 2 ? 2.4 : 3, p.unit), L(0, -10, 0, -5), L(0, 5, 0, 10)],
  };
}

function buildInteg(p) {
  return {
    bbox: [-5, -15, 5, 15], ports: ports2(),
    prims: [R(-5, -6, 10, 3.5), R(-5, -2.5, 10, 10), L(0, -15, 0, -6), L(0, 7.5, 0, 15), T(0, 2.5, 2.2, p.unit)],
  };
}

function buildSensor(p) {
  const prims = [R(-5, -5, 10, 10), T(0, 0, 3.5, p.quantity)];
  if (p.quantity === 'G') prims.push(...arrowFilled(-10, -5, -5.6, -0.6, 1.4), ...arrowFilled(-10, -1, -5.6, 3.4, 1.4));
  return { bbox: [p.quantity === 'G' ? -10 : -5, -5, 5, 5], ports: [right('r', 5, 0), down('b', 0, 5, 'sig')], prims };
}

function buildSwitchNet(p) {
  const xs = inputXs(p.ports), x0 = Math.min(-10, xs[0] - 5), x1 = Math.max(10, xs[xs.length - 1] + 5);
  return {
    bbox: [x0, -5, x1, 5],
    ports: [up('a', 0, -5, 'sig'), ...xs.map((x, i) => down('p' + (i + 1), x, 5, 'sig')), left('l', x0, 0), right('r', x1, 0)],
    prims: [R(x0, -5, x1 - x0, 10), T((x0 + x1) / 2, -1, 2.5, 'SWITCH'), ...xs.map((x) => R(x - 1, 2.8, 2, 2.2))],
  };
}

function buildRouter(p) {
  const g = box4(10, 5, [T(0, 0, 2.5, 'ROUTER')]);
  if (!p.antenna) return g;
  return { ...g, bbox: [-10, -11, 10, 5], prims: [...g.prims, ...antenna(7, -5)] };
}

function buildFused(p) {
  const w = p.type.length > 2 ? 11 : 8;
  return {
    bbox: [-4, -20, w, 17], ports: [up('a', 0, -20)],
    prims: [L(0, -20, 0, 1.4), R(-2, -15, 4, 10), ...surgeBox(-1), L(0, 9, 0, 13), ...earthMark(0, 13), T(4.2, 4, 2, p.type, 'left')],
  };
}

function buildSurge(p) {
  return {
    bbox: [-4, -15, p.type.length > 2 ? 11 : 8, 13], ports: [up('a', 0, -15)],
    prims: [L(0, -15, 0, -2.6), ...surgeBox(-5), L(0, 5, 0, 9), ...earthMark(0, 9), T(4.2, 0, 2, p.type, 'left')],
  };
}

function buildEv(p) {
  return {
    bbox: [-10, -15, 10, 15], ports: [up('a', 0, -15, 'ac'), right('com', 10, 0)],
    prims: [L(0, -15, 0, -5), R(-7, -5, 14, 10), T(0, -1.8, 2.5, 'EV'), T(0, 2.2, 2, p.mode), link(7, 0, 10, 0), L(0, 5, 0, 8), arc(0, 10.5, 2.5, 180, 360), S([[-0.8, 10], [0.8, 10], [0.8, 14.8], [-0.8, 14.8]])],
  };
}

const ellipse = (cx, cy, rx, ry) => P(Array.from({ length: 20 }, (_, i) => [cx + rx * Math.cos((i * Math.PI) / 10), cy + ry * Math.sin((i * Math.PI) / 10)]), true);

export const PLANT_SYMBOLS = {
  pv_module: {
    name: 'Φ/Β πλαίσιο (ένα)', nameEn: 'PV module (single)',
    keywords: 'φβ φωτοβολταϊκό πλαίσιο πάνελ μονό pv module panel single',
    cat: 'pv', group: 'pv', prefix: 'G', iec: 'σύμβολο έργου (όχι IEC 60617)', iecEn: 'project symbol (not in IEC 60617)',
    bbox: [-3, -10, 3, 10], ports: [up('a', 0, -10, 'dc'), down('b', 0, 10, 'dc')],
    prims: [...moduleAt(0, -5), L(0, -10, 0, -5), L(0, 5, 0, 10)],
  },
  optimizer: {
    name: 'Βελτιστοποιητής ισχύος (optimizer)', nameEn: 'Power optimizer (DC/DC, MPPT)',
    keywords: 'βελτιστοποιητής optimizer mppt dc/dc πλαισίου module level',
    cat: 'conv', group: 'pv', prefix: 'T', iec: 'S00893 + ένδειξη MPPT', iecEn: 'S00893 + MPPT marking',
    bbox: [-8, -15, 8, 15], ports: [up('a', 0, -15, 'dc'), down('b', 0, 15, 'dc')],
    prims: bandConverter(dcMark, dcMark, 'MPPT'),
  },
  microinverter: {
    name: 'Μικροαντιστροφέας με πλαίσιο', nameEn: 'Module with microinverter',
    keywords: 'μικροαντιστροφέας μικροϊνβέρτερ microinverter ac module πλαίσιο',
    cat: 'conv', group: 'pv', prefix: 'T', iec: 'S00896 + σύμβολο πλαισίου', iecEn: 'S00896 + module symbol',
    bbox: [-8, -25, 8, 10], ports: [down('ac', 0, 10, 'ac')],
    prims: [...moduleAt(0, -25), L(0, -15, 0, -11), R(-8, -11, 16, 16), L(-8, 5, 8, -11), ...dcMark(-4, -7), ...acMark(4, 1), L(0, 5, 0, 10)],
  },
  combiner: {
    name: 'Κιβώτιο στοιχειοσειρών (combiner box)', nameEn: 'String combiner box',
    label: 'Κιβώτιο στοιχειοσειρών', labelEn: 'Combiner box',
    keywords: 'combiner box string κιβώτιο συνένωσης στοιχειοσειρών dc πίνακας ασφάλειες παρακολούθηση monitoring',
    cat: 'pv', group: 'pv', prefix: 'X', iec: 'σύνθετο: S00062 + S00362 + S00290 + S00373 + S00910', iecEn: 'composite: S00062 + S00362 + S00290 + S00373 + S00910',
    params: { inputs: 8, fuses: true, disconnector: true, spd: true, monitoring: false },
    fields: [
      { key: 'inputs', el: 'Είσοδοι', en: 'Inputs', type: 'int', min: 1, max: 32 },
      { key: 'fuses', el: 'Ασφάλειες gPV', en: 'gPV fuses', type: 'bool' },
      { key: 'disconnector', el: 'Διακόπτης εξόδου', en: 'Output switch-disconnector', type: 'bool' },
      { key: 'spd', el: 'Απαγωγός υπερτάσεων', en: 'Surge protection', type: 'bool' },
      { key: 'monitoring', el: 'Μέτρηση ρεύματος string', en: 'String current monitoring', type: 'bool' },
    ],
    build: buildCombiner,
  },
  rapid_shutdown: {
    name: 'Διακόπτης πυροσβεστών DC', nameEn: 'DC fire-fighter switch',
    keywords: 'διακόπτης πυροσβεστών πυροσβεστική ταχεία διακοπή rapid shutdown firefighter fire-fighter switch dc',
    cat: 'prot', group: 'pv', prefix: 'Q', poles: true, iec: 'σύνθετο: S00290 + S00305 (U<)', iecEn: 'composite: S00290 + S00305 (U<)',
    bbox: [-15, -15, 2, 15], ports: [up('a', 0, -15, 'dc'), down('b', 0, 15, 'dc'), left('c', -15, 0)],
    prims: [...qSwitchDisc(), ...blade(), link(MAKE_X, 0, -7.5, 0), R(-13.5, -2, 6, 4), T(-10.5, 0, 2, 'U<'), L(-15, 0, -13.5, 0)],
  },
  tracker: {
    name: 'Ιχνηλάτης ηλίου (κινητήρας)', nameEn: 'Solar tracker (motor drive)',
    label: 'Ιχνηλάτης', labelEn: 'Tracker',
    keywords: 'ιχνηλάτης tracker solar κινητήρας motor περιστροφή άξονας',
    cat: 'pv', group: 'pv', prefix: 'M', iec: 'σύνθετο: S00819 (M) + S00146', iecEn: 'composite: S00819 (M) + S00146',
    bbox: [-7, -15, 7, 15], ports: [up('a', 0, -15), right('com', 5, -5)],
    prims: [
      L(0, -15, 0, -10), C(0, -5, 5), T(0, -5, 3.5, 'M'), link(0, 0, 0, 7),
      P([[-6, 10], [6, 4]], false, { width: 0.7 }), arc(0, 7, 6, 50, 130),
      S([[-4.6, 10.6], [-3.9, 12.9], [-2.6, 11.4]]), S([[4.6, 10.6], [3.9, 12.9], [2.6, 11.4]]),
    ],
  },

  battery_rack: {
    name: 'Συστοιχία συσσωρευτών (rack / container)', nameEn: 'Battery rack / container',
    label: 'Συσσωρευτές', labelEn: 'Battery rack',
    keywords: 'bess battery rack container συσσωρευτές μπαταρία ικρίωμα κοντέινερ αποθήκευση bms',
    cat: 'conv', group: 'storage', prefix: 'C', iec: 'σύνθετο: S01342 + S00362 + S00062', iecEn: 'composite: S01342 + S00362 + S00062',
    params: { racks: 1, fuse: true, bms: true },
    fields: [
      { key: 'racks', el: 'Αριθμός rack', en: 'Number of racks', type: 'int', min: 1, max: 99 },
      { key: 'fuse', el: 'Ασφάλεια', en: 'Fuse', type: 'bool' },
      { key: 'bms', el: 'Σύστημα διαχείρισης (BMS)', en: 'Management system (BMS)', type: 'bool' },
    ],
    build: buildRack,
  },
  pcs: {
    name: 'Μετατροπέας αποθήκευσης (PCS)', nameEn: 'Storage power converter (PCS)',
    keywords: 'pcs power conversion system bess μετατροπέας αποθήκευσης αμφίδρομος bidirectional',
    cat: 'conv', group: 'storage', prefix: 'T', iec: 'S00897 + ένδειξη PCS', iecEn: 'S00897 + PCS marking',
    bbox: [-10, -15, 10, 15], ports: [up('ac', 0, -15, 'ac'), down('dc', 0, 15, 'dc'), left('com', -10, 0)],
    prims: [
      ...bandConverter(acMark, dcMark, 'PCS'), link(-10, 0, -8, 0),
      P([[-5, 6.1], [-6.5, 7.6], [-5, 9.1]]), P([[5, 6.1], [6.5, 7.6], [5, 9.1]]), L(-6.5, 7.6, -3.4, 7.6), L(3.4, 7.6, 6.5, 7.6),
    ],
  },
  bms: {
    name: 'Σύστημα διαχείρισης μπαταρίας (BMS)', nameEn: 'Battery management system (BMS)',
    label: 'BMS', labelEn: 'BMS',
    keywords: 'bms battery management system διαχείριση μπαταρίας ems',
    cat: 'conv', group: 'storage', prefix: 'K', iec: 'S00059 με «BMS»', iecEn: 'S00059 with "BMS"',
    ...box4(10, 5, [T(0, 0, 3, 'BMS')]),
  },
  ups: {
    name: 'Αδιάλειπτη παροχή (UPS)', nameEn: 'Uninterruptible power supply (UPS)',
    label: 'UPS', labelEn: 'UPS',
    keywords: 'ups uninterruptible αδιάλειπτη παροχή τροφοδοτικό εφεδρεία βοηθητικά',
    cat: 'conv', group: 'storage', prefix: 'R', iec: 'σύνθετο: S00894 + S01342 + S00896', iecEn: 'composite: S00894 + S01342 + S00896',
    bbox: [-10, -20, 15, 20], ports: [up('a', 0, -20, 'ac'), down('b', 0, 20, 'ac'), right('com', 15, 0)],
    prims: [
      R(-10, -16, 25, 32), L(0, -20, 0, -14), R(-6, -14, 12, 11), L(-6, -3, 6, -14), ...acMark(-2.8, -11.3, 5), ...dcMark(2.7, -5.2),
      L(0, -3, 0, 3), R(-6, 3, 12, 11), L(-6, 14, 6, 3), ...dcMark(-2.7, 5.2), ...acMark(2.8, 11.3, 5), L(0, 14, 0, 20),
      L(0, 0, 9, 0), L(9, -3.5, 9, 3.5), L(10.6, -2, 10.6, 2), T(8, -5, 2, '+'), T(11, 9, 2.2, 'UPS'),
    ],
  },
  static_switch: {
    name: 'Στατικός διακόπτης (θυρίστορ)', nameEn: 'Static switch (semiconductor)',
    keywords: 'static switch sts στατικός διακόπτης ημιαγωγών θυρίστορ bypass',
    cat: 'prot', group: 'storage', prefix: 'Q', poles: true, iec: 'S00376', bbox: [-5, -15, 3, 15], ports: ports2(),
    prims: [L(0, -15, 0, -5), ...blade(), L(-3, 4, 3, 4)],
  },
  ats: {
    name: 'Αυτόματη μεταγωγή δύο τροφοδοσιών (ATS)', nameEn: 'Automatic transfer switch (ATS), two supplies',
    label: 'ATS', labelEn: 'ATS',
    keywords: 'ats automatic transfer switch αυτόματη μεταγωγή δίκτυο γεννήτρια δύο τροφοδοσίες εφεδρεία',
    cat: 'prot', group: 'storage', prefix: 'Q', poles: true, polesAt: 20, iec: 'σύνθετο: 2 × S00287 + S00154', iecEn: 'composite: 2 × S00287 + S00154',
    bbox: [-15, -15, 25, 25], ports: [up('a1', -10, -15), up('a2', 10, -15), down('b', 0, 25), right('c', 25, 0)],
    prims: [
      ...move([...qBreaker(), ...blade()], -10, 0), ...move([...qBreaker(), ...blade()], 10, 0), L(-10, 15, 10, 15), L(0, 15, 0, 25),
      link(-12, 0, 14, 0), P([[-1.6, 0], [1.6, 0], [0, 2.8]], true), R(14, -3, 9, 6), T(18.5, 0, 2.2, 'ATS'), link(23, 0, 25, 0),
    ],
  },
  genset: {
    name: 'Ηλεκτροπαραγωγό ζεύγος (Η/Ζ)', nameEn: 'Engine generator set',
    label: 'Η/Ζ', labelEn: 'Genset',
    keywords: 'genset diesel generator ηλεκτροπαραγωγό ζεύγος ηζ γεννήτρια εφεδρεία ντίζελ',
    cat: 'conv', group: 'storage', prefix: 'G', iec: 'σύνθετο: S00819 (G) + S00147 + S00059 (κινητήρας D)', iecEn: 'composite: S00819 (G) + S00147 + S00059 (engine D)',
    bbox: [-20, -7, 7, 15], ports: [down('a', 0, 15, 'ac'), left('c', -20, 0)],
    prims: [C(0, 0, 7), T(0, -1.5, 3.5, 'G'), ...acMark(0, 3.5, 5), L(0, 7, 0, 15), R(-20, -5, 10, 10), T(-15, 0, 3.5, 'D'), L(-10, -0.6, -6.97, -0.6), L(-10, 0.6, -6.97, 0.6)],
  },

  mccb_motor: {
    name: 'Αυτόματος διακόπτης με κινητήρα', nameEn: 'Circuit breaker with motor operator',
    keywords: 'mccb acb motor operator αυτόματος διακόπτης κινητήρας τηλεχειρισμός μοτέρ',
    cat: 'prot', group: 'prot', prefix: 'Q', poles: true, iec: 'S00287 + S00192', bbox: [-15, -15, 2, 15],
    ports: [...ports2(), left('c', -15, 0)],
    prims: [...qBreaker(), ...blade(), link(MAKE_X, 0, -7.5, 0), C(-10.5, 0, 3), T(-10.5, 0, 2.5, 'M'), L(-15, 0, -13.5, 0)],
  },
  breaker_release: {
    name: 'Αυτόματος διακόπτης με πηνίο', nameEn: 'Circuit breaker with release coil',
    keywords: 'shunt trip undervoltage release πηνίο εργασίας έλλειψης τάσης απόζευξη αυτόματος διακόπτης mx mn',
    cat: 'prot', group: 'prot', prefix: 'Q', poles: true, iec: 'σύνθετο: S00287 + S00144 + S00305', iecEn: 'composite: S00287 + S00144 + S00305',
    params: { kind: 'shunt' },
    fields: [{ key: 'kind', el: 'Πηνίο', en: 'Release', type: 'select', options: [['shunt', 'Εργασίας (shunt trip)', 'Shunt trip'], ['uv', 'Έλλειψης τάσης (U<)', 'Undervoltage (U<)']] }],
    build: buildRelease,
  },
  mpcb: {
    name: 'Αυτόματος προστασίας κινητήρα', nameEn: 'Motor-protection circuit breaker',
    keywords: 'mpcb motor protection breaker θερμομαγνητικός προστασία κινητήρα αυτόματος',
    cat: 'prot', group: 'prot', prefix: 'Q', poles: true, polesAt: 20, iec: 'σύνθετο: S00287 + S00325 + S00327 (I>)', iecEn: 'composite: S00287 + S00325 + S00327 (I>)',
    bbox: [-5, -20, 4, 25], ports: [up('a', 0, -20), down('b', 0, 25)],
    prims: [
      L(0, -20, 0, -10), ...move(qBreaker(), 0, -5).slice(1), L(0, -1, -4.75, -10.5), L(0, -1, 0, 4.5), link(-3, -7, -3, 3),
      R(-4, 3, 8, 12), L(-4, 9, 4, 9), P([[0, 4.5], [2.2, 4.5], [2.2, 7.5], [0, 7.5], [0, 9]]), T(0, 12, 2.4, 'I>'), L(0, 15, 0, 25),
    ],
  },
  thermal_ol: {
    name: 'Θερμικό υπερφόρτισης', nameEn: 'Thermal overload relay',
    keywords: 'thermal overload relay θερμικό υπερφόρτιση κινητήρας',
    cat: 'prot', group: 'prot', prefix: 'F', poles: true, polesAt: 9, iec: 'S00325', bbox: [-5, -15, 5, 15], ports: ports2(),
    prims: [R(-5, -3, 10, 6), P([[0, -15], [0, -1.6], [2.8, -1.6], [2.8, 1.6], [0, 1.6], [0, 15]])],
  },
  afdd: {
    name: 'Αυτόματος με ανίχνευση τόξου (AFDD)', nameEn: 'Circuit breaker with arc fault detection (AFDD)',
    label: 'AFDD', labelEn: 'AFDD',
    keywords: 'afdd arc fault detection ανίχνευση τόξου πυρκαγιά ηλεκτρικό τόξο',
    cat: 'prot', group: 'prot', prefix: 'F', poles: true, iec: 'σύνθετο: S00287 + S00144 + S00327 με «AFDD»', iecEn: 'composite: S00287 + S00144 + S00327 with "AFDD"',
    bbox: [-16, -15, 2, 15], ports: ports2(),
    prims: [...qBreaker(), ...blade(), link(MAKE_X, 0, -7.5, 0), R(-16, -2.5, 8.5, 5), T(-11.75, 0, 2, 'AFDD')],
  },
  imd: {
    name: 'Επιτηρητής μόνωσης (IMD)', nameEn: 'Insulation monitoring device (IMD)',
    label: 'IMD', labelEn: 'IMD',
    keywords: 'imd insulation monitoring επιτήρηση μόνωσης it riso αντίσταση μόνωσης',
    cat: 'prot', group: 'prot', prefix: 'B', iec: 'S00327 με «R<» + S00200', iecEn: 'S00327 with "R<" + S00200',
    bbox: [-6, -15, 10, 14], ports: [up('a', 0, -15), right('trip', 10, 0)],
    prims: [L(0, -15, 0, -6), R(-6, -6, 12, 12), T(0, 0, 3.5, 'R<'), L(0, 6, 0, 10), ...earthMark(0, 10), link(6, 0, 10, 0)],
  },
  spd_type: {
    name: 'Απαγωγός υπερτάσεων με τύπο (T1, T1+T2, T2, T3)', nameEn: 'Surge protective device with type (T1, T1+T2, T2, T3)',
    label: 'Απαγωγός υπερτάσεων', labelEn: 'SPD',
    keywords: 'spd type 1+2 t1+t2 απαγωγός υπερτάσεων κεραυνικός τύπου 1 2 3 surge',
    cat: 'prot', group: 'prot', prefix: 'F', iec: 'S00373 + τύπος κατά EN 61643-11', iecEn: 'S00373 + type to EN 61643-11',
    params: { type: 'T1+T2' }, fields: [surgeType], build: buildSurge,
  },
  spd_fused: {
    name: 'Απαγωγός υπερτάσεων με ασφάλεια', nameEn: 'SPD with back-up fuse',
    keywords: 'spd fuse backup απαγωγός υπερτάσεων ασφάλεια προασφάλιση',
    cat: 'prot', group: 'prot', prefix: 'F', iec: 'σύνθετο: S00362 + S00373', iecEn: 'composite: S00362 + S00373',
    params: { type: 'T2' }, fields: [surgeType], build: buildFused,
  },
  spd_signal: {
    name: 'Απαγωγός γραμμής σήματος / δεδομένων', nameEn: 'SPD for signal / data line',
    keywords: 'spd signal data line απαγωγός σήματος δεδομένων rs485 ethernet en 61643-21',
    cat: 'prot', group: 'prot', prefix: 'F', iec: 'σύνθετο: S00002 + S00373', iecEn: 'composite: S00002 + S00373',
    bbox: [-2, -15, 13, 15], ports: [up('a', 0, -15, 'sig'), down('b', 0, 15, 'sig')],
    prims: [L(0, -15, 0, 15), L(-1.6, 3.2, 1.6, 1.6), L(-1.6, 4.8, 1.6, 3.2), D(0, -9, 0.6), P([[0, -9], [9, -9], [9, -2.6]]), ...move(surgeBox(-5), 9, 0), L(9, 5, 9, 10), ...move(earthMark(0, 0), 9, 10)],
  },
  n_link: {
    name: 'Λυόμενη σύνδεση ουδετέρου', nameEn: 'Removable neutral link',
    keywords: 'neutral link pen n-pe bridge λυόμενη σύνδεση ουδέτερος γέφυρα γείωση ουδετέρου',
    cat: 'prot', group: 'prot', prefix: 'Q', iec: 'S00044', bbox: [-2, -15, 5, 15], ports: ports2(),
    prims: [C(0, -4, 1), C(0, 4, 1), L(-1, -4, -1, 4), L(1, -4, 1, 4), L(0, -15, 0, -5), L(0, 5, 0, 15), T(3.2, 0, 2.5, 'N')],
  },

  aux_contact: {
    name: 'Βοηθητική επαφή (NO / NC / μεταγωγική)', nameEn: 'Auxiliary contact (NO / NC / change-over)',
    label: 'Βοηθητική επαφή', labelEn: 'Auxiliary contact',
    keywords: 'auxiliary contact no nc co βοηθητική επαφή εργασίας ηρεμίας μεταγωγική ένδειξη',
    cat: 'meter', group: 'control', prefix: 'K', iec: 'S00227 / S00229 / S00230',
    params: { kind: 'no' },
    fields: [{ key: 'kind', el: 'Επαφή', en: 'Contact', type: 'select', options: [['no', 'Εργασίας (NO)', 'Make (NO)'], ['nc', 'Ηρεμίας (NC)', 'Break (NC)'], ['co', 'Μεταγωγική (CO)', 'Change-over (CO)']] }],
    build: buildAux,
  },
  contact_time: {
    name: 'Επαφή με χρονοκαθυστέρηση', nameEn: 'Time-delay contact',
    keywords: 'timer delay contact on off χρονικό χρονοκαθυστέρηση επαφή χρονορελέ',
    cat: 'meter', group: 'control', prefix: 'K', iec: 'S00243 / S00244 / S00245 / S00246',
    params: { kind: 'no_on' },
    fields: [{ key: 'kind', el: 'Λειτουργία', en: 'Function', type: 'select', options: [
      ['no_on', 'NO, καθυστέρηση στο κλείσιμο', 'NO, delayed closing'],
      ['no_off', 'NO, καθυστέρηση στο άνοιγμα', 'NO, delayed opening'],
      ['nc_on', 'NC, καθυστέρηση στο άνοιγμα', 'NC, delayed opening'],
      ['nc_off', 'NC, καθυστέρηση στο κλείσιμο', 'NC, delayed closing'],
    ] }],
    build: buildDelay,
  },
  push_button: {
    name: 'Μπουτόν', nameEn: 'Push-button',
    keywords: 'push button start stop μπουτόν πλήκτρο εκκίνηση στάση',
    cat: 'meter', group: 'control', prefix: 'S', iec: 'S00254 (NC: S00229 + S00171)',
    params: { kind: 'no' },
    fields: [{ key: 'kind', el: 'Επαφή', en: 'Contact', type: 'select', options: [['no', 'Εργασίας (NO)', 'Make (NO)'], ['nc', 'Ηρεμίας (NC)', 'Break (NC)']] }],
    build: buildPush,
  },
  estop: {
    name: 'Διακόπτης έκτακτης ανάγκης', nameEn: 'Emergency stop',
    keywords: 'emergency stop έκτακτη ανάγκη μανιτάρι στοπ e-stop',
    cat: 'meter', group: 'control', prefix: 'S', iec: 'S00258',
    bbox: [-13, -15, 5, 15], ports: [up('a', 0, -15, 'sig'), down('b', 0, 15, 'sig')],
    prims: [
      ...breakContact(), link(BREAK_X, 0, -4, 0), P([[-4, 0], [-5, 2], [-6, 0]]), link(-6, 0, -11, 0),
      P([...arc(-11, 0, 2.5, 90, 270).pts.map(([x, y]) => [-11 + (x + 11) * 0.75, y])], true),
      C(-5, -4, 2), ...arrowFilled(-6.3, -4, -3.7, -4, 1.1),
    ],
  },
  key_switch: {
    name: 'Διακόπτης με κλειδί', nameEn: 'Key-operated switch',
    keywords: 'key switch κλειδί κλειδοδιακόπτης τοπικά απομακρυσμένα local remote',
    cat: 'meter', group: 'control', prefix: 'S', iec: 'S00227 + S00179', bbox: [-13, -15, 1, 15],
    ports: [up('a', 0, -15, 'sig'), down('b', 0, 15, 'sig')],
    prims: [...makeContact(), link(MAKE_X, 0, -10.3, 0), C(-11, -1.3, 1.3), P([[-11.5, -0.1], [-12.3, 2.8], [-9.7, 2.8], [-10.5, -0.1]])],
  },
  time_switch: {
    name: 'Χρονοδιακόπτης', nameEn: 'Time switch',
    keywords: 'time switch timer clock χρονοδιακόπτης ρολόι φωτισμός',
    cat: 'meter', group: 'control', prefix: 'B', iec: 'S00227 + S00193', bbox: [-14, -15, 1, 15], ports: ports2(),
    prims: [...makeContact(), link(MAKE_X, 0, -8, 0), C(-11, 0, 3), ...clockHands(-11, 0)],
  },
  twilight: {
    name: 'Διακόπτης λυκόφωτος (φωτοκύτταρο)', nameEn: 'Twilight switch (light sensor)',
    keywords: 'twilight photocell light sensor φωτοκύτταρο λυκόφως φωτισμός',
    cat: 'meter', group: 'control', prefix: 'B', iec: 'σύνθετο: S00227 + S00059 + S00127', iecEn: 'composite: S00227 + S00059 + S00127',
    bbox: [-20, -15, 1, 15], ports: ports2(),
    prims: [...makeContact(), link(MAKE_X, 0, -8, 0), R(-15, -3, 7, 6), T(-11.5, 0, 2.2, 'lx<'), ...lightArrows(-15.6, -1)],
  },

  instrument: {
    name: 'Όργανο ένδειξης (W, var, cosφ, Hz)', nameEn: 'Indicating instrument (W, var, power factor, Hz)',
    label: 'Όργανο ένδειξης', labelEn: 'Instrument',
    keywords: 'wattmeter varmeter power factor frequency meter βαττόμετρο var συνφ cosφ συχνόμετρο άεργος ισχύς hz',
    cat: 'meter', group: 'meter', prefix: 'P', iec: 'S00910 (var: S00916, cosφ: S00917, Hz: S00919)', iecEn: 'S00910 (var: S00916, power factor: S00917, Hz: S00919)',
    params: { unit: 'W' },
    fields: [{ key: 'unit', el: 'Μέγεθος', en: 'Quantity', type: 'select', options: [['W', 'Ενεργός ισχύς (W)', 'Active power (W)'], ['kW', 'Ενεργός ισχύς (kW)', 'Active power (kW)'], ['var', 'Άεργος ισχύς (var)', 'Reactive power (var)'], ['kvar', 'Άεργος ισχύς (kvar)', 'Reactive power (kvar)'], ['cosφ', 'Συντελεστής ισχύος (cosφ)', 'Power factor'], ['Hz', 'Συχνότητα (Hz)', 'Frequency (Hz)'], ['kV', 'Τάση (kV)', 'Voltage (kV)'], ['kA', 'Ένταση (kA)', 'Current (kA)']] }],
    build: buildInstrument,
  },
  meter_int: {
    name: 'Μετρητής αέργου ενέργειας / ωρών', nameEn: 'Reactive energy / hour meter',
    keywords: 'varh kvarh reactive energy hour meter άεργος ενέργεια μετρητής ωρών λειτουργίας ah',
    cat: 'meter', group: 'meter', prefix: 'P', iec: 'S00945 (varh), S00931 (h), S00932 (Ah)',
    params: { unit: 'kvarh' },
    fields: [{ key: 'unit', el: 'Μέγεθος', en: 'Quantity', type: 'select', options: [['kvarh', 'Άεργος ενέργεια (kvarh)', 'Reactive energy (kvarh)'], ['varh', 'Άεργος ενέργεια (varh)', 'Reactive energy (varh)'], ['h', 'Ώρες λειτουργίας (h)', 'Operating hours (h)'], ['Ah', 'Φορτίο (Ah)', 'Charge (Ah)']] }],
    build: buildInteg,
  },
  analyser: {
    name: 'Αναλυτής δικτύου', nameEn: 'Network analyser',
    keywords: 'network analyser power quality αναλυτής δικτύου ποιότητα ισχύος πολυόργανο multimeter',
    cat: 'meter', group: 'meter', prefix: 'P', iec: 'S00059 με μεγέθη κατά A00144', iecEn: 'S00059 with quantities to A00144',
    bbox: [-10, -15, 15, 7], ports: [up('a', 0, -15), left('s', -10, 0), right('com', 15, 0)],
    prims: [L(0, -15, 0, -7), R(-10, -7, 20, 14), T(0, -4, 2.2, 'V  A  Hz'), T(0, 0, 2.2, 'W  var'), T(0, 4, 2.2, 'PF  THD'), link(10, 0, 15, 0)],
  },

  ev_charger: {
    name: 'Φορτιστής ηλεκτρικού οχήματος', nameEn: 'EV charging point',
    keywords: 'ev charger wallbox φορτιστής ηλεκτρικό όχημα αυτοκίνητο en 61851',
    cat: 'grid', group: 'grid', prefix: 'X', iec: 'S00059 με «EV» + S00033', iecEn: 'S00059 with "EV" + S00033',
    params: { mode: 'AC' },
    fields: [{ key: 'mode', el: 'Φόρτιση', en: 'Charging', type: 'select', options: [['AC', 'AC', 'AC'], ['DC', 'DC', 'DC']] }],
    build: buildEv,
  },
  heat_pump: {
    name: 'Αντλία θερμότητας / κλιματισμός', nameEn: 'Heat pump / air conditioning',
    keywords: 'heat pump hvac air conditioning αντλία θερμότητας κλιματιστικό ψύξη',
    cat: 'grid', group: 'grid', prefix: 'E', iec: 'S00059 με «HP» + S00819 (M)', iecEn: 'S00059 with "HP" + S00819 (M)',
    ...consumer([C(-4, 0, 3), T(-4, 0, 2.5, 'M'), T(4, 0, 3, 'HP')], 9),
  },
  heater: {
    name: 'Θερμαντικό στοιχείο', nameEn: 'Heating element',
    keywords: 'heater heating element θερμαντικό αντίσταση θέρμανση πίνακα θερμοσίφωνας',
    cat: 'grid', group: 'grid', prefix: 'E', iec: 'S00566', bbox: [-1.5, -10, 1.5, 10], ports: ports2(10),
    prims: [R(-1.5, -5, 3, 10), L(-1.5, -2.5, 1.5, -2.5), L(-1.5, 0, 1.5, 0), L(-1.5, 2.5, 1.5, 2.5), L(0, -10, 0, -5), L(0, 5, 0, 10)],
  },
  luminaire: {
    name: 'Φωτιστικό σημείο', nameEn: 'Lighting point',
    keywords: 'light lighting luminaire φωτιστικό φωτισμός φως περιμετρικός',
    cat: 'grid', group: 'grid', prefix: 'E', iec: 'S00481', bbox: [-3, -15, 3, 3], ports: [up('a', 0, -15, 'ac')],
    prims: [L(0, -15, 0, 0), L(-3, -3, 3, 3), L(-3, 3, 3, -3)],
  },
  fan: {
    name: 'Ανεμιστήρας', nameEn: 'Fan',
    keywords: 'fan ventilation ανεμιστήρας εξαερισμός αερισμός οικίσκος',
    cat: 'grid', group: 'grid', prefix: 'G', iec: 'S01421', bbox: [-5, -15, 5, 5], ports: [up('a', 0, -15, 'ac')],
    prims: [L(0, -15, 0, -5), R(-5, -5, 10, 10), ellipse(-1.75, 0, 1.75, 1), ellipse(1.75, 0, 1.75, 1)],
  },
  socket3: {
    name: 'Τριφασικός ρευματοδότης', nameEn: 'Three-phase socket outlet',
    keywords: 'socket three phase cee τριφασική πρίζα ρευματοδότης βιομηχανικός',
    cat: 'grid', group: 'grid', prefix: 'X', iec: 'S00460 + S00002', bbox: [-4, -15, 4, 3], ports: [up('a', 0, -15, 'ac')],
    prims: [L(0, -15, 0, -0.5), L(-4, -0.5, 4, -0.5), arc(0, 3, 3.5, 180, 360), L(-1.6, -9.2, 1.6, -10.8), L(-1.6, -7.7, 1.6, -9.3), L(-1.6, -6.2, 1.6, -7.8)],
  },

  earth_fe: {
    name: 'Λειτουργική γείωση (FE)', nameEn: 'Functional earthing (FE)',
    keywords: 'functional earth fe noiseless λειτουργική γείωση αθόρυβη',
    cat: 'earth', group: 'earth', prefix: '', iec: 'S01408', bbox: [-7, -10, 7, 5], ports: [up('a', 0, -10, 'pe')],
    prims: [L(0, -10, 0, 0), ...earthMark(0, 0), arc(0, 4.8, 6.8, 180, 360, 24)],
  },
  bonding_fe: {
    name: 'Λειτουργική ισοδυναμική σύνδεση (πλαίσιο)', nameEn: 'Functional equipotential bonding (frame)',
    label: 'Σύνδεση με πλαίσιο', labelEn: 'Frame bonding',
    keywords: 'frame chassis functional bonding πλαίσιο σασί μάζα λειτουργική ισοδυναμική',
    cat: 'earth', group: 'earth', prefix: '', iec: 'S01409', bbox: [-6.5, -10, 4, 4], ports: [up('a', 0, -10, 'pe')],
    prims: [L(0, -10, 0, 0), L(-4, 0, 4, 0), L(-4, 0, -6, 3.5), L(0, 0, -2, 3.5), L(4, 0, 2, 3.5)],
  },
  earth_rod: {
    name: 'Ηλεκτρόδιο γείωσης (ράβδος)', nameEn: 'Earth electrode (rod)',
    keywords: 'earth rod electrode ράβδος γείωσης ηλεκτρόδιο πάσσαλος',
    cat: 'earth', group: 'earth', prefix: 'X', iec: 'σύνθετο: S00200 + ράβδος (όχι ειδικό σύμβολο)', iecEn: 'composite: S00200 + rod (no dedicated symbol)',
    bbox: [-4, -10, 4, 12], ports: [up('a', 0, -10, 'pe')],
    prims: [L(0, -10, 0, 8), S([[-0.6, -4], [0.6, -4], [0.6, 6], [-0.6, 6]]), ...earthMark(0, 8)],
  },
  earth_ring: {
    name: 'Θεμελιακή γείωση / περιμετρικός βρόχος', nameEn: 'Foundation / ring earth electrode',
    label: 'Θεμελιακή γείωση', labelEn: 'Foundation earth',
    keywords: 'foundation earth ring electrode θεμελιακή γείωση βρόχος περιμετρική',
    cat: 'earth', group: 'earth', prefix: 'X', iec: 'σύνθετο: S00200 + βρόχος (όχι ειδικό σύμβολο)', iecEn: 'composite: S00200 + ring (no dedicated symbol)',
    bbox: [-10, -10, 10, 10], ports: [up('a', 0, -10, 'pe')],
    prims: [L(0, -10, 0, -4), P([[-9, -4], [9, -4], [9, 9], [-9, 9]], true), D(0, -4, 0.8), L(0, -4, 0, 1), ...earthMark(0, 1)],
  },
  test_joint: {
    name: 'Λυόμενος σύνδεσμος ελέγχου γείωσης', nameEn: 'Earthing test joint',
    label: 'Σημείο ελέγχου', labelEn: 'Test joint',
    keywords: 'test joint clamp measuring point λυόμενος σύνδεσμος σημείο ελέγχου μέτρησης γείωση',
    cat: 'earth', group: 'earth', prefix: 'X', iec: 'S00044 + S00212', bbox: [-1.5, -10, 6, 10], ports: [up('a', 0, -10, 'pe'), down('b', 0, 10, 'pe')],
    prims: [C(0, -2.5, 1), C(0, 2.5, 1), L(-1, -2.5, -1, 2.5), L(1, -2.5, 1, 2.5), L(0, -10, 0, -3.5), L(0, 3.5, 0, 10), D(0, 6.5, 0.6), L(0, 6.5, 4.5, 6.5), D(4.5, 6.5, 0.9)],
  },
  air_terminal: {
    name: 'Ακίδα αλεξικέραυνου', nameEn: 'Air-termination rod',
    keywords: 'lightning rod air terminal αλεξικέραυνο ακίδα συλλεκτήριο αντικεραυνική en 62305',
    cat: 'earth', group: 'earth', prefix: 'X', iec: 'σύμβολο έργου (όχι IEC 60617)', iecEn: 'project symbol (not in IEC 60617)',
    bbox: [-3, -15, 3, 5], ports: [down('a', 0, 5, 'pe')],
    prims: [S([[0, -15], [-0.7, -11], [0.7, -11]]), P([[0, -11], [0, 0]], false, { width: 0.7 }), L(-3, 0, 3, 0), L(0, 0, 0, 5)],
  },

  ppc: {
    name: 'Ελεγκτής πάρκου (PPC)', nameEn: 'Power plant controller (PPC)',
    label: 'PPC', labelEn: 'PPC',
    keywords: 'ppc power plant controller ελεγκτής πάρκου ρύθμιση ισχύος p q',
    cat: 'meter', group: 'comms', prefix: 'K', iec: 'S00909 με «PPC»', iecEn: 'S00909 with "PPC"',
    ...box4(10, 5, [P([[5, -5], [10, 0], [5, 5]]), T(-2, -1.5, 2.5, 'PPC'), T(-2, 2.3, 1.8, 'P  Q')]),
  },
  rtu: {
    name: 'Τερματική μονάδα τηλεχειρισμού (RTU)', nameEn: 'Remote terminal unit (RTU)',
    label: 'RTU', labelEn: 'RTU',
    keywords: 'rtu remote terminal unit scada τηλεχειρισμός τηλεμετρία iec 60870 61850 plc',
    cat: 'meter', group: 'comms', prefix: 'K', iec: 'S00059 με «RTU»', iecEn: 'S00059 with "RTU"',
    ...box4(10, 5, [T(0, 0, 3, 'RTU')]),
  },
  scada: {
    name: 'Σταθμός εποπτείας (SCADA)', nameEn: 'SCADA workstation',
    label: 'SCADA', labelEn: 'SCADA',
    keywords: 'scada hmi workstation εποπτεία σταθμός υπολογιστής οθόνη',
    cat: 'meter', group: 'comms', prefix: 'K', iec: 'S00059 με «SCADA»', iecEn: 'S00059 with "SCADA"',
    ...box4(10, 5, [T(0, 0, 3, 'SCADA')]),
  },
  datalogger: {
    name: 'Καταγραφικό δεδομένων (datalogger)', nameEn: 'Data logger',
    label: 'Datalogger', labelEn: 'Data logger',
    keywords: 'datalogger data logger καταγραφικό δεδομένα παρακολούθηση inverter rs485',
    cat: 'meter', group: 'comms', prefix: 'K', iec: 'S00059 με «LOG»', iecEn: 'S00059 with "LOG"',
    ...box4(10, 5, [T(0, 0, 3, 'LOG')]),
  },
  weather: {
    name: 'Μετεωρολογικός σταθμός', nameEn: 'Weather station',
    keywords: 'weather station meteo μετεωρολογικός σταθμός ακτινοβολία θερμοκρασία άνεμος',
    cat: 'meter', group: 'comms', prefix: 'B', iec: 'S00059 με «G T v»', iecEn: 'S00059 with "G T v"',
    ...box4(10, 5, [L(-10 / 3, -5, -10 / 3, 5), L(10 / 3, -5, 10 / 3, 5), T(-20 / 3, 0, 3, 'G'), T(0, 0, 3, 'T'), T(20 / 3, 0, 3, 'v')]),
  },
  sensor: {
    name: 'Αισθητήρας (ακτινοβολία, θερμοκρασία, άνεμος)', nameEn: 'Sensor (irradiance, temperature, wind)',
    label: 'Αισθητήρας', labelEn: 'Sensor',
    keywords: 'sensor irradiance pyranometer temperature wind anemometer αισθητήρας πυρανόμετρο ακτινοβολία θερμοκρασία άνεμος ανεμόμετρο',
    cat: 'meter', group: 'comms', prefix: 'B', iec: 'S00059 με το μέγεθος (ακτινοβολία + S00127)', iecEn: 'S00059 with the quantity (irradiance + S00127)',
    params: { quantity: 'G' },
    fields: [{ key: 'quantity', el: 'Μέγεθος', en: 'Quantity', type: 'select', options: [['G', 'Ακτινοβολία (G)', 'Irradiance (G)'], ['T', 'Θερμοκρασία (T)', 'Temperature (T)'], ['v', 'Ταχύτητα ανέμου (v)', 'Wind speed (v)']] }],
    build: buildSensor,
  },
  net_switch: {
    name: 'Μεταγωγέας δικτύου (switch)', nameEn: 'Network switch',
    keywords: 'network switch ethernet lan μεταγωγέας δικτύου δεδομένα',
    cat: 'meter', group: 'comms', prefix: 'K', iec: 'S00059 με «SWITCH»', iecEn: 'S00059 with "SWITCH"',
    params: { ports: 4 },
    fields: [{ key: 'ports', el: 'Θύρες', en: 'Ports', type: 'int', min: 2, max: 24 }],
    build: buildSwitchNet,
  },
  router: {
    name: 'Δρομολογητής / modem (4G)', nameEn: 'Router / modem (4G)',
    keywords: 'router modem 4g 5g lte gsm δρομολογητής ίντερνετ vpn κεραία',
    cat: 'meter', group: 'comms', prefix: 'K', iec: 'S00059 με «ROUTER» + S01102', iecEn: 'S00059 with "ROUTER" + S01102',
    params: { antenna: true },
    fields: [{ key: 'antenna', el: 'Κεραία', en: 'Antenna', type: 'bool' }],
    build: buildRouter,
  },
  fo_converter: {
    name: 'Μετατροπέας οπτικής ίνας', nameEn: 'Fibre-optic converter',
    keywords: 'fibre optic media converter οπτική ίνα μετατροπέας sfp',
    cat: 'meter', group: 'comms', prefix: 'T', iec: 'S00213 + S01318', bbox: [-6, -10, 6, 10],
    ports: [up('a', 0, -10, 'sig'), down('b', 0, 10, 'sig')],
    prims: [L(0, -10, 0, -6), L(0, 6, 0, 10), R(-6, -6, 12, 12), L(-6, 6, 6, -6), T(-2.8, -3, 2, 'LAN'), C(2.8, 2.8, 2.1), ...arrowFilled(1.3, 3.3, 2.9, 1.7, 1), ...arrowFilled(2.5, 4.1, 4.1, 2.5, 1)],
  },
  fibre: {
    name: 'Γραμμή οπτικής ίνας', nameEn: 'Optical fibre link',
    keywords: 'optical fibre cable οπτική ίνα καλώδιο',
    cat: 'meter', group: 'comms', prefix: 'W', iec: 'S01318', bbox: [-3, -10, 3, 10],
    ports: [up('a', 0, -10, 'sig'), down('b', 0, 10, 'sig')],
    prims: [L(0, -10, 0, 10), C(0, 0, 3), ...arrowFilled(-2.2, 0.2, 0.2, -2.2, 1.3), ...arrowFilled(-0.2, 2.2, 2.2, -0.2, 1.3)],
  },
  gps_clock: {
    name: 'Ρολόι συγχρονισμού GPS', nameEn: 'GPS master clock',
    keywords: 'gps clock ntp ptp irig time server ρολόι συγχρονισμός χρόνος',
    cat: 'meter', group: 'comms', prefix: 'B', iec: 'S00960 + S01102', bbox: [-5, -11, 5, 5],
    ports: [down('b', 0, 5, 'sig'), left('l', -5, 0), right('r', 5, 0)],
    prims: [C(0, 0, 5), C(0, 0, 4), ...clockHands(0, 0), ...antenna(0, -5)],
  },
  ripple_rx: {
    name: 'Δέκτης ακουστικής συχνότητας (ΤΑΣ)', nameEn: 'Ripple-control receiver',
    label: 'Δέκτης ΤΑΣ', labelEn: 'Ripple receiver',
    keywords: 'ripple control receiver tas δέκτης τηλεχειρισμού ακουστικής συχνότητας τασ',
    cat: 'meter', group: 'comms', prefix: 'K', iec: 'S00059 με «RCR»', iecEn: 'S00059 with "RCR"',
    bbox: [-8, -15, 10, 5], ports: [up('a', 0, -15, 'ac'), right('r', 10, 0)],
    prims: [L(0, -15, 0, -5), R(-8, -5, 16, 10), T(0, -1.8, 2.5, 'RCR'), ...acMark(-2.2, 2.4, 3.6), ...acMark(2.2, 2.4, 3.6), link(8, 0, 10, 0)],
  },
  camera: {
    name: 'Κάμερα επιτήρησης (CCTV)', nameEn: 'CCTV camera',
    label: 'CCTV', labelEn: 'CCTV',
    keywords: 'cctv camera security κάμερα επιτήρηση ασφάλεια συναγερμός',
    cat: 'meter', group: 'comms', prefix: 'B', iec: 'S00059 με «CCTV»', iecEn: 'S00059 with "CCTV"',
    ...box4(10, 5, [T(0, 0, 3, 'CCTV')]),
  },
};
