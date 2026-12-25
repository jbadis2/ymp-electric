/**
 * PV Layout — plots from a KML or GeoJSON file (pure): every polygon of every kind, with its holes.
 *
 * parsePlots(text) → { plots: [{ outer, holes, layer }], zones: [ring], sys, by, also, turned, open, broken } or { error }
 *   rings are [[lon, lat], …] without the closing point; `layer` is the folder of the polygon.
 *   sys, by, also: the coordinate system (systems.js); KML is always longitude and latitude.
 *   turned: the file gives latitude first; open: open lines left out; broken: polygons that do not read.
 *   error: 'none' (nothing of the kind), 'open' (only open lines), 'cut' (the file has no end),
 *   'place' (no system fits), 'crs' (`crs`: the system it names, which is not one of ours), 'broken'.
 *
 * A closed line is a plot only in a file without polygons; an open one never is. Of the app's own KML only the
 * plots are taken (and the zones of older ones), not the roads and the modules.
 */
import { GRIDS, readSystem, systemOfCrs } from './systems.js?v=__BUILD__';
import { isGreeceLonLat } from './geo.js?v=__BUILD__';

const same = (a, b) => Math.abs(a[0] - b[0]) < 1e-10 && Math.abs(a[1] - b[1]) < 1e-10;
/** Raw points → a ring without its closing point, or null when a point does not read or fewer than three are left. */
function ringOf(points) {
  if (!Array.isArray(points) || !points.every((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))) return null;
  const pts = points.map(([x, y]) => [x, y]);
  if (pts.length > 1 && same(pts[0], pts[pts.length - 1])) pts.pop();
  return pts.length >= 3 ? pts : null;
}

/* ── KML ───────────────────────────────────────────────────────────── */
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const plain = (s) => s.replace(/&(\w+);/g, (all, name) => ENTITIES[name] ?? all).trim();
/** "lon,lat[,alt] …", also with spaces after the commas. */
const kmlPoints = (s) => plain(s).replace(/\s*,\s*/g, ',').split(/\s+/).filter(Boolean).map((p) => p.split(',').map((v) => (v ? Number(v) : NaN)));

function readKml(text) {
  const shapes = [];                    // { kind: 'polygon' | 'ring' | 'line', rings: [points], style, layer }
  const open = [];                      // the open elements: { name, text, node }
  const own = /<Style id="site">/.test(text) && /<Style id="pv">/.test(text);
  const tag = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<!\w[^>]*>|<(\/?)(?:[\w.-]+:)?([\w.-]+)[^>]*?(\/?)>/g;
  let at = 0, started = false;
  const top = () => open[open.length - 1];
  const within = (name) => open.findLast((el) => el.name === name);
  const layerName = () => open.filter((el) => el.name === 'folder' && el.label).map((el) => el.label).pop() || '';
  const close = (el) => {
    const parent = top();
    if (el.name === 'name' && parent && 'label' in parent) parent.label = plain(el.text);
    else if (el.name === 'styleurl' && parent?.name === 'placemark') parent.style = plain(el.text);
    else if (el.name === 'coordinates') {
      const points = kmlPoints(el.text), polygon = within('polygon');
      if (polygon) (within('innerboundaryis') ? polygon.holes : polygon.outer).push(points);
      else if (parent?.name === 'linearring') shapes.push({ kind: 'ring', rings: [points] });
      else if (parent?.name !== 'point') shapes.push({ kind: 'line', rings: [points] });
    } else if (el.name === 'polygon') shapes.push({ kind: 'polygon', rings: [el.outer[0], ...el.holes], extra: el.outer.slice(1) });
    else if (el.name === 'track') shapes.push({ kind: 'line', rings: [[]] });
    else if (el.name === 'placemark') for (const s of shapes) if (s.style === undefined) s.style = el.style;
    if (['coordinates', 'polygon', 'track'].includes(el.name)) for (const s of shapes) s.layer ??= layerName();
  };
  for (let m; (m = tag.exec(text));) {
    if (open.length) top().text += text.slice(at, m.index) + (m[1] ?? '');
    at = tag.lastIndex;
    if (!m[3]) continue;
    const name = m[3].toLowerCase();
    if (m[2]) {
      const from = open.findLastIndex((el) => el.name === name);
      while (from >= 0 && open.length > from) close(open.pop());
    } else if (!m[4]) {
      started = true;
      open.push({
        name, text: '', ...(name === 'polygon' && { outer: [], holes: [] }),
        ...(['folder', 'placemark', 'document'].includes(name) && { label: '' }), ...(name === 'placemark' && { style: '' }),
      });
    }
  }
  if (open.length && started) return { error: 'cut' };
  const list = own ? shapes.filter(({ style }) => style === '#site' || style === '#zone') : shapes;
  return { shapes: list.map((s) => ({ ...s, zone: own && s.style === '#zone' })) };
}

/* ── GeoJSON ───────────────────────────────────────────────────────── */
function readGeoJson(g) {
  const shapes = [];
  const walk = (o, layer = '') => {
    if (!o || typeof o !== 'object') return;
    const c = Array.isArray(o.coordinates) ? o.coordinates : [];
    switch (o.type) {
      case 'FeatureCollection': (o.features || []).forEach((f) => walk(f, layer)); break;
      case 'Feature': walk(o.geometry, String(o.properties?.layer ?? o.properties?.Layer ?? '')); break;
      case 'GeometryCollection': (o.geometries || []).forEach((s) => walk(s, layer)); break;
      case 'Polygon': shapes.push({ kind: 'polygon', rings: c, layer }); break;
      case 'MultiPolygon': c.forEach((rings) => shapes.push({ kind: 'polygon', rings, layer })); break;
      case 'LineString': shapes.push({ kind: 'line', rings: [c], layer }); break;
      case 'MultiLineString': c.forEach((line) => shapes.push({ kind: 'line', rings: [line], layer })); break;
      default:
    }
  };
  walk(g);
  return { shapes };
}

