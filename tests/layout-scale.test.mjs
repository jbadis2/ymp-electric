/** Lengths on paper, on the bars and in the labels are metres of the same plane as the layout and the DXF. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lonLatToMerc, planFrame } from '../assets/js/tools/layout/geo.js';
import { renderSheet } from '../assets/js/tools/layout/sheet.js';

const PLACES = { Larissa: [22.42, 39.62], Crete: [25.1, 35.2], Corfu: [19.85, 39.6], Evros: [26.4, 41.3], Rhodes: [28.1, 36.2] };
const tx = {
  sub: '', legend: ['Site', 'Zone', 'Panels'], road: 'Road', roadMargin: 'Clearance', dataHead: '', rows: [], legendHead: '', sourcesHead: '',
  sources: [], sourceNote: '', block: [], scaleLbl: 'Scale', stamp: '',
};
const sheet = (origin, sites, more = {}) => renderSheet({ size: 'A3', orient: 'landscape', sites, zones: [], roads: [], origin, pv: [], tx, ...more });
const pointsOf = (path) => [...path.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map(([, x, y]) => [Number(x), Number(y)]);
const siteOn = ({ svg }) => pointsOf(svg.match(/<path d="([^"]+)" fill="rgba\(200,240,60,0\.10\)"/)[1]);
const between = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const rect = (w, h) => [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];

test('a side of the site on the printed sheet is its length in the plane at the scale printed, along both axes', () => {
  for (const [name, origin] of Object.entries(PLACES)) {
    const frame = planFrame(...origin), ring = rect(245, 180).map((p) => frame.toLonLat(...p));
    const result = sheet(origin, [ring]), q = siteOn(result), metres = (a, b) => (between(a, b) * result.ratio) / 1000;
    for (const [i, j, length] of [[0, 1, 245], [1, 2, 180], [2, 3, 245], [3, 0, 180], [0, 2, Math.hypot(245, 180)]]) {
      assert.ok(Math.abs(metres(q[i], q[j]) - length) < 0.005, `${name}: ${metres(q[i], q[j])} for ${length} m`);
    }
  }
});

test('true north is up on the printed sheet, as its arrow says', () => {
  for (const origin of Object.values(PLACES)) {
    const [lon, lat] = origin, d = 0.001;
    const q = siteOn(sheet(origin, [[[lon, lat], [lon, lat + d], [lon + d, lat + d]]]));
    assert.ok(q[1][1] < q[0][1] && Math.abs(q[1][0] - q[0][0]) < 0.003, `${q}`);
  }
});

test('a large site keeps its lengths at the far edges of the sheet', () => {
  const origin = PLACES.Corfu, frame = planFrame(...origin), ring = [[-2500, -1500], [2500, -1500], [2500, 1500], [-2500, 1500]];
  const result = sheet(origin, [ring.map((p) => frame.toLonLat(...p))]), q = siteOn(result);
  ring.forEach((p, i) => {
    const next = (i + 1) % 4, off = (between(q[i], q[next]) * result.ratio) / 1000 - between(p, ring[next]);
    assert.ok(Math.abs(off) < 0.03, `${off} m off`);
  });
});

test('the underlay and the work area follow the site on the sheet', () => {
  const origin = PLACES.Corfu, frame = planFrame(...origin), ring = rect(245, 180).map((p) => frame.toLonLat(...p)), m = ring.map((p) => lonLatToMerc(...p));
  const xs = m.map(([x]) => x), ys = m.map(([, y]) => y), box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  const result = sheet(origin, [ring], { underlay: [{ xy: m.flat(), box, closed: true }], workArea: box }), q = siteOn(result);
  assert.deepEqual(pointsOf(result.svg.match(/data-layer="underlay" d="([^"]+)"/)[1]), q);
  const [x, y, w, h] = result.svg.match(/id="lyMapClip"><rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/).slice(1).map(Number);
  const near = (a, b) => assert.ok(Math.abs(a - b) < 0.02, `${a} vs ${b}`);
  near(x, Math.min(...q.map((p) => p[0]))); near(x + w, Math.max(...q.map((p) => p[0])));
  near(y, Math.min(...q.map((p) => p[1]))); near(y + h, Math.max(...q.map((p) => p[1])));
});
