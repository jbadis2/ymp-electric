// PV Layout: 'opt' (staggered) placement — at least as many modules as 'grid' and 'free', all rules kept.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  fill, summary, autoPitch, pointInPolygon, tableGeom, minTableCols, tableBreakdown, DEFAULTS,
} from '../assets/js/tools/layout/fill.js';
import { prepareRoad, roadFootprints } from '../assets/js/tools/layout/roads.js';

const rect = (x0, y0, w, h) => [[x0, y0], [x0 + w, y0], [x0 + w, y0 + h], [x0, y0 + h]];
const rotate = (poly, deg) => {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return poly.map(([x, y]) => [x * c - y * s, x * s + y * c]);
};
const params = (o = {}) => {
  const p = { ...DEFAULTS, ...o };
  if (p.autoPitch) p.pitch = Math.ceil(autoPitch({ ...p, pitch: 1 }, 39.62) * 100) / 100;
  return p;
};
const segDist = ([px, py], [ax, ay], [bx, by]) => {
  const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
  const t = L2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
};
const edges = (poly) => poly.map((a, i) => [a, poly[(i + 1) % poly.length]]);
/** Distance between a convex quad and a polygon's edges (0 when they cross). */
function quadPolyDist(quad, poly) {
  let d = Infinity;
  for (const [a, b] of edges(poly)) for (const q of quad) d = Math.min(d, segDist(q, a, b));
  for (const [a, b] of edges(quad)) for (const q of poly) d = Math.min(d, segDist(q, a, b));
  return d;
}

const SITES = {
  rectangle: { sites: [rect(0, 0, 60, 130)] },
  wide: { sites: [rect(0, 0, 200, 150)] },
  rotated: { sites: [rotate(rect(0, 0, 180, 120), 25)] },
  trapezoid: { sites: [[[0, 0], [220, 0], [160, 140], [30, 140]]] },
  concave: { sites: [[[0, 0], [200, 0], [200, 60], [80, 60], [80, 180], [0, 180]]] },
  polygon: { sites: [[[0, 0], [130, -20], [230, 30], [250, 120], [170, 200], [60, 190], [-20, 100]]] },
  zones: {
    sites: [rect(0, 0, 250, 180)],
    zones: [rect(40, 30, 25, 40), [[150, 90], [190, 100], [175, 140], [140, 130]], rect(90, 140, 60, 12)],
  },
  twoSitesRoad: {
    sites: [rect(0, 0, 60, 130), rect(60, 0, 60, 130)],
    zones: [rect(20, 40, 15, 15)],
    roads: [{ points: [[0, 70], [120, 70]], width: 4, offset: 1 }],
  },
};
const CFGS = [{}, { orient: 'L' }, { cols: 28 }, { azimuth: -20 }, { tableMode: 'row' }, { stack: 3, orient: 'L', cols: 20 }];

const run = ({ sites, zones = [], roads = [] }, p) => {
  const tables = [];
  let geom = null, frame = null;
  sites.forEach((site, si) => {
    const r = fill(site, zones, p, roads, sites);
    geom = r.geom; frame = r.frame;
    for (const t of r.tables) tables.push({ ...t, row: `${si}:${t.row}`, site: si });
  });
  return { tables, geom, frame };
};
const count = (r, p) => summary(r, p).modules;

test("'opt' places at least as many modules as 'grid' and 'free' on every site", () => {
  let gains = 0;
  for (const [name, s] of Object.entries(SITES)) {
    for (const cfg of CFGS) {
      const n = {};
      for (const align of ['grid', 'free', 'opt']) n[align] = count(run(s, params({ ...cfg, align })), params({ ...cfg, align }));
      const label = `${name} ${JSON.stringify(cfg)}: grid ${n.grid}, free ${n.free}, opt ${n.opt}`;
      assert.ok(n.opt >= Math.max(n.grid, n.free), label);
      if (n.opt > Math.max(n.grid, n.free)) gains++;
    }
  }
  // fixed tables gain on every site: leftovers take shorter tables
  assert.ok(gains >= Object.keys(SITES).length * 5, `${gains} gains`);
  // e.g. a 60 m wide parcel with 2L tables of 14 (32 m): one full table per row and 54 m free
  const p = params({ orient: 'L', align: 'opt' });
  const r = run(SITES.rectangle, p);
  const free = count(run(SITES.rectangle, params({ orient: 'L', align: 'free' })), p);
  assert.ok(count(r, p) > free * 1.5, `${count(r, p)} vs ${free}`);
});