/* ── both ──────────────────────────────────────────────────────────── */
/** What the text is: 'kml', 'geojson' or null. */
const kindOf = (text) => (/<(?:[\w.-]+:)?(kml|coordinates|Placemark|Polygon)\b/i.test(text) ? 'kml' : /^\s*[{[]/.test(text) ? 'geojson' : null);

export function parsePlots(source) {
  const text = String(source).replace(/^\ufeff/, ''), kind = kindOf(text);
  if (!kind) return { error: 'none' };
  let data = null;
  if (kind === 'geojson') {
    try { data = JSON.parse(text); } catch { return { error: 'cut' }; }
    if (!data || typeof data !== 'object') return { error: 'none' };
  }
  const read = data ? readGeoJson(data) : readKml(text);
  if (read.error) return read;
  const closedLine = ({ kind: k, rings: [r] }) => k === 'ring' || (k === 'line' && r?.length > 3 && same(r[0], r[r.length - 1]));
  const polygons = read.shapes.filter((s) => s.kind === 'polygon'), lines = read.shapes.filter((s) => s.kind !== 'polygon');
  const taken = polygons.length ? polygons : lines.filter(closedLine);
  const open = lines.length - (polygons.length ? 0 : taken.length);
  let broken = 0;
  const plots = [], zones = [];
  for (const { rings, extra = [], layer = '', zone } of taken) {
    const all = [...rings, ...extra].map(ringOf);
    if (!all.length || all.includes(null)) { broken++; continue; }
    if (zone) { zones.push(all[0]); continue; }
    plots.push({ outer: all[0], holes: all.slice(1, rings.length), layer });
    for (const outer of all.slice(rings.length)) plots.push({ outer, holes: [], layer });
  }
  if (!plots.length) return { error: broken ? 'broken' : open ? 'open' : 'none' };

  const points = [...plots.flatMap((p) => [p.outer, ...p.holes]), ...zones].flat();
  const every = (fn) => points.every(([x, y]) => fn(x, y));
  const map = (fn) => { const ring = (r) => r.map((p) => fn(...p)); return { plots: plots.map((p) => ({ ...p, outer: ring(p.outer), holes: p.holes.map(ring) })), zones: zones.map(ring) }; };
  const done = (rings, sys, by, also = [], turned = false) => ({ ...rings, sys, by, also, turned, open, broken });

  const name = data?.crs?.properties?.name ?? data?.crs?.properties?.href ?? data?.crs?.properties?.code;
  const stated = name === undefined ? null : systemOfCrs(name);
  if (name !== undefined && !stated) return { error: 'crs', crs: String(name).slice(0, 60) };
  if (every((x, y) => Math.abs(x) <= 180 && Math.abs(y) <= 90)) {
    if (stated && stated !== 'wgs') return { error: 'place' };
    // latitude first: only in Greece can it be told, where the two never have the same values
    if (every((x, y) => isGreeceLonLat(y, x))) return done(map((x, y) => [y, x]), 'wgs', 'numbers', [], true);
    return every((x, y) => Math.abs(y) < 85) ? done({ plots, zones }, 'wgs', 'numbers') : { error: 'place' };
  }
  if (stated === 'wgs' || !data) return { error: 'place' };
  const xy = plots.flatMap((p) => p.outer.flat());
  const said = stated === 'merc' ? null : readSystem({ xy, sure: stated, text: plots.length < 200 ? String(data.name ?? '') : '' });
  const inMerc = every((x, y) => { const [lon, lat] = GRIDS.merc.toWgs(x, y); return Math.abs(lon) <= 180 && Math.abs(lat) < 85; });
  const sys = stated === 'merc' || (!stated && said.error === 'merc') ? 'merc' : said?.sys;
  if (!sys || sys === 'wgs' || (sys === 'merc' && !inMerc) || (stated && stated !== sys)) return { error: 'place' };
  const exact = GRIDS[sys].toWgs;
  if (sys !== 'merc' && !every((x, y) => isGreeceLonLat(...exact(x, y)))) return { error: 'place' };
  const by = stated ? 'file' : sys === 'merc' ? 'numbers' : said.by;
  return done(map((x, y) => exact(x, y)), sys, by, by === 'file' ? [] : said.also || []);
}

/** The rings of parsePlots read in another system. */
export function replacePlots(ring, from, to) {
  return ring.map(([lon, lat]) => GRIDS[to].toWgs(...GRIDS[from].fromWgs(lon, lat)));
}

/** Many polygons as a drawing to choose from: the underlay shape of dxf-import.js, a layer per folder. */
export function plotsUnderlay({ plots, zones, sys, by, also }, name) {
  const names = [...new Set(plots.map((p) => p.layer))];
  const line = (layer, ring) => [layer, 1, ring.flat().map((v) => Math.round(v * 1e11) / 1e11)];
  return {
    v: 1, name, crs: sys, by, also, scale: 1, layers: names.map((n) => ({ name: n || '0', off: false })), points: [], texts: [],
    lines: [...plots.flatMap((p) => [p.outer, ...p.holes].map((r) => line(names.indexOf(p.layer), r))), ...zones.map((r) => line(0, r))],
  };
}
