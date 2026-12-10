/**
 * PV Layout — file exports.
 *
 * DXF: AutoCAD R12 (AC1009), model space, coordinates in ΕΓΣΑ87 metres
 * (EPSG:2100), so the plan lands in place on a topographic drawing. Plain
 * line work with colour and linetype ByLayer:
 *   PV-BOUNDARY                 site boundary (dash-dot)
 *   PV-ROADS, PV-ROADS-FILL     road outline and its grey fill (SOLID triangles)
 *   PV-MODULES[-INV-n]          module grid in the app's colour, one layer per inverter
 *   PV-MODULES[-INV-n]-SPLIT    half-cut lines, a lighter shade of the same hue
 *   PV-TRENCHES, PV-DC-INV-n, PV-AC-INV-n   trenches and cables per inverter
 *   PV-INVERTERS, PV-AC-PANEL   equipment symbols with their labels
 *   PV-DC-TERMINALS             "+" / "−" at the terminal modules of each string
 *   PV-TITLE, PV-TITLE-GRID, PV-NORTH, PV-SCALE   info block, north arrow, scale bar
 * Text, symbols and linetypes are sized for a plot scale chosen from the
 * plant's extent (A3). Opens zoomed on the plan ($TILEMODE 1, VPORT *ACTIVE).
 * Greek text as \U+XXXX escapes.
 * KML: WGS84, for Google Earth.
 */
import { wgsToEgsa } from './geo.js?v=__BUILD__';
import { geographicRoads } from './roads.js?v=__BUILD__';
import { lighterAci, moduleGrid, nearestAci, triangulate, unionOutline } from './dxf-geometry.js?v=__BUILD__';
import { encodeText } from '../sld/dxf.js?v=__BUILD__';

export const DXF_LAYERS = {
  BOUNDARY: 'PV-BOUNDARY', ROADS: 'PV-ROADS', ROADS_FILL: 'PV-ROADS-FILL', MODULES: 'PV-MODULES',
  TITLE: 'PV-TITLE', TITLE_GRID: 'PV-TITLE-GRID', NORTH: 'PV-NORTH', SCALE: 'PV-SCALE',
};
export const DXF_ELECTRICAL_LAYERS = {
  INVERTERS: 'PV-INVERTERS', OUTLET: 'PV-AC-PANEL', TRENCHES: 'PV-TRENCHES', DC: 'PV-DC', AC: 'PV-AC',
  TERMINALS: 'PV-DC-TERMINALS',
};
const perInverter = (base, inverter) => (Number.isInteger(inverter) && inverter >= 0 ? `${base}-INV-${inverter + 1}` : base);
export const splitLayer = (layer) => `${layer}-SPLIT`;

// AutoCAD colour index per role: the app's colours, calm greys for roads and the title grid.
const ACI = {
  boundary: nearestAci('#c8f03c'), glass: 150, road: 253, roadFill: 252, trench: 252,
  dc: nearestAci('#f3d16f'), ac: nearestAci('#ceadf3'), equipment: 7, text: 7, grid: 8,
};
const STYLE = 'PV', STYLE_BOLD = 'PV-BOLD';
const DASHED = 'PV-DASHED', DASHDOT = 'PV-DASHDOT';
// Plot scales for an A3 sheet; the plan gets about 270 × 250 mm of it.
const RATIOS = [100, 200, 250, 500, 750, 1000, 1250, 1500, 2000, 2500, 5000, 7500, 10000, 15000, 20000, 25000, 50000];

const num = (v) => {
  const r = Math.round(v * 10000) / 10000;
  return Object.is(r, -0) ? '0.0' : (Number.isInteger(r) ? r.toFixed(1) : String(r));
};
const isIntCode = (c) => (c >= 60 && c <= 99) || (c >= 170 && c <= 179);

class Writer {
  constructor() { this.o = []; }
  g(code, val) {
    const v = typeof val !== 'number' ? String(val) : isIntCode(code) ? String(Math.round(val)) : num(val);
    this.o.push(String(code), v);
    return this;
  }
  pt(x, y, base = 10) { return this.g(base, x).g(base + 10, y).g(base + 20, 0); }
  toString() { return this.o.join('\r\n') + '\r\n'; }
}

