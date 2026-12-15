import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACCESS_SIDES, CHEMISTRIES, EQUIPMENT, batterySummary, isBattery, newProject, ports,
  validAccess, validBatteryData, validDcWindow, validateProject, voltageCheck,
} from '../assets/js/tools/preview/model.js';

function equipment(id, type, fields = {}) {
  const [length, width, height] = EQUIPMENT[type].size;
  return { id, type, length, width, height, x: 0, y: 0, angle: 0, kw: null, kwh: null, ...fields };
}

test('battery types distinguish a DC cabinet from an AC cabinet', () => {
  assert.equal(isBattery('cabinetDc'), true);
  assert.equal(isBattery('pcs'), false);
  assert.equal(ports(equipment('CAB-01', 'cabinetDc'))[0].kind, 'dc');
  assert.equal(ports(equipment('CAB-02', 'cabinet'))[0].kind, 'ac');
});

test('battery records validate rated values, ranges and bounded source notes', () => {
  for (const chemistry of CHEMISTRIES) assert.ok(validBatteryData({ chemistry, usableKwh: 50 }, 50));
  assert.ok(validBatteryData({ chemistry: 'unknown', dcMinV: null, massKg: null }, null));
  assert.ok(validBatteryData({ dcMinV: 700, dcMaxV: 700, source: 'Datasheet v2' }, 100));
  assert.equal(validBatteryData({ usableKwh: 11 }, 10), false);
  assert.equal(validBatteryData({ dcMinV: 701, dcMaxV: 700 }, 100), false);
  assert.equal(validBatteryData({ dcMinV: 0 }, 100), false);
  assert.equal(validBatteryData({ dcMaxA: -1 }, 100), false);
  assert.equal(validBatteryData({ massKg: '' }, 100), false);
  assert.equal(validBatteryData({ source: 'x'.repeat(501) }, 100), false);
  assert.equal(validBatteryData({ chemistry: 'invalid' }, 100), false);
});

test('access and DC inputs permit explicitly unknown values but reject malformed limits', () => {
  assert.deepEqual(ACCESS_SIDES, ['front', 'rear', 'left', 'right']);
  assert.ok(validAccess({ front: 0, rear: null, left: 3.2 }));
  assert.ok(validAccess(undefined));
  assert.equal(validAccess({ front: -1 }), false);
  assert.equal(validAccess({ rear: 101 }), false);
  assert.equal(validAccess({ lft: 1 }), false);
  assert.ok(validDcWindow({ minV: 750, maxV: null, source: 'PCS manual p. 23' }));
  assert.equal(validDcWindow({ minV: 900, maxV: 800 }), false);
  assert.equal(validDcWindow({ minV: '800', maxV: 900 }), false);
  assert.equal(validDcWindow({ source: 'x'.repeat(501) }), false);
});

test('legacy v1 projects keep their shape and new v1 data restores without losing units or values', () => {
  const project = newProject();
  project.equipment.push(equipment('CAB-01', 'cabinet'), equipment('PCS-02', 'pcs'));
  project.serial = 2;
  const restore = () => validateProject(JSON.parse(JSON.stringify(project)));
  assert.deepEqual(restore(), project);
  Object.assign(project.equipment[0], {
    kwh: 300, battery: { usableKwh: 270, dcMinV: 780, dcMaxV: 880, chemistry: 'lithium_lfp', source: 'OEM manual' },
    access: { front: 1.4, rear: null }, accessSource: 'Site instruction',
  });
  project.equipment[1].dcWindow = { minV: 800, maxV: 1000, source: 'PCS instructions' };
  assert.deepEqual(restore(), project);
  project.equipment[0].accessSource = 12;
  assert.equal(restore(), null);
});

test('energy totals preserve how many batteries declared each value', () => {
  const project = newProject();
  project.equipment.push(
    equipment('CAB-01', 'cabinet', { kwh: 200, battery: { usableKwh: 180 } }),
    equipment('CAB-02', 'cabinetDc', { kwh: null, battery: { usableKwh: 90 } }),
    equipment('BESS-03', 'containerAc', { kwh: 500 }),
    equipment('PCS-04', 'pcs', { kwh: 300 }),
  );
  assert.deepEqual(batterySummary(project), { count: 3, nominalKwh: 700, knownNominal: 2, usableKwh: 270, knownUsable: 2 });
});

test('DC voltage coverage checks a direct link between the battery and PCS in either route direction', () => {
  const project = newProject();
  const battery = equipment('CAB-01', 'cabinetDc', { battery: { dcMinV: 750, dcMaxV: 900 } });
  const pcs = equipment('PCS-02', 'pcs', { dcWindow: { minV: 800, maxV: 1000 } });
  const dcdc = equipment('DC-DC-03', 'dcdc');
  project.equipment.push(battery, pcs, dcdc);
  const from = { equipment: battery.id, key: 'dc' };
  const to = { equipment: pcs.id, key: 'dc' };
  const route = { kind: 'dc', from, to };
  assert.equal(voltageCheck(project, route), 'partial');
  assert.equal(voltageCheck(project, { ...route, from: to, to: from }), 'partial');
  pcs.dcWindow.minV = 750;
  assert.equal(voltageCheck(project, route), 'within');
  pcs.dcWindow.minV = 901;
  assert.equal(voltageCheck(project, route), 'outside');
  pcs.dcWindow.minV = null;
  assert.equal(voltageCheck(project, route), 'unknown');
  assert.equal(voltageCheck(project, { ...route, to: { equipment: dcdc.id, key: 'in' } }), null);
});
