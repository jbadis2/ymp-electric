import test from 'node:test';
import assert from 'node:assert/strict';
import {
  newProject, nextId, footprint, ports, cablePoints, lengthOf, equipmentChecks,
  validFeature, validateProject,
} from '../assets/js/tools/preview/model.js';
import { schematic } from '../assets/js/tools/preview/single-line.js';
import { renderDrawing } from '../assets/js/tools/sld/render.js';

function equipment(id, type, x, y, angle = 0) {
  return { id, type, x, y, angle, length: 4, width: 2, height: 2.8, kwh: null, kw: null };
}

function projectWithCable() {
  const project = newProject();
  const battery = equipment(nextId(project, 'BESS'), 'container', 0, 0);
  const pcs = equipment(nextId(project, 'PCS'), 'pcs', 12, 0);
  project.equipment.push(battery, pcs);
  project.routes.push({
    id: nextId(project, 'DC-C'), kind: 'dc',
    from: { equipment: battery.id, key: 'dc' }, to: { equipment: pcs.id, key: 'dc' },
    points: [[2, 4], [10, 4]],
  });
  return project;
}

test('equipment rotation preserves physical dimensions and moves its cable landing point', () => {
  const project = projectWithCable();
  const [battery] = project.equipment;
  assert.deepEqual(footprint(battery), [[-2, -1], [2, -1], [2, 1], [-2, 1]]);
  assert.equal(lengthOf(cablePoints(project, project.routes[0])), 16);
  battery.angle = 90;
  const [x, y] = ports(battery)[0].point;
  assert.ok(Math.abs(x) < 1e-10);
  assert.equal(y, 2);
  assert.equal(project.routes[0].from.equipment, battery.id);
  assert.equal(lengthOf(cablePoints(project, project.routes[0])), 12 + Math.sqrt(8));
});

test('a concave site uses all the footprint edges and checks overlaps independently', () => {
  const project = newProject();
  const shape = [[0, 0], [9, 0], [9, 6], [6, 6], [6, 2], [4, 2], [4, 6], [0, 6]];
  assert.equal(validFeature('boundary', shape), true);
  assert.equal(validFeature('zone', [[0, 0], [3, 4], [1, 4], [3, 0]]), false);
  project.features.push({ id: 'SITE-01', kind: 'boundary', points: shape });
  project.features.push({ id: 'ZONE-02', kind: 'zone', points: [[2.5, 3], [3.5, 3], [3.5, 5], [2.5, 5]] });
  const candidate = equipment('BESS-03', 'container', 5, 4);
  const other = equipment('PCS-04', 'pcs', 7, 4);
  project.equipment.push(candidate, other);
  assert.deepEqual(equipmentChecks(project, candidate), { outside: true, zone: true, overlaps: [other.id] });
});

test('project restore checks type compatibility and stable IDs', () => {
  const project = projectWithCable();
  assert.deepEqual(validateProject(JSON.parse(JSON.stringify(project))), project);
  project.routes[0].to.key = 'ac';
  assert.equal(validateProject(project), null);
});

test('the physical circuit projects to the shared SLD renderer with an IEC PCS symbol', () => {
  const doc = schematic(projectWithCable());
  assert.equal(doc.elements[1].type, 'inverter_bi');
  assert.deepEqual(doc.wires[0].a, { el: 'BESS-01', port: 'a' });
  assert.deepEqual(doc.wires[0].b, { el: 'PCS-02', port: 'dc' });
  const { svg } = renderDrawing(doc, { cad: false, ui: false });
  assert.match(svg, /class="wire k-dc"/);
  assert.match(svg, /DC-C-03/);
});