/** Entity writer that tracks the drawing extents. */
class Drawing {
  constructor() {
    this.w = new Writer();
    this.box = [Infinity, Infinity, -Infinity, -Infinity];
  }
  grow(x, y) {
    const b = this.box;
    b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y);
    b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y);
  }
  /** flags 128: the linetype pattern runs on around the vertices. */
  poly(layer, pts, closed = true, flags = 0) {
    this.w.g(0, 'POLYLINE').g(8, layer).g(66, 1).pt(0, 0).g(70, (closed ? 1 : 0) | flags);
    for (const [x, y] of pts) { this.w.g(0, 'VERTEX').g(8, layer).pt(x, y); this.grow(x, y); }
    this.w.g(0, 'SEQEND').g(8, layer);
  }
  line(layer, a, b) {
    this.w.g(0, 'LINE').g(8, layer).pt(a[0], a[1], 10).pt(b[0], b[1], 11);
    this.grow(...a); this.grow(...b);
  }
  /** Filled triangle or quadrilateral given in ring order (R12 stores 1, 2, 4, 3). */
  solid(layer, [a, b, c, d = c]) {
    this.w.g(0, 'SOLID').g(8, layer).pt(a[0], a[1], 10).pt(b[0], b[1], 11).pt(d[0], d[1], 12).pt(c[0], c[1], 13);
    for (const p of [a, b, c, d]) this.grow(...p);
  }
  /** align 0 left, 1 centre, 2 right; middle: vertically centred on y, else on the baseline. */
  text(layer, s, [x, y], h, { align = 0, middle = false, bold = false } = {}) {
    this.w.g(0, 'TEXT').g(8, layer).pt(x, y).g(40, h).g(1, encodeText(s)).g(50, 0).g(7, bold ? STYLE_BOLD : STYLE);
    if (align || middle) this.w.g(72, align).pt(x, y, 11).g(73, middle ? 2 : 0);
    const width = textWidth(s, h, bold), left = x - (width * align) / 2, base = middle ? y - h / 2 : y;
    this.grow(left, base - h * 0.3);
    this.grow(left + width, base + h * 1.1);
  }
}

/**
 * Approximate Arial advance width, a little generous so frames never cut text.
 * DXF text height is the cap height, about 0.716 of the em.
 */
const textWidth = (s, h, bold) => [...String(s)].reduce((sum, ch) =>
  sum + (/[ .,:;·|il1'()[\]/]/.test(ch) ? 0.3 : /[A-ZΑ-ΩmwMW@%]/.test(ch) ? 0.74 : 0.57), 0) * (h / 0.716) * (bold ? 1.07 : 1);

function niceLength(m) {
  const p = 10 ** Math.floor(Math.log10(m));
  return [5, 2.5, 2, 1].map((k) => k * p).find((v) => v <= m) || p;
}

function extentOf(groups) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const pts of groups) for (const [x, y] of pts) {
    b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y);
    b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y);
  }
  return Number.isFinite(b[0]) ? b : [0, 0, 10, 10];
}

/**
 * Header: AutoCAD opens the file in MODEL space zoomed on the plan ($TILEMODE 1,
 * extents and limits around the drawing; the view itself is the VPORT *ACTIVE).
 */
function writeHeader(w, [x0, y0, x1, y1], textHeight) {
  w.g(0, 'SECTION').g(2, 'HEADER');
  w.g(9, '$ACADVER').g(1, 'AC1009');
  w.g(9, '$DWGCODEPAGE').g(3, 'ANSI_1253');
  w.g(9, '$INSBASE').pt(0, 0);
  w.g(9, '$EXTMIN').pt(x0, y0);
  w.g(9, '$EXTMAX').pt(x1, y1);
  w.g(9, '$LIMMIN').g(10, x0).g(20, y0);
  w.g(9, '$LIMMAX').g(10, x1).g(20, y1);
  w.g(9, '$LIMCHECK').g(70, 0);
  w.g(9, '$TILEMODE').g(70, 1);
  w.g(9, '$FILLMODE').g(70, 1);
  w.g(9, '$LUNITS').g(70, 2);
  w.g(9, '$LUPREC').g(70, 3);
  w.g(9, '$TEXTSTYLE').g(7, STYLE);
  w.g(9, '$TEXTSIZE').g(40, textHeight);
  w.g(9, '$CLAYER').g(8, '0');
  w.g(9, '$LTSCALE').g(40, 1);
  w.g(9, '$PLINEGEN').g(70, 1);
  w.g(0, 'ENDSEC');
}

