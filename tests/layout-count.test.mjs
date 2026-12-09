// PV Layout: the module count (and kWp) equals the modules placed and drawn.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fill, summary, autoPitch, pointInPolygon, sitesOverlap, carryRemoved, DEFAULTS } from '../assets/js/tools/layout/fill.js';
import { localFrame } from '../assets/js/tools/layout/geo.js';

const rect = (x0, y0, w, h) => [[x0, y0], [x0 + w, y0], [x0 + w, y0 + h], [x0, y0 + h]];
const params = (o = {}) => {
  const p = { ...DEFAULTS, ...o };
  if (p.autoPitch) p.pitch = Math.ceil(autoPitch({ ...p, pitch: 1 }, 39.62) * 100) / 100;
  return p;
};
/** Same steps as recompute(): every site is filled on its own and the tables are merged. */
function fillSites(sites, zones, p, roads = []) {
  const tables = [];
  let geom = null;
  sites.forEach((site, si) => {
    const r = fill(site, zones, p, roads, sites);
    geom = r.geom;
    for (const tb of r.tables) tables.push({ ...tb, row: `${si}:${tb.row}` });
  });
  return { tables, geom };
}
const centre = (m) => [(m.corners[0][0] + m.corners[2][0]) / 2, (m.corners[0][1] + m.corners[2][1]) / 2];

// Two adjacent 60 × 130 m parcels near Larissa, as the app stores them (WGS84) and converts them.
const origin = [22.42, 39.62];
const f = localFrame(...origin);
const toLL = (ring) => ring.map(([x, y]) => f.toLonLat(x, y));
const toLocal = (ring) => ring.map(([lon, lat]) => f.toLocal(lon, lat));
const SITES = [rect(0, 0, 60, 130), rect(60, 0, 60, 130)].map(toLL).map(toLocal);
const ZONES = [rect(20, 40, 15, 15)].map(toLL).map(toLocal);
const ROAD = { points: toLocal(toLL([[0, 70], [120, 70]])), width: 4, offset: 1 };

test('count and kWp equal the distinct modules placed (2P, 2L, rows, road and zone)', () => {
  for (const cfg of [{}, { orient: 'L' }, { tableMode: 'row' }, { orient: 'L', tableMode: 'row', azimuth: -20 }, { setback: 0 }]) {
    const p = params(cfg);
    const layout = fillSites(SITES, ZONES, p, [ROAD]);
    const mods = layout.tables.flatMap((t) => t.modules);
    const s = summary(layout, p);
    assert.ok(mods.length > 1000, `${JSON.stringify(cfg)}: ${mods.length} modules`);
    assert.equal(new Set(mods.map((m) => m.key)).size, mods.length, 'one key per module');
    assert.equal(s.modules, mods.length);
    assert.equal(s.kwp, (mods.length * p.wp) / 1000);
    for (const m of mods) {
      const [x, y] = centre(m);
      assert.ok(SITES.some((site) => pointInPolygon(x, y, site)), 'inside a site');
      assert.ok(!ZONES.some((z) => pointInPolygon(x, y, z)), 'outside keep-out zones');
      assert.ok(Math.abs(y - 70) > ROAD.width / 2 + ROAD.offset, 'clear of the road');
    }
  }
});

test('a duplicated concave site is an overlap, so its modules are not counted twice', () => {
  // C-shaped parcel: its centroid lies outside it, which hid the overlap before.
  const C = [[0, 0], [120, 0], [120, 30], [30, 30], [30, 100], [120, 100], [120, 130], [0, 130]];
  assert.equal(sitesOverlap(C, C.map((q) => [...q])), true);
  assert.equal(sitesOverlap(C, [...C].reverse()), true);
  // one part of the C drawn again as a second site
  assert.equal(sitesOverlap(C, [[0, 0], [120, 0], [120, 30], [0, 30]]), true);
  // filled anyway, the same modules would be counted twice but drawn once
  const p = params();
  const twice = fillSites([C, C.map((q) => [...q])], [], p);
  const keys = new Set(twice.tables.flatMap((t) => t.modules.map((m) => m.key)));
  assert.equal(summary(twice, p).modules, 2 * keys.size);
});

test('sites that only share an edge or a corner do not overlap', () => {
  assert.equal(sitesOverlap(SITES[0], SITES[1]), false);
  assert.equal(sitesOverlap(rect(0, 0, 60, 130), rect(60, 130, 40, 40)), false);
  // a neighbour drawn 5 mm over the shared edge is still a shared edge
  assert.equal(sitesOverlap(rect(0, 0, 60, 130), [[60.005, 0], [120, 0], [120, 130], [59.995, 130]]), false);
  assert.equal(sitesOverlap(rect(0, 0, 60, 130), rect(50, 10, 60, 50)), true);
  assert.equal(sitesOverlap(rect(0, 0, 60, 130), rect(10, 10, 20, 20)), true);
});

test('removals made on an earlier layout do not hide modules of a new fill', () => {
  const p1 = params();
  const before = fillSites(SITES, ZONES, p1);
  const removed = new Set();
  for (const t of before.tables) for (const m of t.modules) {
    const [x, y] = centre(m);
    if (x > 70 && x < 110 && y > 80 && y < 120) removed.add(m.key);
  }
  assert.ok(removed.size > 300);

  for (const cfg of [{ cols: 12 }, { tilt: 25 }]) {
    const p2 = params(cfg);
    const after = fillSites(SITES, ZONES, p2);
    const keys = new Set(after.tables.flatMap((t) => t.modules.map((m) => m.key)));
    // the old rule (keep any removed key that a new module happens to share) hid some
    assert.ok([...removed].some((k) => keys.has(k)), `${JSON.stringify(cfg)}: some keys coincide`);
    const kept = carryRemoved(removed, after.tables, before.tables);
    assert.equal(kept.size, 0);
    assert.equal(summary(after, p2, kept).modules, keys.size);
  }

  // the same layout again (Wp changed, or a road elsewhere): the removals stay
  const same = fillSites(SITES, ZONES, params({ wp: 600 }));
  assert.deepEqual(carryRemoved(removed, same.tables, before.tables), removed);
  const withRoad = fillSites(SITES, ZONES, p1, [ROAD]);
  assert.deepEqual(carryRemoved(removed, withRoad.tables, before.tables), removed);
  // a reopened project has no earlier tables: removals stay where a module stands
  assert.deepEqual(carryRemoved(new Set([...removed, 'x:y']), before.tables), removed);
});
