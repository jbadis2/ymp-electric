// PV Layout: geodesy and autofill engine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  egsaToWgs, wgsToEgsa, tmForward, tmInverse, GRS80, EGSA87, localFrame, landArea,
  lonLatToMerc, mercToLonLat, parsePoint, parsePointList, parseKml, parseGeoJson, parseAngle,
} from '../assets/js/tools/layout/geo.js';
import { fill, summary, tableGeom, autoPitch, area, selfIntersects, validate, DEFAULTS } from '../assets/js/tools/layout/fill.js';
import { renderSheet } from '../assets/js/tools/layout/sheet.js';

const near = (a, b, tol, label) => assert.ok(Math.abs(a - b) <= tol, `${label}: ${a} vs ${b} (±${tol})`);

/* ── geodesy ─────────────────────────────────────────────────────────── */
test('ΕΓΣΑ87 projection: central meridian and meridian arc', () => {
  const [E0, N0] = tmForward(GRS80, EGSA87, 24, 0);
  near(E0, 500000, 1e-6, 'E at origin');
  near(N0, 0, 1e-6, 'N at origin');
  // Meridian arc by numerical integration (independent of the Krüger series).
  const a = GRS80.a, e2 = GRS80.f * (2 - GRS80.f);
  const arc = (phi) => {
    const n = 20000, h = phi / n;
    let s = 0;
    for (let i = 0; i <= n; i++) {
      const x = i * h, w = i === 0 || i === n ? 1 : i % 2 ? 4 : 2;
      s += w * (a * (1 - e2)) / Math.pow(1 - e2 * Math.sin(x) ** 2, 1.5);
    }
    return (s * h) / 3;
  };
  for (const lat of [35, 38, 41]) {
    const [, N] = tmForward(GRS80, EGSA87, 24, lat);
    near(N, 0.9996 * arc((lat * Math.PI) / 180), 1e-3, `N at ${lat}°`);
  }
});

test('ΕΓΣΑ87 projection round trip across Greece (< 1 mm)', () => {
  for (const [lon, lat] of [[19.9, 39.6], [21.7, 36.8], [23.73, 37.98], [26.1, 41.1], [28.2, 36.4]]) {
    const [E, N] = tmForward(GRS80, EGSA87, lon, lat);
    const [lon2, lat2] = tmInverse(GRS80, EGSA87, E, N);
    near(lon2, lon, 1e-8, 'lon'); near(lat2, lat, 1e-8, 'lat');
  }
});

test('ΕΓΣΑ87 ↔ WGS84 round trip and datum shift size', () => {
  const [E, N] = wgsToEgsa(23.7275, 37.9715);         // Athens
  const [lon, lat] = egsaToWgs(E, N);
  near(lon, 23.7275, 1e-7, 'lon'); near(lat, 37.9715, 1e-7, 'lat');   // < 1 cm (2D datum shift)
  // GGRS87 and WGS84 geographic coordinates of one point differ by the datum shift (~300 m in Greece).
  const [glon, glat] = tmInverse(GRS80, EGSA87, E, N);
  const dy = (lat - glat) * 111000, dx = (lon - glon) * 111000 * Math.cos((lat * Math.PI) / 180);
  assert.ok(Math.hypot(dx, dy) > 250 && Math.hypot(dx, dy) < 400, `shift ${Math.hypot(dx, dy)} m`);
  // Checked against the Ktimatologio WMS (same spot requested in EPSG:2100 and EPSG:4326): ≈ 1 m apart.
  near(E, 475916.3, 0.5, 'Athens E'); near(N, 4202400.0, 0.5, 'Athens N');
});

test('local plane keeps true distances', () => {
  const f = localFrame(22.42, 39.62);
  const [x, y] = f.toLocal(22.42, 39.62 + 1 / 60);    // one minute of latitude ≈ 1851 m
  near(x, 0, 1e-6, 'x on the meridian');
  near(y, 1851.5, 2, 'one minute of latitude');
  const [lon, lat] = f.toLonLat(300, -200);
  const [x2, y2] = f.toLocal(lon, lat);
  near(x2, 300, 1e-4, 'x round trip'); near(y2, -200, 1e-4, 'y round trip');
});