const VIEW_ASPECT = 1.6;

/** Linetypes are defined in drawing metres for the plot scale, so $LTSCALE stays 1. */
function writeTables(w, [x0, y0, x1, y1], layers, u) {
  w.g(0, 'SECTION').g(2, 'TABLES');
  const height = Math.max(y1 - y0, (x1 - x0) / VIEW_ASPECT, 1) * 1.08;
  w.g(0, 'TABLE').g(2, 'VPORT').g(70, 1);
  w.g(0, 'VPORT').g(2, '*ACTIVE').g(70, 0)
    .g(10, 0).g(20, 0).g(11, 1).g(21, 1)
    .g(12, (x0 + x1) / 2).g(22, (y0 + y1) / 2)
    .g(13, 0).g(23, 0).g(14, 1).g(24, 1).g(15, 10).g(25, 10)
    .g(16, 0).g(26, 0).g(36, 1).g(17, 0).g(27, 0).g(37, 0)
    .g(40, height).g(41, VIEW_ASPECT).g(42, 50).g(43, 0).g(44, 0).g(50, 0).g(51, 0)
    .g(71, 0).g(72, 1000).g(73, 1).g(74, 3).g(75, 0).g(76, 0).g(77, 0).g(78, 0);
  w.g(0, 'ENDTAB');
  const types = [
    ['CONTINUOUS', 'Solid line', []],
    [DASHED, 'PV dashed __ __ __', [3 * u, -1.5 * u]],
    [DASHDOT, 'PV dash dot __ . __ .', [6 * u, -1.5 * u, 0, -1.5 * u]],
  ];
  w.g(0, 'TABLE').g(2, 'LTYPE').g(70, types.length);
  for (const [name, text, dashes] of types) {
    w.g(0, 'LTYPE').g(2, name).g(70, 0).g(3, text).g(72, 65).g(73, dashes.length)
      .g(40, dashes.reduce((s, x) => s + Math.abs(x), 0));
    for (const x of dashes) w.g(49, x);
  }
  w.g(0, 'ENDTAB');
  const names = [['0', { color: 7, ltype: 'CONTINUOUS' }], ...layers];
  w.g(0, 'TABLE').g(2, 'LAYER').g(70, names.length);
  for (const [name, { color, ltype }] of names) w.g(0, 'LAYER').g(2, name).g(70, 0).g(62, color).g(6, ltype);
  w.g(0, 'ENDTAB');
  w.g(0, 'TABLE').g(2, 'STYLE').g(70, 3);
  w.g(0, 'STYLE').g(2, 'STANDARD').g(70, 0).g(40, 0).g(41, 1).g(50, 0).g(71, 0).g(42, 2.5).g(3, 'txt').g(4, '');
  w.g(0, 'STYLE').g(2, STYLE).g(70, 0).g(40, 0).g(41, 1).g(50, 0).g(71, 0).g(42, 2.5).g(3, 'arial.ttf').g(4, '');
  w.g(0, 'STYLE').g(2, STYLE_BOLD).g(70, 0).g(40, 0).g(41, 1).g(50, 0).g(71, 0).g(42, 2.5).g(3, 'arialbd.ttf').g(4, '');
  w.g(0, 'ENDTAB');
  w.g(0, 'TABLE').g(2, 'APPID').g(70, 1);
  w.g(0, 'APPID').g(2, 'ACAD').g(70, 0);
  w.g(0, 'ENDTAB');
  w.g(0, 'ENDSEC');
}

