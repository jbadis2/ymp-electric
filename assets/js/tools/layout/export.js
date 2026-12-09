/**
 * PV Layout — file exports.
 *
 * DXF: AutoCAD R12 (AC1009), coordinates in ΕΓΣΑ87 metres (EPSG:2100), so the
 * layout lands in place on a topographic drawing. Layers: PV-BOUNDARY,
 * PV-ZONES, PV-ROADS, PV-ROAD-MARGIN, PV-TABLES (table outlines, drawn on
 * top), PV-MODULES (module outlines), PV-MODULES-FILL (one SOLID per module,
 * freeze it for a line drawing), PV-MODULES-SPLIT (half-cut line), PV-TEXT and
 * the electrical equipment, trench and cable layers.
 * Every entity has colour ByLayer. Opens in model space zoomed on the plan
 * ($TILEMODE 1 + VPORT *ACTIVE); all entities are plain polylines, solids,
 * lines and text, editable in CAD.
 * Greek text as \U+XXXX escapes.
 * KML: WGS84, for Google Earth.
 */
import { wgsToEgsa } from './geo.js?v=__BUILD__';
import { geographicRoads } from './roads.js?v=__BUILD__';
import { encodeText } from '../sld/dxf.js?v=__BUILD__';

export const DXF_LAYERS = {
  BOUNDARY: 'PV-BOUNDARY', ZONES: 'PV-ZONES', ROADS: 'PV-ROADS', ROAD_MARGIN: 'PV-ROAD-MARGIN',
  TABLES: 'PV-TABLES', MODULES: 'PV-MODULES', MODULES_FILL: 'PV-MODULES-FILL', MODULES_SPLIT: 'PV-MODULES-SPLIT',
  TEXT: 'PV-TEXT',
};
export const DXF_ELECTRICAL_LAYERS = {
  INVERTERS: 'PV-INVERTERS', OUTLET: 'PV-AC-PANEL', TRENCHES: 'PV-TRENCHES', DC: 'PV-DC', AC: 'PV-AC',
};
const acLayer = (inverter) => Number.isInteger(inverter) && inverter >= 0
  ? `${DXF_ELECTRICAL_LAYERS.AC}-INV-${inverter + 1}` : DXF_ELECTRICAL_LAYERS.AC;
// AutoCAD colour index: dark blue glass, light blue module frames, a quiet
// half-cut line (a shade of the glass), the table outlines in blue on top.
const LAYER_COLOR = {
  'PV-BOUNDARY': 3, 'PV-ZONES': 1, 'PV-ROADS': 8, 'PV-ROAD-MARGIN': 92,
  'PV-TABLES': 5, 'PV-MODULES': 151, 'PV-MODULES-FILL': 154, 'PV-MODULES-SPLIT': 152, 'PV-TEXT': 7,
  'PV-INVERTERS': 4, 'PV-AC-PANEL': 6, 'PV-TRENCHES': 36, 'PV-DC': 94, 'PV-AC': 196,
};
const STYLE = 'PV';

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

function polyline(w, layer, pts, closed = true) {
  w.g(0, 'POLYLINE').g(8, layer).g(66, 1).pt(0, 0).g(70, closed ? 1 : 0);
  for (const [x, y] of pts) w.g(0, 'VERTEX').g(8, layer).pt(x, y);
  w.g(0, 'SEQEND').g(8, layer);
}

function dxfText(w, layer, { x, y, h, s }) {
  w.g(0, 'TEXT').g(8, layer).pt(x, y).g(40, h).g(1, encodeText(s)).g(50, 0).g(7, STYLE);
}

/** Filled quadrilateral (R12 SOLID: the third and fourth points are swapped). */
function solid(w, layer, [a, b, c, d]) {
  w.g(0, 'SOLID').g(8, layer).pt(a[0], a[1], 10).pt(b[0], b[1], 11).pt(d[0], d[1], 12).pt(c[0], c[1], 13);
}

/**
 * Half-cut line of a module: across the long side, half-way along it.
 * Corners in order front-left, front-right, back-right, back-left.
 */
function splitLine([a, b, c, d]) {
  const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  const along = Math.hypot(b[0] - a[0], b[1] - a[1]), up = Math.hypot(d[0] - a[0], d[1] - a[1]);
  return up >= along ? [mid(a, d), mid(b, c)] : [mid(a, b), mid(d, c)];
}

/**
 * Everything AutoCAD needs to open the file in MODEL space, zoomed on the
 * plan: $TILEMODE 1, extents/limits around the drawing and a VPORT *ACTIVE
 * centred on it. Without them AutoCAD opens at the default view near 0,0,
 * hundreds of kilometres from the ΕΓΣΑ87 coordinates, so the plan looks empty.
 */
