import { test } from 'node:test';
import assert from 'node:assert/strict';
import { egsaToWgs, localFrame, wgsToEgsa } from '../assets/js/tools/layout/geo.js';
import { buildLayoutDXF } from '../assets/js/tools/layout/export.js';
import { importDxf, parseDxf, parseUnderlay, sniffDxf, stripMtext } from '../assets/js/tools/layout/dxf-import.js';

const E0 = 364100, N0 = 4386500;

/** Greek + ASCII → Windows-1253 bytes. */
function cp1253(s) {
  const out = [];
  for (const ch of s) {
    const c = ch.codePointAt(0);
    if (c < 128) out.push(c);
    else if (c >= 0x384 && c <= 0x3ce) out.push(c - 0x2d0);
    else throw new Error(`not in 1253: ${ch}`);
  }
  return new Uint8Array(out);
}
/** Group code / value pairs → DXF text. */
const dxf = (pairs, eol = '\r\n') => pairs.map(([c, v]) => `${String(c).padStart(3)}${eol}${v}`).join(eol) + eol;
const sec = (name, body) => [[0, 'SECTION'], [2, name], ...body, [0, 'ENDSEC']];
const pt = (x, y, base = 10) => [[base, x], [base + 10, y], [base + 20, 0]];

function r12() {
  const parcel = [[E0, N0], [E0 + 80, N0], [E0 + 80, N0 + 60], [E0, N0 + 60]];
  return dxf([
    ...sec('HEADER', [[9, '$ACADVER'], [1, 'AC1009'], [9, '$DWGCODEPAGE'], [3, 'ANSI_1253']]),
    ...sec('TABLES', [[0, 'TABLE'], [2, 'LAYER'], [70, 2],
      [0, 'LAYER'], [2, 'ΟΙΚΟΠΕΔΟ'], [70, 0], [62, 3], [6, 'CONTINUOUS'],
      [0, 'LAYER'], [2, 'HIDDEN'], [70, 0], [62, -7], [6, 'CONTINUOUS'],
      [0, 'ENDTAB']]),
    ...sec('BLOCKS', [
      [0, 'BLOCK'], [8, '0'], [2, 'TREE'], [70, 0], ...pt(1, 0),
      [0, 'CIRCLE'], [8, '0'], ...pt(1, 0), [40, 1],
      [0, 'LINE'], [8, '0'], ...pt(1, 0), ...pt(3, 0, 11),
      [0, 'ENDBLK'], [8, '0'],
    ]),
    ...sec('ENTITIES', [
      [0, 'POLYLINE'], [8, 'ΟΙΚΟΠΕΔΟ'], [66, 1], ...pt(0, 0), [70, 1],
      ...parcel.flatMap(([x, y]) => [[0, 'VERTEX'], [8, 'ΟΙΚΟΠΕΔΟ'], ...pt(x, y)]),
      [0, 'SEQEND'], [8, 'ΟΙΚΟΠΕΔΟ'],
      [0, 'LINE'], [8, 'ROAD'], ...pt(E0 - 10, N0 - 5), ...pt(E0 + 100, N0 - 5, 11),
      [0, 'ARC'], [8, 'ROAD'], ...pt(E0 + 100, N0 + 15), [40, 20], [50, 270], [51, 0],
      [0, 'CIRCLE'], [8, 'WELL'], ...pt(E0 + 40, N0 + 30), [40, 2],
      [0, 'POINT'], [8, 'POINTS'], ...pt(E0 + 5, N0 + 5),
      [0, 'TEXT'], [8, 'TEXT'], ...pt(E0 + 10, N0 + 20), [40, 1.8], [1, 'ΑΓΡΟΤΕΜΑΧΙΟ 12'],
      [0, 'TEXT'], [8, 'TEXT'], ...pt(E0 + 10, N0 + 10), [40, 1], [1, '\\U+0395=4800 m%%d'], [50, 90], [72, 1], ...pt(E0 + 12, N0 + 12, 11),
      [0, 'INSERT'], [8, 'TREES'], [2, 'TREE'], ...pt(E0 + 20, N0 + 20), [41, 2], [42, 2], [50, 90],
      [0, 'LINE'], [8, 'HIDDEN'], ...pt(E0, N0), ...pt(E0 + 1, N0 + 1, 11),
      [0, 'LINE'], [8, 'TITLE'], ...pt(0, 0), ...pt(10, 0, 11),     // a title block near 0,0: dropped
    ]),
    [0, 'EOF'],
  ]);
}

