/**
 * PV Layout — file exports.
 *
 * DXF: AutoCAD R12 (AC1009), coordinates in ΕΓΣΑ87 metres (EPSG:2100), so the
 * layout lands in place on a topographic drawing. Layers: PV-BOUNDARY,
 * PV-ZONES, PV-ROADS, PV-ROAD-MARGIN, PV-TABLES, PV-MODULES, PV-TEXT.
 * Greek text as \U+XXXX escapes.
 * KML: WGS84, for Google Earth.
 */
import { localFrame, wgsToEgsa } from './geo.js?v=__BUILD__';
import { roadFootprints } from './roads.js?v=__BUILD__';
import { encodeText } from '../sld/dxf.js?v=__BUILD__';

export const DXF_LAYERS = {
  BOUNDARY: 'PV-BOUNDARY', ZONES: 'PV-ZONES', ROADS: 'PV-ROADS', ROAD_MARGIN: 'PV-ROAD-MARGIN',
  TABLES: 'PV-TABLES', MODULES: 'PV-MODULES', TEXT: 'PV-TEXT',
};
const LAYER_COLOR = { 'PV-BOUNDARY': 3, 'PV-ZONES': 1, 'PV-ROADS': 8, 'PV-ROAD-MARGIN': 92, 'PV-TABLES': 5, 'PV-MODULES': 4, 'PV-TEXT': 7 };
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

function polyline(w, layer, pts) {
  w.g(0, 'POLYLINE').g(8, layer).g(66, 1).pt(0, 0).g(70, 1);
  for (const [x, y] of pts) w.g(0, 'VERTEX').g(8, layer).pt(x, y);
  w.g(0, 'SEQEND').g(8, layer);
}

function roadAreas(d) {
  if (!d.roads?.length) return [];
  const frame = localFrame(...(d.origin || d.sites?.[0]?.[0] || d.roads[0].points[0]));
  return d.roads.map(({ points, width, offset }) => {
    const local = points.map((point) => frame.toLocal(...point));
    const atRadius = (radius) => roadFootprints(local, radius).map((ring) => ring.map((point) => frame.toLonLat(...point)));
    return { body: atRadius(width / 2), margin: offset > 0 ? atRadius(width / 2 + offset) : [] };
  });
}

/**
 * @param {object} d
 *   sites     [[[lon, lat]]]      zones  [[[lon, lat]]]
 *   tables    [[[lon, lat] × 4]]  modules [[[lon, lat] × 4]]
 *   roads     [{ points: [[lon, lat]], width, offset }], origin [lon, lat]
 *   lines     summary text lines
 */
export function buildLayoutDXF(d) {
  const E = (ring) => ring.map(([lon, lat]) => wgsToEgsa(lon, lat));
  const sites = (d.sites || []).map(E);
  const zones = (d.zones || []).map(E);
  const tables = (d.tables || []).map(E);
  const modules = (d.modules || []).map(E);
  const roads = roadAreas(d).map(({ body, margin }) => ({ body: body.map(E), margin: margin.map(E) }));
  const boundsRings = [...sites, ...zones, ...roads.flatMap(({ body, margin }) => [...body, ...margin])];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const ring of boundsRings) {
    for (const [x, y] of ring) {
      x0 = Math.min(x0, x); y0 = Math.min(y0, y);
      x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
  }
  const span = Math.max(x1 - x0, y1 - y0, 10);
  const th = Math.max(0.5, Math.round((span / 120) * 10) / 10);      // text height, metres

  const w = new Writer();
  w.g(0, 'SECTION').g(2, 'HEADER');
  w.g(9, '$ACADVER').g(1, 'AC1009');
  w.g(9, '$DWGCODEPAGE').g(3, 'ANSI_1253');
  w.g(9, '$INSBASE').pt(0, 0);
  w.g(9, '$EXTMIN').pt(x0, d.lines.length ? y0 - th * (d.lines.length + 3) * 1.6 : y0);
  w.g(9, '$EXTMAX').pt(x1, y1);
  w.g(9, '$TEXTSTYLE').g(7, STYLE);
  w.g(0, 'ENDSEC');

  w.g(0, 'SECTION').g(2, 'TABLES');
  w.g(0, 'TABLE').g(2, 'LTYPE').g(70, 1);
  w.g(0, 'LTYPE').g(2, 'CONTINUOUS').g(70, 0).g(3, 'Solid line').g(72, 65).g(73, 0).g(40, 0);
  w.g(0, 'ENDTAB');
  const names = ['0', ...Object.values(DXF_LAYERS)];
  w.g(0, 'TABLE').g(2, 'LAYER').g(70, names.length);
  for (const n of names) w.g(0, 'LAYER').g(2, n).g(70, 0).g(62, LAYER_COLOR[n] || 7).g(6, 'CONTINUOUS');
  w.g(0, 'ENDTAB');
  w.g(0, 'TABLE').g(2, 'STYLE').g(70, 2);
  w.g(0, 'STYLE').g(2, 'STANDARD').g(70, 0).g(40, 0).g(41, 1).g(50, 0).g(71, 0).g(42, 2.5).g(3, 'txt').g(4, '');
  w.g(0, 'STYLE').g(2, STYLE).g(70, 0).g(40, 0).g(41, 1).g(50, 0).g(71, 0).g(42, 2.5).g(3, 'arial.ttf').g(4, '');
  w.g(0, 'ENDTAB');
  w.g(0, 'TABLE').g(2, 'APPID').g(70, 1);
  w.g(0, 'APPID').g(2, 'ACAD').g(70, 0);
  w.g(0, 'ENDTAB');
  w.g(0, 'ENDSEC');

  w.g(0, 'SECTION').g(2, 'BLOCKS').g(0, 'ENDSEC');

  w.g(0, 'SECTION').g(2, 'ENTITIES');
  for (const b of sites) polyline(w, DXF_LAYERS.BOUNDARY, b);
  for (const z of zones) polyline(w, DXF_LAYERS.ZONES, z);
  for (const road of roads) {
    for (const ring of road.margin) polyline(w, DXF_LAYERS.ROAD_MARGIN, ring);
    for (const ring of road.body) polyline(w, DXF_LAYERS.ROADS, ring);
  }
  for (const t of tables) polyline(w, DXF_LAYERS.TABLES, t);
  for (const m of modules) polyline(w, DXF_LAYERS.MODULES, m);
  d.lines.forEach((s, i) => {
    w.g(0, 'TEXT').g(8, DXF_LAYERS.TEXT).pt(x0, y0 - th * 2 - i * th * 1.6).g(40, i ? th : th * 1.3).g(1, encodeText(s)).g(7, STYLE);
  });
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
  const roads = roadAreas(d);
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
