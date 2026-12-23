import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, fill } from '../assets/js/tools/layout/fill.js';
import { fitChecker } from '../assets/js/tools/layout/edit.js';
import { localFrame } from '../assets/js/tools/layout/geo.js';
import { geographicRoads, roadNetwork } from '../assets/js/tools/layout/road-junctions.js';
import { prepareRoad, roadFootprints } from '../assets/js/tools/layout/roads.js';
import { buildLayoutDXF, buildLayoutKML, DXF_LAYERS } from '../assets/js/tools/layout/export.js';
import { renderSheet } from '../assets/js/tools/layout/sheet.js';
import { terrainDesign } from '../assets/js/tools/layout/terrain-scene.js';

const D2R = Math.PI / 180;
const road = (points, width = 6, offset = 0) => ({ points, width, offset });
const main = road([[-40, 0], [40, 0]]);
const inRing = ([x, y], ring) => {
  let inside = false;
  ring.forEach(([x1, y1], i) => {
    const [x2, y2] = ring[(i + 1) % ring.length];
    if ((y1 > y) !== (y2 > y) && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) inside = !inside;
  });
  return inside;
};
/** Even-odd: the outlines carry their holes. */
const inOutline = (p, rings) => rings.reduce((inside, ring) => inside !== inRing(p, ring), false);
const inPieces = (p, rings) => rings.some((ring) => inRing(p, ring));
const toEdge = ([x, y], rings) => Math.min(...rings.flatMap((ring) => ring.map(([x1, y1], i) => {
  const [x2, y2] = ring[(i + 1) % ring.length], dx = x2 - x1, dy = y2 - y1;
  const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x1 + dx * t - x, y1 + dy * t - y);
})));
/** The sharpest inner corner of an outline, in degrees (0 = none). */
const sharpestInner = (rings) => Math.max(0, ...rings.flatMap((ring) => ring.map((p, i) => {
  const a = ring[(i + ring.length - 1) % ring.length], b = ring[(i + 1) % ring.length];
  const u = [p[0] - a[0], p[1] - a[1]], v = [b[0] - p[0], b[1] - p[1]];
  return -Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]) / D2R;
})));
const area = (ring) => ring.reduce((sum, [x, y], i) => { const [p, q] = ring[(i + 1) % ring.length]; return sum + (x * q - p * y) / 2; }, 0);
const samples = function* (box, step) {
  for (let x = box[0]; x <= box[2]; x += step) for (let y = box[1]; y <= box[3]; y += step) yield [x + 0.0137, y + 0.0091];
};
/** One smooth surface: the outline, the painted surface and the pieces for the panels agree. */
function checkSurface(roads, box = [-38, -28, 38, 28]) {
  const { roads: parts, surfaces } = roadNetwork(roads);
  assert.equal(surfaces.length, 1);
  const [surface] = surfaces, width = Math.max(...roads.map((r) => r.width));
  assert.equal(surface.outlined, true);
  assert.ok(sharpestInner(surface.body) < 20, `sharp inner corner of ${sharpestInner(surface.body).toFixed(0)} degrees`);
  assert.ok(sharpestInner(surface.pavement) < 20, 'the edge line follows the arcs');
  const body = parts.flatMap((part) => part.body), clear = parts.flatMap((part) => part.clear);
  for (const ring of [...body, ...clear]) {
    assert.ok(ring.every((p, i) => {
      const q = ring[(i + 1) % ring.length], r = ring[(i + 2) % ring.length];
      return (q[0] - p[0]) * (r[1] - q[1]) - (q[1] - p[1]) * (r[0] - q[0]) > -1e-6;
    }), 'every piece is convex and counter-clockwise');
  }
  for (const p of samples(box, 0.7)) {
    const asphalt = inOutline(p, surface.body), edge = toEdge(p, surface.body);
    if (edge < 0.02) continue;
    assert.equal(inPieces(p, body), asphalt, `pieces and outline differ at ${p}`);
    if (asphalt) assert.ok(inPieces(p, clear), 'no panel on the asphalt');
    // the painted surface is the asphalt less the edge lines: no line across a mouth
    if (inOutline(p, surface.pavement)) assert.ok(asphalt);
    else if (asphalt) assert.ok(edge < 0.06 * width, `unpainted asphalt at ${p}`);
  }
  return { surface, parts };
}
const lengthOf = (points) => points.slice(1).reduce((sum, [x, y], i) => sum + Math.hypot(x - points[i][0], y - points[i][1]), 0);