/** Modules with their layer: one per inverter when a plan colours them, else the glass. */
function moduleSets(d, E) {
  if (d.moduleGroups?.length) {
    const groups = [...d.moduleGroups].sort((a, b) => a.inverter - b.inverter);
    return {
      layers: groups.map(({ inverter, color }) => ({ name: perInverter(DXF_LAYERS.MODULES, inverter), color: nearestAci(color, ACI.glass) })),
      modules: groups.flatMap(({ modules }, group) => modules.map((m) => ({ corners: E(m), group }))),
    };
  }
  return {
    layers: [{ name: DXF_LAYERS.MODULES, color: ACI.glass }],
    modules: (d.modules || []).map((m) => ({ corners: E(m), group: 0 })),
  };
}

/** Trenches, then DC and AC paths per inverter: [{ layer, color, ltype, paths }]. */
function cableSets(electrical, E) {
  const { trenches = [], dc = [], ac = [] } = electrical || {};
  const ok = (points) => points?.length >= 2;
  const sets = new Map();
  const add = (layer, color, ltype, points) => {
    if (!sets.has(layer)) sets.set(layer, { layer, color, ltype, paths: [] });
    sets.get(layer).paths.push(points);
  };
  for (const points of trenches.filter(ok)) add(DXF_ELECTRICAL_LAYERS.TRENCHES, ACI.trench, DASHED, E(points));
  const byInverter = (a, b) => (a.inverter ?? -1) - (b.inverter ?? -1);
  for (const { inverter, points } of dc.filter(({ points }) => ok(points)).sort(byInverter)) {
    add(perInverter(DXF_ELECTRICAL_LAYERS.DC, inverter), ACI.dc, 'CONTINUOUS', E(points));
  }
  for (const { inverter, points } of ac.filter(({ points }) => ok(points)).sort(byInverter)) {
    add(perInverter(DXF_ELECTRICAL_LAYERS.AC, inverter), ACI.ac, 'CONTINUOUS', E(points));
  }
  return [...sets.values()];
}

/** Inverter: a square with a diagonal, "=" above and "~" below it (IEC 60617 style). */
function inverterSymbol(dw, layer, [x, y], s) {
  const h = s / 2;
  dw.poly(layer, [[x - h, y - h], [x + h, y - h], [x + h, y + h], [x - h, y + h]]);
  dw.line(layer, [x - h, y - h], [x + h, y + h]);
  const cx = x - h * 0.45, cy = y + h * 0.45, l = h * 0.28;
  dw.line(layer, [cx - l, cy + h * 0.09], [cx + l, cy + h * 0.09]);
  dw.line(layer, [cx - l, cy - h * 0.09], [cx + l, cy - h * 0.09]);
  const sx = x + h * 0.45, sy = y - h * 0.45, wave = [];
  for (let i = 0; i <= 12; i++) wave.push([sx - l + (2 * l * i) / 12, sy + h * 0.13 * Math.sin((i / 12) * 2 * Math.PI)]);
  dw.poly(layer, wave, false);
}

/** AC panel: a 3:2 rectangle with its lower-right half filled. */
function panelSymbol(dw, layer, [x, y], s) {
  const w = s * 0.75, h = s * 0.5;
  const c = [[x - w, y - h], [x + w, y - h], [x + w, y + h], [x - w, y + h]];
  dw.solid(layer, [c[0], c[1], c[2]]);
  dw.poly(layer, c);
}

