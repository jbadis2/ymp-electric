/**
 * PV Layout — a DXF drawing (dxf-read.js) placed on the map: the underlay in longitude and latitude, JSON-safe.
 *
 * The vertices of the file are all kept, to about a micron (1e-11°): a line can become the boundary of a plot,
 * and its area has to agree with the survey. The system it was read in stays with it, and replaceUnderlay
 * puts the drawing in another one.
 *
 * Errors (result.error): 'dwg' (a DWG file), 'binary' (binary DXF), 'invalid' (not a DXF), 'cut' (it ends before
 * its entities), 'empty' (nothing drawable), and for a drawing that cannot be placed 'swap', 'units', 'cutoff',
 * 'merc' or 'local' (see readSystem).
 */
import { lonLatToMerc } from './geo.js?v=__BUILD__';
import { parseDxf } from './dxf-read.js?v=__BUILD__';
import { CHOICES, GRIDS, fastMap, inGrid, isSystem, nearGreece, permits } from './systems.js?v=__BUILD__';

export { decodeDxf, decodeDxfText, parseDxf, sniffDxf, stripMtext } from './dxf-read.js?v=__BUILD__';

const DEG = Math.PI / 180;
export const r11 = (v) => Math.round(v * 1e11) / 1e11;          // a micron
const r3 = (v) => Math.round(v * 1000) / 1000;

/** The angle on the (Mercator) map of a direction in the grid, degrees. */
function mapAngle(toLL, x, y, rot, step) {
  const r = rot * DEG;
  const [ax, ay] = lonLatToMerc(...toLL(x, y)), [bx, by] = lonLatToMerc(...toLL(x + Math.cos(r) * step, y + Math.sin(r) * step));
  return r3(Math.atan2(by - ay, bx - ax) / DEG);
}

/**
 * Parsed drawing (drawing units) → the underlay in lon/lat.
 * @returns {{ error: string } | { underlay }} where underlay =
 *   { v: 1, name, crs: system (systems.js), by: 'file' | 'text' | 'numbers' | 'assumed' | 'user', also: other systems
 *     the drawing names, scale, layers: [{ name, off }],
 *     lines: [[layer, closed 0 | 1 | 2 (2: a face, not a boundary), [lon, lat, …]]], points: [[layer, lon, lat]],
 *     texts: [[layer, lon, lat, height m, rotation ° (from east, on the map), text, hj, vj]],
 *     bbox: [west, south, east, north], skipped (out of place), missing: { [type]: count }, broken, dropped, cut }
 */