/** Concatenates text parts, the Greek ones in Windows-1253. */
const bytes1253 = (s) => cp1253(s);

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);

test('R12: polyline, line, arc, circle, point, Greek text (ANSI_1253), INSERT, layers', () => {
  const parsed = parseDxf(bytes1253(r12()));
  assert.equal(parsed.error, undefined);
  const byLayer = (l) => parsed.lines.filter((x) => x.layer === l);
  const [parcel] = byLayer('ΟΙΚΟΠΕΔΟ');
  assert.ok(parcel.closed);
  assert.equal(parcel.pts.length, 8);
  // the arc: every sample at 20 m from the centre, from 270° to 360°
  const arc = byLayer('ROAD').find((l) => l.pts.length > 4);
  for (let i = 0; i < arc.pts.length; i += 2) near(Math.hypot(arc.pts[i] - (E0 + 100), arc.pts[i + 1] - (N0 + 15)), 20, 1e-6, 'arc radius');
  near(arc.pts[0], E0 + 100, 1e-6, 'arc start x'); near(arc.pts[1], N0 - 5, 1e-6, 'arc start y');
  const [well] = byLayer('WELL');
  assert.ok(well.closed && well.pts.length >= 24);
  // INSERT: block base (1, 0), scale 2, rotation 90° → the block circle centre lands on the insertion point
  const trees = byLayer('TREES');
  assert.equal(trees.length, 2, 'block entities on layer 0 take the INSERT layer');
  const circle = trees.find((l) => l.closed);
  const cx = circle.pts.filter((v, i) => i % 2 === 0).reduce((a, b) => a + b, 0) / (circle.pts.length / 2);
  const cy = circle.pts.filter((v, i) => i % 2 === 1).reduce((a, b) => a + b, 0) / (circle.pts.length / 2);
  near(cx, E0 + 20, 1e-6, 'block circle x'); near(cy, N0 + 20, 1e-6, 'block circle y');
  near(Math.hypot(circle.pts[0] - cx, circle.pts[1] - cy), 2, 1e-6, 'scaled radius');
  const line = trees.find((l) => !l.closed);
  near(line.pts[2], E0 + 20, 1e-6, 'rotated line x'); near(line.pts[3], N0 + 24, 1e-6, 'rotated line y');
  assert.deepEqual(parsed.texts.map((x) => x.s), ['ΑΓΡΟΤΕΜΑΧΙΟ 12', 'Ε=4800 m°']);
  const t2 = parsed.texts[1];
  assert.equal(t2.x, E0 + 12, 'justified text at the alignment point');
  assert.equal(t2.rot, 90);
  assert.equal(parsed.points.length, 1);
  assert.equal(parsed.layers.find((l) => l.name === 'HIDDEN').off, true, 'layer off in the drawing');
  assert.equal(parsed.layers.find((l) => l.name === 'ΟΙΚΟΠΕΔΟ').off, false);
});

