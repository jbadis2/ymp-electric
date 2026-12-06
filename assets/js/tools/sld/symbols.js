// Symbol library.
// Every symbol is defined ONCE as strict CAD geometry, in millimetres, in local
// coordinates (origin = insertion point, y grows downward like the screen).
// The DXF export writes exactly this geometry as a BLOCK. The screen view draws
// the same geometry and only adds a coloured "card" behind it, so the two views
// always share the same footprint and the same port positions.
//
// Ports sit on the 5 mm grid, so after any 90° rotation they stay on the grid
// and wires between aligned ports come out perfectly straight.
//
// Text inside a symbol always stays upright (it does not turn with the
// symbol). In the DXF it is written as a block attribute, which keeps its own
// rotation.
//
// Parametric symbols (PV string/array, inverters, busbars, device) have `params` defaults and a `build()`
// function; use symGeom(type, params) to get their geometry.

const L = (x1, y1, x2, y2, o = {}) => ({ t: 'line', x1, y1, x2, y2, ...o });
const P = (pts, closed = false, o = {}) => ({ t: 'pline', pts, closed, ...o });
const R = (x, y, w, h, o = {}) => P([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], true, o);
const C = (cx, cy, r) => ({ t: 'circle', cx, cy, r });
const D = (cx, cy, r) => ({ t: 'dot', cx, cy, r });
const T = (x, y, h, s, align = 'center', valign = 'middle') => ({ t: 'text', x, y, h, s, align, valign });

function arrow(x1, y1, x2, y2, s = 1.6) {
  const a = Math.atan2(y2 - y1, x2 - x1);
  const k = 0.45;
  return [
    L(x1, y1, x2, y2),
    L(x2, y2, x2 - s * Math.cos(a - k), y2 - s * Math.sin(a - k)),
    L(x2, y2, x2 - s * Math.cos(a + k), y2 - s * Math.sin(a + k)),
  ];
}

function sine(cx, cy, w, amp, n = 16) {
  const pts = [];
  for (let i = 0; i <= n; i++) pts.push([cx - w / 2 + (w * i) / n, cy - amp * Math.sin((2 * Math.PI * i) / n)]);
  return P(pts);
}

function ellipse(cx, cy, rx, ry, n = 24) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n;
    pts.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
  }
  return P(pts, true);
}

// Arc as a polyline; angles in degrees, screen orientation (0° = +x, 90° = +y/down).
function arc(cx, cy, r, a0, a1, n = 12) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return P(pts);
}

// ---- IEC 60617 building blocks (scaled from the IEC drawings, M = 2.5 mm) ----
// Kind of current: DC S01401 (solid line over a dashed one), AC S01403 (one sine period).
const dcMark = (x, y) => [L(x - 3, y - 1, x + 3, y - 1), L(x - 3, y + 1, x - 1.8, y + 1), L(x - 0.6, y + 1, x + 0.6, y + 1), L(x + 1.8, y + 1, x + 3, y + 1)];
const acMark = (x, y, w = 6) => [sine(x, y, w, 1.2)];
// Earth S00200: three lines of decreasing length (1 : 0.7 : 0.4).
const earthMark = (x, y) => [L(x - 4, y, x + 4, y), L(x - 2.8, y + 2, x + 2.8, y + 2), L(x - 1.6, y + 4, x + 1.6, y + 4)];
// Filled triangle (arrowheads of S00373, S00937).
const S = (pts) => ({ t: 'solid', pts });

// Vertical two-terminal lead-out with ports at (0,-h) and (0,h).
const ports2 = (h = 15) => [
  { id: 'a', x: 0, y: -h, d: 'up' },
  { id: 'b', x: 0, y: h, d: 'down' },
];

// Make contact S00227: terminals ±15, fixed contact end y = -5, pivot y = 5,
// moving contact inclined ≈ 20° to the left, overshooting the fixed end by 1.
// Every power switching symbol is S00227 + a qualifier at the fixed contact.
const PIV = 5;
const blade = () => [L(0, 15, 0, PIV), L(0, PIV, -4, -6)];
const qDisconnector = () => [L(0, -15, 0, -5), L(-1.5, -5, 1.5, -5)];                  // S00220 bar
const qSwitchDisc = () => [L(0, -15, 0, -7), L(-1, -7, 1, -7), C(0, -6, 1)];            // S00221 bar + circle
const qBreaker = () => [L(0, -15, 0, -5), L(-1, -6, 1, -4), L(1, -6, -1, -4)];         // S00219 cross
const qContactor = () => [L(0, -15, 0, -7.25), arc(0, -6, 1.25, 90, 270)];             // S00218 semicircle

// Fuse body drawn along the moving contact (S00368–S00370: the blade IS the fuse).
function bladeFuse() {
  const [px, py, qx, qy] = [0, PIV, -4, -6];
  const len = Math.hypot(qx - px, qy - py);
  const ux = (qx - px) / len, uy = (qy - py) / len;
  const vx = -uy, vy = ux;
  const mx = (px + qx) / 2, my = (py + qy) / 2;
  const a = 3, b = 1;
  return P([
    [mx - ux * a - vx * b, my - uy * a - vy * b],
    [mx + ux * a - vx * b, my + uy * a - vy * b],
    [mx + ux * a + vx * b, my + uy * a + vy * b],
    [mx - ux * a + vx * b, my - uy * a + vy * b],
  ], true);
}