test('a side road joins at any angle with two arcs tangent to both roads', () => {
  for (const degrees of [90, 60, 35, 20, 125]) {
    const end = [36 * Math.cos(degrees * D2R), 36 * Math.sin(degrees * D2R)];
    const { surface } = checkSurface([main, road([[0, 0], end], 4)]);
    assert.equal(surface.body.length, 1);
    const [through, side] = surface.lines;
    assert.ok(Math.abs(lengthOf(through.points) - 80) < 1e-6, 'the main centre line runs through');
    assert.ok(side.points[0][1] > 3 - 1e-6, 'the side centre line stops before the mouth');
    assert.deepEqual(side.points.at(-1), end);
  }
});

test('the arc has a radius of the road widths at a right angle and scales with them', () => {
  for (const k of [1, 2]) {
    const { surface: { body } } = checkSurface([road(main.points, 6 * k), road([[0, 0], [0, 28]], 4 * k)]);
    const r = 5 * k, c = [2 * k + r, 3 * k + r];
    const arc = body[0].filter(([x, y]) => x < c[0] - 1e-3 && y < c[1] - 1e-3 && x > 2 * k + 1e-3 && y > 3 * k + 1e-3);
    assert.ok(arc.length >= 4);
    for (const [x, y] of arc) assert.ok(Math.abs(Math.hypot(x - c[0], y - c[1]) - r) < 1e-3);
  }
});

test('an end on the axis, on the edge, just short of it or just past the axis gives the same mouth', () => {
  const bodyOf = (y) => roadNetwork([main, road([[5, y], [5, 30]], 4)]).surfaces[0];
  const { body, lines } = bodyOf(0);
  for (const y of [3, 3.9, -2]) {
    const other = bodyOf(y);
    assert.ok(Math.abs(area(other.body[0]) - area(body[0])) < 1e-6, `end at ${y}`);
    assert.ok(Math.abs(other.lines[1].points[0][1] - lines[1].points[0][1]) < 1e-6);
  }
  const apart = roadNetwork([main, road([[5, 9], [5, 30]], 4)]);
  assert.equal(apart.surfaces.length, 2, 'a road that ends well before another one does not join');
});

test('a crossing gets four arcs and both centre lines stop at it', () => {
  for (const roads of [
    [main, road([[-12, -27], [12, 27]], 4)],
    [main, road([[0, 0], [0, 27]], 4), road([[0, 0], [0, -27]], 4)],
  ]) {
    const { surface } = checkSurface(roads);
    assert.equal(surface.lines.length, 4);
    for (const { points } of surface.lines) for (const [x, y] of points) assert.ok(Math.hypot(x, y) > 3);
  }
});

test('three roads from one place: a through road with a branch, or a star', () => {
  const through = checkSurface([road([[0, 0], [-36, 4]]), road([[0, 0], [36, 5]]), road([[0, 0], [8, -27]], 4)]).surface;
  assert.equal(through.lines.length, 3);
  assert.ok(through.lines[2].points[0][1] < -3);
  const star = checkSurface([road([[0, 0], [0, 27]]), road([[0, 0], [30, -17]]), road([[0, 0], [-30, -17]], 4)]).surface;
  for (const { points } of star.lines) assert.ok(Math.hypot(...points[0]) > 3, 'all centre lines stop at a star');
  checkSurface([main, road([[-24, -27], [24, 27]], 4), road([[24, -27], [-24, 27]], 4)]);
});

