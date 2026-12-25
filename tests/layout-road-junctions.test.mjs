import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, fill } from '../assets/js/tools/layout/fill.js';
import { fitChecker } from '../assets/js/tools/layout/edit.js';
import { localFrame } from '../assets/js/tools/layout/geo.js';
import { geographicRoads, roadNetwork } from '../assets/js/tools/layout/road-junctions.js';
import { prepareRoad, roadFootprints } from '../assets/js/tools/layout/roads.js';
import { unionOutline } from '../assets/js/tools/layout/dxf-geometry.js';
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
  assert.equal(dxf.split(`8\r\n${DXF_LAYERS.ROADS_FILL}\r\n100\r\nAcDbBlockReference\r\n2\r\nPV-ROAD-`).length - 1, 4, 'one fill per road, with its underside');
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

/* ── found by drawing many random networks ───────────────────────────── */
/** Asphalt of the roads as drawn, each by itself, that the junction leaves out; `skip` says where that is right. */
const lost = (roads, box, sites = [], skip = () => false) => {
  const { surfaces } = roadNetwork(roads, sites), bodies = surfaces.map(({ body }) => body);
  const strips = roads.flatMap((r) => roadFootprints(prepareRoad(r.points, r.width, sites, r), r.width / 2));
  return [...samples(box, 0.5)].filter((p) => !skip(p) && inPieces(p, strips) && toEdge(p, strips) > 0.05
    && !bodies.some((body) => inOutline(p, body) || inPieces(p, body))).length * 0.25;
};

test('two roads that end just past each other make one bend, with its outer corner', () => {
  // each end lies 3 m past the axis of the other, as after moving both lines sideways
  const past = [road([[-40, 0], [3, 0]]), road([[0, -3], [0, 30]])];
  const { surface } = checkSurface(past, [-38, -5, 5, 28]);
  const { surface: exact } = checkSurface([road([[-40, 0], [0, 0]]), road([[0, 0], [0, 30]])], [-38, -5, 5, 28]);
  assert.ok(Math.abs(area(surface.body[0]) - area(exact.body[0])) < 0.01, 'the same bend as with the ends in one place');
  assert.ok(inOutline([0.4, -0.4], surface.body), 'the outer corner is paved');
  const moved = roadNetwork([{ ...road([[-40, 0], [0, 0]]), shift: 3 }, { ...road([[0, 0], [0, 30]]), shift: 3 }]).surfaces[0];
  assert.ok(inOutline([-2.6, 2.6], moved.body), 'and between two roads with an offset');
});

test('a road drawn on over the end of another one goes on as one road, at full width', () => {
  const on = (over, aside, degrees) => {
    const a = degrees * Math.PI / 180;
    return [road([[-40, 0], [0, 0]]), road([[-over, aside], [-over + 40 * Math.cos(a), aside + 40 * Math.sin(a)]])];
  };
  for (const pair of [on(6, 0, 8), on(6, 1.5, -8), on(12, 1, 5), on(6, 0, 25),
    [road([[-73.72, -28.42], [18.14, 17.79]]), road([[8.9, 13.14], [39.6, 34.82]])]]) {
    for (const roads of [pair, [...pair].reverse()]) {
      const { roads: joined, surfaces } = roadNetwork(roads);
      assert.equal(surfaces.length, 1);
      const half = roads[0].width / 2 - 0.1;
      let paved = 0;
      for (const { axis } of joined) for (let i = 1; i < axis.length; i++) {
        const [a, b] = [axis[i - 1], axis[i]], length = Math.hypot(b[0] - a[0], b[1] - a[1]);
        for (const side of [-half, half]) {
          const p = [(a[0] + b[0]) / 2 - (b[1] - a[1]) / length * side, (a[1] + b[1]) / 2 + (b[0] - a[0]) / length * side];
          assert.ok(inOutline(p, surfaces[0].body), `no asphalt at ${p}`);
        }
        paved += length * roads[0].width;
      }
      const all = surfaces[0].body.reduce((sum, ring) => sum + area(ring), 0);
      assert.ok(Math.abs(all - paved) < 1, `one strip, nothing sticks out: ${all} m², ${paved} m²`);
    }
  }
});

test('a road that ends at a sharp bend, or beside another road, does not lose a strip of its length', () => {
  const bend = road([[33.224, -11.192], [-25.307, -39.303], [-25.303, 11.677], [-40.068, -10.265]], 8);
  assert.ok(lost([bend, road([[27.923, 33.821], [25.39, 2.662], [-27.092, 9.019]], 8)], [-24, 0, 24, 14]) < 0.5, 'past the tip');
  const hairpin = road([[28.95, 19.84], [6.31, 9.47], [59.4, 0.01]]);
  assert.ok(lost([hairpin, road([[10.43, 11.26], [-6.91, -3.03]], 4)], [-8, -5, 8, 12]) < 0.5, 'through the tip');
  const wide = road([[-20, 1.6], [20, 2.4]], 8);
  assert.ok(lost([road([[-40, 0], [40, 0]], 3), wide], [-19, -5, 19, 8]) < 0.5, 'a wide road along a narrow one');
});

test('two roads side by side that end together stay two roads', () => {
  const { surfaces: [{ body }] } = roadNetwork([main, road([[0, 0], [0, 40]], 4), road([[3, 0], [3, 40]], 4)]);
  for (const p of [[-1.8, 39.8], [4.8, 39.8], [-1.8, 30], [4.8, 30]]) assert.ok(inOutline(p, body), `no asphalt at ${p}`);
});