/** Info block beside the plan: title, subtitle and label | value rows. */
function infoBlock(dw, info, [x, top], u) {
  const L = DXF_LAYERS, pad = 3 * u, row = 6.5 * u, th = 2.5 * u, tt = 4.5 * u, ts = 2.5 * u;
  const labelW = Math.max(30 * u, ...info.rows.map(([l]) => textWidth(l, th) + 2 * pad));
  const valueW = Math.max(55 * u, ...info.rows.map(([, v]) => textWidth(v, th, true) + 2 * pad));
  const width = Math.max(labelW + valueW, textWidth(info.title, tt, true) + 2 * pad, textWidth(info.subtitle || '', ts) + textWidth('YMP electric', ts, true) + 4 * pad);
  const head = 3.5 * u + tt + 3.5 * u + ts + 3.5 * u, height = head + info.rows.length * row;
  const y0 = top - height;
  dw.poly(L.TITLE, [[x, y0], [x + width, y0], [x + width, top], [x, top]]);
  dw.text(L.TITLE, info.title, [x + pad, top - 3.5 * u - tt], tt, { bold: true });
  if (info.subtitle) dw.text(L.TITLE, info.subtitle, [x + pad, top - head + 3.5 * u], ts);
  dw.text(L.TITLE, 'YMP electric', [x + width - pad, top - head + 3.5 * u], ts, { align: 2, bold: true });
  if (!info.rows.length) return { width, bottom: y0 };
  dw.line(L.TITLE, [x, top - head], [x + width, top - head]);
  dw.line(L.TITLE_GRID, [x + labelW, top - head], [x + labelW, y0]);
  info.rows.forEach(([label, value], i) => {
    const yb = top - head - (i + 1) * row;
    if (i < info.rows.length - 1) dw.line(L.TITLE_GRID, [x, yb], [x + width, yb]);
    dw.text(L.TITLE, label, [x + pad, yb + row / 2], th, { middle: true });
    dw.text(L.TITLE, value, [x + labelW + pad, yb + row / 2], th, { middle: true, bold: true });
  });
  return { width, bottom: y0 };
}

/** North arrow (grid north of ΕΓΣΑ87): half-filled arrowhead and the letter N. */
function northArrow(dw, [x, y], u) {
  const L = DXF_LAYERS.NORTH, h = 14 * u, w = 4 * u;
  const tip = [x, y + h], left = [x - w, y], right = [x + w, y], notch = [x, y + h * 0.3];
  dw.solid(L, [tip, notch, right]);
  dw.poly(L, [tip, right, notch, left]);
  dw.text(L, 'N', [x, y + h + 2.5 * u], 4 * u, { align: 1, bold: true });
}

/** Alternating black / white scale bar in metres with 0, half and full length. */
function scaleBar(dw, [x, y], length, u) {
  const L = DXF_LAYERS.SCALE, h = 1.6 * u, th = 2.2 * u, seg = length / 4;
  const fmt = (m) => (Number.isInteger(m) ? String(m) : m.toFixed(1));
  for (let i = 0; i < 4; i++) {
    const a = x + i * seg, b = a + seg;
    const box = [[a, y], [b, y], [b, y + h], [a, y + h]];
    if (i % 2 === 0) dw.solid(L, box);
    dw.poly(L, box);
  }
  for (const k of [0, 2, 4]) {
    const m = seg * k;
    dw.text(L, k === 4 ? `${fmt(m)} m` : fmt(m), [x + seg * k, y + h + 1.2 * u], th, { align: 1 });
  }
}

/** Info block content: d.info, or the summary lines (first one as the title). */
function infoOf(d) {
  if (d.info) return { title: d.info.title || '', subtitle: d.info.subtitle || '', rows: d.info.rows || [] };
  const lines = (d.lines || []).filter((s) => s != null && String(s).trim() !== '').map(String);
  if (!lines.length) return null;
  return { title: lines[0], subtitle: '', rows: lines.slice(1).map((s) => {
    const i = s.indexOf(': ');
    return i > 0 ? [s.slice(0, i), s.slice(i + 2)] : ['', s];
  }) };
}

/**
 * The layout as plain, editable model-space line work.
 * @param {object} d
 *   sites        [[[lon, lat]]]   site boundaries
 *   roads        [{ points: [[lon, lat]], width, offset }], origin [lon, lat]
 *   modules      [[[lon, lat] × 4]] (front-left, front-right, back-right, back-left)
 *   moduleGroups [{ inverter, color, modules: [[[lon, lat] × 4]] }] (optional, replaces modules)
 *   electrical   { inverters, outlet, trenches, dc, ac } as electricalLayers() gives them
 *   info         { title, subtitle, rows: [[label, value]] } (or lines: summary text)
 *   labels       { outlet } (optional AC panel label)
 */
