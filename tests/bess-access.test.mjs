import test from 'node:test';
import assert from 'node:assert/strict';
import { ACCESS_SIDES, accessConflicts, accessZones, obstructedAccess } from '../assets/js/tools/preview/access.js';
import { area } from '../assets/js/tools/layout/fill.js';

const item = {
  id: 'BESS-01', x: 0, y: 0, angle: 0, length: 6, width: 2,
};

const region = (left, bottom, right, top) => [[left, bottom], [right, bottom], [right, top], [left, top]];
const roundCorners = (points) => points.map((point) => point.map((value) => Number(value.toFixed(5))));

test('directional service bands follow the rotated equipment and include asymmetric corners once', () => {
  const zones = accessZones({
    ...item, x: 10, y: 20, angle: 90, access: { front: 2, rear: .25, left: .5, right: 1 },
  });
  assert.deepEqual(zones.map(({ side }) => side), ACCESS_SIDES);
  const front = zones.find(({ side }) => side === 'front');
  const rear = zones.find(({ side }) => side === 'rear');
  assert.deepEqual(roundCorners(front.points), [[13, 16.5], [13, 24], [11, 24], [11, 16.5]]);
  assert.deepEqual(roundCorners(rear.points), [[9, 16.5], [9, 24], [8.75, 24], [8.75, 16.5]]);
  assert.equal(front.distance, 2);
  const total = zones.reduce((sum, { points }) => sum + area(points), 0);
  assert.ok(Math.abs(total - 19.875) < 1e-8);
});

test('old equipment, unknown dimensions and explicit zero do not create a service band', () => {
  assert.deepEqual(accessZones(item), []);
  assert.deepEqual(accessZones({ ...item, access: { front: null, rear: 0 } }), []);
  const [front] = accessZones({ ...item, access: { front: 1.5, left: 0, right: null } });
  assert.deepEqual(front.points, region(-3, -2.5, 3, -1));
});

test('reports side-specific equipment, exclusion and fence blockers without marking edge contact', () => {
  const serviced = { ...item, access: { front: 2, rear: 1, left: null, right: 0 } };
  const project = {
    equipment: [
      serviced,
      { ...item, id: 'PCS-02', y: -2, length: 1, width: 1 },
      { ...item, id: 'PCS-03', x: 3.5, y: -2, length: 1, width: 1 },
    ],
    features: [
      { id: 'SITE-04', kind: 'boundary', points: region(-8, -2.8, 8, 4) },
      { id: 'ZONE-05', kind: 'zone', points: region(1, -3.2, 2, -2.6) },
      { id: 'FENCE-06', kind: 'fence', points: [[4, -2], [-4, -2]] },
      { id: 'FENCE-07', kind: 'fence', points: [[-4, -3], [4, -3]] },
      { id: 'ROAD-08', kind: 'road', points: [[-4, -2], [4, -2]], width: 2 },
    ],
  };
  assert.deepEqual(accessConflicts(project, serviced), [
    { side: 'front', equipment: ['PCS-02'], zones: ['ZONE-05'], fences: ['FENCE-06'], outside: true },
    { side: 'rear', equipment: [], zones: [], fences: [], outside: false },
  ]);
  assert.deepEqual(obstructedAccess(project, project.equipment[1]), [{ id: 'BESS-01', sides: ['front'] }]);
  assert.deepEqual(obstructedAccess(project, project.equipment[2]), []);
});

test('a rotated band detects a short fence entirely inside and allows the parcel edge at the minimum distance', () => {
  const serviced = { ...item, angle: 90, access: { front: 2 } };
  const project = {
    equipment: [serviced],
    features: [
      { id: 'SITE-02', kind: 'boundary', points: region(-4, -4, 3, 4) },
      { id: 'FENCE-03', kind: 'fence', points: [[2, -1], [2, 1]] },
      { id: 'FENCE-04', kind: 'fence', points: [[3, -4], [3, 4]] },
    ],
  };
  assert.deepEqual(accessConflicts(project, serviced), [
    { side: 'front', equipment: [], zones: [], fences: ['FENCE-03'], outside: false },
  ]);
});