test('Web Mercator round trip', () => {
  const [x, y] = lonLatToMerc(22.42, 39.62);
  const [lon, lat] = mercToLonLat(x, y);
  near(lon, 22.42, 1e-10, 'lon'); near(lat, 39.62, 1e-10, 'lat');
});

test('coordinate text', () => {
  near(parseAngle("38°07'30\"N"), 38.125, 1e-9, 'DMS');
  near(parseAngle('23,5'), 23.5, 1e-12, 'decimal comma');
  let p = parsePoint('39.6200, 22.4200');
  assert.equal(p.sys, 'wgs'); near(p.lat, 39.62, 1e-12, 'lat'); near(p.lon, 22.42, 1e-12, 'lon');
  p = parsePoint('39,62 22,42');
  near(p.lat, 39.62, 1e-12, 'decimal commas');
  const [E, N] = wgsToEgsa(22.42, 39.62);
  p = parsePoint(`${E.toFixed(3)} ${N.toFixed(3)}`);
  assert.equal(p.sys, 'egsa'); near(p.lat, 39.62, 1e-7, 'egsa lat'); near(p.lon, 22.42, 1e-7, 'egsa lon');
  p = parsePoint(`${N.toFixed(3)}; ${E.toFixed(3)}`);          // swapped columns
  near(p.lat, 39.62, 1e-7, 'swapped');
  const list = parsePointList(`X Y\n1 ${E} ${N}\n2 ${E + 100} ${N}\n3 ${E + 100} ${N + 50}\n4 ${E} ${N + 50}\n1 ${E} ${N}`);
  assert.equal(list.points.length, 4);
  assert.equal(list.sys, 'egsa');
  assert.equal(parsePoint('hello'), null);
});

test('KML and GeoJSON polygons', () => {
  const kml = '<kml><Placemark><Polygon><outerBoundaryIs><LinearRing><coordinates>22.1,39.1,0 22.2,39.1,0 22.2,39.2,0 22.1,39.1,0</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark></kml>';
  assert.deepEqual(parseKml(kml), [[22.1, 39.1], [22.2, 39.1], [22.2, 39.2]]);
  const gj = JSON.stringify({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[22.1, 39.1], [22.2, 39.1], [22.2, 39.2], [22.1, 39.1]]] } });
  assert.deepEqual(parseGeoJson(gj), [[22.1, 39.1], [22.2, 39.1], [22.2, 39.2]]);
});

/* ── autofill ────────────────────────────────────────────────────────── */
const rect = (w, h) => [[0, 0], [w, 0], [w, h], [0, h]];
const base = { ...DEFAULTS, autoPitch: false };

test('table geometry: 2P, 1L, continuous rows', () => {
  let g = tableGeom({ ...base, orient: 'P', stack: 2, cols: 14, tilt: 0 });
  near(g.D, 2 * 2.278 + 0.02, 1e-12, 'D 2P');
  near(g.W, 14 * 1.134 + 13 * 0.02, 1e-12, 'W 2P');
  near(g.a, g.D, 1e-12, 'a at 0°');
  g = tableGeom({ ...base, orient: 'L', stack: 1, cols: 10, tilt: 30 });
  near(g.D, 1.134, 1e-12, 'D 1L');
  near(g.a, 1.134 * Math.cos(Math.PI / 6), 1e-12, 'a = D cos β');
  g = tableGeom({ ...base, tableMode: 'row' });
  near(g.W, 1.134, 1e-12, 'one module per step');
  near(g.step, 1.154, 1e-12, 'step = module + gap');
});

test('auto pitch equals the Pitch Calculator rule (flat, 21 Dec)', () => {
  // Pitch Calculator default: φ 38°, L = 2 × 1.134 m, β 10° → d = 2.958896102265767 m
  const p = { ...base, orient: 'L', stack: 2, modWid: 1.134, gapMod: 0, tilt: 10 };
  near(autoPitch(p, 38), 2.958896102265767, 1e-9, 'pitch');
});

