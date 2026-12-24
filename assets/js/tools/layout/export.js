/**
 * PV Layout — file exports.
 *
 * DXF: AutoCAD R12 (AC1009), model space, coordinates in ΕΓΣΑ87 metres
 * (EPSG:2100), so the plan lands in place on a topographic drawing. Plain
 * line work with colour and linetype ByLayer:
 *   PV-BOUNDARY                 site boundary (dash-dot)
 *   PV-ROADS, PV-ROADS-FILL     road outline and its grey fill (SOLID triangles)
 *   PV-MODULES[-INV-n]          one closed 2D POLYLINE per module, one layer per inverter
 *   PV-STRINGS                  the number of each string on one of its modules
 *   PV-DC-STRING-INV-n          string interconnections and returns under the tables
 *   PV-DC-BRIDGE-INV-n          cable between the tables of one string
 *   PV-DC-POS-INV-n, PV-DC-NEG-INV-n   + and − home runs, each conductor on its lane
 *   PV-TRENCHES, PV-AC-INV-n    trenches and AC cables per inverter
 *   PV-DC-ROUTES, PV-AC-ROUTES  shared routes shown when the drawing opens: wide
 *                               continuous polylines, a trunk with its branches
 *   PV-INVERTERS, PV-AC-PANEL   equipment outlines with their labels
 *   PV-SUBSTATION               substation outline, compartment walls, LV panel and label
 *   PV-SUBSTATION-KEEPOUT       the ground kept free of panels around it (dashed)
 *   PV-STORAGE                  battery containers, cabinets and PCS: outline and name
 *   PV-EQUIPMENT-LEADERS       ties offset symbols to their installed positions
 *   PV-DC-TERMINALS             "+" / "−" at the terminal modules of each string
 *   PV-TITLE, PV-TITLE-GRID, PV-NORTH, PV-SCALE   info block, north arrow, scale bar
 * Straight runs are single segments (no repeated or collinear vertices).
 * Text, symbols and linetypes are sized for a plot scale chosen from the
 * plant's extent (A3). Opens zoomed on the plan ($TILEMODE 1, VPORT *ACTIVE),
 * square to the ΕΓΣΑ87 grid the layout is filled on (see levelAngle).
 * Greek text as \U+XXXX escapes.
 * KML: WGS84, for Google Earth. Folders: sites (zones, roads), modules (3D),
 * substations (boxes of their height, keep-out), battery storage (boxes), inverters, DC (+, −,
 * extensions, jumpers), AC and trenches; cables named by their schedule tag.
 */
import { localFrame, wgsToEgsa } from './geo.js?v=__BUILD__';
import { geographicRoads } from './road-junctions.js?v=__BUILD__';
import { joinSegments, nearestAci, simplifyPath, triangulate, unionOutline } from './dxf-geometry.js?v=__BUILD__';
import { placeEquipment } from './dxf-annotation.js?v=__BUILD__';
import { encodeText } from '../sld/dxf.js?v=__BUILD__';
import { keepoutOf, substationGeometry, substationRing } from './substation.js?v=__BUILD__';
import { conductorShape } from './cable-clearance.js?v=__BUILD__';

export const DXF_LAYERS = {
  BOUNDARY: 'PV-BOUNDARY', ROADS: 'PV-ROADS', ROADS_FILL: 'PV-ROADS-FILL', MODULES: 'PV-MODULES',
  TITLE: 'PV-TITLE', TITLE_GRID: 'PV-TITLE-GRID', NORTH: 'PV-NORTH', SCALE: 'PV-SCALE',
};
export const DXF_ELECTRICAL_LAYERS = {
  INVERTERS: 'PV-INVERTERS', OUTLET: 'PV-AC-PANEL', TRENCHES: 'PV-TRENCHES', AC: 'PV-AC',
  LEADERS: 'PV-EQUIPMENT-LEADERS', SUBSTATION: 'PV-SUBSTATION', SUBSTATION_KEEPOUT: 'PV-SUBSTATION-KEEPOUT', STORAGE: 'PV-STORAGE',
  DC: 'PV-DC', DC_POS: 'PV-DC-POS', DC_NEG: 'PV-DC-NEG', DC_STRING: 'PV-DC-STRING', DC_BRIDGE: 'PV-DC-BRIDGE', TERMINALS: 'PV-DC-TERMINALS',
  DC_ROUTES: 'PV-DC-ROUTES', AC_ROUTES: 'PV-AC-ROUTES', STRINGS: 'PV-STRINGS',
  DC_TAGS: 'PV-DC-TAGS', AC_TAGS: 'PV-AC-TAGS', DC_JUMPER: 'PV-DC-JUMPER', DC_RISERS: 'PV-DC-RISERS',
};
const perInverter = (base, inverter) => (Number.isInteger(inverter) && inverter >= 0 ? `${base}-INV-${inverter + 1}` : base);

// AutoCAD colour index per role: the app's colours, calm greys for roads and the title grid.
const ACI = {
  boundary: nearestAci('#c8f03c'), glass: 150, road: 253, roadFill: 252, trench: 252,
  dc: nearestAci('#f3d16f'), dcPos: 10, dcNeg: 172, dcString: 9, ac: nearestAci('#ceadf3'),
  dcRoute: 2, acRoute: 200, equipment: 7, text: 7, grid: 8, keepout: nearestAci('#ff6b5e'), storage: 132,
};
const STYLE = 'PV', STYLE_BOLD = 'PV-BOLD';
const DASHED = 'PV-DASHED', DASHDOT = 'PV-DASHDOT';
// Plot scales for an A3 sheet; the plan gets about 270 × 250 mm of it.
const RATIOS = [100, 200, 250, 500, 750, 1000, 1250, 1500, 2000, 2500, 5000, 7500, 10000, 15000, 20000, 25000, 50000];

const num = (v) => {
  const r = Math.round(v * 1e7) / 1e7;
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

const emptyBox = () => [Infinity, Infinity, -Infinity, -Infinity];
const growBox = (b, [x, y]) => {
  b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y);
  b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y);
};

/**
 * Entity writer that tracks the drawing extents. `angle` is the direction of
 * screen-horizontal in the drawing; text follows it. With `level` on, points
 * are given in the level frame (toLevel) instead of drawing coordinates.
 */
