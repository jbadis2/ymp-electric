import { L, P, R, C, D, T, S, arc, dcMark, acMark, earthMark, ports2, PIV, blade, qDisconnector, qSwitchDisc, qBreaker, arrowFilled } from './prims.js?v=__BUILD__';

const DASH = { dashed: true };
const up = (y = -15, x = 0, id = 'a') => ({ id, x, y, d: 'up' });
const down = (y = 15, x = 0, id = 'b') => ({ id, x, y, d: 'down' });
const sig = (id, x, y, d) => ({ id, x, y, d, k: 'sig' });
const textW = (s, h) => s.length * h * 0.82;
const fitH = (s, h, w) => Math.min(h, w / Math.max(1, s.length * 0.84));
const strokes = (x, y) => [L(x - 1.3, y + 1.25, x - 0.1, y - 1.25), L(x + 0.1, y + 1.25, x + 1.3, y - 1.25)];
const plates = (x, y, w = 3.5) => [L(x - w, y, x + w, y), L(x - w, y + 1.6, x + w, y + 1.6)];
const chevron = (x, y, dir) => P([[x - 1.8, y - dir * 1.8], [x, y], [x + 1.8, y - dir * 1.8]]);
const earthSmall = (x, y) => [L(x - 2.5, y, x + 2.5, y), L(x - 1.5, y + 1.2, x + 1.5, y + 1.2), L(x - 0.6, y + 2.4, x + 0.6, y + 2.4)];


function winding(kind, x, y, s = 2.4) {
  const k = kind.toUpperCase().replace('N', '');
  const c = s * 0.87, d = s * 0.5;
  if (k === 'D') return [P([[x - c, y + d], [x + c, y + d], [x, y - s]], true)];
  if (k === 'Z') {
    const u = s * 0.62;
    return [
      P([[x, y], [x, y - u], [x + u * 0.87, y - u * 1.5]]),
      P([[x, y], [x + u * 0.87, y + u * 0.5], [x + u * 0.87, y + u * 1.5]]),
      P([[x, y], [x - u * 0.87, y + u * 0.5], [x - u * 1.74, y]]),
    ];
  }
  return [L(x, y, x, y + s), L(x, y, x - c, y - d), L(x, y, x + c, y - d)];
}

const starDown = (x, y, s = 3) => [L(x, y, x - s * 0.87, y + s * 0.5), L(x, y, x + s * 0.87, y + s * 0.5)];

function tapArrow(kind, x1, y1, x2, y2) {
  if (kind === 'oltc') return [...arrowFilled(x1, y1, x2, y2), P([[x2 - 1.6, y2 + 3], [x2 - 0.4, y2 + 3], [x2 - 0.4, y2 + 1.8], [x2 + 0.8, y2 + 1.8]])];
  if (kind === 'detc') {
    const a = Math.atan2(y2 - y1, x2 - x1), nx = -Math.sin(a) * 1.3, ny = Math.cos(a) * 1.3;
    return [L(x1, y1, x2, y2), L(x2 - nx, y2 - ny, x2 + nx, y2 + ny)];
  }
  return [];
}

const CLOCK = Array.from({ length: 12 }, (_, i) => [String(i), String(i), String(i)]);
const HV_CONN = [['D', 'Τρίγωνο (D)', 'Delta (D)'], ['Y', 'Αστέρας (Y)', 'Star (Y)'], ['YN', 'Αστέρας με ουδέτερο (YN)', 'Star with neutral (YN)'], ['Z', 'Τεθλασμένος αστέρας (Z)', 'Zigzag (Z)']];
const LV_CONN = [['d', 'Τρίγωνο (d)', 'Delta (d)'], ['y', 'Αστέρας (y)', 'Star (y)'], ['yn', 'Αστέρας με ουδέτερο (yn)', 'Star with neutral (yn)'], ['z', 'Τεθλασμένος αστέρας (z)', 'Zigzag (z)'], ['zn', 'Τεθλασμένος αστέρας με ουδέτερο (zn)', 'Zigzag with neutral (zn)']];
const TAP_FIELD = { key: 'tap', el: 'Ρύθμιση τάσης', en: 'Tap changer', type: 'select', options: [['none', 'Χωρίς', 'None'], ['detc', 'Εκτός τάσης', 'De-energised (DETC)'], ['oltc', 'Υπό φορτίο', 'On-load (OLTC)']] };

function buildTransformerVg(p) {
  const text = `${p.hv}${p.lv}${p.clock}`;
  const w = textW(text, 2.4), tx = 8.5 + w / 2;
  const prims = [
    C(0, -5, 6.5), C(0, 5, 6.5), L(0, -15, 0, -11.5), L(0, 11.5, 0, 15),
    ...winding(p.hv, 0, p.hv === 'YN' ? -5 : -5.5), ...winding(p.lv, 0, 5),
    T(tx, -8, 2.4, text), ...tapArrow(p.tap, -8.5, 3.2, 8.5, -3.2),
  ];
  const ports = [up(), down()];
  const lvN = p.neutral && p.lv.endsWith('n');
  if (lvN) {
    prims.push(D(0, 5, 0.6), L(0, 5, 10, 5));
    ports.push({ id: 'n', x: 10, y: 5, d: 'right' });
  }
  if (p.hv === 'YN') {
    prims.push(D(0, -5, 0.6), L(0, -5, -10, -5));
    ports.push({ id: 'nh', x: -10, y: -5, d: 'left' });
  }
  return { bbox: [p.hv === 'YN' ? -10 : p.tap === 'none' ? -6.5 : -8.5, -15, tx + w / 2, 15], ports, prims };
}

function buildTransformer3(p) {
  const text = `${p.hv}${p.lv1}${p.clock1}${p.lv2}${p.clock2}`;
  const w = textW(text, 2.4), tx = 7 + w / 2;
  const prims = [
    C(0, -4.5, 5.5), C(-5, 4, 5.5), C(5, 4, 5.5),
    L(0, -15, 0, -10), L(-5, 9.5, -5, 15), L(5, 9.5, 5, 15),
    ...winding(p.hv, 0, -6, 2.2), ...winding(p.lv1, -6, 5, 2.2), ...winding(p.lv2, 6, 5, 2.2),
    T(tx, -10, 2.4, text), ...tapArrow(p.tap, -8.5, -1, 8.5, -5.5),
  ];
  const ports = [up(), down(15, -5, 'b1'), down(15, 5, 'b2')];
  let left = -10.5, right = 10.5;
  if (p.neutral && p.lv1.endsWith('n')) { prims.push(D(-6, 5, 0.6), L(-6, 5, -15, 5)); ports.push({ id: 'n1', x: -15, y: 5, d: 'left' }); left = -15; }
  if (p.neutral && p.lv2.endsWith('n')) { prims.push(D(6, 5, 0.6), L(6, 5, 15, 5)); ports.push({ id: 'n2', x: 15, y: 5, d: 'right' }); right = 15; }
  return { bbox: [left, -15, Math.max(right, tx + w / 2), 15], ports, prims };
}