test('ΕΓΣΑ87 → WGS84 matches egsaToWgs; far-away entities are skipped', () => {
  const { underlay: u, error } = importDxf(bytes1253(r12()), 'topo.dxf');
  assert.equal(error, undefined);
  assert.equal(u.crs, 'egsa');
  assert.equal(u.name, 'topo.dxf');
  assert.equal(u.skipped, 1, 'the title block line near 0,0');
  assert.ok(!u.layers.some((l) => l.name === 'TITLE'));
  const li = u.layers.findIndex((l) => l.name === 'ΟΙΚΟΠΕΔΟ');
  const parcel = u.lines.find((l) => l[0] === li);
  assert.equal(parcel[1], 1);
  const want = [[E0, N0], [E0 + 80, N0], [E0 + 80, N0 + 60], [E0, N0 + 60]].map(([x, y]) => egsaToWgs(x, y));
  assert.equal(parcel[2].length, 8);
  want.forEach(([lon, lat], i) => { near(parcel[2][i * 2], lon, 1e-8, 'lon'); near(parcel[2][i * 2 + 1], lat, 1e-8, 'lat'); });
  // the known point is around lat 39.62, lon 22.42
  near(want[0][1], 39.62, 0.01, 'lat'); near(want[0][0], 22.42, 0.01, 'lon');
  const [w, s, e, n] = u.bbox;
  const tol = 1e-8;
  assert.ok(w <= want[0][0] + tol && s <= want[0][1] + tol && e >= want[2][0] - tol && n >= want[2][1] - tol);
  // Greek text and its height in metres
  const tx = u.texts.find((x) => x[5].startsWith('ΑΓΡΟΤΕΜΑΧΙΟ'));
  near(tx[3], 1.8, 1e-9, 'text height');
  near(tx[4], 0, 1.5, 'text rotation on the map (grid convergence only)');
  // JSON-safe and valid after a round trip through storage
  const back = parseUnderlay(JSON.parse(JSON.stringify(u)));
  assert.equal(back.lines.length, u.lines.length);
  assert.deepEqual(back.hidden, ['HIDDEN']);
});

test('R2000: LWPOLYLINE (closed, bulge), MTEXT, $INSUNITS mm, LF line ends', () => {
  const mm = (v) => v * 1000;
  const src = dxf([
    ...sec('HEADER', [[9, '$ACADVER'], [1, 'AC1015'], [9, '$DWGCODEPAGE'], [3, 'ANSI_1253'], [9, '$INSUNITS'], [70, 4]]),
    ...sec('ENTITIES', [
      [0, 'LWPOLYLINE'], [5, '2F'], [100, 'AcDbEntity'], [8, 'NEIGHBOURS'], [100, 'AcDbPolyline'], [90, 4], [70, 1], [43, 0],
      [10, mm(E0 + 100)], [20, mm(N0)], [10, mm(E0 + 150)], [20, mm(N0)], [42, 1],
      [10, mm(E0 + 150)], [20, mm(N0 + 40)], [10, mm(E0 + 100)], [20, mm(N0 + 40)],
      [0, 'MTEXT'], [8, 'TEXT'], ...pt(mm(E0 + 110), mm(N0 + 20)), [40, 2500], [71, 5],
      [3, '{\\fArial|b1;\\H1.2x;\\U+039A\\U+0391 '], [1, '123\\P\\C1;Ε=2000 m\\S2^3;}'],
    ]),
    [0, 'EOF'],
  ], '\n');
  const parsed = parseDxf(src);
  assert.equal(parsed.insunits, 4);
  const [lw] = parsed.lines;
  assert.ok(lw.closed);
  assert.ok(lw.pts.length > 8, 'the bulge became an arc');
  // the semicircle (bulge 1) between (E0+150, N0) and (E0+150, N0+40) bulges east by 20 m
  const maxX = Math.max(...lw.pts.filter((v, i) => i % 2 === 0));
  near(maxX, mm(E0 + 170), 1, 'bulge apex');
  assert.equal(parsed.texts[0].s, 'ΚΑ 123\nΕ=2000 m2/3');
  assert.equal(parsed.texts[0].hj, 1);
  assert.equal(parsed.texts[0].vj, 2);
  const { underlay: u } = importDxf(src);
  assert.equal(u.scale, 0.001);
  const [lon, lat] = egsaToWgs(E0 + 100, N0);
  near(u.lines[0][2][0], lon, 1e-8, 'lon'); near(u.lines[0][2][1], lat, 1e-8, 'lat');
  near(u.texts[0][3], 2.5, 1e-9, 'MTEXT height in metres');
});

test('UTF-8 (R2018) text and a drawing in WGS84 degrees', () => {
  const src = dxf([
    ...sec('HEADER', [[9, '$ACADVER'], [1, 'AC1032']]),
    ...sec('ENTITIES', [
      [0, 'LWPOLYLINE'], [8, 'Όρια'], [90, 3], [70, 1], [10, 22.42], [20, 39.62], [10, 22.421], [20, 39.62], [10, 22.421], [20, 39.621],
      [0, 'TEXT'], [8, 'Όρια'], ...pt(22.4205, 39.6205), [40, 0.00002], [1, 'Οικόπεδο'],
    ]),
    [0, 'EOF'],
  ]);
  const { underlay: u } = importDxf(new TextEncoder().encode(src));
  assert.equal(u.crs, 'wgs');
  assert.equal(u.layers[0].name, 'Όρια');
  assert.deepEqual(u.lines[0][2], [22.42, 39.62, 22.421, 39.62, 22.421, 39.621]);
  assert.equal(u.texts[0][5], 'Οικόπεδο');
});