class Drawing {
  constructor(angle, pivot) {
    this.w = new Writer();
    this.box = emptyBox();
    this.levelBox = emptyBox();
    this.angle = angle;
    this.level = false;
    const cos = Math.cos(angle), sin = Math.sin(angle), [px, py] = pivot;
    this.toLevel = ([x, y]) => [px + (x - px) * cos + (y - py) * sin, py + (y - py) * cos - (x - px) * sin];
    this.toDrawing = ([x, y]) => [px + (x - px) * cos - (y - py) * sin, py + (x - px) * sin + (y - py) * cos];
  }
  at(p) { return this.level ? this.toDrawing(p) : p; }
  grow(x, y) {
    growBox(this.box, [x, y]);
    growBox(this.levelBox, this.toLevel([x, y]));
  }
  /** flags 128: the linetype pattern runs on around the vertices. */
  poly(layer, points, closed = true, flags = 0, { width = 0, eps } = {}) {
    const pts = simplifyPath(points.map((p) => this.at(p)), closed, eps);
    if (pts.length < 2) return;
    this.w.g(0, 'POLYLINE').g(8, layer).g(66, 1).pt(0, 0).g(70, (closed ? 1 : 0) | flags);
    if (width) this.w.g(40, width).g(41, width);
    for (const [x, y] of pts) { this.w.g(0, 'VERTEX').g(8, layer).pt(x, y); this.grow(x, y); }
    this.w.g(0, 'SEQEND').g(8, layer);
  }
  circle(layer, centre, r) {
    const [x, y] = this.at(centre);
    this.w.g(0, 'CIRCLE').g(8, layer).pt(x, y).g(40, r);
    this.grow(x - r, y - r); this.grow(x + r, y + r);
  }
  line(layer, from, to) {
    const a = this.at(from), b = this.at(to);
    this.w.g(0, 'LINE').g(8, layer).pt(a[0], a[1], 10).pt(b[0], b[1], 11);
    this.grow(...a); this.grow(...b);
  }
  /** Filled triangle or quadrilateral given in ring order (R12 stores 1, 2, 4, 3). */
  solid(layer, ring) {
    const [a, b, c, d = c] = ring.map((p) => this.at(p));
    this.w.g(0, 'SOLID').g(8, layer).pt(a[0], a[1], 10).pt(b[0], b[1], 11).pt(d[0], d[1], 12).pt(c[0], c[1], 13);
    for (const p of [a, b, c, d]) this.grow(...p);
  }
  /**
   * align 0 left, 1 centre, 2 right; middle: vertically centred on y, else on the baseline.
   * turn: its own direction (radians), for a label inside an outline already drawn.
   */
  text(layer, s, point, h, { align = 0, middle = false, bold = false, color = null, turn = null } = {}) {
    const [x, y] = this.at(point);
    this.w.g(0, 'TEXT').g(8, layer);
    if (color != null) this.w.g(62, color);
    this.w.pt(x, y).g(40, h).g(1, encodeText(s)).g(50, ((turn ?? this.angle) * 180) / Math.PI).g(7, bold ? STYLE_BOLD : STYLE);
    if (align || middle) this.w.g(72, align).pt(x, y, 11).g(73, middle ? 2 : 0);
    if (turn != null) { this.grow(x, y); return; }
    const [lx, ly] = this.toLevel([x, y]);
    const width = textWidth(s, h, bold), left = lx - (width * align) / 2, base = middle ? ly - h / 2 : ly;
    for (const [a, b] of [[0, -0.3], [width, -0.3], [width, 1.1], [0, 1.1]]) this.grow(...this.toDrawing([left + a, base + h * b]));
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
function writeTables(w, { levelBox: [x0, y0, x1, y1], angle, toDrawing }, layers, u) {
  w.g(0, 'SECTION').g(2, 'TABLES');
  const height = Math.max(y1 - y0, (x1 - x0) / VIEW_ASPECT, 1) * 1.08;
  w.g(0, 'TABLE').g(2, 'VPORT').g(70, 1);
  // The view centre is measured from the target, which sits in the middle of the drawing.
  const [tx, ty] = toDrawing([(x0 + x1) / 2, (y0 + y1) / 2]), degrees = (angle * 180) / Math.PI;
  w.g(0, 'VPORT').g(2, '*ACTIVE').g(70, 0)
    .g(10, 0).g(20, 0).g(11, 1).g(21, 1)
    .g(12, 0).g(22, 0)
    .g(13, 0).g(23, 0).g(14, 1).g(24, 1).g(15, 10).g(25, 10)
    .g(16, 0).g(26, 0).g(36, 1).g(17, tx).g(27, ty).g(37, 0)
    .g(40, height).g(41, VIEW_ASPECT).g(42, 50).g(43, 0).g(44, 0).g(50, degrees).g(51, -degrees)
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
  for (const [name, { color, ltype, off }] of names) w.g(0, 'LAYER').g(2, name).g(70, 0).g(62, off ? -color : color).g(6, ltype);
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

// DC drawing kinds → layer and colour; any other kind (the shared 'pair' route) goes on PV-DC.
const DC_KINDS = {
  positive: [DXF_ELECTRICAL_LAYERS.DC_POS, ACI.dcPos], negative: [DXF_ELECTRICAL_LAYERS.DC_NEG, ACI.dcNeg],
  links: [DXF_ELECTRICAL_LAYERS.DC_STRING, ACI.dcString], return: [DXF_ELECTRICAL_LAYERS.DC_STRING, ACI.dcString],
  bridge: [DXF_ELECTRICAL_LAYERS.DC_BRIDGE, ACI.dcRoute],
};
/** Any + or − home run. Strings alone, even with bridges, keep their wiring and terminals in view. */
const hasHomeRuns = (dc = []) => dc.some(({ kind }) => !['links', 'return', 'bridge'].includes(kind));

/**
 * Collect cable paths per layer and drop repeated geometry within each layer.
 * Detailed wiring can sit below the module outlines or start switched off.
 */
function cableSets(electrical, E, overview) {
  const { trenches = [], dc = [], ac = [], bundles = [], acBundles } = electrical || {};
  const EL = DXF_ELECTRICAL_LAYERS;
  const ok = (points) => points?.length >= 2;
  const dcRoutes = overview ? bundles.filter(({ points }) => ok(points)) : [];
  const acRoutes = ac.filter(({ points }) => ok(points));
  const routed = dcRoutes.length > 0 && hasHomeRuns(dc);
  const acOverview = overview && (acBundles?.length ?? acRoutes.length) > 0;
  const sets = new Map(), seen = new Set();
  const add = (layer, color, ltype, points, { under = false, off = false, shared = false } = {}) => {
    const key = (pts) => pts.map(([x, y]) => `${x.toFixed(3)},${y.toFixed(3)}`).join(';');
    const forward = key(points), backward = key([...points].reverse());
    if (seen.has(`${layer}|${forward}`) || seen.has(`${layer}|${backward}`)) return;
    seen.add(`${layer}|${forward}`);
    if (!sets.has(layer)) sets.set(layer, { layer, color, ltype, under, off, shared, paths: [] });
    sets.get(layer).paths.push(points);
  };
  for (const points of trenches.filter(ok)) add(EL.TRENCHES, ACI.trench, DASHED, E(points));
  for (const { points } of dcRoutes) add(EL.DC_ROUTES, ACI.dcRoute, 'CONTINUOUS', E(points), { shared: true });
  if (acOverview && acBundles) for (const { points } of acBundles) {
    if (ok(points)) add(EL.AC_ROUTES, ACI.acRoute, 'CONTINUOUS', E(points), { shared: true });
  }
  const byInverter = (a, b) => (a.inverter ?? -1) - (b.inverter ?? -1);
  for (const { inverter, kind, points, ...route } of dc.filter(({ points }) => ok(points)).sort(byInverter)) {
    const [base, color] = DC_KINDS[kind] || [EL.DC, ACI.dc];
    // + and − of a string side by side (0.10 m), strings 0.25 m apart, as on the map
    const drawn = route.lane ? conductorShape(E(points), route) : E(points);
    add(perInverter(base, inverter), color, 'CONTINUOUS', drawn, { under: base === EL.DC_STRING, off: kind === 'bridge' ? dcRoutes.length > 0 : routed });
  }
  for (const { inverter, points } of acRoutes.sort(byInverter)) {
    const projected = E(points);
    add(perInverter(EL.AC, inverter), ACI.ac, 'CONTINUOUS', projected, { off: acOverview });
    // The AC router supplies the same graph vertices along a shared trench.
    if (acOverview && !acBundles) for (let i = 1; i < projected.length; i++) {
      add(EL.AC_ROUTES, ACI.acRoute, 'CONTINUOUS', projected.slice(i - 1, i + 1), { shared: true });
    }
  }
  return [...sets.values()];
}

/**
 * The cable schedule on the drawing: a mark at each module jumper, a circle where a
 * cable drops from the structure to the trench, and the installed length of each
 * home run (off at first) and AC cable.
 */
function cableMarks(dw, layer, d, project, u) {
  const EL = DXF_ELECTRICAL_LAYERS, el = d.electrical || {};
  for (const { inverter, points } of el.jumpers || []) dw.line(layer(perInverter(EL.DC_JUMPER, inverter), ACI.dcString), project(points[0]), project(points[1]));
  for (const { point } of el.risers || []) dw.circle(layer(EL.DC_RISERS, ACI.dc), project(point), 0.15);
  const inverterName = (id) => d.labels?.inverter?.(id) || el.inverters?.find(({ inverter }) => inverter === id)?.name || `INV-${id + 1}`;
  const destination = (station) => (station == null ? d.labels?.outlet || 'AC' : d.labels?.station?.(station) || `SS-${station + 1}`);
  const h = Math.max(0.25, 1.2 * u);
  for (const tag of el.cableTags || []) {
    if (!tag.at) continue;
    const metres = `${tag.total.toFixed(1)} m`;
    if (tag.kind === 'ac') {
      dw.text(layer(EL.AC_TAGS, ACI.ac), `${inverterName(tag.inverter)} → ${destination(tag.station)} AC ${metres}`, project(tag.at), h, { align: 1, middle: true });
    } else {
      dw.text(layer(EL.DC_TAGS, ACI.dc, 'CONTINUOUS', true), `${inverterName(tag.inverter)} STR ${tag.string + 1} ${tag.kind === 'dc+' ? '+' : '−'} ${metres}`,
        project(tag.at), h, { align: 1, middle: true, color: tag.kind === 'dc+' ? ACI.dcPos : ACI.dcNeg });
    }
  }
}

/** A shape in the frame of angle θ (radians) around centre c: local [u, v] → drawing [x, y]. */
const framed = ([cx, cy], angle) => {
  const cos = Math.cos(angle), sin = Math.sin(angle);
  return ([u, v]) => [cx + u * cos - v * sin, cy + u * sin + v * cos];
};

/**
 * Where the + / − home runs of an inverter end: their last points and arrival
 * directions, for the conductors that reach it.
 */
function conductorEnds(dc, inverter, point, E) {
  const ends = [];
  for (const item of dc) {
    if (item.inverter !== inverter || !['positive', 'negative', 'pair'].includes(item.kind) || item.points?.length < 2) continue;
    const pts = E(item.points.slice(-2)), [a, b] = pts, len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-9 || Math.hypot(b[0] - point[0], b[1] - point[1]) > 6) continue;
    ends.push({ at: b, dir: [(b[0] - a[0]) / len, (b[1] - a[1]) / len] });
  }
  return ends;
}

/**
 * Where home runs reach it, the symbol sits inside the circle on which the
 * nearest conductor ends: a conductor stops at that distance along its own
 * direction, so whatever its lane and direction it never crosses the symbol.
 */
function inverterHalfWidth(point, ends, maxWidth) {
  if (!ends.length) return maxWidth;
  const reach = Math.min(...ends.map(({ at, dir }) => Math.abs((at[0] - point[0]) * dir[0] + (at[1] - point[1]) * dir[1])));
  return Math.min(maxWidth, Math.max(reach, 0.05) / Math.hypot(1, 0.75));
}

function drawEquipment(dw, layer, item, angle) {
  const { w, h, center, shape, outlet, text, labelPoint, textH } = item;
  dw.poly(layer, shape);
  if (outlet) {
    dw.solid(layer, shape.slice(0, 3));
  } else {
    const at = framed(center, angle);
    dw.line(layer, at([-w, -0.3 * h]), at([w, -0.3 * h]));
    dw.line(layer, at([-0.5 * w, 0.35 * h]), at([0.5 * w, 0.35 * h]));
  }
  dw.text(layer, text, labelPoint, textH, { align: 1, bold: true });
}

/** Split visible routes at the edges of the rotated equipment symbols. */
function cableClipper(shapes, angle) {
  const sorted = [...shapes].sort((a, b) => a.point[0] - b.point[0]);
  const reach = sorted.reduce((max, { w, h }) => Math.max(max, Math.hypot(w, h)), 0);
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const local = ([x, y], [cx, cy]) => [(x - cx) * cos + (y - cy) * sin, (y - cy) * cos - (x - cx) * sin];
  return (a, b) => {
    const minX = Math.min(a[0], b[0]) - reach, maxX = Math.max(a[0], b[0]) + reach;
    const minY = Math.min(a[1], b[1]) - reach, maxY = Math.max(a[1], b[1]) + reach;
    let first = 0, last = sorted.length;
    while (first < last) {
      const mid = Math.floor((first + last) / 2);
      if (sorted[mid].point[0] < minX) first = mid + 1; else last = mid;
    }
    let visible = [[0, 1]];
    for (let i = first; i < sorted.length && sorted[i].point[0] <= maxX && visible.length; i++) {
      const { point, w, h } = sorted[i];
      if (point[1] < minY || point[1] > maxY) continue;
      const start = local(a, point), end = local(b, point);
      let enter = 0, exit = 1;
      [w, h].forEach((size, k) => {
        const step = end[k] - start[k];
        if (Math.abs(step) < 1e-9) {
          if (Math.abs(start[k]) >= size) exit = 0;
        } else {
          const t1 = (-size - start[k]) / step, t2 = (size - start[k]) / step;
          enter = Math.max(enter, Math.min(t1, t2));
          exit = Math.min(exit, Math.max(t1, t2));
        }
      });
      if (enter >= exit) continue;
      visible = visible.flatMap(([lo, hi]) => {
        if (exit <= lo || enter >= hi) return [[lo, hi]];
        const pieces = [];
        if (lo < enter) pieces.push([lo, enter]);
        if (exit < hi) pieces.push([exit, hi]);
        return pieces;
      });
    }
    const at = (t) => a.map((v, k) => v + (b[k] - v) * t);
    return visible.map(([lo, hi]) => [at(lo), at(hi)]);
  };
}

/**
 * Direction of screen-horizontal: the grid's own axis, so the plan opens square to the
 * drawing it is placed in. Only a layout filled before the ΕΓΣΑ87 grid, with its rows
 * along true east, opens turned to its rows.
 */
function levelAngle([lon, lat], project, rowAngle) {
  if (rowAngle == null) return 0;
  const [x0, y0] = project([lon, lat]), [x1, y1] = project([lon + 1e-4, lat]);
  const off = rowAngle - Math.atan2(y1 - y0, x1 - x0), turn = Math.round(off / (Math.PI / 2)) * (Math.PI / 2);
  return Math.abs(off - turn) < 1e-3 && Math.abs(rowAngle - turn) > 1e-6 ? rowAngle - turn : 0;
}

/** "STR n" on the module nearest to the middle of the string, small enough to fit in it. */
function stringLabels(dw, name, labels, modules, project) {
  const centres = modules.filter(({ corners }) => corners.length === 4).map(({ corners: [a, b, c] }) => ({
    point: [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2],
    side: Math.min(Math.hypot(b[0] - a[0], b[1] - a[1]), Math.hypot(c[0] - b[0], c[1] - b[1])),
  }));
  if (!centres.length) return;
  for (const { string, point } of labels) {
    const [x, y] = project(point), far = ({ point: [cx, cy] }) => (cx - x) ** 2 + (cy - y) ** 2;
    const module = centres.reduce((best, item) => (far(item) < far(best) ? item : best));
    const text = `STR ${string + 1}`;
    dw.text(name, text, module.point, Math.min(0.5, (0.9 * module.side) / textWidth(text, 1, true)), { align: 1, middle: true, bold: true });
  }
}

/** A battery, cabinet or PCS: its outline, and its name inside along the longer side, small enough to fit. */
function storageOutline(dw, name, corners, text, textH) {
  dw.poly(name, corners);
  const [a, b, c] = corners, along = [b[0] - a[0], b[1] - a[1]], across = [c[0] - b[0], c[1] - b[1]];
  const [long, short] = Math.hypot(...along) >= Math.hypot(...across) ? [along, across] : [across, along];
  // read from below or from the right, whichever way the item is turned
  let turn = Math.atan2(long[1], long[0]) - dw.angle;
  while (turn > (100 * Math.PI) / 180) turn -= Math.PI;
  while (turn <= (-80 * Math.PI) / 180) turn += Math.PI;
  const h = Math.min(textH, 0.5 * Math.hypot(...short), (0.9 * Math.hypot(...long)) / textWidth(text, 1, true));
  dw.text(name, text, [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2], h, { align: 1, middle: true, bold: true, turn: dw.angle + turn });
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
 *   roads        [{ points: [[lon, lat]], width, offset, shift?, closed? }], origin [lon, lat]
 *   modules      [[[lon, lat] × 4]] (front-left, front-right, back-right, back-left)
 *   moduleGroups [{ inverter, color, modules: [[[lon, lat] × 4]] }] (optional, replaces modules)
 *   electrical   { inverters, outlet, trenches, dc, ac, bundles, terminals, stringLabels } from electricalLayers()
 *   cableOverview   enable the shared route layers as the initial view
 *   info         { title, subtitle, rows: [[label, value]] } (or lines: summary text)
 *   labels       { outlet, substation(station) → text } (optional labels)
 *   keepout      the clearance from keep-out zones, the least around a substation (m)
 *   storage      batteries, cabinets and PCS from storageObjects(): [{ name, corners }]
 */
export function buildLayoutDXF(d) {
  const project = ([lon, lat]) => wgsToEgsa(lon, lat);
  const E = (ring) => ring.map(project);
  const sites = (d.sites || []).map(E);
  const network = geographicRoads(d.roads, d.sites, d.origin);
  const roads = network.roads.map(({ body }) => body.map(E)).filter((b) => b.length);
  const roadOutlines = network.surfaces.flatMap(({ body, outlined }) => {
    const rings = body.map(E);
    return outlined ? rings.map((points) => ({ points, closed: true })) : unionOutline(rings);
  });
  const pv = moduleSets(d, E);
  const { inverters = [], outlet } = d.electrical || {};
  const equipment = inverters.filter(({ point }) => point).map(({ inverter, name, point }) => ({ inverter, name, point: project(point) }));
  const panel = outlet ? project(outlet) : null;
  const stations = (d.electrical?.substations || []).map((station) => ({
    ...station, ring: E(station.corners), walls: station.walls.map(E), lv: project(station.panel),
    keep: E(substationRing(station, keepoutOf(station, d.keepout))),
  }));

  const storage = (d.storage || []).map(({ name, corners }) => ({ name, ring: E(corners) }));

  // Plot scale from the plan's extent: u is drawing metres per paper millimetre.
  const plan = extentOf([...sites, ...roads.flat(), ...pv.modules.map((m) => m.corners),
    equipment.map(({ point }) => point), panel ? [panel] : [], ...stations.map(({ keep }) => keep), ...storage.map((item) => item.ring)]);
  const need = Math.max((plan[2] - plan[0]) / 270, (plan[3] - plan[1]) / 250) * 1000;
  const ratio = RATIOS.find((r) => r >= need) || Math.ceil(need / 10000) * 10000;
  const u = ratio / 1000;
  const cables = cableSets(d.electrical, E, d.cableOverview === true);
  const L = DXF_LAYERS, EL = DXF_ELECTRICAL_LAYERS;
  const hasSharedDC = cables.some(({ layer }) => layer === EL.DC_ROUTES) && hasHomeRuns(d.electrical?.dc);

  // Equipment in the frame of the rows (the front edge of the first module).
  const [fa, fb] = pv.modules[0]?.corners || [[0, 0], [1, 0]];
  const rowAngle = Math.atan2(fb[1] - fa[1], fb[0] - fa[0]);
  const symbol = Math.min(1.35 * u, 0.55);
  const textH = 2 * u;
  const items = equipment.map(({ inverter, name, point }) => {
    const ends = d.cableOverview ? [] : conductorEnds(d.electrical?.dc || [], inverter, point, E);
    const w = inverterHalfWidth(point, ends, symbol);
    return { point, w, h: 0.75 * w, text: name || `INV-${inverter + 1}` };
  });
  if (panel) items.push({ point: panel, w: 1.2 * symbol, h: 0.8 * symbol, text: d.labels?.outlet || 'AC', outlet: true });
  const annotated = placeEquipment(items.map((item) => ({
    ...item, textH, textW: textWidth(item.text, textH, true),
  })), pv.modules, rowAngle, plan, u, d.cableOverview ? cables.filter(({ shared }) => shared).flatMap(({ paths }) => paths) : []);
  const shapes = annotated.map(({ center, w, h }) => ({ point: center, w, h }));
  const clip = d.cableOverview ? cableClipper(shapes, rowAngle) : null;

  const layers = new Map();
  const layer = (name, color, ltype = 'CONTINUOUS', off = false) => {
    if (!layers.has(name)) layers.set(name, { color, ltype, off });
    return name;
  };
  const reference = d.origin || d.sites?.[0]?.[0];
  const dw = new Drawing(reference ? levelAngle(reference, project, pv.modules.length ? rowAngle : null) : 0, [plan[0], plan[1]]);
  // 0.3 mm on paper, kept clear of the tables the cables run beside (0.15 m).
  const cableWidth = Math.min(0.24, Math.max(0.06, 0.3 * u));

  // Draw order is file order: road fill, road outline, boundary, string wiring, modules, cables, equipment.
  for (const rings of roads) {
    const fill = layer(L.ROADS_FILL, ACI.roadFill);
    for (const ring of rings) for (const tri of triangulate(ring)) dw.solid(fill, tri);
  }
  for (const { points, closed } of roadOutlines) dw.poly(layer(L.ROADS, ACI.road), points, closed);
  for (const ring of sites) dw.poly(layer(L.BOUNDARY, ACI.boundary, DASHDOT), ring, true, 128);
  const drawCables = (under) => {
    for (const { layer: name, color, ltype, under: below, off, shared, paths } of cables) {
      if (below !== under) continue;
      const cableLayer = layer(name, color, ltype, off);
      if (shared) {
        const visible = paths.flatMap((pts) => pts.slice(1).flatMap((p, i) => clip(pts[i], p)));
        for (const path of joinSegments(visible)) dw.poly(cableLayer, path, false, 0, { width: cableWidth, eps: 0.002 });
      } else for (const pts of paths) dw.poly(cableLayer, pts, false, ltype === 'CONTINUOUS' ? 0 : 128);
    }
  };
  drawCables(true);

  for (const { corners, group } of pv.modules) {
    if (corners.length !== 4) continue;
    const { name, color } = pv.layers[group];
    dw.poly(layer(name, color), corners);
  }

  // the substations: kiosk outline, its walls, the LV panel and the name with the rating
  for (const { ring, walls, lv, keep, name, kva, id } of stations) {
    const outline = layer(EL.SUBSTATION, ACI.equipment);
    dw.poly(layer(EL.SUBSTATION_KEEPOUT, ACI.keepout, DASHED), keep, true, 128);
    dw.poly(outline, ring);
    for (const [a, b] of walls) dw.line(outline, a, b);
    const s = 0.3;
    dw.poly(outline, [[lv[0] - s, lv[1] - s], [lv[0] + s, lv[1] - s], [lv[0] + s, lv[1] + s], [lv[0] - s, lv[1] + s]]);
    const text = d.labels?.substation?.({ id, name, kva }) || name || `SS-${id + 1}`;
    const centre = [ring.reduce((sum, [x]) => sum + x, 0) / 4, ring.reduce((sum, [, y]) => sum + y, 0) / 4];
    const side = Math.min(Math.hypot(ring[1][0] - ring[0][0], ring[1][1] - ring[0][1]), Math.hypot(ring[3][0] - ring[0][0], ring[3][1] - ring[0][1]));
    const top = Math.max(...keep.map(dw.toLevel).map(([, y]) => y));
    const [lx] = dw.toLevel(centre);
    dw.level = true;
    dw.text(outline, text, [lx, top + 0.6 * textH], Math.max(0.4, Math.min(textH, side)), { align: 1, bold: true });
    dw.level = false;
  }
  for (const { ring, name } of storage) storageOutline(dw, layer(EL.STORAGE, ACI.storage), ring, name, textH);
  drawCables(false);
  cableMarks(dw, layer, d, project, u);
  if (d.electrical?.stringLabels?.length) stringLabels(dw, layer(EL.STRINGS, ACI.text), d.electrical.stringLabels, pv.modules, project);
  for (const item of annotated) {
    if (item.leader) dw.line(layer(EL.LEADERS, ACI.grid), ...item.leader);
    drawEquipment(dw, layer(item.outlet ? EL.OUTLET : EL.INVERTERS, ACI.equipment), item, rowAngle);
  }
  // Small "+" / "−" on the terminal modules, in the colour of their conductor.
  for (const { polarity, point } of d.electrical?.terminals || []) {
    const name = layer(EL.TERMINALS, ACI.dc, 'CONTINUOUS', hasSharedDC);
    const positive = polarity === 'positive';
    dw.text(name, positive ? '+' : '−', project(point), 1.2 * u, { align: 1, middle: true, color: positive ? ACI.dcPos : ACI.dcNeg });
  }
  // Info block, north arrow and scale bar in a column right of the plan, top-aligned with it.
  dw.level = true;
  const x = dw.levelBox[2] + 15 * u, top = extentOf([...sites, ...pv.modules.map((m) => m.corners)].map((ring) => ring.map(dw.toLevel)))[3];
  const info = infoOf(d);
  let width = 85 * u, bottom = top;
  if (info) {
    layer(L.TITLE, ACI.text); layer(L.TITLE_GRID, ACI.grid);
    ({ width, bottom } = infoBlock(dw, info, [x, top], u));
  }
  layer(L.NORTH, ACI.text); layer(L.SCALE, ACI.text);
  const y = bottom - (info ? 26 : 22) * u;
  northArrow(dw, [x + 5 * u, y], u);
  scaleBar(dw, [x + 18 * u, y + 3 * u], niceLength(width - 24 * u), u);

  const head = new Writer();
  writeHeader(head, dw.box, 2.5 * u);
  const byName = ([a], [b]) => a.localeCompare(b, 'en', { numeric: true });
  writeTables(head, dw, [...layers].sort(byName), u);
  head.g(0, 'SECTION').g(2, 'BLOCKS').g(0, 'ENDSEC');
  head.g(0, 'SECTION').g(2, 'ENTITIES');
  const tail = new Writer().g(0, 'ENDSEC').g(0, 'EOF');
  return head.toString() + dw.w.toString() + tail.toString();
}


/* ── KML (Google Earth) ─────────────────────────────────────────────── */

const esc = (s) => String(s).replace(/[^\u0009\u000a\u000d\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '').replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
/** Text for a balloon: Google Earth reads <description> as HTML, so escape twice. */
const html = (s) => esc(esc(s));
const coords = (pts) => pts.map(([lon, lat, height]) =>
  `${lon.toFixed(8)},${lat.toFixed(8)},${height == null ? '0' : height.toFixed(3)}`).join(' ');
const ring = (pts) => coords([...pts, pts[0]]);
const poly = (pts, elevated = false) => `<Polygon>${elevated ? '<altitudeMode>relativeToGround</altitudeMode>' : ''}<outerBoundaryIs><LinearRing><coordinates>${ring(pts)}</coordinates></LinearRing></outerBoundaryIs></Polygon>`;
/** A box standing on the ground; `roof`: its height above the ground at a point. */
const extruded = (pts, roof) => `<Polygon><extrude>1</extrude><altitudeMode>relativeToGround</altitudeMode><outerBoundaryIs><LinearRing><coordinates>${ring(pts.map(([lon, lat]) => [lon, lat, roof([lon, lat])]))}</coordinates></LinearRing></outerBoundaryIs></Polygon>`;
const line = (pts) => `<LineString><tessellate>1</tessellate><coordinates>${coords(pts)}</coordinates></LineString>`;
const point = ([lon, lat], height) => (height
  ? `<Point><altitudeMode>relativeToGround</altitudeMode><coordinates>${coords([[lon, lat, height]])}</coordinates></Point>`
  : `<Point><coordinates>${coords([[lon, lat]])}</coordinates></Point>`);
/** "#rrggbb" → KML aabbggrr. */
const kmlColor = (hex, alpha = 1) => {
  const h = hex.replace('#', '');
  return `${Math.round(alpha * 255).toString(16).padStart(2, '0')}${h.slice(4, 6)}${h.slice(2, 4)}${h.slice(0, 2)}`;
};
const lineStyle = (id, hex, width, alpha = 1) => `<Style id="${id}"><LineStyle><color>${kmlColor(hex, alpha)}</color><width>${width}</width></LineStyle></Style>`;
const ICON = 'http://maps.google.com/mapfiles/kml/shapes/placemark_square.png';
// The map's colours: + red, − blue, AC lavender, links light grey, trenches sand, YMP lime labels.
const KML_COLORS = {
  lime: '#c8f03c', dcPos: '#e0283e', dcNeg: '#3d63c9', link: '#e4e8e6', ac: '#ceadf3', trench: '#bfb08c',
  concrete: '#ced1c9', roof: '#171d19', keepout: '#ff4d4d',
  container: '#579991', cabinet: '#d9e0de', pcs: '#6b78b3',
};

const okLine = (points) => Array.isArray(points) && points.length >= 2;
const metres = (v) => (Number.isFinite(v) ? v.toFixed(1) : null);
const centroid = (pts) => [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];

function placemark({ name, style, rows, data, geometry }) {
  const shown = (rows || []).filter(([, v]) => v != null && v !== '');
  const description = shown.length ? `<description>${shown.map(([k, v]) => `${html(k)}: ${html(v)}`).join('&lt;br&gt;')}</description>` : '';
  const extended = data ? `<ExtendedData>${Object.entries(data).filter(([, v]) => v != null && v !== '')
    .map(([k, v]) => `<Data name="${esc(k)}"><value>${esc(v)}</value></Data>`).join('')}</ExtendedData>` : '';
  return `<Placemark><name>${esc(name)}</name>${description}<styleUrl>#${style}</styleUrl>${extended}${geometry}</Placemark>`;
}
const folder = (name, items) => (items.length ? `<Folder><name>${esc(name)}</name>\n${items.join('\n')}\n</Folder>` : '');

/** Default names (English, no i18n) for files built outside the app. */
const KML_NAMES = {
  folders: {
    sites: 'Sites', modules: 'Modules', substations: 'Substations', storage: 'Storage', inverters: 'Inverters', dc: 'DC', ac: 'AC',
    trenches: 'Trenches', dcPos: 'DC +', dcNeg: 'DC −', extensions: 'Extensions', jumpers: 'Jumpers',
  },
  fields: {
    tag: 'Tag', kind: 'Kind', from: 'From', to: 'To', route: 'Route (m)', installed: 'Installed (m)', type: 'Type',
    station: 'Substation', kva: 'kVA', size: 'L × W × H (m)', clearance: 'Clearance (m)', inverters: 'Inverters',
    strings: 'Strings', length: 'Length (m)', depth: 'Depth (m)', ac: 'AC (m)',
  },
  site: (n) => `Site ${n}`, zone: (n) => `Zone ${n}`, road: (n) => `Road ${n}`, roadMargin: (n) => `Road ${n} clearance`, modules: 'Modules',
  outlet: 'AC panel', trench: (n) => `Trench ${n}`, keepout: (name, m) => `${name} keep-out ${m} m`,
  kind: (kind) => ({ 'dc+': 'DC+', 'dc-': 'DC−', extension: 'Extension', jumper: 'Jumper', ac: 'AC' }[kind] || kind),
  storageType: (type) => ({ container: 'Battery', cabinet: 'Cabinet', pcs: 'PCS' }[type] || type),
};

/**
 * The electrical design as KML folders, from the solved manual design: the
 * stations as boxes of their real height with their keep-out, the inverters,
 * and every cable of the schedule on the route the map and the DXF draw, named
 * by its tag and carrying the installed length the Excel lists.
 */
function electricalFolders(solution, d) {
  const N = { ...KML_NAMES, ...(d.names || {}) };
  const F = { ...KML_NAMES.fields, ...(d.names?.fields || {}) };
  const out = { substations: [], inverters: [], dc: [], ac: [], trenches: [] };
  if (!solution) return out;
  const schedule = solution.schedule || {};
  const cables = schedule.cables || [];
  const inverterName = (id) => N.inverter?.(id) || solution.inverterById?.get(id)?.name || `INV-${id + 1}`;
  const stationName = (id) => N.station?.(id) || solution.substationById?.get(id)?.name || `SS-${id + 1}`;
  const stringName = (id) => N.string?.(id) || `STR ${id + 1}`;
  const destination = (station) => (station == null ? N.outlet : stationName(station));
  const kva = (value) => (N.kva ? N.kva(value) : String(Math.round(value)));

  // substations: an extruded box of the kiosk's height, a label on its roof, the keep-out on the ground
  for (const station of solution.substations || []) {
    const corners = station.corners || substationGeometry(station).corners;
    const height = Number.isFinite(station.height) && station.height > 0 ? station.height : 0;
    const name = stationName(station.id);
    const roof = d.roof?.(corners, height) ?? (() => height);
    const box = height ? extruded(corners, roof) : poly(corners);
    const fed = (station.inverters || []).map(inverterName).join(', ');
    out.substations.push(placemark({
      name: `${name} · ${kva(station.kva)} kVA`, style: 'ss',
      rows: [[F.kva, kva(station.kva)], [F.size, [station.length, station.width, station.height].filter(Number.isFinite).map((v) => v.toFixed(2)).join(' × ')],
        [F.clearance, metres(keepoutOf(station, d.keepout))], [F.inverters, fed]],
      data: { name, kva: station.kva, length_m: station.length, width_m: station.width, height_m: station.height },
      geometry: `<MultiGeometry>${point(centroid(corners), height && roof(centroid(corners)))}${box}</MultiGeometry>`,
    }));
    const reach = keepoutOf(station, d.keepout);
    if (reach > 0 && station.point) {
      out.substations.push(placemark({ name: N.keepout(name, metres(reach)), style: 'keepout', geometry: poly(substationRing(station, reach)) }));
    }
  }

  // inverters: a point each, with the station it feeds
  const perInverter = new Map((schedule.inverters || []).map((row) => [row.inverter, row]));
  const acCable = new Map(cables.filter(({ kind }) => kind === 'ac').map((cable) => [cable.inverter, cable]));
  for (const entry of solution.inverters || []) {
    const id = entry.id ?? entry.inverter;
    if (!Array.isArray(entry.point)) continue;
    const owner = entry.owner ?? solution.owners?.get?.(id) ?? null;
    const station = owner != null ? stationName(owner) : solution.outlet ? N.outlet : null;
    const row = perInverter.get(id), ac = acCable.get(id);
    out.inverters.push(placemark({
      name: inverterName(id), style: 'inv',
      rows: [[F.station, station], [F.strings, row?.strings ?? null], [F.ac, metres(ac?.total)], [F.tag, ac?.tag]],
      data: { name: inverterName(id), station, strings: row?.strings },
      geometry: point(entry.point),
    }));
  }
  if (!(solution.substations || []).length && Array.isArray(solution.outlet)) {
    out.ac.push(placemark({ name: N.outlet, style: 'outlet', geometry: point(solution.outlet) }));
  }

  // cables: the schedule's routes; + and − on their lanes as on the map and in the DXF
  const lanes = new Map();
  for (const run of solution.dc || []) for (const route of run.drawing || []) if (route.lane) lanes.set(`${run.string}|${route.kind}`, route);
  const laned = (points, route) => {
    if (!route) return points;
    const frame = localFrame(...points[0]);
    return conductorShape(points.map((p) => frame.toLocal(...p)), route).map(([x, y]) => frame.toLonLat(x, y));
  };
  const ends = (cable) => {
    const str = cable.string == null ? '' : stringName(cable.string);
    if (cable.kind === 'dc+') return [`${str} +`, inverterName(cable.inverter)];
    if (cable.kind === 'dc-') return [`${str} −`, inverterName(cable.inverter)];
    if (cable.kind === 'ac') return [inverterName(cable.inverter), destination(cable.station)];
    return [str, str];
  };
  const cableMark = (cable, style, points) => {
    const [from, to] = ends(cable);
    return placemark({
      name: cable.tag, style,
      rows: [[F.tag, cable.tag], [F.kind, N.kind(cable.kind)], [F.from, from], [F.to, to],
        [F.route, metres(cable.route)], [F.installed, metres(cable.total)], [F.type, cable.type]],
      data: { tag: cable.tag, kind: cable.kind, installed_m: metres(cable.total), route_m: metres(cable.route) },
      geometry: line(points),
    });
  };
  const dc = { 'dc+': [], 'dc-': [], extension: [], jumper: [] };
  const STYLE = { 'dc+': 'dcPos', 'dc-': 'dcNeg', extension: 'ext', jumper: 'jumper', ac: 'ac' };
  // a jumper has no route: its mark across the module link, in the order the schedule lists them
  const marks = new Map();
  for (const mark of schedule.jumpers || []) {
    const key = `${mark.inverter}|${mark.string}`;
    if (!marks.has(key)) marks.set(key, []);
    marks.get(key).push(mark.points);
  }
  for (const cable of cables) {
    if (cable.kind === 'jumper') {
      const points = marks.get(`${cable.inverter}|${cable.string}`)?.shift();
      if (okLine(points)) dc.jumper.push(cableMark(cable, STYLE.jumper, points));
      continue;
    }
    if (!okLine(cable.points)) continue;
    if (cable.kind === 'ac') { out.ac.push(cableMark(cable, STYLE.ac, cable.points)); continue; }
    if (!dc[cable.kind]) continue;
    const side = cable.kind === 'dc+' ? 'positive' : cable.kind === 'dc-' ? 'negative' : null;
    dc[cable.kind].push(cableMark(cable, STYLE[cable.kind], side ? laned(cable.points, lanes.get(`${cable.string}|${side}`)) : cable.points));
  }
  out.dc = [
    folder(N.folders.dcPos, dc['dc+']), folder(N.folders.dcNeg, dc['dc-']),
    folder(N.folders.extensions, dc.extension), folder(N.folders.jumpers, dc.jumper),
  ].filter(Boolean);

  // trenches as drawn, each with its length and depth from the schedule
  const trenchRows = new Map((schedule.trenches || []).map((row) => [row.index, row]));
  (solution.trenches || []).forEach((points, index) => {
    if (!okLine(points)) return;
    const row = trenchRows.get(index);
    out.trenches.push(placemark({
      name: N.trench(index + 1), style: 'trench',
      rows: [[F.length, metres(row?.length)], [F.depth, row ? row.depth.toFixed(2) : null]],
      data: { length_m: metres(row?.length), depth_m: row?.depth },
      geometry: line(points),
    }));
  });
  return out;
}

/** The batteries, cabinets and PCS (storageObjects) as boxes of their real height, each named on its roof. */
function storageMarks(storage, N, roofOf) {
  return storage.map(({ name, type, corners, length, width, height, roof = roofOf?.(corners, height) ?? (() => height) }) => placemark({
    name, style: `st-${type}`,
    rows: [[N.fields.kind, N.storageType(type)], [N.fields.size, [length, width, height].map((v) => v.toFixed(2)).join(' × ')]],
    data: { name, type, length_m: length, width_m: width, height_m: height },
    geometry: `<MultiGeometry>${point(centroid(corners), roof(centroid(corners)))}${extruded(corners, roof)}</MultiGeometry>`,
  }));
}

/**
 * KML document (Google Earth). Module corners can include metres above ground.
 * `d.electrical` is the solved manual design (with its cable schedule); `d.keepout`
 * the zone keep-out that widens each station's free ground; `d.storage` the batteries,
 * cabinets and PCS (storageObjects).
 */
export function buildLayoutKML(d) {
  const N = { ...KML_NAMES, ...(d.names || {}), folders: { ...KML_NAMES.folders, ...(d.names?.folders || {}) } };
  const parts = [];
  parts.push('<?xml version="1.0" encoding="UTF-8"?>');
  parts.push('<kml xmlns="http://www.opengis.net/kml/2.2"><Document>');
  parts.push(`<name>${esc(d.title)}</name><description>${esc((d.lines || []).join('\n'))}</description>`);
  if (d.view) {
    const { lon, lat, heading, range } = d.view;
    parts.push(`<LookAt><longitude>${lon.toFixed(8)}</longitude><latitude>${lat.toFixed(8)}</latitude><heading>${heading.toFixed(1)}</heading><tilt>53</tilt><range>${range.toFixed(1)}</range><altitudeMode>clampToGround</altitudeMode></LookAt>`);
  }
  parts.push('<Style id="site"><LineStyle><color>ff3cf0c8</color><width>2.5</width></LineStyle><PolyStyle><fill>0</fill></PolyStyle></Style>');
  parts.push('<Style id="zone"><LineStyle><color>ff4f5aff</color><width>2</width></LineStyle><PolyStyle><color>404f5aff</color></PolyStyle></Style>');
  const { roads } = geographicRoads(d.roads, d.sites, d.origin);
  if (roads.length) {
    parts.push('<Style id="road"><PolyStyle><color>ff8b8277</color><outline>0</outline></PolyStyle></Style>');
    parts.push('<Style id="roadMargin"><PolyStyle><color>ffc2e9e1</color><outline>0</outline></PolyStyle></Style>');
  }
  parts.push('<Style id="pv"><LineStyle><color>ffffc09f</color><width>0.6</width></LineStyle><PolyStyle><color>e66e3a1f</color></PolyStyle></Style>');
  const el = electricalFolders(d.electrical, { ...d, names: N });
  if (d.electrical) {
    const C = KML_COLORS;
    parts.push(`<Style id="ss"><IconStyle><scale>0</scale></IconStyle><LabelStyle><color>${kmlColor(C.lime)}</color></LabelStyle><LineStyle><color>${kmlColor(C.roof)}</color><width>1.5</width></LineStyle><PolyStyle><color>${kmlColor(C.concrete, 0.95)}</color></PolyStyle></Style>`);
    parts.push(`<Style id="keepout"><LineStyle><color>${kmlColor(C.keepout)}</color><width>2</width></LineStyle><PolyStyle><fill>0</fill></PolyStyle></Style>`);
    parts.push(`<Style id="inv"><IconStyle><color>${kmlColor(C.lime)}</color><scale>0.9</scale><Icon><href>${ICON}</href></Icon></IconStyle><LabelStyle><scale>0.8</scale></LabelStyle></Style>`);
    parts.push(`<Style id="outlet"><IconStyle><color>${kmlColor(C.ac)}</color><scale>0.9</scale><Icon><href>${ICON}</href></Icon></IconStyle><LabelStyle><scale>0.8</scale></LabelStyle></Style>`);
    parts.push(lineStyle('dcPos', C.dcPos, 2));
    parts.push(lineStyle('dcNeg', C.dcNeg, 2));
    parts.push(lineStyle('ext', C.link, 1.5));
    parts.push(lineStyle('jumper', C.link, 3));
    parts.push(lineStyle('ac', C.ac, 2.5));
    parts.push(lineStyle('trench', C.trench, 5, 0.85));
  }

  const storage = d.storage || [];
  for (const type of new Set(storage.map((item) => item.type))) {
    parts.push(`<Style id="st-${type}"><IconStyle><scale>0</scale></IconStyle><LabelStyle><color>${kmlColor(KML_COLORS.lime)}</color><scale>0.8</scale></LabelStyle><LineStyle><color>${kmlColor(KML_COLORS.roof)}</color><width>1.5</width></LineStyle><PolyStyle><color>${kmlColor(KML_COLORS[type], 0.95)}</color></PolyStyle></Style>`);
  }

  const siteItems = [];
  (d.sites || []).forEach((b, i) => siteItems.push(`<Placemark><name>${esc(N.site(i + 1))}</name><styleUrl>#site</styleUrl>${poly(b)}</Placemark>`));
  (d.zones || []).forEach((z, i) => siteItems.push(`<Placemark><name>${esc(N.zone(i + 1))}</name><styleUrl>#zone</styleUrl>${poly(z)}</Placemark>`));
  roads.forEach(({ margin }, i) => {
    if (margin.length) siteItems.push(`<Placemark><name>${esc(N.roadMargin(i + 1))}</name><styleUrl>#roadMargin</styleUrl><MultiGeometry>${margin.map((r) => poly(r)).join('')}</MultiGeometry></Placemark>`);
  });
  roads.forEach(({ body }, i) => {
    if (body.length) siteItems.push(`<Placemark><name>${esc(N.road(i + 1))}</name><styleUrl>#road</styleUrl><MultiGeometry>${body.map((r) => poly(r)).join('')}</MultiGeometry></Placemark>`);
  });
  const moduleItems = (d.modules || []).length
    ? [`<Placemark><name>${esc(N.modules)}</name><styleUrl>#pv</styleUrl><MultiGeometry>${d.modules.map((m) => poly(m, m[0].length === 3)).join('')}</MultiGeometry></Placemark>`]
    : [];
  parts.push(...[
    folder(N.folders.sites, siteItems), folder(N.folders.modules, moduleItems),
    folder(N.folders.substations, el.substations),
    folder(N.folders.storage, storageMarks(storage, { ...N, fields: { ...KML_NAMES.fields, ...(N.fields || {}) } }, d.roof)), folder(N.folders.inverters, el.inverters),
    folder(N.folders.dc, el.dc), folder(N.folders.ac, el.ac), folder(N.folders.trenches, el.trenches),
  ].filter(Boolean));
  parts.push('</Document></kml>');
  return parts.join('\n');
}