export function buildLayoutDXF(d) {
  const project = ([lon, lat]) => wgsToEgsa(lon, lat);
  const E = (ring) => ring.map(project);
  const sites = (d.sites || []).map(E);
  const roads = geographicRoads(d.roads, d.sites, d.origin).map(({ body }) => body.map(E)).filter((b) => b.length);
  const pv = moduleSets(d, E);
  const { inverters = [], outlet } = d.electrical || {};
  const equipment = inverters.filter(({ point }) => point).map(({ inverter, point }) => ({ inverter, point: project(point) }));
  const panel = outlet ? project(outlet) : null;

  // Plot scale from the plan's extent: u is drawing metres per paper millimetre.
  const plan = extentOf([...sites, ...roads.flat(), ...pv.modules.map((m) => m.corners),
    equipment.map(({ point }) => point), panel ? [panel] : []]);
  const need = Math.max((plan[2] - plan[0]) / 270, (plan[3] - plan[1]) / 250) * 1000;
  const ratio = RATIOS.find((r) => r >= need) || Math.ceil(need / 10000) * 10000;
  const u = ratio / 1000;
  const cables = cableSets(d.electrical, E);

  const layers = new Map();
  const layer = (name, color, ltype = 'CONTINUOUS') => {
    if (!layers.has(name)) layers.set(name, { color, ltype });
    return name;
  };
  const L = DXF_LAYERS, EL = DXF_ELECTRICAL_LAYERS;
  const dw = new Drawing();

  // Draw order is file order: road fill, road outline, boundary, modules, cables, equipment.
  for (const rings of roads) {
    const fill = layer(L.ROADS_FILL, ACI.roadFill);
    for (const ring of rings) for (const tri of triangulate(ring)) dw.solid(fill, tri);
  }
  for (const rings of roads) {
    const edge = layer(L.ROADS, ACI.road);
    for (const { points, closed } of unionOutline(rings)) dw.poly(edge, points, closed);
  }
  for (const ring of sites) dw.poly(layer(L.BOUNDARY, ACI.boundary, DASHDOT), ring, true, 128);

  const grid = moduleGrid(pv.modules);
  for (const { a, b, group } of grid.edges) {
    const { name, color } = pv.layers[group];
    dw.line(layer(name, color), a, b);
  }
  for (const { a, b, group } of grid.splits) {
    const { name, color } = pv.layers[group];
    dw.line(layer(splitLayer(name), lighterAci(color)), a, b);
  }

  for (const { layer: name, color, ltype, paths } of cables) {
    for (const pts of paths) dw.poly(layer(name, color, ltype), pts, false, ltype === 'CONTINUOUS' ? 0 : 128);
  }
  const symbol = 3.5 * u, label = 2 * u;
  for (const { inverter, point } of equipment) {
    const name = layer(EL.INVERTERS, ACI.equipment);
    inverterSymbol(dw, name, point, symbol);
    dw.text(name, `INV-${inverter + 1}`, [point[0], point[1] + symbol / 2 + 1.2 * u], label, { align: 1, bold: true });
  }
  for (const { polarity, point } of d.electrical?.terminals || []) {
    const name = layer(EL.TERMINALS, ACI.dc);
    dw.text(name, polarity === 'positive' ? '+' : '−', project(point), label, { align: 1, middle: true, bold: true });
  }
  if (panel) {
    const name = layer(EL.OUTLET, ACI.equipment);
    panelSymbol(dw, name, panel, symbol * 1.2);
    dw.text(name, d.labels?.outlet || 'AC', [panel[0], panel[1] + symbol * 0.6 + 1.2 * u], label, { align: 1, bold: true });
  }

  // Info block, north arrow and scale bar in a column right of the plan, top-aligned with it.
  const x = Math.max(plan[2], dw.box[2]) + 15 * u;
  const info = infoOf(d);
  let width = 85 * u, bottom = plan[3];
  if (info) {
    layer(L.TITLE, ACI.text); layer(L.TITLE_GRID, ACI.grid);
    ({ width, bottom } = infoBlock(dw, info, [x, plan[3]], u));
  }
  layer(L.NORTH, ACI.text); layer(L.SCALE, ACI.text);
  const y = bottom - (info ? 26 : 22) * u;
  northArrow(dw, [x + 5 * u, y], u);
  scaleBar(dw, [x + 18 * u, y + 3 * u], niceLength(width - 24 * u), u);

  const head = new Writer();
  writeHeader(head, dw.box, 2.5 * u);
  const byName = ([a], [b]) => a.localeCompare(b, 'en', { numeric: true });
  writeTables(head, dw.box, [...layers].sort(byName), u);
  head.g(0, 'SECTION').g(2, 'BLOCKS').g(0, 'ENDSEC');
  head.g(0, 'SECTION').g(2, 'ENTITIES');
  const tail = new Writer().g(0, 'ENDSEC').g(0, 'EOF');
  return head.toString() + dw.w.toString() + tail.toString();
}