// Arrow with a filled head (incident radiation, IEC 60617 arrows).
function arrowFilled(x1, y1, x2, y2, s = 1.6) {
  const a = Math.atan2(y2 - y1, x2 - x1), k = 0.4;
  const bx = x2 - s * Math.cos(a), by = y2 - s * Math.sin(a);
  return [L(x1, y1, bx, by), S([[x2, y2], [x2 - s * Math.cos(a - k), y2 - s * Math.sin(a - k)], [x2 - s * Math.cos(a + k), y2 - s * Math.sin(a + k)]])];
}

// General object S00059 with the user's text inside (EV charger, data logger, …).
function buildDevice(p) {
  return {
    bbox: [-8, -15, 8, 15],
    ports: ports2(),
    prims: [R(-8, -5, 16, 10), T(0, 0, 2.5, p.text || ''), L(0, -15, 0, -5), L(0, 5, 0, 15)],
  };
}

// Residual-current function (no IEC ID; documented composite): mechanical link
// S00145 (dashed) from the moving contact to a measuring-relay box S00327 with IΔ.
const rcdRelay = () => [L(-1.8, 0, -8, 0, { dashed: true }), R(-14, -2.5, 6, 5), T(-11, 0, 1.8, 'IΔ')];

// Watt-hour meter S00933: square with the unit + a band on top (S00912).
const meterBody = () => [R(-5, -7.5, 10, 5), R(-5, -2.5, 10, 10), L(0, -15, 0, -7.5), L(0, 7.5, 0, 15), T(0, 2.5, 2.2, 'kWh')];

// ---- PV module and parametric string / array ------------------------------
// Module: long rectangle with a triangle at its output end, the apex pointing
// back along the string (drawn vertically here; in a left-to-right layout it
// reads ▭◁ with the triangle at the right end).
const MOD_W = 6, MOD_H = 10, MOD_LINK = 3, MOD_PITCH = MOD_H + MOD_LINK, COL_PITCH = 20;

// The triangle's base IS the short side of the rectangle: its two base corners
// are the rectangle's corners at the output end, the apex points inward.
const MOD_TRI = MOD_H / 4;   // apex ¼ of the length inside (as the QElectroTech PV module)
function pvModule(cx, top) {
  const b = top + MOD_H, l = cx - MOD_W / 2, r = cx + MOD_W / 2;
  return [
    R(l, top, MOD_W, MOD_H),
    L(l, b, cx, b - MOD_TRI),
    L(cx, b - MOD_TRI, r, b),
  ];
}

// Which items to draw: all if they fit, else the first `show`, a gap, and the last.
export function visibleItems(total, show) {
  total = Math.max(1, Math.floor(total) || 1);
  show = Math.max(1, Math.floor(show) || 2);
  if (total <= show + 1) return Array.from({ length: total }, (_, i) => i + 1);
  return [...Array.from({ length: show }, (_, i) => i + 1), 'gap', total];
}

function buildPvArray(p) {
  const rows = visibleItems(p.modules, p.show);       // modules along each string
  const cols = visibleItems(p.strings, p.show);       // strings side by side
  const prims = [];
  const colX = cols.map((_, i) => i * COL_PITCH);
  // Height of one string column.
  let y = 0;
  const rowY = rows.map((r) => { const at = y; y += r === 'gap' ? MOD_H : MOD_PITCH; return at; });
  const colBottom = y - MOD_LINK;                     // bottom edge of the last module
  const busY = colBottom + 5;
  const multi = cols.length > 1;
  const each = p.outputs === 'each' && multi;
  const portY = each ? busY : busY + 5;
  const cx = multi ? Math.round(((colX[0] + colX[colX.length - 1]) / 2) / 5) * 5 : 0;

  cols.forEach((c, ci) => {
    const x = colX[ci];
    if (c === 'gap') {
      // Strings left out: three dots between the columns.
      const my = colBottom / 2;
      prims.push(D(x - 3, my, 0.45), D(x, my, 0.45), D(x + 3, my, 0.45));
      return;
    }
    if (multi) prims.push(T(x, -3, 2, 'S' + c));
    rows.forEach((r, ri) => {
      const top = rowY[ri];
      if (r === 'gap') {
        // Modules left out: a dashed line between module `show` and the last one.
        prims.push(L(x, top, x, top + MOD_H, { dashed: true }));
      } else {
        prims.push(...pvModule(x, top));
        prims.push(T(x - MOD_W / 2 - 1, top + MOD_H / 2, 1.8, String(r), 'right'));
      }
      if (ri < rows.length - 1 && r !== 'gap') prims.push(L(x, top + MOD_H, x, top + MOD_PITCH));
    });
    prims.push(L(x, colBottom, x, each ? portY : busY));
  });

  const ports = [];
  if (each) {
    cols.forEach((c, ci) => { if (c !== 'gap') ports.push({ id: 's' + c, x: colX[ci], y: portY, d: 'down' }); });
  } else {
    if (multi) prims.push(L(colX[0], busY, colX[colX.length - 1], busY));
    prims.push(L(cx, busY, cx, portY));
    ports.push({ id: 'out', x: cx, y: portY, d: 'down' });
  }

  // Move the origin to (cx, portY) so ports land on the grid when placed.
  const sh = (x, y) => [x - cx, y - portY];
  const moved = prims.map((q) => shift(q, sh));
  const left = colX[0] - MOD_W / 2 - 4;
  const right = colX[colX.length - 1] + MOD_W / 2 + 3;
  const top = multi ? -5 : -1;
  return {
    prims: moved,
    ports: ports.map((q) => ({ ...q, x: q.x - cx, y: q.y - portY })),
    bbox: [left - cx, top - portY, right - cx, 0],
  };
}