test('rectangle, south facing: exact count of whole tables', () => {
  // 100 × 50 m, 2 m setback, 1P portrait 2.0 × 1.0 m modules, 10 per table, no gaps, flat (β 0)
  const p = { ...base, modLen: 2, modWid: 1, orient: 'P', stack: 1, cols: 10, tilt: 0, gapMod: 0, gapTable: 0, pitch: 4, setback: 2, keepout: 0 };
  const r = fill(rect(100, 50), [], p);
  // usable 96 × 46 m: tables 10 m wide → 9 per row; rows 2 m deep every 4 m → 12 rows (0…44 + 2 ≤ 46)
  const s = summary(r, p);
  assert.equal(s.rows, 12);
  assert.equal(s.tables, 9 * 12);
  assert.equal(s.modules, 9 * 12 * 10);
  near(s.kwp, (9 * 12 * 10 * p.wp) / 1000, 1e-9, 'kWp');
});

test('every module keeps the setback and stays inside an irregular boundary', () => {
  const poly = [[0, 0], [120, -10], [150, 60], [80, 40], [60, 90], [-10, 70]];
  const zone = [[40, 20], [60, 20], [60, 35], [40, 35]];
  const p = { ...base, tilt: 25, azimuth: 15, pitch: 9, setback: 3, keepout: 2 };
  const r = fill(poly, [zone], p);
  assert.ok(r.tables.length > 20, 'tables placed');
  const segDist = (P, A, B) => {
    const dx = B[0] - A[0], dy = B[1] - A[1], L2 = dx * dx + dy * dy;
    const t = Math.max(0, Math.min(1, ((P[0] - A[0]) * dx + (P[1] - A[1]) * dy) / L2));
    return Math.hypot(P[0] - A[0] - t * dx, P[1] - A[1] - t * dy);
  };
  const inside = (x, y, pg) => {
    let c = false;
    for (let i = 0, j = pg.length - 1; i < pg.length; j = i++) {
      if ((pg[i][1] > y) !== (pg[j][1] > y) && x < ((pg[j][0] - pg[i][0]) * (y - pg[i][1])) / (pg[j][1] - pg[i][1]) + pg[i][0]) c = !c;
    }
    return c;
  };
  for (const t of r.tables) {
    for (const [x, y] of t.corners) {
      assert.ok(inside(x, y, poly), 'corner inside');
      assert.ok(!inside(x, y, zone), 'corner outside the zone');
      for (let i = 0; i < poly.length; i++) assert.ok(segDist([x, y], poly[i], poly[(i + 1) % poly.length]) >= 3 - 1e-6, 'setback');
      for (let i = 0; i < zone.length; i++) assert.ok(segDist([x, y], zone[i], zone[(i + 1) % zone.length]) >= 2 - 1e-6, 'keep-out');
    }
  }
});

test('rows face the azimuth: rows of an east-facing layout run north–south', () => {
  const p = { ...base, azimuth: -90, stack: 1, cols: 5, tilt: 10, pitch: 5, setback: 1 };
  const r = fill(rect(60, 60), [], p);
  const [c0, c1] = r.tables[0].corners;                 // first edge runs along the row
  near(Math.abs(c1[0] - c0[0]), 0, 1e-9, 'row along y');
});

test('removed modules are left out of the totals', () => {
  const p = { ...base, stack: 1, cols: 4, pitch: 5 };
  const r = fill(rect(40, 20), [], p);
  const all = summary(r, p).modules;
  const removed = new Set([r.tables[0].modules[0].key, r.tables[0].modules[1].key]);
  assert.equal(summary(r, p, removed).modules, all - 2);
});

test('pitch shorter than the row depth places nothing', () => {
  const p = { ...base, pitch: 1 };
  assert.equal(fill(rect(50, 50), [], p).tables.length, 0);
});

test('polygon helpers and validation', () => {
  near(area(rect(30, 20)), 600, 1e-9, 'area');
  assert.equal(selfIntersects([[0, 0], [10, 10], [10, 0], [0, 10]]), true);
  assert.equal(selfIntersects(rect(5, 5)), false);
  assert.deepEqual(validate(base), []);
  assert.equal(validate({ ...base, tilt: 80 })[0].field, 'tilt');
});