test("'opt' keeps the setback, keep-out, road clearance, gaps and table sizes", () => {
  for (const [name, s] of Object.entries(SITES)) {
    for (const cfg of CFGS) {
      const p = params({ ...cfg, align: 'opt' });
      const g = tableGeom(p);
      const min = minTableCols(p);
      const r = run(s, p);
      const label = `${name} ${JSON.stringify(cfg)}`;
      const roadRings = (s.roads || []).flatMap((road) => roadFootprints(prepareRoad(road.points, road.width, s.sites), road.width / 2 + road.offset));
      const boxes = [];
      for (const t of r.tables) {
        const site = s.sites[t.site];
        // own size: whole modules, between the shortest allowed and a full table
        assert.ok(Number.isInteger(t.cols) && t.cols <= g.cols && (p.tableMode === 'row' || t.cols >= min), `${label}: cols ${t.cols}`);
        assert.equal(t.modules.length, t.cols * p.stack, `${label}: modules of a table`);
        const uv = t.corners.map(r.frame.toUV);
        const us = uv.map((q) => q[0]), vs = uv.map((q) => q[1]);
        const width = Math.max(...us) - Math.min(...us);
        assert.ok(Math.abs(width - (t.cols * g.mw + (t.cols - 1) * p.gapMod)) < 1e-6, `${label}: width`);
        assert.ok(Math.abs(Math.max(...vs) - Math.min(...vs) - g.a) < 1e-6, `${label}: depth`);
        // inside the site, at least the setback from its boundary
        for (const [x, y] of t.corners) assert.ok(pointInPolygon(x, y, site), `${label}: corner inside`);
        assert.ok(quadPolyDist(t.corners, site) >= p.setback - 1e-4, `${label}: setback ${quadPolyDist(t.corners, site)}`);
        // outside the zones, at least the keep-out from them
        for (const z of s.zones || []) {
          for (const m of t.modules) for (const [x, y] of m.corners) assert.ok(!pointInPolygon(x, y, z), `${label}: module in a zone`);
          assert.ok(!t.corners.some(([x, y]) => pointInPolygon(x, y, z)) && !z.some(([x, y]) => pointInPolygon(x, y, t.corners)), `${label}: zone overlap`);
          assert.ok(quadPolyDist(t.corners, z) >= p.keepout - 1e-4, `${label}: keep-out`);
        }
        // clear of the road and its margin
        for (const ring of roadRings) {
          assert.ok(!t.corners.some(([x, y]) => pointInPolygon(x, y, ring)) && !ring.some(([x, y]) => pointInPolygon(x, y, t.corners)), `${label}: road`);
          assert.ok(quadPolyDist(t.corners, ring) > 1e-6, `${label}: road edge`);
        }
        boxes.push({ u1: Math.min(...us), u2: Math.max(...us), v1: Math.min(...vs), v2: Math.max(...vs), site: t.site });
      }
      // no overlaps; tables side by side keep the table gap (module gap in continuous rows)
      const gap = p.tableMode === 'row' ? p.gapMod : p.gapTable;
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i], b = boxes[j];
          if (a.site !== b.site) continue;
          const sameRow = Math.min(a.v2, b.v2) - Math.max(a.v1, b.v1) > 1e-6;
          if (!sameRow) continue;
          const apart = Math.max(a.u1, b.u1) - Math.min(a.u2, b.u2);
          assert.ok(apart >= gap - 1e-6, `${label}: tables ${apart.toFixed(3)} m apart`);
        }
      }
      // rows keep the pitch (front edge to front edge), so rows never overlap or shade
      for (const si of new Set(boxes.map((b) => b.site))) {
        const fronts = [...new Set(boxes.filter((b) => b.site === si).map((b) => Math.round(b.v1 * 1e6) / 1e6))].sort((x, y) => x - y);
        for (let i = 1; i < fronts.length; i++) assert.ok(fronts[i] - fronts[i - 1] >= p.pitch - 1e-5, `${label}: pitch`);
      }
    }
  }
});