const esc = (s) => String(s).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
const ring = (pts) => [...pts, pts[0]].map(([lon, lat]) => `${lon.toFixed(8)},${lat.toFixed(8)},0`).join(' ');
const poly = (pts) => `<Polygon><outerBoundaryIs><LinearRing><coordinates>${ring(pts)}</coordinates></LinearRing></outerBoundaryIs></Polygon>`;

/** KML document (Google Earth). Same input as buildLayoutDXF, plus names. */
export function buildLayoutKML(d) {
  const parts = [];
  parts.push('<?xml version="1.0" encoding="UTF-8"?>');
  parts.push('<kml xmlns="http://www.opengis.net/kml/2.2"><Document>');
  parts.push(`<name>${esc(d.title)}</name><description>${esc(d.lines.join('\n'))}</description>`);
  parts.push('<Style id="site"><LineStyle><color>ff3cf0c8</color><width>2.5</width></LineStyle><PolyStyle><fill>0</fill></PolyStyle></Style>');
  parts.push('<Style id="zone"><LineStyle><color>ff4f5aff</color><width>2</width></LineStyle><PolyStyle><color>404f5aff</color></PolyStyle></Style>');
  const roads = geographicRoads(d.roads, d.sites, d.origin);
  if (roads.length) {
    parts.push('<Style id="road"><PolyStyle><color>ff8b8277</color><outline>0</outline></PolyStyle></Style>');
    parts.push('<Style id="roadMargin"><PolyStyle><color>ffc2e9e1</color><outline>0</outline></PolyStyle></Style>');
  }
  parts.push('<Style id="pv"><LineStyle><color>ffffc09f</color><width>0.6</width></LineStyle><PolyStyle><color>e66e3a1f</color></PolyStyle></Style>');
  (d.sites || []).forEach((b, i) => parts.push(`<Placemark><name>${esc(d.names.site(i + 1))}</name><styleUrl>#site</styleUrl>${poly(b)}</Placemark>`));
  d.zones.forEach((z, i) => parts.push(`<Placemark><name>${esc(d.names.zone(i + 1))}</name><styleUrl>#zone</styleUrl>${poly(z)}</Placemark>`));
  roads.forEach(({ margin }, i) => {
    if (margin.length) parts.push(`<Placemark><name>${esc(d.names.roadMargin(i + 1))}</name><styleUrl>#roadMargin</styleUrl><MultiGeometry>${margin.map(poly).join('')}</MultiGeometry></Placemark>`);
  });
  roads.forEach(({ body }, i) => {
    parts.push(`<Placemark><name>${esc(d.names.road(i + 1))}</name><styleUrl>#road</styleUrl><MultiGeometry>${body.map(poly).join('')}</MultiGeometry></Placemark>`);
  });
  if (d.modules.length) {
    parts.push(`<Placemark><name>${esc(d.names.modules)}</name><styleUrl>#pv</styleUrl><MultiGeometry>`);
    for (const m of d.modules) parts.push(poly(m));
    parts.push('</MultiGeometry></Placemark>');
  }
  parts.push('</Document></kml>');
  return parts.join('\n');
}