// ---- multi-input converters and busbars ------------------------------------
// n inputs on the 5 mm grid, symmetric about 0 (the centre is skipped for even n).
function inputXs(n) {
  const xs = [];
  if (n % 2) for (let i = -(n - 1) / 2; i <= (n - 1) / 2; i++) xs.push(i * 5);
  else for (let i = 1; i <= n / 2; i++) { xs.unshift(-i * 5); xs.push(i * 5); }
  return xs;
}

// Inverter S00896 with n DC inputs (MPPT) on top, AC output below. The square
// becomes a rectangle when the inputs need more width.
function buildInverter(p) {
  const n = p.mppt;
  const xs = inputXs(n);
  const hw = Math.max(10, xs[xs.length - 1] + 5);
  const prims = [R(-hw, -10, 2 * hw, 20), L(-hw, 10, hw, -10), ...dcMark(-hw / 2, -5), ...acMark(hw / 2, 5), L(0, 10, 0, 15)];
  xs.forEach((x, i) => {
    prims.push(L(x, -10, x, -15));
    if (n > 1) prims.push(T(x + 0.8, -12.5, 1.5, String(i + 1), 'left'));
  });
  return {
    bbox: [-hw, -15, hw, 15],
    ports: [...xs.map((x, i) => ({ id: 'dc' + (i + 1), x, y: -15, d: 'up' })), { id: 'ac', x: 0, y: 15, d: 'down' }],
    prims,
  };
}

// Hybrid inverter: n PV inputs and the battery on top, AC below, EPS on the right.
function buildHybrid(p) {
  const n = p.mppt;
  const xs = inputXs(n + 1);
  const hw = Math.max(10, xs[xs.length - 1] + 5);
  const bx = xs[n];
  const prims = [
    R(-hw, -10, 2 * hw, 20), L(-hw, 10, hw, -10), ...dcMark(-hw / 2, -5), ...acMark(hw / 2, 5),
    L(0, 10, 0, 15), L(hw, 0, hw + 5, 0), L(bx, -10, bx, -15),
    T(xs[0] - 1, -12.5, 1.6, 'PV', 'right'), T(bx + 1, -12.5, 1.6, 'BAT', 'left'),
    T(hw + 2.5, -1.8, 1.6, 'EPS'), T(1, 12.5, 1.6, 'AC', 'left'),
  ];
  const ports = [];
  for (let i = 0; i < n; i++) {
    prims.push(L(xs[i], -10, xs[i], -15));
    if (n > 1) prims.push(T(xs[i] + 0.8, -12.5, 1.5, String(i + 1), 'left'));
    ports.push({ id: 'pv' + (i + 1), x: xs[i], y: -15, d: 'up' });
  }
  ports.push({ id: 'bat', x: bx, y: -15, d: 'up' }, { id: 'ac', x: 0, y: 15, d: 'down' }, { id: 'eps', x: hw + 5, y: 0, d: 'right' });
  return { bbox: [-hw, -15, hw + 5, 15], ports, prims };
}

// Busbar with n connection points 5 mm apart (thick line, 5 mm past each end).
function buildBar(p) {
  const n = p.taps;
  const x0 = -Math.floor((n - 1) / 2) * 5, x1 = x0 + (n - 1) * 5;
  return {
    bbox: [x0 - 5, -2, x1 + 5, 2],
    ports: Array.from({ length: n }, (_, i) => ({ id: 'p' + (i + 1), x: x0 + i * 5, y: 0, d: null })),
    prims: [P([[x0 - 5, 0], [x1 + 5, 0]], false, { width: 0.7 })],
  };
}

function shift(q, f) {
  switch (q.t) {
    case 'line': { const [x1, y1] = f(q.x1, q.y1); const [x2, y2] = f(q.x2, q.y2); return { ...q, x1, y1, x2, y2 }; }
    case 'pline': case 'solid': return { ...q, pts: q.pts.map(([x, y]) => f(x, y)) };
    case 'circle': case 'dot': { const [cx, cy] = f(q.cx, q.cy); return { ...q, cx, cy }; }
    case 'text': { const [x, y] = f(q.x, q.y); return { ...q, x, y }; }
    default: return q;
  }
}

