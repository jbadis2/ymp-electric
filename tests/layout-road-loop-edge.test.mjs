// The asphalt of a road around a boundary, measured by plain distances and not by the code that builds it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { roadNetwork } from '../assets/js/tools/layout/road-junctions.js';

const inside = ([x, y], r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
// asphalt of the whole network: even-odd over the rings of each surface
const asphalt = (net, p) => net.surfaces.some((s) => s.body.reduce((c, r) => c !== inside(p, r), false));
const area = (r) => r.reduce((s, [x, y], i) => { const [u, v] = r[(i + 1) % r.length]; return s + x * v - u * y; }, 0);

const shapes = {
  rectangle: [[-60, -40], [60, -40], [60, 40], [-60, 40]],
  oblique: [[-55, -38], [48, -30], [63, 35], [-40, 44]],
  concave: [[-60, -40], [60, -40], [60, 40], [15, 40], [5, 5], [-20, 38], [-60, 40]],
  dense: Array.from({ length: 400 }, (_, i) => [60 * Math.cos(i * Math.PI / 200), 35 * Math.sin(i * Math.PI / 200)]),
};

// points 2 cm on each side of the boundary, away from its corners, and at d metres outside (+) or inside (-)
function* along(ring) {
  const s = Math.sign(area(ring));
  for (let i = 0; i < ring.length; i++) {
    const [a, b] = [ring[i], ring[(i + 1) % ring.length]], L = Math.hypot(b[0] - a[0], b[1] - a[1]), u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
    for (const t of [0.12, 0.35, 0.5, 0.77]) yield (d) => [a[0] + u[0] * L * t + u[1] * d * s, a[1] + u[1] * L * t - u[0] * d * s];
  }
}

for (const [name, ring] of Object.entries(shapes)) {
  for (const points of [ring, ring.slice().reverse()]) {
    const way = points === ring ? 'as drawn' : 'drawn the other way';
    test(`${name}, ${way}: offset -2.5 with width 5 ends on the boundary and never passes it`, () => {
      const net = roadNetwork([{ points, width: 5, offset: 1, shift: -2.5, closed: true }], [points]);
      for (const at of along(points)) { assert.ok(asphalt(net, at(-0.02)), `no asphalt just inside ${at(0)}`); assert.ok(!asphalt(net, at(0.02)), `asphalt outside ${at(0)}`); }
    });
    test(`${name}, ${way}: offset +2.5 lies outside, offset 0 on both sides`, () => {
      const out = roadNetwork([{ points, width: 5, offset: 1, shift: 2.5, closed: true }], [points]), mid = roadNetwork([{ points, width: 5, offset: 1, closed: true }], [points]);
      for (const at of along(points)) { assert.ok(asphalt(out, at(0.02)) && !asphalt(out, at(-0.02)), `outside road at ${at(0)}`); assert.ok(asphalt(mid, at(2.4)) && asphalt(mid, at(-2.4)), `centred road at ${at(0)}`); }
    });
  }
}

test('an access road from outside joins the loop without a gap', () => {
  const site = shapes.rectangle, net = roadNetwork([{ points: site, width: 5, offset: 1, shift: -2.5, closed: true }, { points: [[0, -70], [0, -40]], width: 5, offset: 1 }], [site]);
  assert.equal(net.surfaces.length, 1);
  for (let y = -69; y < -35.1; y += 0.1) assert.ok(asphalt(net, [0.01, y]), `gap at ${y}`);
  assert.ok(!asphalt(net, [0, -30]));
});