test('a small hole between roads is paved, and one with a single corner does not break the drawing', () => {
  for (const [points, width] of [
    [[[-74, 37], [37, -38], [-36, -70], [38, -30]], 6],
    [[[-33.6, -38.8], [23.3, -27.6], [20.1, -43.4], [-21, 14.7]], 8],
    [[[9.2, -32], [-5.7, -15.1], [2.4, -34.2], [14.8, -14.5]], 5],
  ]) {
    const { surfaces: [{ body, pavement }] } = roadNetwork([road(points, width, 1)]);
    for (const ring of [...body, ...pavement]) assert.ok(area(ring) > 0 || area(ring) < -1, `a hole of ${-area(ring)} m²`);
  }
});

test('the inside of a bend between roads of different width has no steps', () => {
  for (const [a, b] of [[6, 4], [4, 10]]) {
    const { surfaces: [{ body }] } = roadNetwork([road([[-50, 0], [0, 0]], a), road([[0, 0], [0, 40]], b)]);
    // one small step on each side, where the two roads meet, and no more
    const steps = body.flatMap((ring) => ring.filter((p, i) => {
      const before = ring.at(i - 1), after = ring[(i + 1) % ring.length];
      const u = [p[0] - before[0], p[1] - before[1]], v = [after[0] - p[0], after[1] - p[1]];
      return Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]) < -45 * D2R;
    }));
    assert.ok(steps.length <= 2, `${steps.length} steps between ${a} and ${b} m`);
  }
});

test('the clearance of an oblique road does not reach out on the far side of the other road', () => {
  const roads = [road([[-60, 0], [60, 0]], 6, 1), road([[0, 0], [40, 9]], 6, 2)];
  for (const { margin } of roadNetwork(roads).surfaces) {
    for (const ring of margin) for (const [, y] of ring) assert.ok(y > -4.5, `clearance down to ${y.toFixed(1)}`);
  }
  // nor past the flat end of it
  const { surfaces: [{ body }] } = roadNetwork([road([[-40, 0], [3, 0]]), road([[0, 0], [-36, 9]], 6)]);
  assert.ok(Math.max(...body.flat().map(([x]) => x)) < 3.1);
});

test('the edge line goes on round the tip of a road cut at the site edge', () => {
  const site = [[1.34, -66.64], [-54.67, -35.84], [-57.04, 28.92], [-3.25, 58.33], [42.28, -9.84]];
  const loop = { points: site, width: 5, offset: 0, shift: -5.5, closed: true };
  const { surfaces: [{ body, pavement }] } = roadNetwork([loop, road([[-17.64, -56.21], [-27.55, -44.48]], 5)], [site]);
  for (const p of samples([-26, -60, -4, -44], 0.25)) {
    if (inOutline(p, body) && !inPieces(p, pavement.filter((ring) => area(ring) > 0))) assert.ok(toEdge(p, body) < 0.45, `white at ${p}`);
  }
  assert.equal(pavement.length, body.length, 'no patch of its own beside the painted surface');
});

test('a gate beside a corner of the site does not go out past the corner', () => {
  const site = [[0, 0], [60, 0], [60, 40], [0, 40]];
  const inSite = (points) => points.every(([x, y]) => x > -0.01 && x < 60.01 && y > -0.01 && y < 40.01);
  assert.ok(inSite(roadNetwork([road([[58, 0], [50, 30]])], [site]).surfaces[0].body.flat()));
  // a road that comes from outside keeps its whole end
  assert.ok(roadNetwork([road([[58, 0], [50, -30]])], [site]).surfaces[0].body.flat().some(([x]) => x > 60.5));
});

test('the outlines of a network close, also after the way to degrees and back', () => {
  const frame = localFrame(22.4, 39.6), degrees = (points) => points.map((p) => frame.toLonLat(...p));
  let seed = 11;
  const rnd = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  const at = () => [rnd() * 90 - 45, rnd() * 70 - 35];
  const site = [[-60, -45], [50, -50], [62, 20], [10, 28], [-5, 55], [-58, 40]];
  for (let k = 0; k < 40; k++) {
    const roads = [{ points: site, width: 5, offset: 1, shift: -2.5, closed: true }];
    for (let i = 0; i < 3; i++) roads.push(road([at(), at(), ...(rnd() < 0.5 ? [at()] : [])], 3 + Math.floor(rnd() * 6), 1));
    const { surfaces } = geographicRoads(roads.map((r) => ({ ...r, points: degrees(r.points) })), [degrees(site)], [22.4, 39.6]);
    for (const { outlined, body } of surfaces.filter(({ lines }) => lines.length > 1)) {
      assert.ok(outlined, `network ${k} has no outline`);
      for (const { closed } of unionOutline(body.map((ring) => ring.map((p) => frame.toLocal(...p))))) assert.ok(closed, `network ${k} is open`);
    }
  }
});

test('two edges a hundredth of a millimetre apart do not break the joined outline', () => {
  const site = [[45.97437240337553, -8.94137900404382], [-8.009512232808166, 54.11394882093745], [-73.82857919977042, 19.64949058055912], [14.746103832418349, -31.995976476373716]];
  const { surfaces } = roadNetwork([
    { points: site, width: 4, offset: 0, shift: -2, closed: true },
    { points: [[-57.48276842448253, 10.118698451014739], [-26.22326219337156, -8.107860795814032]], width: 6, offset: 0 },
    { points: [[-37.14035708100469, 38.86033147450252], [-39.105600235568026, -0.5965231007342788]], width: 3, offset: 0 },
  ], [site]);
  assert.deepEqual(surfaces.map(({ outlined }) => outlined), [true]);
});