// ---------------------------------------------------------------------------
// IEC 60617 IDs and IEC 81346-2 letter codes per research/SLD_SYMBOLS_EN60617.md.
export const SYMBOLS = {
  pv_string: {
    name: 'Φ/Β string / συστοιχία',
    keywords: 'pv string array panel module φωτοβολταϊκό πλαίσιο συστοιχία στοιχειοσειρά',
    cat: 'pv', prefix: 'G', iec: 'σύμβολο έργου (όχι IEC 60617)',
    params: { modules: 18, strings: 1, show: 2, outputs: 'common', wp: 0, brand: '' },
    build: buildPvArray,
    autoDesc: true,                                   // label text comes from the params (pvDesc)
  },
  inverter: {
    name: 'Αντιστροφέας (inverter)',
    keywords: 'inverter mppt dc ac string converter μετατροπέας αντιστροφέας',
    cat: 'conv', prefix: 'T', iec: 'S00896',
    params: { mppt: 2 },
    build: buildInverter,
  },
  dcdc: {
    name: 'Μετατροπέας DC/DC',
    keywords: 'dc/dc converter optimizer μετατροπέας dc βελτιστοποιητής φορτιστής',
    cat: 'conv', prefix: 'T', iec: 'S00893',
    bbox: [-10, -15, 10, 15], ports: ports2(),
    prims: [R(-10, -10, 20, 20), L(-10, 10, 10, -10), ...dcMark(-5, -5), ...dcMark(5, 5), L(0, -10, 0, -15), L(0, 10, 0, 15)],
  },
  battery: {
    name: 'Μπαταρία (συσσωρευτής)',
    keywords: 'battery storage bess μπαταρία συσσωρευτής αποθήκευση',
    cat: 'conv', prefix: 'C', iec: 'S01342',
    bbox: [-5, -15, 7, 15], ports: ports2(),
    prims: [
      L(0, -15, 0, -5), L(-4, -5, 4, -5), L(-2, -3, 2, -3),
      L(0, -3, 0, 3, { dashed: true }),
      L(-4, 3, 4, 3), L(-2, 5, 2, 5), L(0, 5, 0, 15),
      T(5.5, -7, 2, '+'),
    ],
  },
  generator: {
    name: 'Γεννήτρια',
    keywords: 'generator genset γεννήτρια ηλεκτροπαραγωγό ζεύγος',
    cat: 'conv', prefix: 'G', iec: 'S00819',
    bbox: [-7, -7, 7, 15],
    ports: [{ id: 'a', x: 0, y: 15, d: 'down' }],
    prims: [C(0, 0, 7), T(0, -1.5, 3.5, 'G'), ...acMark(0, 3.5, 5), L(0, 7, 0, 15)],
  },
  transformer: {
    name: 'Μετασχηματιστής',
    keywords: 'transformer μετασχηματιστής ΜΣ',
    cat: 'conv', prefix: 'T', iec: 'S00841',
    bbox: [-6, -15, 6, 15], ports: ports2(),
    prims: [C(0, -3.5, 5.25), C(0, 3.5, 5.25), L(0, -15, 0, -8.75), L(0, 8.75, 0, 15)],
  },

  switch_disc: {
    name: 'Διακόπτης-αποζεύκτης (φορτίου)',
    keywords: 'switch disconnector load break dc ac διακόπτης φορτίου αποζεύκτης',
    cat: 'prot', prefix: 'Q', iec: 'S00290', bbox: [-5, -15, 2, 15], ports: ports2(),
    prims: [...qSwitchDisc(), ...blade()],
  },
  isolator: {
    name: 'Αποζεύκτης',
    keywords: 'isolator disconnector αποζεύκτης απομονωτής',
    cat: 'prot', prefix: 'Q', iec: 'S00288', bbox: [-5, -15, 2, 15], ports: ports2(),
    prims: [...qDisconnector(), ...blade()],
  },
  fuse_disc: {
    name: 'Ασφαλειοαποζεύκτης',
    keywords: 'fuse disconnector fuse holder ασφαλειοαποζεύκτης ασφαλειοθήκη',
    cat: 'prot', prefix: 'Q', iec: 'S00369', bbox: [-6, -15, 2, 15], ports: ports2(),
    prims: [...qDisconnector(), ...blade(), bladeFuse()],
  },
  breaker: {
    name: 'Αυτόματος διακόπτης (MCB/MCCB)',
    keywords: 'circuit breaker mcb mccb μικροαυτόματος αυτόματος διακόπτης ισχύος',
    cat: 'prot', prefix: 'Q', iec: 'S00287', bbox: [-5, -15, 2, 15], ports: ports2(),
    prims: [...qBreaker(), ...blade()],
  },
  rcd: {
    name: 'Διαφορικός (RCCB)',
    keywords: 'rcd rccb residual current διαφορικός ρελέ διαρροής ΔΔΕ',
    cat: 'prot', prefix: 'F', iec: 'σύνθετο: S00290 + S00145 + S00327',
    bbox: [-14, -15, 2, 15], ports: ports2(),
    prims: [...qSwitchDisc(), ...blade(), ...rcdRelay()],
  },
  rcbo: {
    name: 'Αυτόματος με διαφορικό (RCBO)',
    keywords: 'rcbo residual current breaker διαφορικός αυτόματος ΔΔΕ',
    cat: 'prot', prefix: 'F', iec: 'σύνθετο: S00287 + S00145 + S00327',
    bbox: [-14, -15, 2, 15], ports: ports2(),
    prims: [...qBreaker(), ...blade(), ...rcdRelay()],
  },
  contactor: {
    name: 'Επαφέας (κύρια επαφή)',
    keywords: 'contactor relay ρελέ ισχύος επαφέας ηλεκτρονόμος',
    cat: 'prot', prefix: 'Q', iec: 'S00284', bbox: [-5, -15, 2, 15], ports: ports2(),
    prims: [...qContactor(), ...blade()],
  },
  switch: {
    name: 'Διακόπτης (επαφή)',
    keywords: 'switch make contact διακόπτης επαφή',
    cat: 'prot', prefix: 'Q', iec: 'S00227', bbox: [-5, -15, 2, 15], ports: ports2(),
    prims: [L(0, -15, 0, -5), ...blade()],
  },
  fuse: {
    name: 'Ασφάλεια (gPV / gG)',
    keywords: 'fuse gpv gg ασφάλεια τήξεως',
    cat: 'prot', prefix: 'F', iec: 'S00362', bbox: [-3, -15, 3, 15], ports: ports2(),
    prims: [R(-2, -6, 4, 12), L(0, -15, 0, 15)],
  },
  spd: {
    name: 'Απαγωγός υπερτάσεων (SPD)',
    keywords: 'spd surge arrester απαγωγός υπερτάσεων κρουστικών',
    cat: 'prot', prefix: 'F', iec: 'S00373', bbox: [-4, -15, 4, 13],
    ports: [{ id: 'a', x: 0, y: -15, d: 'up' }],
    prims: [R(-2.5, -5, 5, 10), L(0, -15, 0, -4), S([[-1, -4], [1, -4], [0, -1]]), L(0, 5, 0, 9), ...earthMark(0, 9)],
  },

  meter: {
    name: 'Μετρητής ενέργειας (kWh)',
    keywords: 'meter kwh energy watt-hour μετρητής ενέργειας παραγωγής',
    cat: 'meter', prefix: 'P', iec: 'S00933', bbox: [-5, -15, 5, 15], ports: ports2(),
    prims: meterBody(),
  },
  meter_bi: {
    name: 'Μετρητής αμφίδρομος (εισαγωγή/έγχυση)',
    keywords: 'bidirectional import export net metering meter μετρητής αμφίδρομος ΔΕΔΔΗΕ',
    cat: 'meter', prefix: 'P', iec: 'S00937', bbox: [-5, -15, 5, 15], ports: ports2(),
    prims: [
      ...meterBody(),
      L(-4, -5, 4, -5), L(-4, -6, -4, -4),
      S([[-1, -4.5], [-1, -5.5], [-3, -5]]), S([[1, -4.5], [1, -5.5], [3, -5]]),
    ],
  },
  smart_meter: {
    name: 'Αισθητήρας ροής ισχύος (μηδενική έγχυση)',
    keywords: 'smart meter power sensor zero export μηδενική έγχυση αισθητήρας ροής wattmeter',
    cat: 'meter', prefix: 'B', iec: 'S00910 με «W» (όχι ειδικό σύμβολο)', bbox: [-5, -10, 10, 10],
    ports: [...ports2(10), { id: 'com', x: 10, y: 0, d: 'right' }],
    prims: [C(0, 0, 5), T(0, 0, 3, 'W'), L(0, -10, 0, -5), L(0, 5, 0, 10), L(5, 0, 10, 0, { dashed: true })],
  },
  ct: {
    name: 'Μετασχηματιστής έντασης (CT)',
    keywords: 'ct current transformer μετασχηματιστής έντασης',
    cat: 'meter', prefix: 'B', iec: 'S00850', bbox: [-4, -15, 10, 15],
    ports: [...ports2(), { id: 's', x: 10, y: 0, d: 'right' }],
    prims: [L(0, -15, 0, 15), C(0, 0, 3.5), L(3.5, 0, 10, 0), L(5.2, 1.25, 6.4, -1.25), L(6.6, 1.25, 7.8, -1.25)],
  },
  voltmeter: {
    name: 'Βολτόμετρο',
    keywords: 'voltmeter βολτόμετρο τάση',
    cat: 'meter', prefix: 'P', iec: 'S00913', bbox: [-5, -10, 5, 10], ports: ports2(10),
    prims: [C(0, 0, 5), T(0, 0, 3, 'V'), L(0, -10, 0, -5), L(0, 5, 0, 10)],
  },
  ammeter: {
    name: 'Αμπερόμετρο',
    keywords: 'ammeter αμπερόμετρο ένταση',
    cat: 'meter', prefix: 'P', iec: 'S00910 με «A»', bbox: [-5, -10, 5, 10], ports: ports2(10),
    prims: [C(0, 0, 5), T(0, 0, 3, 'A'), L(0, -10, 0, -5), L(0, 5, 0, 10)],
  },
  lamp: {
    name: 'Λυχνία ένδειξης',
    keywords: 'lamp indicator pilot light λυχνία ενδεικτική λάμπα',
    cat: 'meter', prefix: 'P', iec: 'S00965', bbox: [-4, -10, 4, 10], ports: ports2(10),
    prims: [C(0, 0, 4), L(-2.83, -2.83, 2.83, 2.83), L(-2.83, 2.83, 2.83, -2.83), L(0, -10, 0, -4), L(0, 4, 0, 10)],
    desc: 'GN / RD',
  },
  coil: {
    name: 'Πηνίο ρελέ / επαφέα',
    keywords: 'coil relay contactor πηνίο ρελέ ηλεκτρονόμος',
    cat: 'meter', prefix: 'K', iec: 'S00305', bbox: [-5, -10, 5, 10], ports: ports2(10),
    prims: [R(-5, -2.5, 10, 5), L(0, -10, 0, -2.5), L(0, 2.5, 0, 10)],
  },

  grid: {
    name: 'Δίκτυο ΧΤ / σημείο σύνδεσης',
    keywords: 'grid utility pcc network δίκτυο ΔΕΔΔΗΕ παροχή σημείο σύνδεσης',
    cat: 'grid', prefix: '', iec: 'πρακτική ΔΕΔΔΗΕ (όχι ειδικό σύμβολο)', bbox: [-8, -8, 8, 15],
    ports: [{ id: 'a', x: 0, y: 15, d: 'down' }],
    prims: [R(-8, -8, 16, 16), L(-8 / 3, -8, -8 / 3, 8), L(8 / 3, -8, 8 / 3, 8), L(-8, -8 / 3, 8, -8 / 3), L(-8, 8 / 3, 8, 8 / 3), L(0, 8, 0, 15)],
    label: 'ΔΙΚΤΥΟ ΧΤ ΔΕΔΔΗΕ',
  },
  load: {
    name: 'Φορτία',
    keywords: 'load consumer φορτίο κατανάλωση καταναλωτής',
    cat: 'grid', prefix: '', iec: 'πρακτική ΔΕΔΔΗΕ (όχι ειδικό σύμβολο)', bbox: [-4, -15, 4, 5],
    ports: [{ id: 'a', x: 0, y: -15, d: 'up' }],
    prims: [L(0, -15, 0, 0), P([[-3.5, 0], [3.5, 0], [0, 5]], true)],
  },
  socket: {
    name: 'Ρευματοδότης με γείωση',
    keywords: 'socket outlet πρίζα ρευματοδότης σούκο',
    cat: 'grid', prefix: 'X', iec: 'S00460', bbox: [-4, -15, 4, 3],
    ports: [{ id: 'a', x: 0, y: -15, d: 'up' }],
    prims: [L(0, -15, 0, -1), L(-4, -1, 4, -1), arc(0, 3, 4, 180, 360)],
  },

  earth: {
    name: 'Γείωση',
    keywords: 'earth ground γείωση',
    cat: 'earth', prefix: '', iec: 'S00200', bbox: [-4, -10, 4, 4],
    ports: [{ id: 'a', x: 0, y: -10, d: 'up' }],
    prims: [L(0, -10, 0, 0), ...earthMark(0, 0)],
  },
  pe: {
    name: 'Γείωση προστασίας (PE)',
    keywords: 'protective earth pe γείωση προστασίας',
    cat: 'earth', prefix: '', iec: 'S00202', bbox: [-5, -10, 5, 7],
    ports: [{ id: 'a', x: 0, y: -10, d: 'up' }],
    prims: [L(0, -10, 0, 0), ...earthMark(0, 0), C(0, 2, 5)],
  },
  terminal: {
    name: 'Ακροδέκτης (κλέμμα)',
    keywords: 'terminal clamp κλέμμα ακροδέκτης',
    cat: 'misc', prefix: 'X', iec: 'S00017', bbox: [-3, -5, 3, 5],
    ports: [{ id: 'a', x: 0, y: -5, d: 'up' }, { id: 'b', x: 0, y: 5, d: 'down' }],
    prims: [C(0, 0, 1.25), L(0, -5, 0, -1.25), L(0, 1.25, 0, 5)],
  },
  busbar: {
    name: 'Ζυγός',
    keywords: 'busbar bus ζυγός μπάρα',
    cat: 'misc', prefix: '', iec: 'γραμμή αυξημένου πάχους',
    params: { taps: 7 },
    build: buildBar,
  },
  node: {
    name: 'Σημείο σύνδεσης (κόμβος)',
    keywords: 'node junction dot κόμβος διακλάδωση σημείο σύνδεσης',
    cat: 'misc', prefix: '', noLabel: true, iec: 'S00016', bbox: [-2, -2, 2, 2],
    ports: [{ id: 'n', x: 0, y: 0, d: null }],
    prims: [D(0, 0, 1)],
  },
  // ---- added: storage / hybrid / EPS / protection / connections ----------
  pv_gen: {
    name: 'Φ/Β γεννήτρια (IEC)',
    keywords: 'pv generator photovoltaic generator φωτοβολταϊκή γεννήτρια συστοιχία iec',
    cat: 'pv', prefix: 'G', iec: 'S00908', bbox: [-18, -10, 10, 15],
    ports: [{ id: 'out', x: 0, y: 15, d: 'down' }],
    prims: [
      R(-10, -10, 20, 20), T(0, -5.5, 3, 'G'),
      L(-6, 2, -1, 2), L(-1, 0, -1, 4), L(1, -2, 1, 6), L(1, 2, 6, 2),
      ...arrowFilled(-17, -6, -11.5, -0.5), ...arrowFilled(-18, -1, -12.5, 4.5),
      L(0, 10, 0, 15),
    ],
  },
  hybrid: {
    name: 'Υβριδικός αντιστροφέας (PV + μπαταρία)',
    keywords: 'hybrid inverter battery eps backup υβριδικός αντιστροφέας μπαταρία εφεδρεία',
    cat: 'conv', prefix: 'T', iec: 'σύνθετο από S00896',
    params: { mppt: 1 },
    build: buildHybrid,
  },
  inverter_bi: {
    name: 'Αντιστροφέας μπαταρίας (αμφίδρομος)',
    keywords: 'battery inverter bidirectional ac coupled αντιστροφέας μπαταρίας αμφίδρομος',
    cat: 'conv', prefix: 'T', iec: 'S00897', bbox: [-10, -15, 10, 15],
    ports: [{ id: 'ac', x: 0, y: -15, d: 'up' }, { id: 'dc', x: 0, y: 15, d: 'down' }],
    prims: [
      R(-10, -10, 20, 20), L(-10, 10, 10, -10), ...acMark(-5, -5), ...dcMark(5, 5),
      P([[-3, 8.5], [-4.5, 10], [-3, 11.5]]), P([[3, 8.5], [4.5, 10], [3, 11.5]]),
      L(0, -10, 0, -15), L(0, 10, 0, 15),
    ],
  },
  rectifier: {
    name: 'Ανορθωτής / φορτιστής (AC→DC)',
    keywords: 'rectifier charger ανορθωτής φορτιστής',
    cat: 'conv', prefix: 'T', iec: 'S00894', bbox: [-10, -15, 10, 15], ports: ports2(),
    prims: [R(-10, -10, 20, 20), L(-10, 10, 10, -10), ...acMark(-5, -5), ...dcMark(5, 5), L(0, -10, 0, -15), L(0, 10, 0, 15)],
  },
  motor: {
    name: 'Κινητήρας',
    keywords: 'motor pump κινητήρας αντλία',
    cat: 'grid', prefix: 'M', iec: 'S00819 (M)', bbox: [-7, -15, 7, 7],
    ports: [{ id: 'a', x: 0, y: -15, d: 'up' }],
    prims: [L(0, -15, 0, -7), C(0, 0, 7), T(0, -1.5, 3.5, 'M'), ...acMark(0, 3.5, 5)],
  },
  fuse_sw_disc: {
    name: 'Ασφαλειοαποζεύκτης φορτίου',
    keywords: 'fuse switch disconnector load break ασφαλειοαποζεύκτης φορτίου',
    cat: 'prot', prefix: 'Q', iec: 'S00370', bbox: [-6, -15, 2, 15], ports: ports2(),
    prims: [...qSwitchDisc(), ...blade(), bladeFuse()],
  },
  changeover: {
    name: 'Μεταγωγικός διακόπτης (δίκτυο / EPS)',
    keywords: 'changeover transfer switch ats eps backup μεταγωγικός διακόπτης',
    cat: 'prot', prefix: 'Q', iec: 'επαφή μεταγωγής (από S00227)', bbox: [-6, -15, 6, 15],
    ports: [{ id: 'a1', x: -5, y: -15, d: 'up' }, { id: 'a2', x: 5, y: -15, d: 'up' }, { id: 'b', x: 0, y: 15, d: 'down' }],
    prims: [L(-5, -15, -5, -5), L(5, -15, 5, -5), L(0, 15, 0, PIV), L(0, PIV, -5, -5)],
  },
  nc: {
    name: 'Επαφή ηρεμίας (NC)',
    keywords: 'break contact nc normally closed επαφή ηρεμίας κλειστή',
    cat: 'prot', prefix: 'Q', iec: 'S00229', bbox: [-2, -15, 5, 15], ports: ports2(),
    prims: [L(0, -15, 0, -5), L(0, -5, 3.5, -5), L(0, 15, 0, PIV), L(0, PIV, 4, -6)],
  },
  relay_uf: {
    name: 'Ρελέ προστασίας διασύνδεσης (U/f)',
    keywords: 'interface protection relay nvp uf ρελέ προστασίας διασύνδεσης τάσης συχνότητας',
    cat: 'prot', prefix: 'F', iec: 'S00327 (ρελέ μέτρησης)', bbox: [-6, -10, 10, 6],
    ports: [{ id: 'a', x: 0, y: -10, d: 'up' }, { id: 'trip', x: 10, y: 0, d: 'right' }],
    prims: [R(-6, -6, 12, 12), T(0, -2.2, 2, 'U<>'), T(0, 2.4, 2, 'f<>'), L(0, -10, 0, -6), L(6, 0, 10, 0, { dashed: true })],
  },
  spd_t1: {
    name: 'Απαγωγός Τύπου 1 (σπινθηριστής)',
    keywords: 'spd type 1 spark gap lightning απαγωγός τύπου 1 κεραυνικός σπινθηριστής',
    cat: 'prot', prefix: 'F', iec: 'S00371', bbox: [-4, -15, 4, 13],
    ports: [{ id: 'a', x: 0, y: -15, d: 'up' }],
    prims: [R(-2.5, -5, 5, 10), L(0, -15, 0, -4), S([[-1, -4], [1, -4], [0, -1]]), S([[-1, 4], [1, 4], [0, 1]]), L(0, 4, 0, 9), ...earthMark(0, 9)],
  },
  connector: {
    name: 'Σύνδεσμος (βύσμα / υποδοχή)',
    keywords: 'connector plug socket mc4 σύνδεσμος βύσμα υποδοχή φις',
    cat: 'misc', prefix: 'X', iec: 'S00033', bbox: [-3, -15, 3, 15], ports: ports2(),
    prims: [L(0, -15, 0, -3.5), arc(0, -1, 2.5, 180, 360), S([[-0.8, -1.5], [0.8, -1.5], [0.8, 4], [-0.8, 4]]), L(0, 4, 0, 15)],
  },
  device: {
    name: 'Συσκευή (γενική, με κείμενο)',
    keywords: 'device object box ev charger data logger wifi συσκευή φορτιστής οχήματος καταγραφικό',
    cat: 'grid', prefix: 'A', iec: 'S00059',
    params: { text: 'EV' },
    build: buildDevice,
  },
  pe_bar: {
    name: 'Ζυγός γειώσεων (ΚΜΓ)',
    keywords: 'earthing busbar met κμγ ζυγός γειώσεων κύριος ακροδέκτης γείωσης',
    cat: 'earth', prefix: '', iec: 'ζυγός + S00202',
    params: { taps: 5 },
    build: buildBar,
    label: 'ΚΜΓ (PE)',
  },
  bonding: {
    name: 'Ισοδυναμική σύνδεση',
    keywords: 'equipotential bonding ισοδυναμική σύνδεση',
    cat: 'earth', prefix: '', iec: 'S00204', bbox: [-4, -10, 4, 6],
    ports: [{ id: 'a', x: 0, y: -10, d: 'up' }],
    prims: [L(0, -10, 0, 0), L(-4, 0, 4, 0), L(-4, 0, 0, 6), L(0, 6, 4, 0)],
  },
};