test('DWG, binary DXF, not a DXF, empty and local coordinates give error codes', () => {
  const dwg = new Uint8Array([...'AC1032'].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 0, 0, 0, 1, 2, 3]));
  assert.equal(sniffDxf(dwg), 'dwg');
  assert.deepEqual(importDxf(dwg), { error: 'dwg' });
  assert.deepEqual(importDxf(new TextEncoder().encode('AC1015\0\0\0junk')), { error: 'dwg' });
  const bin = new Uint8Array([...'AutoCAD Binary DXF\r\n'].map((c) => c.charCodeAt(0)).concat([0x1a, 0, 0, 0]));
  assert.deepEqual(importDxf(bin), { error: 'binary' });
  assert.deepEqual(importDxf('<kml></kml>'), { error: 'invalid' });
  assert.deepEqual(importDxf(dxf([...sec('ENTITIES', []), [0, 'EOF']])), { error: 'empty' });
  const local = dxf([...sec('ENTITIES', [
    [0, 'LWPOLYLINE'], [8, 'A'], [90, 4], [70, 1], [10, 1000], [20, 5000], [10, 1080], [20, 5000], [10, 1080], [20, 5060], [10, 1000], [20, 5060],
    [0, 'LINE'], [8, 'A'], ...pt(0, 0), ...pt(250, 120, 11),
  ]), [0, 'EOF']]);
  assert.deepEqual(importDxf(local), { error: 'local' });
});

test('MTEXT formatting is stripped', () => {
  assert.equal(stripMtext('{\\fArial|b0|i0;\\C7;Hello}\\Pworld\\~!'), 'Hello\nworld !');
  assert.equal(stripMtext('\\A1;\\H2.5;\\U+03A9 \\\\ \\{x\\}'), 'Ω \\ {x}');
  assert.equal(stripMtext('%%c50 %%p0.1 %%d'), '⌀50 ±0.1 °');
});

test('round trip: our own DXF export re-imports with the same polylines', () => {
  const origin = [22.42, 39.62];
  const f = localFrame(...origin);
  const LL = (pts) => pts.map(([x, y]) => f.toLonLat(x, y));
  const site = LL([[-60, -40], [60, -40], [60, 40], [-60, 40]]);
  const zone = LL([[10, 10], [25, 10], [25, 25], [10, 25]]);
  const src = buildLayoutDXF({ sites: [site], zones: [zone], roads: [], origin, tables: [], modules: [], lines: ['Φ/Β διάταξη', '2026-12-10'] });
  const { underlay: u, error } = importDxf(src, 'pv-layout.dxf');
  assert.equal(error, undefined);
  const layer = (name) => u.layers.findIndex((l) => l.name === name);
  const check = (name, ring) => {
    const lines = u.lines.filter((l) => l[0] === layer(name));
    assert.equal(lines.length, 1, name);
    assert.equal(lines[0][1], 1, `${name} closed`);
    assert.equal(lines[0][2].length, ring.length * 2);
    ring.forEach(([lon, lat], i) => {
      near(lines[0][2][i * 2], lon, 3e-8, `${name} lon`);
      near(lines[0][2][i * 2 + 1], lat, 3e-8, `${name} lat`);
    });
  };
  check('PV-BOUNDARY', site);
  assert.equal(layer('PV-ZONES'), -1, 'zones are not exported');
  assert.ok(u.texts.some((tx) => tx[5] === 'Φ/Β διάταξη'));
  // and the vertices come back on the same ΕΓΣΑ87 coordinates (to the millimetre)
  const [E, N] = wgsToEgsa(...site[0]);
  const back = u.lines.find((l) => l[0] === layer('PV-BOUNDARY'))[2];
  const [E2, N2] = wgsToEgsa(back[0], back[1]);
  near(E2, E, 0.002, 'E'); near(N2, N, 0.002, 'N');
});