export function georeference(parsed, name = '') {
  const { lines, points, texts, place, missing = {}, broken = 0, dropped = 0, cut = false } = parsed;
  if (!lines.length && !points.length && !texts.length) return { error: cut ? 'cut' : 'empty' };
  if (place.error) return { error: place.error };
  const { sys, scale } = place, grid = GRIDS[sys];
  const ok = grid ? (x, y) => inGrid(sys, x * scale, y * scale) : nearGreece;
  let toLL = (x, y) => [x, y];
  if (grid) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const box = (x, y) => {
      if (!ok(x, y)) return;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    };
    for (const l of lines) for (let i = 0; i < l.pts.length; i += 2) box(l.pts[i], l.pts[i + 1]);
    for (const p of [...points, ...texts]) box(p.x, p.y);
    const fit = fastMap(grid.toWgs, [x0 * scale - 50, y0 * scale - 50, x1 * scale + 50, y1 * scale + 50]);
    toLL = (x, y) => fit(x * scale, y * scale);
  }
  const layerIndex = new Map(parsed.layers.map((l, i) => [l.name, i]));
  const out = {
    v: 1, name: String(name).slice(0, 200), crs: sys, by: place.by, also: place.also, scale, layers: parsed.layers,
    lines: [], points: [], texts: [], bbox: null, skipped: 0, missing, broken, dropped, cut,
  };
  for (const l of lines) {
    const p = l.pts, ll = [];
    let { closed } = l, n = p.length, bad = false;
    if (n >= 8 && p[0] === p[n - 2] && p[1] === p[n - 1]) { n -= 2; closed ||= 1; }
    for (let i = 0; i < n; i += 2) {
      if (i && p[i] === p[i - 2] && p[i + 1] === p[i - 1]) continue;       // a repeated vertex
      if (!ok(p[i], p[i + 1])) { bad = true; break; }
      const [lon, lat] = toLL(p[i], p[i + 1]);
      ll.push(r11(lon), r11(lat));
    }
    if (bad) { out.skipped++; continue; }
    if (ll.length >= 4) out.lines.push([layerIndex.get(l.layer), closed, ll]);
  }
  for (const p of points) {
    if (!ok(p.x, p.y)) { out.skipped++; continue; }
    const [lon, lat] = toLL(p.x, p.y);
    out.points.push([layerIndex.get(p.layer), r11(lon), r11(lat)]);
  }
  for (const tx of texts) {
    if (!ok(tx.x, tx.y)) { out.skipped++; continue; }
    const [lon, lat] = toLL(tx.x, tx.y);
    const rot = mapAngle(toLL, tx.x, tx.y, tx.rot, grid ? 10 / scale : 1e-4);
    out.texts.push([layerIndex.get(tx.layer), r11(lon), r11(lat), r3(grid ? tx.h * scale : tx.h * 111320), rot, tx.s.slice(0, 500), tx.hj | 0, tx.vj | 0]);
  }
  if (!out.lines.length && !out.points.length && !out.texts.length) return { error: 'local' };
  // keep only the layers that are used after the filter
  const usedLayers = new Set([...out.lines, ...out.points, ...out.texts].map((it) => it[0]));
  const remap = new Map();
  out.layers = parsed.layers.filter((l, i) => usedLayers.has(i) && remap.set(i, remap.size));
  for (const list of [out.lines, out.points, out.texts]) for (const it of list) it[0] = remap.get(it[0]);
  out.bbox = boxOf(out);
  return { underlay: out };
}

/** [west, south, east, north] of an underlay. */
function boxOf(u) {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  const grow = (lon, lat) => { if (lon < w) w = lon; if (lon > e) e = lon; if (lat < s) s = lat; if (lat > n) n = lat; };
  for (const [, , ll] of u.lines) for (let i = 0; i < ll.length; i += 2) grow(ll[i], ll[i + 1]);
  for (const list of [u.points, u.texts]) for (const [, lon, lat] of list) grow(lon, lat);
  return [w, s, e, n];
}

/** File bytes / text → { underlay } or { error }. */
export function importDxf(input, name = '') {
  const parsed = parseDxf(input);
  if (parsed.error) return parsed;
  return georeference(parsed, name);
}

/* ── another coordinate system ─────────────────────────────────────── */
/** The systems a drawing can be moved to: its numbers are in Greece in them. Empty for longitude and latitude. */
export function systemsFor(u) {
  const from = GRIDS[u.crs];
  if (!from || !u.bbox) return [];
  const [E, N] = from.fromWgs((u.bbox[0] + u.bbox[2]) / 2, (u.bbox[1] + u.bbox[3]) / 2);
  return CHOICES.filter((sys) => sys === u.crs || permits(sys, E, N));
}
/**
 * The same coordinates read in another system. A micron is lost, once.
 * @returns {{ underlay, move(lon, lat) → [lon, lat] }} move takes along what was drawn on it.
 */