function buildAutotransformer(p) {
  const pts = [];
  for (let i = 0; i <= 12; i++) { const a = (Math.PI / 2) * (i / 12); pts.push([5.5 * Math.cos(a), 2 - 11 * Math.sin(a)]); }
  return {
    bbox: [p.tap === 'none' ? -5.5 : -8.5, -15, p.tap === 'none' ? 5.5 : 9.5, 15], ports: ports2(),
    prims: [C(0, 2, 5.5), P(pts), L(0, -15, 0, -9), L(0, 7.5, 0, 15), ...tapArrow(p.tap, -8.5, 5, 8.5, -1)],
  };
}

function buildEarthingTransformer(p) {
  const prims = [L(0, -15, 0, -11.5), C(0, -5, 6.5), ...winding('Z', 0, -5, 3), D(0, -5, 0.6), L(0, -5, 10, -5)];
  const ports = [up(), { id: 'n', x: 10, y: -5, d: 'right' }];
  if (p.aux) {
    prims.push(C(0, 5, 6.5), ...winding('Y', 0, 5), L(0, 11.5, 0, 15));
    ports.push(down());
  }
  return { bbox: [-6.5, -15, 10, p.aux ? 15 : 1.5], ports, prims };
}

const reactorBody = (y = 0, r = 5) => [L(0, -15, 0, y), L(0, y, -r, y), arc(0, y, r, 180, 450, 24)];

const coilV = (x, y0, n, r) => Array.from({ length: n }, (_, i) => arc(x, y0 + r + i * 2 * r, r, -90, 90, 8));

function buildCapacitorBank(p) {
  if (p.conn === 'YY') {
    const side = (x) => [L(x, -10, x, -6), ...plates(x, -6, 3), L(x, -4.4, x, 3), ...starDown(x, 3)];
    return {
      bbox: [-8.5, -15, 8.5, 5], ports: [up()],
      prims: [L(0, -15, 0, -10), L(-5, -10, 5, -10), ...side(-5), ...side(5), L(-5, 3, 5, 3), C(0, 3, 1.8)],
    };
  }
  const prims = [L(0, -15, 0, -6), ...plates(0, -6)];
  if (p.conn === 'D') {
    prims.push(L(0, -4.4, 0, 0), P([[0, 0], [-2.4, 4.2], [2.4, 4.2]], true));
    return { bbox: [-3.5, -15, 3.5, 4.2], ports: [up()], prims };
  }
  prims.push(L(0, -4.4, 0, 1), ...starDown(0, 1));
  if (p.conn === 'YN') {
    prims.push(D(0, 1, 0.6), P([[0, 1], [6, 1], [6, 5]]), ...earthSmall(6, 5));
    return { bbox: [-3.5, -15, 8.5, 7.4], ports: [up()], prims };
  }
  return { bbox: [-3.5, -15, 3.5, 2.5], ports: [up()], prims };
}

function buildFilter(p) {
  const prims = [L(0, -15, 0, -11), ...plates(0, -11), L(0, -9.4, 0, -5), ...coilV(0, -5, 4, 1.25), L(0, 5, 0, 9), ...starDown(0, 9)];
  if (p.damping) prims.push(P([[0, -6.5], [6, -6.5], [6, -4]]), R(4.5, -4, 3, 8), P([[6, 4], [6, 6.5], [0, 6.5]]));
  return { bbox: [-3.5, -15, p.damping ? 7.5 : 3.5, 10.5], ports: [up()], prims };
}

function buildStatcom(p) {
  if (p.kind === 'svc') {
    return {
      bbox: [-4, -15, 11.5, 12.5], ports: [up()],
      prims: [
        L(0, -15, 0, -9), L(-2, -9, 2, -9), L(-2, -4, 2, -4),
        L(-2, -9, -2, -4), P([[-3.5, -7.8], [-0.5, -7.8], [-2, -5.2]], true), L(-3.5, -5.2, -0.5, -5.2), L(-2.4, -5.2, -4, -4.2),
        L(2, -9, 2, -4), P([[0.5, -5.2], [3.5, -5.2], [2, -7.8]], true), L(0.5, -7.8, 3.5, -7.8), L(2.4, -7.8, 4, -8.8),
        L(0, -4, 0, -2), ...coilV(0, -2, 4, 1.25), L(0, 8, 0, 11), ...starDown(0, 11),
        D(0, -12, 0.6), P([[0, -12], [8, -12], [8, -1]]), ...plates(8, -1), P([[8, 0.6], [8, 9.5], [0, 9.5]]), D(0, 9.5, 0.6),
      ],
    };
  }
  return {
    bbox: [-8, -15, 8, 13], ports: [up()],
    prims: [
      L(0, -15, 0, -10), R(-8, -10, 16, 16), L(-8, 6, 8, -10), ...acMark(-4, -6, 5), ...dcMark(4, 2),
      P([[-5, 6], [-5, 10.5], [-0.8, 10.5]]), L(-0.8, 8, -0.8, 13), L(0.8, 8, 0.8, 13), P([[0.8, 10.5], [5, 10.5], [5, 6]]),
    ],
  };
}

const EARTH_CLASS = { key: 'cls', el: 'Κλάση ζεύξης (IEC 62271-102)', en: 'Making class (IEC 62271-102)', type: 'select', options: [['', 'Χωρίς ένδειξη', 'Not shown'], ['E0', 'E0 (χωρίς ικανότητα ζεύξης)', 'E0 (no making capacity)'], ['E1', 'E1 (ζεύξη σε βραχυκύκλωμα)', 'E1 (short-circuit making)'], ['E2', 'E2 (αυξημένη αντοχή)', 'E2 (extended)']] };

function buildEarthSwitch(p) {
  const prims = [...qDisconnector(), L(0, PIV, -4.75, -5.5), L(0, PIV, 0, 9), ...earthMark(0, 9)];
  if (p.cls) prims.push(T(4, 0, 2.2, p.cls));
  return { bbox: [-5, -15, p.cls ? 6 : 4, 12.5], ports: [up()], prims };
}

function buildThreePos(p) {
  const prims = [
    ...(p.kind === 'd' ? qDisconnector() : qSwitchDisc()), ...blade(),
    L(-9, -0.5, -9, 3.5), P([[-9, 1.5], [-12.5, 1.5], [-12.5, 6]]), ...earthMark(-12.5, 6),
  ];
  if (p.cls) prims.push(T(-12.5, -1.5, 2.2, p.cls));
  return { bbox: [-16.5, -15, 2, 15], ports: ports2(), prims };
}

function buildIsolatorEs(p) {
  const prims = [L(0, -20, 0, -5), L(-2, -5, 2, -5), L(0, 20, 0, PIV), L(0, PIV, -4.75, -5.5)];
  const branch = (y) => [
    D(0, y, 0.6), L(0, y, 5, y), L(5, y - 2, 5, y + 2), L(14, y, 5, y - 4.6),
    P([[14, y], [17, y], [17, y + 3]]), ...earthSmall(17, y + 3),
  ];
  if (p.side !== 'b') prims.push(...branch(-12));
  if (p.side !== 'a') prims.push(...branch(12));
  return { bbox: [-5, -20, 19.5, 20], ports: ports2(20), prims };
}

const cbLink = (x) => L(-2, 0, x, 0, DASH);