// Non-symbol drawing items (not CAD blocks).
export const DRAW_ITEMS = {
  box: { name: 'Πλαίσιο πίνακα', keywords: 'box panel enclosure πλαίσιο πίνακας περίβλημα' },
  text: { name: 'Κείμενο', keywords: 'text note κείμενο σημείωση' },
};

export const LIBRARY_GROUPS = [
  { key: 'sld.grp.pv', items: ['pv_string', 'pv_gen', 'inverter', 'hybrid', 'inverter_bi', 'rectifier', 'dcdc', 'battery', 'generator', 'transformer'] },
  { key: 'sld.grp.prot', items: ['switch_disc', 'isolator', 'fuse_disc', 'fuse_sw_disc', 'breaker', 'rcd', 'rcbo', 'fuse', 'spd', 'spd_t1', 'contactor', 'switch', 'nc', 'changeover', 'relay_uf'] },
  { key: 'sld.grp.meter', items: ['meter_bi', 'meter', 'smart_meter', 'ct', 'voltmeter', 'ammeter', 'lamp', 'coil'] },
  { key: 'sld.grp.grid', items: ['grid', 'load', 'motor', 'socket', 'connector', 'device'] },
  { key: 'sld.grp.earth', items: ['node', 'busbar', 'terminal', 'earth', 'pe', 'pe_bar', 'bonding'] },
  { key: 'sld.grp.draw', items: ['box', 'text'] },
];