export function replaceUnderlay(u, crs) {
  const from = GRIDS[u.crs], to = GRIDS[crs], [w, s, e, n] = u.bbox;
  const exact = (lon, lat) => to.toWgs(...from.fromWgs(lon, lat));
  const fit = fastMap(exact, [w - 1e-4, s - 1e-4, e + 1e-4, n + 1e-4]);
  const move = (lon, lat) => fit(lon, lat).map(r11);
  const line = (ll) => { const out = new Array(ll.length); for (let i = 0; i < ll.length; i += 2) [out[i], out[i + 1]] = move(ll[i], ll[i + 1]); return out; };
  const underlay = {
    ...u, crs, by: 'user',
    lines: u.lines.map(([l, closed, ll]) => [l, closed, line(ll)]),
    points: u.points.map(([l, lon, lat]) => [l, ...move(lon, lat)]),
    texts: u.texts.map(([l, lon, lat, h, rot, ...rest]) => [l, ...move(lon, lat), h, mapTurn(exact, lon, lat, rot), ...rest]),
  };
  underlay.bbox = boxOf(underlay);
  return { underlay, move };
}
/** The angle of a text on the map after the move. */
function mapTurn(move, lon, lat, rot) {
  const k = Math.cos(lat * DEG);               // a step on the map: shorter in degrees of latitude
  return mapAngle((x, y) => move(lon + x, lat + y * k), 0, 0, rot, 1e-4);
}

/** Validates an underlay read back from storage or a project file (null when invalid). */
export function parseUnderlay(u) {
  if (!u || typeof u !== 'object' || u.v !== 1 || !Array.isArray(u.layers) || !Array.isArray(u.lines)) return null;
  const nl = u.layers.length;
  const okLayer = (i) => Number.isInteger(i) && i >= 0 && i < nl;
  const layers = u.layers.map((l) => ({ name: String(l?.name ?? '').slice(0, 255), off: !!l?.off }));
  const lines = u.lines.filter((l) => Array.isArray(l) && okLayer(l[0]) && Array.isArray(l[2]) && l[2].length >= 4
    && l[2].length % 2 === 0 && l[2].every(Number.isFinite)).map((l) => [l[0], l[1] === 2 ? 2 : l[1] ? 1 : 0, l[2]]);
  const points = (Array.isArray(u.points) ? u.points : []).filter((p) => Array.isArray(p) && okLayer(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2]));
  const texts = (Array.isArray(u.texts) ? u.texts : []).filter((tx) => Array.isArray(tx) && okLayer(tx[0]) && Number.isFinite(tx[1]) && Number.isFinite(tx[2]) && typeof tx[5] === 'string')
    .map((tx) => [tx[0], tx[1], tx[2], Number(tx[3]) || 1, Number(tx[4]) || 0, tx[5].slice(0, 500), tx[6] | 0, tx[7] | 0]);
  if (!lines.length && !points.length && !texts.length) return null;
  const count = (v) => (Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
  const missing = Object.fromEntries(Object.entries(u.missing && typeof u.missing === 'object' ? u.missing : {})
    .map(([type, n]) => [type.slice(0, 40), count(n)]).filter(([, n]) => n).slice(0, 100));
  const out = {
    v: 1, name: String(u.name ?? '').slice(0, 200), crs: isSystem(u.crs) ? u.crs : 'egsa', scale: Number(u.scale) || 1,
    // a drawing from before the system was shown had been taken as ΕΓΣΑ87
    by: ['file', 'text', 'numbers', 'user'].includes(u.by) ? u.by : u.crs === 'wgs' ? 'numbers' : 'assumed',
    also: (Array.isArray(u.also) ? u.also : []).filter((s) => typeof s === 'string').slice(0, 5),
    layers, lines, points, texts,
    hidden: Array.isArray(u.hidden) ? u.hidden.filter((h) => typeof h === 'string') : layers.filter((l) => l.off).map((l) => l.name),
    opacity: Number.isFinite(u.opacity) ? Math.min(1, Math.max(0.2, u.opacity)) : 0.8,
    skipped: count(u.skipped), missing, broken: count(u.broken), dropped: count(u.dropped), cut: !!(u.cut || u.truncated),
    seen: !!u.seen,
  };
  out.bbox = Array.isArray(u.bbox) && u.bbox.length === 4 && u.bbox.every(Number.isFinite) ? [...u.bbox] : boxOf(out);
  return out;
}