function writeHeader(w, ext) {
  const [x0, y0, x1, y1] = ext;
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
  w.g(9, '$TEXTSTYLE').g(7, STYLE);
  w.g(9, '$LTSCALE').g(40, 1);
  w.g(0, 'ENDSEC');
}

const VIEW_ASPECT = 1.6;

function writeTables(w, ext, layers) {
  const [x0, y0, x1, y1] = ext;
  w.g(0, 'SECTION').g(2, 'TABLES');
  // Active viewport: centre of the drawing, height = extent × 1.1.
  const height = Math.max(y1 - y0, (x1 - x0) / VIEW_ASPECT, 1) * 1.1;
  w.g(0, 'TABLE').g(2, 'VPORT').g(70, 1);
  w.g(0, 'VPORT').g(2, '*ACTIVE').g(70, 0)
    .g(10, 0).g(20, 0).g(11, 1).g(21, 1)
    .g(12, (x0 + x1) / 2).g(22, (y0 + y1) / 2)
    .g(13, 0).g(23, 0).g(14, 1).g(24, 1).g(15, 10).g(25, 10)
    .g(16, 0).g(26, 0).g(36, 1).g(17, 0).g(27, 0).g(37, 0)
    .g(40, height).g(41, VIEW_ASPECT).g(42, 50).g(43, 0).g(44, 0).g(50, 0).g(51, 0)
    .g(71, 0).g(72, 1000).g(73, 1).g(74, 3).g(75, 0).g(76, 0).g(77, 0).g(78, 0);
  w.g(0, 'ENDTAB');
  w.g(0, 'TABLE').g(2, 'LTYPE').g(70, 1);
  w.g(0, 'LTYPE').g(2, 'CONTINUOUS').g(70, 0).g(3, 'Solid line').g(72, 65).g(73, 0).g(40, 0);
  w.g(0, 'ENDTAB');
  const names = ['0', ...layers];
  w.g(0, 'TABLE').g(2, 'LAYER').g(70, names.length);
  for (const n of names) {
    const color = LAYER_COLOR[n] || (n.startsWith('PV-AC-INV-') ? LAYER_COLOR['PV-AC'] : 7);
    w.g(0, 'LAYER').g(2, n).g(70, 0).g(62, color).g(6, 'CONTINUOUS');
  }
  w.g(0, 'ENDTAB');
  w.g(0, 'TABLE').g(2, 'STYLE').g(70, 2);
  w.g(0, 'STYLE').g(2, 'STANDARD').g(70, 0).g(40, 0).g(41, 1).g(50, 0).g(71, 0).g(42, 2.5).g(3, 'txt').g(4, '');
  w.g(0, 'STYLE').g(2, STYLE).g(70, 0).g(40, 0).g(41, 1).g(50, 0).g(71, 0).g(42, 2.5).g(3, 'arial.ttf').g(4, '');
  w.g(0, 'ENDTAB');
  w.g(0, 'TABLE').g(2, 'APPID').g(70, 1);
  w.g(0, 'APPID').g(2, 'ACAD').g(70, 0);
  w.g(0, 'ENDTAB');
  w.g(0, 'ENDSEC');
}

/**
 * Plain model-space entities only, so every outline and route is editable in CAD.
 * @param {object} d
 *   sites     [[[lon, lat]]]      zones  [[[lon, lat]]]
 *   tables    [[[lon, lat] × 4]]  modules [[[lon, lat] × 4]]
 *   roads     [{ points: [[lon, lat]], width, offset }], origin [lon, lat]
 *   electrical  visible inverters, AC outlet, trench centrelines, and DC/AC cable paths
 *   lines     summary text lines, written beside the plan (right of it)
 */