test('roads end to end become one road, with a smooth change of width', () => {
  const same = checkSurface([road([[-36, 0], [0, 0]]), road([[0, 0], [20, 25]])]).surface;
  const one = roadFootprints(prepareRoad([[-36, 0], [0, 0], [20, 25]], 6), 3);
  for (const p of samples([-38, -5, 24, 28], 0.4)) {
    if (toEdge(p, same.body) > 0.02) assert.equal(inOutline(p, same.body), inPieces(p, one), 'the same bend as in one road');
  }
  const { surface: { body } } = checkSurface([road([[-36, 0], [0, 0]], 8), road([[0, 0], [36, 0]], 4)]);
  const half = (x) => Math.max(...body[0].filter((p) => Math.abs(p[0] - x) < 1.6).map(([, y]) => y));
  assert.ok(half(0) > 3.8 && half(8) < 3.5 && half(8) > 2.5 && Math.abs(half(35) - 2) < 1e-6);
});

test('without room the arcs shrink instead of overlapping', () => {
  const pair = (gap) => [main, road([[-2 - gap / 2, 0], [-2 - gap / 2, 27]], 4), road([[2 + gap / 2, 0], [2 + gap / 2, 27]], 4)];
  const { surface } = checkSurface(pair(3));
  assert.ok(inOutline([1.35, 3.2], surface.body) && !inOutline([0, 3.2], surface.body), 'a half circle between the two roads');
  checkSurface([main, road([[0, 0], [0, 6]], 4)], [-38, -5, 38, 5]);          // a stub shorter than the radius
  checkSurface([road([[-40, 0], [3, 0]]), road([[0, 0], [0, 27]], 4)]);       // the main road ends right after the mouth
});

test('roads that do not meet, and the stored points, stay as they were', () => {
  const roads = [road([[-30, 0], [0, 8], [30, 0]], 6, 1), road([[-30, 40], [30, 40]], 4)];
  const { roads: parts, surfaces } = roadNetwork(roads);
  assert.equal(surfaces.length, 2);
  parts.forEach((part, i) => {
    const shape = prepareRoad(roads[i].points, roads[i].width);
    assert.deepEqual(part.axis, shape.axis);
    assert.deepEqual(part.body, roadFootprints(shape, roads[i].width / 2));
    assert.deepEqual(part.clear, roadFootprints(shape, roads[i].width / 2 + roads[i].offset));
    assert.deepEqual(surfaces[i].lines, [{ points: shape.axis, width: roads[i].width }]);
  });
  const joined = [main, road([[1, 3], [1, 20], [20, 30]], 4)], before = structuredClone(joined);
  roadNetwork(joined);
  assert.deepEqual(joined, before);
});

test('a gate at the site edge stays open next to a road along the edge', () => {
  const site = [[-40, -4], [40, -4], [40, 30], [-40, 30]];
  const { roads: [, gate] } = roadNetwork([main, road([[0, -4], [0, 25]], 4)], [site]);
  assert.ok(inPieces([0, -3.8], gate.body));
});

test('degenerate and tangled roads never fail', () => {
  let seed = 5;
  const rnd = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  for (let k = 0; k < 150; k++) {
    const roads = [];
    for (let i = 0; i < 4; i++) {
      const [a, b] = i && rnd() < 0.7 ? roads[Math.floor(rnd() * i)].points : [[rnd() * 50, rnd() * 50], [rnd() * 50, rnd() * 50]];
      const t = rnd() < 0.4 ? 0 : rnd(), points = [[a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]];
      for (let j = 0; j <= rnd() * 3; j++) points.push([points.at(-1)[0] + rnd() * 40 - 20, points.at(-1)[1] + rnd() * 40 - 20]);
      roads.push(road(points, 3 + Math.floor(rnd() * 5), rnd() < 0.5 ? 0 : 1));
    }
    const { roads: parts, surfaces } = roadNetwork(roads);
    for (const v of [parts.map(({ clear }) => clear), surfaces.map(({ body, pavement }) => [body, pavement])].flat(5)) assert.ok(Number.isFinite(v));
  }
  assert.doesNotThrow(() => roadNetwork([main, road([[0, 0], [0, 1e-3]], 4), road([[0, 0], [0.2, 0]], 9), road([[1, 1], [2, 2]], 0)]));
});