const RELAY_FN = [
  ['I>', 'Υπερένταση χρονική I>', 'Overcurrent, delayed I>'],
  ['I>>', 'Υπερένταση στιγμιαία I>>', 'Overcurrent, instantaneous I>>'],
  ['I0>', 'Σφάλμα γης I0>', 'Earth fault I0>'],
  ['U<', 'Υπόταση U<', 'Undervoltage U<'],
  ['U>', 'Υπέρταση U>', 'Overvoltage U>'],
  ['U0>', 'Ομοπολική τάση U0>', 'Residual voltage U0>'],
  ['f<', 'Υποσυχνότητα f<', 'Underfrequency f<'],
  ['f>', 'Υπερσυχνότητα f>', 'Overfrequency f>'],
  ['df/dt', 'Ρυθμός μεταβολής συχνότητας df/dt', 'Rate of change of frequency df/dt'],
  ['I2>', 'Ασυμμετρία I2>', 'Unbalance I2>'],
  ['T>', 'Θερμοκρασία / θερμική προστασία T>', 'Temperature / thermal protection T>'],
];

function buildRelayFn(p) {
  const code = p.code.trim();
  const prims = [R(-6, -6, 12, 12), T(0, code ? -2.2 : 0, 2.8, p.fn), L(0, -10, 0, -6), L(6, 0, 10, 0, DASH)];
  if (code) prims.push(T(0, 2.8, fitH(code, 2.2, 10.5), code));
  return { bbox: [-6, -10, 10, 6], ports: [sig('a', 0, -10, 'up'), sig('trip', 10, 0, 'right')], prims };
}

function buildRelayProt(p) {
  const rows = [p.l1, p.l2, p.l3].map((s) => s.trim()).filter(Boolean);
  const pitch = 4.6, y0 = -((rows.length - 1) * pitch) / 2;
  const prims = [R(-10, -7.5, 20, 15), L(0, -10, 0, -7.5), L(10, 0, 15, 0, DASH)];
  rows.forEach((s, i) => prims.push(T(0, y0 + i * pitch, fitH(s, 2.6, 18), s)));
  return { bbox: [-10, -10, 15, 7.5], ports: [sig('a', 0, -10, 'up'), sig('trip', 15, 0, 'right')], prims };
}

function buildRelayIU(p) {
  const prims = [
    R(-10, -7.5, 20, 15), L(-5, -10, -5, -7.5), L(5, -10, 5, -7.5), L(10, 0, 15, 0, DASH),
    T(-5, -5.4, 1.8, 'I'), T(5, -5.4, 1.8, 'U'),
    T(0, p.dir === 'none' ? 1 : -0.5, 3, p.fn),
  ];
  if (p.dir === 'fwd') prims.push(...arrowFilled(-4, 4.5, 4, 4.5));
  if (p.dir === 'rev') prims.push(...arrowFilled(4, 4.5, -4, 4.5));
  return { bbox: [-10, -10, 15, 7.5], ports: [sig('a', -5, -10, 'up'), sig('u', 5, -10, 'up'), sig('trip', 15, 0, 'right')], prims };
}

function buildCt(p) {
  const n = +p.cores;
  const ys = n === 1 ? [0] : n === 2 ? [-5, 5] : [-10, 0, 10];
  const prims = [L(0, -15, 0, 15)];
  const ports = ports2();
  ys.forEach((y, i) => {
    prims.push(C(0, y, 3.5), L(3.5, y, 10, y), ...strokes(6.5, y));
    ports.push(sig('s' + (i + 1), 10, y, 'right'));
  });
  return { bbox: [-3.5, -15, 10, 15], ports, prims };
}

const openDelta = (x, y) => [P([[x - 0.35, y - 1.7], [x - 1.9, y + 1], [x + 1.9, y + 1], [x + 0.55, y - 1.35]])];

function buildVt(p) {
  const top = p.fuse ? -25 : -15;
  const one = p.sec === '1';
  const py = -5.5;
  const prims = [L(0, top, 0, py - 4), C(0, py, 4)];
  if (p.fuse) prims.push(R(-2, -21.5, 4, 9));
  const ports = [up(top)];
  if (one) {
    prims.push(C(0, 0, 4), L(0, 4, 0, 10));
    ports.push(sig('s', 0, 10, 'down'));
    return { bbox: [-4, top, 4, 10], ports, prims };
  }
  prims.push(C(-5, 0, 4), C(5, 0, 4), L(-5, 4, -5, 10), L(5, 4, 5, 10));
  if (p.sec === 'od') prims.push(...winding('Y', 0, -6.2, 1.9), ...winding('Y', -5.6, 0.4, 1.9), ...openDelta(5.6, 0.4));
  ports.push(sig('s', -5, 10, 'down'), sig('s2', 5, 10, 'down'));
  return { bbox: [-9, top, 9, 10], ports, prims };
}

function buildSurge(p) {
  const e = p.counter ? 13 : 9;
  const prims = [R(-3, -5, 6, 10), L(0, -15, 0, -2.6), S([[-1.2, -2.6], [1.2, -2.6], [0, 0.6]]), ...earthMark(0, e)];
  if (p.counter) prims.push(L(0, 5, 0, 7), R(-3, 7, 6, 4), T(0, 9, 2.2, 'n'), L(0, 11, 0, 13));
  else prims.push(L(0, 5, 0, 9));
  return { bbox: [-4, -15, 4, e + 3.5], ports: [{ ...up(), k: 'mv' }], prims };
}

function buildGridMv(p) {
  const s = p.voltage.trim();
  const prims = [R(-10, -10, 20, 20), R(-6.6, -6.6, 13.2, 13.2), L(0, 10, 0, 15)];
  for (const v of [-6.6, -2.2, 2.2, 6.6]) prims.push(L(v, -10, v, -6.6), L(v, 6.6, v, 10), L(-10, v, -6.6, v), L(6.6, v, 10, v));
  if (s) prims.push(T(0, 0, fitH(s, 3.4, 12), s));
  return { bbox: [-10, -10, 10, 15], ports: [{ id: 'a', x: 0, y: 15, d: 'down', k: 'mv' }], prims };
}

const STATE = { key: 'state', el: 'Κατάσταση', en: 'Status', type: 'select', options: [['service', 'Σε λειτουργία', 'In service'], ['planned', 'Σχεδιαζόμενος', 'Planned']] };
const side4 = (r) => [up(-r), down(r), { id: 'l', x: -r, y: 0, d: 'left' }, { id: 'r', x: r, y: 0, d: 'right' }];

function buildSubstation(p) {
  const r = 5, prims = [C(0, 0, r)];
  if (p.state === 'service') {
    for (const d of [-3.6, -1.8, 0, 1.8, 3.6]) {
      const h = Math.sqrt(r * r - d * d), u = Math.SQRT1_2;
      prims.push(L((d - h) * u, (d + h) * u, (d + h) * u, (d - h) * u));
    }
  }
  return { bbox: [-r, -r, r, r], ports: side4(r), prims };
}

function buildPvStation(p) {
  const prims = [R(-10, -10, 20, 20), L(-10, 0, 10, 0), ...arrowFilled(-3.5, -9, 1, -4.5), ...arrowFilled(-6.5, -7, -2, -2.5)];
  if (p.state === 'service') for (let c = -10; c < 20; c += 2.5) {
    const x0 = Math.max(-10, c - 10), x1 = Math.min(10, c);
    if (x1 > x0) prims.push(L(x0, c - x0, x1, c - x1));
  }
  return { bbox: [-10, -10, 10, 10], ports: side4(10), prims };
}