// ---- geometry access --------------------------------------------------------
const cache = new Map();

export const MAX_MPPT = 12, MAX_TAPS = 40, MAX_WP = 2000, MAX_BRAND = 40;

// Normalised parameters for a parametric symbol.
export function symParams(type, params) {
  const sym = SYMBOLS[type];
  if (!sym || !sym.params) return null;
  const p = { ...sym.params, ...(params || {}) };
  if ('text' in sym.params) return { text: String(p.text ?? '').slice(0, 14) };
  if ('mppt' in sym.params) return { mppt: Math.min(MAX_MPPT, Math.max(1, Math.floor(+p.mppt) || 1)) };
  if ('taps' in sym.params) return { taps: Math.min(MAX_TAPS, Math.max(2, Math.floor(+p.taps) || 2)) };
  p.modules = Math.min(999, Math.max(1, Math.floor(+p.modules) || 1));
  p.strings = Math.min(99, Math.max(1, Math.floor(+p.strings) || 1));
  p.show = Math.min(3, Math.max(1, Math.floor(+p.show) || 2));
  p.outputs = p.outputs === 'each' ? 'each' : 'common';
  p.wp = Math.min(MAX_WP, Math.max(0, Math.floor(+p.wp) || 0));   // 0 = not given yet
  p.brand = String(p.brand ?? '').replace(/[\r\n]+/g, ' ').slice(0, MAX_BRAND);
  return p;
}