test('coordinate lines: name / height columns, decimal commas, KML lon,lat,alt', async () => {
  const { splitPair, parseKmlRings } = await import('../assets/js/tools/layout/geo.js');
  assert.deepEqual(splitPair('1 476123,45 4203456,78'), ['476123,45', '4203456,78']);
  assert.deepEqual(splitPair('476123.45 4203456.78 125.30'), ['476123.45', '4203456.78']);
  assert.deepEqual(splitPair('Α1 476123.45 4203456.78 125.3'), ['476123.45', '4203456.78']);
  assert.deepEqual(splitPair('22.42,39.62,0'), ['22.42', '39.62']);
  assert.deepEqual(splitPair('38.12, 23.45'), ['38.12', '23.45']);
  const kml = '<kml><Placemark><Point><coordinates>22.1,39.1,0</coordinates></Point></Placemark>'
    + '<Placemark><Polygon><outerBoundaryIs><LinearRing><coordinates>22,39,0 22.01,39,0 22.01,39.01,0 22,39,0</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>'
    + '<Placemark><Polygon><outerBoundaryIs><LinearRing><coordinates>23,39 23.01,39 23.01,39.01</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark></kml>';
  const rings = parseKmlRings(kml);
  assert.equal(rings.length, 2);
  assert.equal(rings[0].length, 3);
});

const sheetSite = [[22.4183, 39.6207], [22.4197, 39.6207], [22.4197, 39.6195], [22.4183, 39.6195]];
const sheetData = {
  size: 'A4', orient: 'landscape', sites: [sheetSite], zones: [], pv: [],
  tx: {
    sub: 'PV layout drawing', dataHead: 'Data', legendHead: 'Legend', legend: ['a', 'b', 'c'], rows: [['k', 'v']],
    block: [['Project', 'X & Y']], scaleLbl: 'Scale', stamp: 'Signature',
    sourcesHead: 'Geometry sources', sources: [['Boundary source', 'Survey plan <A1>'], ['Zone source', 'Unspecified']],
    sourceNote: 'Geometry based on the information entered in the project.',
  },
};

test('project sheet: standard scale, title and documented geometry without imagery', () => {
  const r = renderSheet(sheetData);
  assert.equal(r.W, 297); assert.equal(r.H, 210);
  assert.ok([500, 750, 1000, 1250, 1500].includes(r.ratio), String(r.ratio));
  assert.ok(r.svg.includes('X &amp; Y'));
  assert.ok(r.svg.includes('Survey plan &lt;A1&gt;'));
  assert.ok(r.svg.includes('Unspecified'));
  assert.doesNotMatch(r.svg, /<image\b|arcgisonline|ktimanet/i);
  const drawing = r.svg.match(/<g clip-path="url\(#lyMapClip\)">([\s\S]*?)<\/g>/)[1];
  assert.match(drawing, /<path\b/);
  assert.doesNotMatch(drawing, /<text\b/);
  assert.match(r.svg, />Scale 1:/);
});

test('project sheet: colored panels retain their borders and add seams only at a legible scale', () => {
  const parcel = [[22.41832, 39.62065], [22.41852, 39.62065], [22.41852, 39.6204], [22.41832, 39.6204]];
  const panel = [[22.41838, 39.6205], [22.4183935, 39.6205], [22.4183935, 39.62048], [22.41838, 39.62048]];
  const closeUp = renderSheet({
    ...sheetData, sites: [parcel], pvGroups: [
      { color: '#3878dc', modules: [panel.flatMap(([lon, lat]) => lonLatToMerc(lon, lat))] },
      { color: '#dc4d58', modules: [panel.flatMap(([lon, lat]) => lonLatToMerc(lon + 0.1, lat))] },
    ],
  });
  assert.match(closeUp.svg, /fill="#3878dc" stroke="#d0d8e4"/);
  assert.doesNotMatch(closeUp.svg, /fill="#dc4d58"/);
  assert.match(closeUp.svg, /stroke="#d0d8e4" stroke-opacity="0.6"/);

  const overview = renderSheet({ ...sheetData, pv: [panel.flatMap(([lon, lat]) => lonLatToMerc(lon, lat))] });
  assert.match(overview.svg, /fill="#21427b" stroke="#d0d8e4"/);
  assert.doesNotMatch(overview.svg, /stroke-opacity="0.6"/);
});