test('a large drawing parses fast', () => {
  const parts = [];
  for (let i = 0; i < 30000; i++) {
    const x = E0 + (i % 300) * 3, y = N0 + Math.floor(i / 300) * 3;
    parts.push(`  0\r\nLWPOLYLINE\r\n  8\r\nGRID\r\n 90\r\n4\r\n 70\r\n1\r\n 10\r\n${x}\r\n 20\r\n${y}\r\n 10\r\n${x + 2}\r\n 20\r\n${y}\r\n 10\r\n${x + 2}\r\n 20\r\n${y + 2}\r\n 10\r\n${x}\r\n 20\r\n${y + 2}\r\n`);
    parts.push(`  0\r\nTEXT\r\n  8\r\nNUM\r\n 10\r\n${x}\r\n 20\r\n${y}\r\n 40\r\n0.5\r\n  1\r\nP${i}\r\n`);
  }
  const src = `  0\r\nSECTION\r\n  2\r\nENTITIES\r\n${parts.join('')}  0\r\nENDSEC\r\n  0\r\nEOF\r\n`;
  const t0 = performance.now();
  const { underlay: u } = importDxf(src);
  const ms = performance.now() - t0;
  assert.equal(u.lines.length, 30000);
  assert.equal(u.texts.length, 30000);
  assert.ok(ms < 4000, `${Math.round(ms)} ms`);
});

test('the fast ΕΓΣΑ87 fit matches egsaToWgs to 0.2 mm over a drawing, and is refused for huge extents', async () => {
  const { egsaTransform } = await import('../assets/js/tools/layout/dxf-import.js');
  const box = [E0 - 2500, N0 - 2500, E0 + 2500, N0 + 2500];
  const fit = egsaTransform(box);
  assert.notEqual(fit.name, 'egsaToWgs', 'the fit is used');
  for (let i = 0; i <= 10; i++) {
    for (let j = 0; j <= 10; j++) {
      const x = box[0] + (box[2] - box[0]) * i / 10, y = box[1] + (box[3] - box[1]) * j / 10;
      const [a, b] = egsaToWgs(x, y), [c, d] = fit(x, y);
      assert.ok(Math.abs(a - c) < 3e-9 && Math.abs(b - d) < 3e-9, `${x} ${y}`);
    }
  }
  assert.equal(egsaTransform([200000, 3900000, 800000, 4600000]).name, 'egsaToWgs', 'exact transform for a huge extent');
});

test('a closed plot with a curved side follows the true arc to about a millimetre', async () => {
  const { landArea, wgsToEgsa } = await import('../assets/js/tools/layout/geo.js');
  const [x0, y0, w, h, r] = [397100, 4335100, 120, 80, 200];
  const half = Math.asin(w / 2 / r), bulge = -Math.tan(half / 2);      // the top side curves into the plot
  const vertices = [[0, 0, 0], [w, 0, 0], [w, h, bulge], [0, h, 0]];
  const dxf = ['0', 'SECTION', '2', 'ENTITIES', '0', 'LWPOLYLINE', '8', 'B', '90', '4', '70', '1',
    ...vertices.flatMap(([x, y, b]) => ['10', String(x0 + x), '20', String(y0 + y), '42', String(b)]), '0', 'ENDSEC', '0', 'EOF'].join('\n');
  const flat = importDxf(dxf).underlay.lines[0][2], ring = [];
  for (let i = 0; i < flat.length; i += 2) ring.push([flat[i], flat[i + 1]]);
  const centre = [x0 + w / 2, y0 + h + r * Math.cos(half)];
  const top = ring.map((p) => wgsToEgsa(...p)).filter(([, y]) => y > y0 + 1);
  for (let i = 0; i < top.length - 1; i++) {
    const mid = [(top[i][0] + top[i + 1][0]) / 2, (top[i][1] + top[i + 1][1]) / 2];
    for (const p of [top[i], mid]) assert.ok(Math.abs(Math.hypot(p[0] - centre[0], p[1] - centre[1]) - r) < 0.0025);
  }
  assert.ok(Math.abs(landArea(ring) - (w * h - (r * r / 2) * (2 * half - Math.sin(2 * half)))) < 0.2);
});