const faultMark = (x, y) => [P([[x + 0.4, y - 4], [x - 1.4, y + 0.4], [x + 1.4, y - 0.8]]), ...arrowFilled(x + 1.4, y - 0.8, x - 0.2, y + 4)];

export const MV_SYMBOLS = {
  breaker_wd: {
    name: 'Συρόμενος αυτόματος διακόπτης ΜΤ', nameEn: 'Withdrawable circuit breaker',
    label: 'Αυτόματος διακόπτης', labelEn: 'Circuit breaker',
    keywords: 'withdrawable draw-out circuit breaker vacuum sf6 truck 52 αυτόματος διακόπτης ισχύος συρόμενος φορείο κενού μτ',
    cat: 'prot', group: 'mv', prefix: 'Q', poles: true, polesAt: 7.7, iec: 'S00287 + βυσματικές επαφές (πρακτική)', iecEn: 'S00287 + plug-in contacts (practice)',
    bbox: [-10, -20, 2, 20], ports: [...ports2(20), sig('c', -10, 0, 'left')],
    prims: [
      L(0, -20, 0, -15.8), chevron(0, -15.8, -1), chevron(0, -13.6, -1), L(0, -13.6, 0, -5), L(-1.4, -6.4, 1.4, -3.6), L(1.4, -6.4, -1.4, -3.6),
      L(0, PIV, -4.75, -5.5), L(0, PIV, 0, 13.6), chevron(0, 13.6, 1), chevron(0, 15.8, 1), L(0, 15.8, 0, 20), cbLink(-10),
    ],
  },
  breaker_dis: {
    name: 'Αυτόματος διακόπτης με λειτουργία απόζευξης', nameEn: 'Disconnecting circuit breaker',
    keywords: 'disconnecting circuit breaker dcb isolation 62271-108 αυτόματος διακόπτης απόζευξη',
    cat: 'prot', group: 'mv', prefix: 'Q', poles: true, iec: 'S01859', bbox: [-10, -15, 2, 15], ports: [...ports2(), sig('c', -10, 0, 'left')],
    prims: [...qBreaker(), L(-2, -7.4, 2, -7.4), ...blade(), cbLink(-10)],
  },
  plug_contacts: {
    name: 'Βυσματικές επαφές απόζευξης (συρόμενου)', nameEn: 'Withdrawable isolating contacts',
    keywords: 'withdrawable plug contacts truck chevron metering βυσματικές επαφές συρόμενο φορείο',
    cat: 'prot', group: 'mv', prefix: 'X', iec: 'πρακτική (όχι IEC 60617)', iecEn: 'practice (not IEC 60617)', bbox: [-2, -10, 2, 10], ports: ports2(10),
    prims: [L(0, -10, 0, -1.2), chevron(0, -1.2, -1), chevron(0, 1, -1), L(0, 1, 0, 10)],
  },
  earth_switch: {
    name: 'Γειωτής', nameEn: 'Earthing switch',
    keywords: 'earthing switch grounding making capacity e1 e2 γειωτής διακόπτης γείωσης ικανότητα ζεύξης',
    cat: 'prot', group: 'mv', prefix: 'Q', poles: true, polesAt: -10, iec: 'σύνθετο: S00288 + S00200',
    iecEn: 'composite: S00288 + S00200',
    params: { cls: '' }, fields: [EARTH_CLASS], build: buildEarthSwitch,
  },
  three_pos: {
    name: 'Διακόπτης τριών θέσεων (κλειστός - ανοικτός - γειωμένος)', nameEn: 'Three-position switch (closed - open - earthed)',
    label: 'Διακόπτης τριών θέσεων', labelEn: 'Three-position switch',
    keywords: 'three position switch disconnector earthing rmu ring main unit τριών θέσεων διακόπτης φορτίου γειωτής',
    cat: 'prot', group: 'mv', prefix: 'Q', poles: true, iec: 'σύνθετο κατά S01848 (S00290 / S00288 + S00200)', iecEn: 'composite after S01848 (S00290 / S00288 + S00200)',
    params: { kind: 'sd', cls: '' },
    fields: [{ key: 'kind', el: 'Τύπος', en: 'Type', type: 'select', options: [['sd', 'Διακόπτης φορτίου', 'Switch-disconnector'], ['d', 'Αποζεύκτης', 'Disconnector']] }, EARTH_CLASS],
    build: buildThreePos,
  },
  isolator_es: {
    name: 'Αποζεύκτης με γειωτή', nameEn: 'Disconnector with earthing switch',
    keywords: 'disconnector isolator earthing switch line hv 150 αποζεύκτης γραμμής γειωτής μαχαίρι γείωσης υτ',
    cat: 'prot', group: 'mv', prefix: 'Q', poles: true, polesAt: 7.5, iec: 'σύνθετο: S00288 + S00200',
    iecEn: 'composite: S00288 + S00200',
    params: { side: 'b' },
    fields: [{ key: 'side', el: 'Θέση γειωτή', en: 'Earthing side', type: 'select', options: [['b', 'Κάτω', 'Lower side'], ['a', 'Πάνω', 'Upper side'], ['ab', 'Και στις δύο πλευρές', 'Both sides']] }],
    build: buildIsolatorEs,
  },
  isolator_two: {
    name: 'Αποζεύκτης δύο κατευθύνσεων (επιλογή ζυγού)', nameEn: 'Two-way disconnector (busbar selection)',
    label: 'Αποζεύκτης ζυγών', labelEn: 'Busbar disconnector',
    keywords: 'two-way disconnector double busbar selector αποζεύκτης ζυγών διπλός ζυγός επιλογή',
    cat: 'prot', group: 'mv', prefix: 'Q', poles: true, iec: 'S00289', bbox: [-7, -15, 7, 15],
    ports: [up(-15, -5, 'a1'), up(-15, 5, 'a2'), down()],
    prims: [L(-5, -15, -5, -5), L(-7, -5, -3, -5), L(5, -15, 5, -5), L(3, -5, 7, -5), C(0, PIV, 0.8), L(0, PIV + 0.8, 0, 15), L(0, PIV - 0.8, 0, -6.5)],
  },
  mv_fuse_switch: {
    name: 'Διακόπτης φορτίου με ασφάλειες και επικρουστήρα', nameEn: 'Switch-fuse combination with striker',
    label: 'Διακόπτης φορτίου με ασφάλειες', labelEn: 'Switch-fuse combination',
    keywords: 'switch fuse combination striker hrc hv transformer 62271-105 ασφαλειοδιακόπτης μτ επικρουστήρας ασφάλειες μετασχηματιστή',
    cat: 'prot', group: 'mv', prefix: 'Q', poles: true, polesAt: -16.6, iec: 'S00290 + S00364 (πρβλ. S00367)', iecEn: 'S00290 + S00364 (cf. S00367)',
    bbox: [-8, -20, 2, 20], ports: ports2(20),
    prims: [
      L(0, -20, 0, -12.5), L(-1.9, -12.5, 1.9, -12.5), C(0, -11.25, 1.25), L(0, 20, 0, -1), L(0, -1, -4.75, -10.5),
      R(-2, 4, 4, 11), P([[-2, 9.5], [-8, 9.5], [-8, -5], [-2, -5]], false, DASH),
    ],
  },
  recloser: {
    name: 'Διακόπτης αυτόματης επαναφοράς (recloser)', nameEn: 'Automatic circuit recloser',
    keywords: 'recloser autoreclose 79 overhead line διακόπτης αυτόματης επαναφοράς δαε εναέρια γραμμή',
    cat: 'prot', group: 'mv', prefix: 'Q', poles: true, iec: 'σύνθετο: S00287 + S00353', iecEn: 'composite: S00287 + S00353',
    bbox: [-20, -15, 2, 15], ports: [...ports2(), sig('c', -20, 0, 'left')],
    prims: [
      ...qBreaker(), ...blade(), cbLink(-6), R(-16, -5, 10, 10), L(-20, 0, -16, 0, DASH),
      C(-13.8, -2.3, 1.2), ...arrowFilled(-12.2, -2.3, -8.8, -2.3), L(-7.8, -3.5, -7.8, -1.1),
      L(-14, 2.4, -8, 2.4), L(-14, 1.2, -14, 3.6), L(-8, 1.2, -8, 3.6),
    ],
  },
  sectionaliser: {
    name: 'Διακόπτης απομόνωσης αυτόματος (sectionaliser)', nameEn: 'Automatic sectionaliser',
    keywords: 'sectionaliser sectionalizer automatic release switch disconnector διακόπτης απομόνωσης αυτόματος εναέριο δίκτυο',
    cat: 'prot', group: 'mv', prefix: 'Q', poles: true, iec: 'S00291', bbox: [-5.5, -15, 2, 15], ports: ports2(),
    prims: [...qSwitchDisc(), ...blade(), S([[-3.31, -2.63], [-5.1, -1.74], [-4.21, 0.05], [-2.42, -0.84]])],
  },
  interlock: {
    name: 'Μηχανική μανδάλωση', nameEn: 'Mechanical interlock',
    keywords: 'mechanical interlock μηχανική μανδάλωση αλληλασφάλιση',
    cat: 'prot', group: 'mv', prefix: '', iec: 'S00154', bbox: [-10, -2, 10, 2.8], ports: [sig('l', -10, 0, 'left'), sig('r', 10, 0, 'right')],
    prims: [L(-10, 0, -1.7, 0, DASH), P([[-2.6, -1.8], [2.6, -1.8], [0, 2.8]], true), L(1.7, 0, 10, 0, DASH)],
  },
  key_interlock: {
    name: 'Μανδάλωση με κλειδί', nameEn: 'Key interlock',
    keywords: 'key interlock castell ronis profalux trapped key μανδάλωση κλειδί κλειδαριά',
    cat: 'prot', group: 'mv', prefix: 'S', iec: 'S00179 (χειρισμός με κλειδί)', iecEn: 'S00179 (key-operated)',
    params: { key: 'A' }, fields: [{ key: 'key', el: 'Κλειδί', en: 'Key', type: 'text', maxLen: 2 }],
    build: (p) => ({
      bbox: [-2.5, -5, 10, 5.5], ports: [sig('r', 10, 0, 'right')],
      prims: [C(0, -2.5, 2.5), P([[-0.9, -0.2], [-1.6, 5.5], [1.6, 5.5], [0.9, -0.2]]), L(1, 0, 10, 0, DASH), ...(p.key.trim() ? [T(0, -2.5, fitH(p.key.trim(), 2.4, 3.6), p.key.trim())] : [])],
    }),
  },
  cap_indicator: {
    name: 'Χωρητικός ενδείκτης τάσης', nameEn: 'Capacitive voltage indicator',
    keywords: 'capacitive voltage indicator vds vpis presence χωρητικός ενδείκτης παρουσίας τάσης',
    cat: 'meter', group: 'mv', prefix: 'P', iec: 'σύνθετο: S00567 + S00965', iecEn: 'composite: S00567 + S00965',
    bbox: [-4, -15, 4, 12.5], ports: [up()],
    prims: [L(0, -15, 0, -7), ...plates(0, -7), L(0, -5.4, 0, -1), C(0, 2, 3), L(-2.12, -0.12, 2.12, 4.12), L(-2.12, 4.12, 2.12, -0.12), L(0, 5, 0, 9), ...earthMark(0, 9)],
  },
  fault_indicator: {
    name: 'Ενδείκτης διέλευσης σφάλματος', nameEn: 'Fault passage indicator',
    keywords: 'fault passage indicator fpi short circuit indicator ενδείκτης διέλευσης σφάλματος βραχυκυκλώματος',
    cat: 'meter', group: 'mv', prefix: 'B', iec: 'σύνθετο: S00327 + S00208', iecEn: 'composite: S00327 + S00208',
    bbox: [-20, -10, 3, 10], ports: [...ports2(10), sig('com', -20, 0, 'left')],
    prims: [L(0, -10, 0, 10), C(0, 0, 3), L(-3, 0, -6, 0, DASH), R(-16, -5, 10, 10), ...faultMark(-11, 0), L(-16, 0, -20, 0, DASH)],
  },
  cable_term: {
    name: 'Ακροκιβώτιο καλωδίου', nameEn: 'Cable sealing end',
    keywords: 'cable sealing end termination mv ακροκιβώτιο καλωδίου τερματισμός μτ',
    cat: 'misc', group: 'mv', prefix: 'X', iec: 'S00050', bbox: [-4, -10, 4, 10], ports: ports2(10),
    prims: [L(0, -10, 0, -4), P([[-4, -4], [4, -4], [0, 4]], true), L(0, 4, 0, 10)],
  },
  cable_joint: {
    name: 'Σύνδεσμος καλωδίου (μούφα)', nameEn: 'Straight-through cable joint',
    keywords: 'cable joint splice straight-through μούφα σύνδεσμος καλωδίου ευθύγραμμος',
    cat: 'misc', group: 'mv', prefix: 'X', iec: 'S00053', bbox: [-2.5, -10, 2.5, 10], ports: ports2(10),
    prims: [L(0, -10, 0, 10), P([[0, -5], [2.5, 0], [0, 5], [-2.5, 0]], true)],
  },
  surge_mv: {
    name: 'Απαγωγός υπερτάσεων ΜΤ/ΥΤ (οξειδίου μετάλλου)', nameEn: 'MV/HV surge arrester (metal-oxide)',
    label: 'Απαγωγός υπερτάσεων', labelEn: 'Surge arrester',
    keywords: 'surge arrester metal oxide mo zno lightning arrester counter αλεξικέραυνο απαγωγός υπερτάσεων μτ υτ',
    cat: 'prot', group: 'mv', prefix: 'F', iec: 'S00373',
    params: { counter: false }, fields: [{ key: 'counter', el: 'Απαριθμητής εκφορτίσεων', en: 'Surge counter', type: 'bool' }],
    build: buildSurge,
  },

  transformer_vg: {
    name: 'Μετασχηματιστής με ομάδα σύνδεσης', nameEn: 'Transformer with vector group',
    label: 'Μετασχηματιστής', labelEn: 'Transformer',
    keywords: 'transformer vector group dyn11 ynd oltc tap changer distribution μετασχηματιστής ισχύος διανομής ομάδα σύνδεσης ουδέτερος μσ',
    cat: 'conv', group: 'trafo', prefix: 'T', iec: 'S00841, S00806-S00810',
    params: { hv: 'D', lv: 'yn', clock: '11', tap: 'none', neutral: true },
    fields: [
      { key: 'hv', el: 'Σύνδεση υψηλής τάσης', en: 'HV connection', type: 'select', options: HV_CONN },
      { key: 'lv', el: 'Σύνδεση χαμηλής τάσης', en: 'LV connection', type: 'select', options: LV_CONN },
      { key: 'clock', el: 'Ωροδείκτης', en: 'Clock number', type: 'select', options: CLOCK },
      TAP_FIELD,
      { key: 'neutral', el: 'Ακροδέκτης ουδετέρου χαμηλής', en: 'LV neutral terminal', type: 'bool' },
    ],
    build: buildTransformerVg,
  },
  transformer3: {
    name: 'Μετασχηματιστής τριών τυλιγμάτων (δύο χαμηλής)', nameEn: 'Three-winding transformer (split LV)',
    label: 'Μετασχηματιστής', labelEn: 'Transformer',
    keywords: 'three winding split lv transformer dyn11yn11 dy11y11 μετασχηματιστής τριών τυλιγμάτων διπλή χαμηλή',
    cat: 'conv', group: 'trafo', prefix: 'T', iec: 'S00844, S00806-S00810',
    params: { hv: 'D', lv1: 'yn', clock1: '11', lv2: 'yn', clock2: '11', tap: 'none', neutral: false },
    fields: [
      { key: 'hv', el: 'Σύνδεση υψηλής τάσης', en: 'HV connection', type: 'select', options: HV_CONN.filter(([v]) => v !== 'YN') },
      { key: 'lv1', el: 'Σύνδεση χαμηλής 1', en: 'LV 1 connection', type: 'select', options: LV_CONN },
      { key: 'clock1', el: 'Ωροδείκτης 1', en: 'Clock number 1', type: 'select', options: CLOCK },
      { key: 'lv2', el: 'Σύνδεση χαμηλής 2', en: 'LV 2 connection', type: 'select', options: LV_CONN },
      { key: 'clock2', el: 'Ωροδείκτης 2', en: 'Clock number 2', type: 'select', options: CLOCK },
      TAP_FIELD,
      { key: 'neutral', el: 'Ακροδέκτες ουδετέρων χαμηλής', en: 'LV neutral terminals', type: 'bool' },
    ],
    build: buildTransformer3,
  },
  autotransformer: {
    name: 'Αυτομετασχηματιστής', nameEn: 'Auto-transformer',
    keywords: 'autotransformer hv 400/150 αυτομετασχηματιστής αμσ',
    cat: 'conv', group: 'trafo', prefix: 'T', iec: 'S00846',
    params: { tap: 'none' }, fields: [TAP_FIELD], build: buildAutotransformer,
  },
  trafo_earthing: {
    name: 'Μετασχηματιστής γείωσης (zigzag)', nameEn: 'Earthing transformer (zigzag)',
    keywords: 'earthing grounding transformer zigzag neutral station service auxiliary μετασχηματιστής γείωσης ουδέτερος βοηθητικών',
    cat: 'conv', group: 'trafo', prefix: 'T', iec: 'σύνθετο από S00841 + S00810', iecEn: 'composite of S00841 + S00810',
    params: { aux: false }, fields: [{ key: 'aux', el: 'Τύλιγμα βοηθητικών ΧΤ', en: 'LV auxiliary winding', type: 'bool' }],
    build: buildEarthingTransformer,
  },
  reactor: {
    name: 'Πηνίο (αυτεπαγωγή)', nameEn: 'Reactor',
    keywords: 'reactor choke current limiting shunt πηνίο αυτεπαγωγή περιορισμού βραχυκυκλώματος στραγγαλιστικό',
    cat: 'conv', group: 'trafo', prefix: 'R', iec: 'S00848', bbox: [-5, -15, 5, 15], ports: ports2(),
    prims: [...reactorBody(), L(0, 5, 0, 15)],
  },
  petersen: {
    name: 'Πηνίο Petersen (κατάσβεσης τόξου)', nameEn: 'Arc-suppression coil (Petersen)',
    keywords: 'arc suppression petersen coil neutral earthing resonant πηνίο κατάσβεσης τόξου ουδέτερος',
    cat: 'conv', group: 'trafo', prefix: 'F', iec: 'σύνθετο: S00848 + S00081 + S00200', iecEn: 'composite: S00848 + S00081 + S00200',
    bbox: [-7, -15, 7.5, 12.5], ports: [up()],
    prims: [...reactorBody(-1, 4.5), L(0, 3.5, 0, 9), ...earthMark(0, 9), ...arrowFilled(-7, 5, 7.5, -7)],
  },
  neutral_resistor: {
    name: 'Αντίσταση γείωσης ουδετέρου', nameEn: 'Neutral earthing resistor',
    keywords: 'neutral earthing resistor ner grounding αντίσταση γείωσης ουδετέρου',
    cat: 'conv', group: 'trafo', prefix: 'F', iec: 'S00555', bbox: [-2, -15, 2, 15], ports: ports2(),
    prims: [L(0, -15, 0, -6), R(-2, -6, 4, 12), L(0, 6, 0, 15)],
  },
  capacitor_bank: {
    name: 'Συστοιχία πυκνωτών', nameEn: 'Capacitor bank',
    keywords: 'capacitor bank power factor correction reactive συστοιχία πυκνωτών αντιστάθμιση άεργος',
    cat: 'conv', group: 'trafo', prefix: 'C', iec: 'σύνθετο: S00567 + S00806 / S00808', iecEn: 'composite: S00567 + S00806 / S00808',
    params: { conn: 'Y' },
    fields: [{ key: 'conn', el: 'Σύνδεση', en: 'Connection', type: 'select', options: [['Y', 'Αστέρας, αγείωτος', 'Star, unearthed'], ['YN', 'Αστέρας, γειωμένος', 'Star, earthed'], ['D', 'Τρίγωνο', 'Delta'], ['YY', 'Διπλός αστέρας με CT ασυμμετρίας', 'Double star with unbalance CT']] }],
    build: buildCapacitorBank,
  },
  harmonic_filter: {
    name: 'Φίλτρο αρμονικών', nameEn: 'Harmonic filter',
    keywords: 'harmonic filter tuned damped high-pass lc φίλτρο αρμονικών συντονισμένο',
    cat: 'conv', group: 'trafo', prefix: 'R', iec: 'σύνθετο: S00567 + S00583 + S00808', iecEn: 'composite: S00567 + S00583 + S00808',
    params: { damping: false }, fields: [{ key: 'damping', el: 'Αντίσταση απόσβεσης', en: 'Damping resistor', type: 'bool' }],
    build: buildFilter,
  },
  statcom: {
    name: 'Στατή αντιστάθμιση (STATCOM / SVC)', nameEn: 'Static compensator (STATCOM / SVC)',
    label: 'Στατή αντιστάθμιση', labelEn: 'Static compensator',
    keywords: 'statcom svc static var compensator reactive power στατός αντισταθμιστής αέργου ισχύος',
    cat: 'conv', group: 'trafo', prefix: 'R', iec: 'σύνθετο (S00213, S00567, S00583)', iecEn: 'composite (S00213, S00567, S00583)',
    params: { kind: 'statcom' },
    fields: [{ key: 'kind', el: 'Τύπος', en: 'Type', type: 'select', options: [['statcom', 'STATCOM', 'STATCOM'], ['svc', 'SVC', 'SVC']] }],
    build: buildStatcom,
  },

  ct_multi: {
    name: 'Μετασχηματιστής έντασης πολλών πυρήνων', nameEn: 'Current transformer, multi-core',
    label: 'Μετασχηματιστής έντασης', labelEn: 'Current transformer',
    keywords: 'ct current transformer cores metering protection μετασχηματιστής έντασης πυρήνες μέτρηση προστασία',
    cat: 'meter', group: 'meter', prefix: 'B', iec: 'S00850, S00880',
    params: { cores: '2' },
    fields: [{ key: 'cores', el: 'Πυρήνες', en: 'Cores', type: 'select', options: [['1', '1', '1'], ['2', '2', '2'], ['3', '3', '3']] }],
    build: buildCt,
  },
  ct_ring: {
    name: 'Τοροειδής μετασχηματιστής έντασης', nameEn: 'Core-balance current transformer',
    keywords: 'core balance ct ring toroidal zero sequence earth fault τοροειδής ομοπολικός μετασχηματιστής έντασης',
    cat: 'meter', group: 'meter', prefix: 'B', iec: 'S00888', bbox: [-5, -15, 15, 15], ports: [...ports2(), sig('s', 15, 0, 'right')],
    prims: [L(0, -15, 0, 15), C(0, 0, 5), L(-1.4, 1.6, 1.4, -1.6), T(2.8, 1.2, 2.2, '3'), L(5, 0, 15, 0), ...strokes(9.5, 0)],
  },
  vt: {
    name: 'Μετασχηματιστής τάσης (VT)', nameEn: 'Voltage transformer (VT)',
    keywords: 'vt pt voltage transformer potential open delta da-dn μετασχηματιστής τάσης ανοικτό τρίγωνο',
    cat: 'meter', group: 'meter', prefix: 'B', iec: 'S00878 (S00844, S00807)',
    params: { sec: '1', fuse: false },
    fields: [
      { key: 'sec', el: 'Δευτερεύοντα', en: 'Secondaries', type: 'select', options: [['1', 'Ένα', 'One'], ['2', 'Δύο', 'Two'], ['od', 'Αστέρας και ανοικτό τρίγωνο', 'Star and open delta']] },
      { key: 'fuse', el: 'Ασφάλεια πρωτεύοντος', en: 'Primary fuse', type: 'bool' },
    ],
    build: buildVt,
  },
  vt_cap: {
    name: 'Χωρητικός μετασχηματιστής τάσης (CVT)', nameEn: 'Capacitive voltage transformer (CVT)',
    keywords: 'cvt capacitive voltage transformer divider hv χωρητικός μετασχηματιστής τάσης υτ',
    cat: 'meter', group: 'meter', prefix: 'B', iec: 'σύνθετο: S00567 + S00878', iecEn: 'composite: S00567 + S00878',
    bbox: [-4, -15, 20, 12.5], ports: [up(), sig('s', 20, 0, 'right')],
    prims: [
      L(0, -15, 0, -6), ...plates(0, -6), L(0, -4.4, 0, 4), D(0, 0, 0.6), ...plates(0, 4), L(0, 5.6, 0, 9), ...earthMark(0, 9),
      L(0, 0, 5, 0), C(8, 0, 3), C(12, 0, 3), L(15, 0, 20, 0),
    ],
  },
  ctvt: {
    name: 'Συνδυασμένος μετασχηματιστής έντασης και τάσης', nameEn: 'Combined current and voltage transformer',
    label: 'Συνδυασμένος Μ/Σ έντασης-τάσης', labelEn: 'Combined CT/VT',
    keywords: 'combined ct vt instrument transformer metering hv συνδυασμένος μετασχηματιστής έντασης τάσης μέτρηση',
    cat: 'meter', group: 'meter', prefix: 'B', iec: 'σύνθετο: S00850 + S00878', iecEn: 'composite: S00850 + S00878',
    bbox: [-5, -15, 20, 15], ports: [...ports2(), sig('s', 20, -5, 'right'), sig('u', 20, 5, 'right')],
    prims: [
      L(0, -15, 0, 15), C(0, -5, 3), L(3, -5, 20, -5), ...strokes(9, -5),
      D(0, 5, 0.6), L(0, 5, 4, 5), C(7, 5, 3), C(11, 5, 3), L(14, 5, 20, 5), R(-5, -10, 21, 20, DASH),
    ],
  },

  relay_prot: {
    name: 'Ηλεκτρονόμος προστασίας', nameEn: 'Protection relay',
    keywords: 'protection relay ied numerical 50 51 50n 51n 27 59 81 67 ηλεκτρονόμος προστασίας ρελέ ψηφιακό',
    cat: 'prot', group: 'relay', prefix: 'B', iec: 'S00327',
    params: { l1: 'I>  I>>', l2: 'I0>  I0>>', l3: '' },
    fields: [
      { key: 'l1', el: 'Λειτουργίες 1', en: 'Functions 1', type: 'text', maxLen: 16 },
      { key: 'l2', el: 'Λειτουργίες 2', en: 'Functions 2', type: 'text', maxLen: 16 },
      { key: 'l3', el: 'Λειτουργίες 3', en: 'Functions 3', type: 'text', maxLen: 16 },
    ],
    build: buildRelayProt,
  },
  relay_fn: {
    name: 'Ηλεκτρονόμος μίας λειτουργίας (I>, U<, f<)', nameEn: 'Single-function relay (I>, U<, f<)',
    label: 'Ηλεκτρονόμος προστασίας', labelEn: 'Protection relay',
    keywords: 'overcurrent undervoltage overvoltage frequency earth fault rocof thermal temperature 50 51 27 59 81 46 49 υπερέντασης υπότασης υπέρτασης συχνότητας σφάλμα γης θερμοκρασία ρελέ',
    cat: 'prot', group: 'relay', prefix: 'B', iec: 'S00327 (πρβλ. S00342, S00344)', iecEn: 'S00327 (cf. S00342, S00344)',
    params: { fn: 'I>', code: '' },
    fields: [{ key: 'fn', el: 'Λειτουργία', en: 'Function', type: 'select', options: RELAY_FN }, { key: 'code', el: 'Κωδικός ANSI', en: 'ANSI code', type: 'text', maxLen: 6 }],
    build: buildRelayFn,
  },
  relay_iu: {
    name: 'Ηλεκτρονόμος απόστασης / κατευθυντικός', nameEn: 'Distance / directional relay',
    keywords: 'distance impedance directional reverse power 21 67 67n 32 απόστασης σύνθετης αντίστασης κατευθυντικός αντίστροφη ισχύς ρελέ',
    cat: 'prot', group: 'relay', prefix: 'B', iec: 'S00327 (πρβλ. S00346, S00339)', iecEn: 'S00327 (cf. S00346, S00339)',
    params: { fn: 'Z<', dir: 'fwd' },
    fields: [
      { key: 'fn', el: 'Λειτουργία', en: 'Function', type: 'select', options: [['Z<', 'Απόστασης Z<', 'Distance Z<'], ['I>', 'Υπερένταση I>', 'Overcurrent I>'], ['I0>', 'Σφάλμα γης I0>', 'Earth fault I0>'], ['P>', 'Ισχύς P>', 'Power P>']] },
      { key: 'dir', el: 'Κατεύθυνση', en: 'Direction', type: 'select', options: [['none', 'Χωρίς', 'None'], ['fwd', 'Εμπρός', 'Forward'], ['rev', 'Αντίστροφη', 'Reverse']] },
    ],
    build: buildRelayIU,
  },
  relay_diff: {
    name: 'Διαφορικός ηλεκτρονόμος', nameEn: 'Differential relay',
    keywords: 'differential relay 87 87t 87n ref transformer διαφορική προστασία μετασχηματιστή ρελέ',
    cat: 'prot', group: 'relay', prefix: 'B', iec: 'S00327 με ΔI (πρβλ. S00331)', iecEn: 'S00327 with ΔI (cf. S00331)',
    params: { fn: 'ΔI>' },
    fields: [{ key: 'fn', el: 'Λειτουργία', en: 'Function', type: 'select', options: [['ΔI>', 'Διαφορική ΔI>', 'Differential ΔI>'], ['ΔI0>', 'Περιορισμένου σφάλματος γης ΔI0>', 'Restricted earth fault ΔI0>']] }],
    build: (p) => ({
      bbox: [-10, -10, 15, 7.5], ports: [sig('a', -5, -10, 'up'), sig('a2', 5, -10, 'up'), sig('trip', 15, 0, 'right')],
      prims: [R(-10, -7.5, 20, 15), L(-5, -10, -5, -7.5), L(5, -10, 5, -7.5), L(10, 0, 15, 0, DASH), T(-5, -5.4, 1.8, 'I1'), T(5, -5.4, 1.8, 'I2'), T(0, 1, 3.2, p.fn)],
    }),
  },
  buchholz: {
    name: 'Ηλεκτρονόμος Buchholz (αερίου)', nameEn: 'Buchholz (gas) relay',
    keywords: 'buchholz gas relay transformer 63 ηλεκτρονόμος αερίου μετασχηματιστή',
    cat: 'prot', group: 'relay', prefix: 'B', iec: 'S00352', bbox: [-5, -10, 10, 7.5],
    ports: [sig('a', 0, -10, 'up'), sig('alarm', 10, -5, 'right'), sig('trip', 10, 5, 'right')],
    prims: [
      L(0, -10, 0, -7.5), R(-5, -7.5, 10, 7.5), R(-5, 0, 10, 7.5), ellipse(0, -3.4, 2.6, 1.3), L(0, -6.2, 0, -4.7),
      R(-1.25, 2.5, 2.5, 2.5), L(1.25, 2.5, 2.6, 2.5), L(5, -5, 10, -5, DASH), L(5, 5, 10, 5, DASH),
    ],
  },
  relay_lockout: {
    name: 'Ηλεκτρονόμος πτώσης με μανδάλωση', nameEn: 'Trip lockout relay',
    keywords: 'lockout trip relay latching 86 94 ηλεκτρονόμος πτώσης μανδάλωσης ρελέ',
    cat: 'prot', group: 'relay', prefix: 'K', iec: 'S00318', bbox: [-9, -10, 10, 10],
    ports: [sig('a', 0, -10, 'up'), sig('b', 0, 10, 'down'), sig('trip', 10, 0, 'right')],
    prims: [R(-5, -3, 10, 6), R(-9, -3, 4, 6), P([[-5, 3], [-9, 0], [-5, -3]]), L(0, -10, 0, -3), L(0, 3, 0, 10), L(5, 0, 10, 0, DASH)],
  },

  grid_mv: {
    name: 'Δίκτυο ΜΤ/ΥΤ (σημείο σύνδεσης)', nameEn: 'MV/HV network (point of connection)',
    label: 'Δίκτυο', labelEn: 'Network',
    keywords: 'grid network infeed utility mv hv 20kv 150kv pcc δίκτυο μέσης υψηλής τάσης δεδδηε αδμηε σημείο σύνδεσης',
    cat: 'grid', group: 'grid', prefix: '', iec: 'πρακτική (όχι IEC 60617)', iecEn: 'practice (not IEC 60617)',
    params: { voltage: '20 kV' }, fields: [{ key: 'voltage', el: 'Τάση', en: 'Voltage', type: 'text', maxLen: 12 }],
    build: buildGridMv,
  },
  line_ohl: {
    name: 'Εναέρια γραμμή', nameEn: 'Overhead line',
    keywords: 'overhead line ohl εναέρια γραμμή δίκτυο',
    cat: 'grid', group: 'grid', prefix: 'W', iec: 'S00409', bbox: [-2.5, -10, 2.5, 10], ports: ports2(10),
    prims: [L(0, -10, 0, 10), C(0, 0, 2.5)],
  },
  line_ug: {
    name: 'Υπόγεια γραμμή', nameEn: 'Underground line',
    keywords: 'underground cable line buried υπόγεια γραμμή καλώδιο',
    cat: 'grid', group: 'grid', prefix: 'W', iec: 'S00407', bbox: [0, -10, 5, 10], ports: ports2(10),
    prims: [L(0, -10, 0, 10), L(2, -1.2, 2, 1.2), L(3.4, -2.5, 3.4, 2.5), L(4.8, -3.8, 4.8, 3.8)],
  },
  line_transition: {
    name: 'Μετάβαση εναέριας γραμμής σε καλώδιο', nameEn: 'Overhead line to cable transition',
    label: 'Μετάβαση σε καλώδιο', labelEn: 'Line to cable transition',
    keywords: 'transition overhead underground cable riser pole μετάβαση εναέρια υπόγεια στύλος κατάβαση',
    cat: 'grid', group: 'grid', prefix: 'X', iec: 'σύνθετο: S00409 + S00050 + S00407', iecEn: 'composite: S00409 + S00050 + S00407',
    bbox: [-3.5, -15, 5, 15], ports: ports2(),
    prims: [L(0, -15, 0, -3.5), C(0, -9.5, 2.5), P([[-3.5, -3.5], [3.5, -3.5], [0, 3.5]], true), L(0, 3.5, 0, 15), L(2, 7.8, 2, 10.2), L(3.4, 6.5, 3.4, 11.5), L(4.8, 5.2, 4.8, 12.8)],
  },
  substation: {
    name: 'Υποσταθμός (γενικά)', nameEn: 'Substation (general)', label: 'Υποσταθμός', labelEn: 'Substation',
    keywords: 'substation overview topology υποσταθμός υ/σ κέντρο υψηλής',
    cat: 'grid', group: 'grid', prefix: '', iec: 'S00390 / S00389',
    params: { state: 'service' }, fields: [STATE], build: buildSubstation,
  },
  pv_station: {
    name: 'Ηλιακός σταθμός παραγωγής', nameEn: 'Solar generating station',
    keywords: 'solar pv generating station plant park φωτοβολταϊκό πάρκο σταθμός παραγωγής ηλιακός',
    cat: 'pv', group: 'grid', prefix: 'G', iec: 'S00400 / S00399',
    params: { state: 'service' }, fields: [STATE], build: buildPvStation,
  },
};

function ellipse(cx, cy, rx, ry) {
  return P(Array.from({ length: 24 }, (_, i) => [cx + rx * Math.cos((i * Math.PI) / 12), cy + ry * Math.sin((i * Math.PI) / 12)]), true);
}