test('project sheet: a distant zone or site does not zoom out the focused map', () => {
  const distant = sheetSite.map(([lon, lat]) => [lon + 0.1, lat + 0.1]);
  const viewport = [...lonLatToMerc(22.418, 39.619), ...lonLatToMerc(22.420, 39.621)];
  const reference = renderSheet(sheetData);
  const withZone = renderSheet({ ...sheetData, zones: [distant] });
  const withViewport = renderSheet({ ...sheetData, sites: [sheetSite, distant], zones: [distant], viewport });
  assert.equal(withZone.ratio, reference.ratio);
  assert.equal(withViewport.ratio, reference.ratio);
  const sitePath = reference.svg.match(/<path d="M[^"]+" fill="none" stroke="#4d7c0f"/)[0];
  assert.ok(withViewport.svg.includes(sitePath));
  assert.ok(renderSheet({ ...sheetData, sites: [sheetSite, distant] }).ratio > reference.ratio);
});

test('project sheet: zoomed-in framing stays inside the locked work area in both orientations', () => {
  const workArea = [...lonLatToMerc(22.4188, 39.6199), ...lonLatToMerc(22.4192, 39.6203)];
  const viewport = [...lonLatToMerc(22.41885, 39.62004), ...lonLatToMerc(22.4191, 39.62017)];
  for (const orient of ['landscape', 'portrait']) {
    const r = renderSheet({ ...sheetData, orient, workArea, viewport });
    const unlocked = renderSheet({ ...sheetData, orient });
    assert.ok(r.ratio < unlocked.ratio);
    const clipSize = (sheet) => sheet.svg.match(/<clipPath id="lyMapClip"><rect [^>]+width="([^"]+)" height="([^"]+)"/).slice(1).map(Number);
    const [w, h] = clipSize(r), [fullW, fullH] = clipSize(unlocked);
    assert.ok(w > 0 && h > 0 && w <= fullW && h <= fullH);
    assert.ok(w < fullW || h < fullH);
  }
});

/* ── land area ───────────────────────────────────────────────────────── */
test('land area: a plot in ΕΓΣΑ87 has the area of the topographic drawing', () => {
  const plot = [[397000, 4335000], [397160, 4335000], [397160, 4335100], [397000, 4335100]];
  const ring = plot.map(([E, N]) => egsaToWgs(E, N));
  near(landArea(ring), 16000, 0.01, 'plot');
  near(landArea([...ring].reverse()), 16000, 0.01, 'plot, other direction');
  const f = localFrame(...ring[0]);
  assert.ok(area(ring.map((p) => f.toLocal(...p))) > 16008, 'the ground is larger than the grid here');
  assert.equal(landArea(ring.slice(0, 2)), 0);
});

test('land area: outside Greece it is the area on the ground', () => {
  const f = localFrame(2.35, 48.85);
  const ring = [[0, 0], [100, 0], [100, 100], [0, 100]].map((p) => f.toLonLat(...p));
  near(landArea(ring), 10000, 0.01, 'Paris');
});

test('ΕΓΣΑ87 in, ΕΓΣΑ87 out: the two conversions are exact inverses across Greece', () => {
  for (let E = 120000; E <= 1000000; E += 110000) for (let N = 3860000; N <= 4620000; N += 95000) {
    const [e, n] = wgsToEgsa(...egsaToWgs(E, N));
    assert.ok(Math.hypot(e - E, n - N) < 1e-5, `${E} ${N}: ${Math.hypot(e - E, n - N)} m`);
  }
});

test('a coordinate line that does not read is named, a header is not', () => {
  const list = (third) => parsePointList(['ΕΓΣΑ87 (EPSG:2100)', '1 400000.00 4300000.00', third, '3 400100.00 4300100.00', '4 400000.00 4300100.00'].join('\n'));
  assert.deepEqual(list('2 400100.00 4300000.00').broken, []);
  for (const line of ['2 400100.00 43000x0.00', '400100.00 430000.00', '400100.00']) assert.deepEqual(list(line).broken, [{ n: 3, text: line }]);
});