// Label text of a PV string / array, e.g. "JA Solar JAM54S30-415/MR" and
// "2 × 18 × 415 Wp = 14,94 kWp". `dec` is the decimal separator.
export function pvDesc(params, dec = ',') {
  const p = symParams('pv_string', params);
  const lines = [];
  if (p.brand.trim()) lines.push(p.brand.trim());
  const count = p.strings > 1 ? `${p.strings} × ${p.modules}` : String(p.modules);
  if (p.wp) {
    const kwp = ((p.strings * p.modules * p.wp) / 1000).toFixed(3).replace(/0$/, '');
    lines.push(`${count} × ${p.wp} Wp = ${kwp.replace('.', dec)} kWp`);
  } else {
    lines.push(`${count} × ... Wp`);
  }
  return lines.join('\n');
}

// Unique key per geometry (used for caching and as the DXF block name).
export function symKey(type, params) {
  const p = symParams(type, params);
  if (!p) return type;
  if ('text' in p) {                               // block name per text: ASCII-safe hash
    let h = 0;
    for (const ch of p.text) h = (h * 31 + ch.codePointAt(0)) >>> 0;
    return `${type}_${h.toString(36)}`;
  }
  if ('mppt' in p) return `${type}_${p.mppt}`;
  if ('taps' in p) return `${type}_${p.taps}`;
  const r = visibleItems(p.modules, p.show).join('-');
  const c = visibleItems(p.strings, p.show).join('-');
  return `${type}_${r}_${c}_${p.outputs === 'each' && p.strings > 1 ? 'E' : 'C'}`.replace(/gap/g, 'G');
}

// → { prims, ports, bbox, key } with text prims tagged for upright handling.
export function symGeom(type, params) {
  const sym = SYMBOLS[type];
  if (!sym) return null;
  const key = symKey(type, params);
  if (cache.has(key)) return cache.get(key);
  const base = sym.build ? sym.build(symParams(type, params)) : sym;
  let n = 0;
  const prims = base.prims.map((q) => (q.t === 'text' ? { ...q, upright: true, tag: 'S' + (++n) } : q));
  const g = { prims, ports: base.ports, bbox: base.bbox, key };
  cache.set(key, g);
  return g;
}