export function buildLayoutDXF(d) {
  const project = ([lon, lat]) => wgsToEgsa(lon, lat);
  const E = (ring) => ring.map(project);
  const sites = (d.sites || []).map(E);
  const zones = (d.zones || []).map(E);
  const tables = (d.tables || []).map(E);
  const modules = (d.modules || []).map(E);
  const roads = geographicRoads(d.roads, d.sites, d.origin)
    .map(({ body, margin }) => ({ body: body.map(E), margin: margin.map(E) }));
  const { inverters = [], outlet, trenches = [], dc = [], ac = [] } = d.electrical || {};
  const e = DXF_ELECTRICAL_LAYERS;
  const cableLayers = [
    [e.TRENCHES, trenches],
    [e.DC, dc.map(({ points }) => points)],
    ...ac.map(({ inverter, points }) => [acLayer(inverter), [points]]),
  ].map(([layer, paths]) => [layer, paths.filter((points) => points?.length >= 2).map(E)]);
  const equipment = inverters.filter(({ point }) => point).map(({ inverter, point }) =>
    ({ layer: e.INVERTERS, point: project(point), label: `INV-${inverter + 1}` }));
  if (outlet) equipment.push({ layer: e.OUTLET, point: project(outlet), label: 'AC' });
  const lines = (d.lines || []).filter((s) => s != null && String(s).trim() !== '');
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const grow = (x, y) => {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y);
    x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  };
  for (const group of [sites, zones, roads.flatMap(({ body, margin }) => [...body, ...margin]), tables, modules, ...cableLayers.map(([, paths]) => paths)]) {
    for (const ring of group) for (const [x, y] of ring) grow(x, y);
  }
  for (const { point } of equipment) grow(...point);
  if (!Number.isFinite(x0)) { x0 = 0; y0 = 0; x1 = 10; y1 = 10; }
  const span = Math.max(x1 - x0, y1 - y0, 10);
  const th = Math.max(0.5, Math.round((span / 80) * 10) / 10);       // text height, metres
  const markers = equipment.map(({ layer, point: [x, y], label }) => {
    // The marker is a drawing symbol centered at the equipment location.
    const r = th * 0.6, dy = r * 0.7;
    const corners = layer === e.OUTLET
      ? [[x - r, y], [x, y - r], [x + r, y], [x, y + r]]
      : [[x - r, y - dy], [x + r, y - dy], [x + r, y + dy], [x - r, y + dy]];
    for (const corner of corners) grow(...corner);
    const text = { x: x + r * 1.5, y, h: th * 0.75, s: label };
    return { layer, corners, text };
  });
  const growText = ({ x, y, h, s }) => {
    grow(x, y - h * 0.3);
    grow(x + [...s].length * h * 0.7, y + h * 1.2);
  };
  for (const { text } of markers) growText(text);
  // Summary block to the right of the plan, top-aligned with it.
  const tx = x1 + th * 4;
  const textRows = lines.map((s, i) => {
    const h = i ? th : th * 1.4;
    const y = y1 - th * 1.4 - i * th * 1.7 - (i ? th * 0.4 : 0);
    return { s: String(s), h, x: tx, y };
  });
  for (const r of textRows) growText(r);
  const ext = [x0, y0, x1, y1];

  const layers = [DXF_LAYERS.BOUNDARY, DXF_LAYERS.ZONES];
  if (roads.length) layers.push(DXF_LAYERS.ROADS, DXF_LAYERS.ROAD_MARGIN);
  layers.push(DXF_LAYERS.TABLES, DXF_LAYERS.MODULES, DXF_LAYERS.MODULES_FILL, DXF_LAYERS.MODULES_SPLIT, DXF_LAYERS.TEXT);
  layers.push(...new Set(cableLayers.filter(([, paths]) => paths.length).map(([layer]) => layer)));
  layers.push(...new Set(markers.map(({ layer }) => layer)));

  const w = new Writer();
  writeHeader(w, ext);
  writeTables(w, ext, layers);
  w.g(0, 'SECTION').g(2, 'BLOCKS').g(0, 'ENDSEC');

  w.g(0, 'SECTION').g(2, 'ENTITIES');
  for (const b of sites) polyline(w, DXF_LAYERS.BOUNDARY, b);
  for (const z of zones) polyline(w, DXF_LAYERS.ZONES, z);
  for (const road of roads) {
    for (const ring of road.margin) polyline(w, DXF_LAYERS.ROAD_MARGIN, ring);
    for (const ring of road.body) polyline(w, DXF_LAYERS.ROADS, ring);
  }
  // Draw order is file order: glass, module frames, half-cut lines, then the
  // table outlines over the coincident outer module edges (one clean line).
  const quads = modules.filter((m) => m.length === 4);
  for (const m of quads) solid(w, DXF_LAYERS.MODULES_FILL, m);
  for (const m of modules) polyline(w, DXF_LAYERS.MODULES, m);
  for (const m of quads) {
    const [p, q] = splitLine(m);
    w.g(0, 'LINE').g(8, DXF_LAYERS.MODULES_SPLIT).pt(p[0], p[1], 10).pt(q[0], q[1], 11);
  }
  for (const t of tables) polyline(w, DXF_LAYERS.TABLES, t);
  for (const [layer, paths] of cableLayers) for (const pts of paths) polyline(w, layer, pts, false);
  for (const { layer, corners, text } of markers) {
    polyline(w, layer, corners);
    dxfText(w, layer, text);
  }
  for (const r of textRows) dxfText(w, DXF_LAYERS.TEXT, r);
  w.g(0, 'ENDSEC');
  w.g(0, 'EOF');
  return w.toString();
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