test('panels keep off the rounded corners, with the clearance of the road', () => {
  const site = [[-40, -30], [40, -30], [40, 30], [-40, 30]];
  const p = { ...DEFAULTS, modLen: 2, modWid: 1, cols: 1, stack: 1, pitch: 2.2, tilt: 0, gapMod: 0, gapTable: 0, setback: 0, align: 'free' };
  for (const offset of [0, 1]) {
    const roads = [road(main.points, 6, offset), road([[0, 0], [14, 29]], 4, offset)];
    const { surfaces: [{ body }] } = roadNetwork(roads, [site]);
    const { tables } = fill(site, [], p, roads);
    const old = fill(site, [], p, roads, [site], false).tables;
    assert.ok(tables.length > 1000 && tables.length < old.length);
    const gap = ({ corners }) => Math.min(...corners.map((c) => (inOutline(c, body) ? -1 : 1) * toEdge(c, body)),
      ...body[0].map((v) => (inRing(v, corners) ? -1 : toEdge(v, [corners]))));
    for (const table of tables) assert.ok(gap(table) > offset - 0.03, `a table ${gap(table)} m from the road`);
    assert.ok(old.some((table) => gap(table) < offset - 0.1), 'the corner was open to panels before');
    const fits = fitChecker([site], [], p, roads);
    assert.ok(tables.every(({ corners }) => fits(corners)) && old.some(({ corners }) => !fits(corners)));
  }
});

test('DXF, KML, sheet and 3D carry the same junction', () => {
  const origin = [22.42, 39.62], frame = localFrame(...origin);
  const lonLat = (ring) => ring.map((p) => frame.toLonLat(...p));
  const sites = [lonLat([[-60, -50], [60, -50], [60, 50], [-60, 50]])];
  const roads = [road(lonLat(main.points)), road(lonLat([[0, 0], [0, 28]]), 4)];
  const corner = [3, 4];                                    // on the asphalt only because of the arc
  const local = (ring) => ring.map((p) => frame.toLocal(...p));
  const { roads: parts, surfaces: [surface] } = geographicRoads(roads, sites, origin);
  assert.ok(inOutline(corner, surface.body.map(local)));
  assert.ok(!inPieces(corner, parts[0].body.map(local)) && inPieces(corner, parts[1].body.map(local)), 'the side road owns its mouth');
  const design = terrainDesign({ sites, roads, origin, removed: new Set() }, null, null, frame);
  assert.ok(inPieces(corner, design.roads));

  const project = { sites, zones: [], roads, origin, tables: [], modules: [], lines: [] };
  const dxf = buildLayoutDXF(project);
  assert.equal(dxf.split(`POLYLINE\r\n8\r\n${DXF_LAYERS.ROADS}\r\n`).length - 1, 1, 'one outline for both roads');
  const kml = buildLayoutKML({ ...project, title: 'T' });
  const polygons = kml.split('<styleUrl>#road</styleUrl>').slice(1).map((part) => part.split('</Placemark>')[0].split('<Polygon>').length - 1);
  assert.deepEqual(polygons, parts.map(({ body }) => body.length));

  const { svg } = renderSheet({
    size: 'A4', orient: 'landscape', sites, zones: [], roads, origin, pv: [],
    tx: { sub: '', legend: ['', '', ''], road: '', roadMargin: '', dataHead: '', rows: [], legendHead: '', sourcesHead: '', sources: [],
      sourceNote: '', block: [['', '']], scaleLbl: '', stamp: '' },
  });
  assert.equal(svg.split('fill="#cbd4ce"').length - 1, 1, 'one surface on the sheet');
  assert.equal(svg.match(/<path d="([^"]+)" clip-path/)[1].split('M').length - 1, 2, 'its two centre lines');
});