test("'opt' summary counts the modules placed and breaks the tables down by length", () => {
  for (const [name, s] of Object.entries(SITES)) {
    const p = params({ align: 'opt', cols: 28 });
    const r = run(s, p);
    const mods = r.tables.flatMap((t) => t.modules);
    const sm = summary(r, p);
    assert.equal(new Set(mods.map((m) => m.key)).size, mods.length, `${name}: one key per module`);
    assert.equal(sm.modules, mods.length, name);
    assert.equal(sm.kwp, (mods.length * p.wp) / 1000);
    assert.equal(sm.tables, r.tables.length);
    assert.equal(sm.tableSizes.reduce((n, [size, k]) => n + size * k, 0), sm.modules, `${name}: breakdown adds up`);
    assert.equal(sm.tableSizes.reduce((n, [, k]) => n + k, 0), sm.tables);
    assert.ok(sm.tableSizes.every(([size], i) => !i || size < sm.tableSizes[i - 1][0]), 'largest first');
    assert.equal(sm.tableSizes[0][0], 28 * p.stack);
    assert.ok(sm.tableSizes.length > 1, `${name}: shorter tables used`);
  }
  // removed modules leave the breakdown by the modules still standing
  const p = params({ align: 'opt' });
  const r = run(SITES.rectangle, p);
  const t0 = r.tables[0];
  const removed = new Set([t0.modules[0].key]);
  const sm = summary(r, p, removed);
  assert.equal(sm.tableSizes.reduce((n, [size, k]) => n + size * k, 0), sm.modules);
  assert.ok(sm.tableSizes.some(([size]) => size === t0.modules.length - 1));
  assert.equal(tableBreakdown([[28, 96], [14, 6]]), '96 × 28 + 6 × 14');
  assert.equal(tableBreakdown([[28, 1200]], (n) => n.toLocaleString('el-GR')), '1.200 × 28');
});

test("'grid' and 'free' keep whole tables; 'opt' honours the shortest table", () => {
  for (const align of ['grid', 'free']) {
    const p = params({ align });
    const r = run(SITES.trapezoid, p);
    assert.ok(r.tables.length && r.tables.every((t) => t.cols === p.cols && t.modules.length === p.cols * p.stack), align);
    assert.equal(summary(r, p).tableSizes.length, 1);
  }
  assert.equal(minTableCols(params({ cols: 14 })), 7);
  assert.equal(minTableCols(params({ cols: 15 })), 8);
  assert.equal(minTableCols(params({ cols: 14, minCols: 4 })), 4);
  assert.equal(minTableCols(params({ cols: 14, minCols: 40 })), 14);
  for (const minCols of [0, 4, 10, 14]) {
    const p = params({ align: 'opt', minCols });
    const r = run(SITES.polygon, p);
    const min = minTableCols(p);
    assert.ok(r.tables.every((t) => t.cols >= min && t.cols <= p.cols), `minCols ${minCols}`);
    if (minCols === 14) assert.ok(r.tables.every((t) => t.cols === 14));
  }
  // a lower minimum never places fewer modules
  const n = (minCols) => { const p = params({ align: 'opt', minCols, orient: 'L' }); return count(run(SITES.polygon, p), p); };
  assert.ok(n(3) >= n(7) && n(7) >= n(14), `${n(3)} ${n(7)} ${n(14)}`);
});
