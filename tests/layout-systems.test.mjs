import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GRIDS, declaredSystem, fastMap, readSystem, systemOfCrs } from '../assets/js/tools/layout/systems.js';
import { egsaToWgs } from '../assets/js/tools/layout/geo.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);

/*
 * lon, lat, then E, N in UTM 34N, UTM 35N and HTRS07/TM07. Made outside this program: the exact transverse Mercator
 * by the complex continuation of the meridian arc (Newton and Gauss-Legendre), with no series.
 */
const TRUTH = [
  [22.719153292124552, 40.33007224038947, 646041.0032852911, 4465811.262802592, 136298.27078085492, 4473195.32281413, 391194.0625675834, 2465180.2255229987],
  [22.47949335073743, 35.95629127653993, 633421.4052803947, 3980112.124561897, 92220.49418343703, 3988557.4103356423, 362879.7279030885, 1980168.9966193535],
  [22.98559358874822, 36.20173621731712, 678510.8333372738, 4008151.6638725474, 139024.8602558708, 4013800.4145572046, 408805.9283896498, 2006801.1606349247],
];

test('UTM and HTRS07 agree with an independent calculation to under 0.1 mm, both ways', () => {
  for (const [lon, lat, ...xy] of TRUTH) {
    ['utm34', 'utm35', 'tm07'].forEach((sys, i) => {
      const [E, N] = [xy[i * 2], xy[i * 2 + 1]], [e, n] = GRIDS[sys].fromWgs(lon, lat), [x, y] = GRIDS[sys].toWgs(E, N);
      near(e, E, 1e-4, `${sys} E`); near(n, N, 1e-4, `${sys} N`);
      near(x, lon, 1e-9, `${sys} lon`); near(y, lat, 1e-9, `${sys} lat`);
    });
  }
});

test('the fast fit of a projection matches it to 2 microns over a drawing, and is not used for a huge one', () => {
  const box = [361600, 4384000, 366600, 4389000], fit = fastMap(egsaToWgs, box);
  assert.notEqual(fit, egsaToWgs);
  for (let i = 0; i <= 13; i++) {
    for (let j = 0; j <= 13; j++) {
      const x = box[0] + 5000 * i / 13, y = box[1] + 5000 * j / 13, [a, b] = egsaToWgs(x, y), [c, d] = fit(x, y);
      assert.ok(Math.abs(a - c) < 2e-11 && Math.abs(b - d) < 2e-11, `${x} ${y}`);
    }
  }
  assert.equal(fastMap(egsaToWgs, [200000, 3900000, 800000, 4600000]), egsaToWgs);
});

test('what a drawing says about its system', () => {
  for (const [text, sys, also = []] of [
    ['σύστημα ΕΓΣΑ87', 'egsa'], ['Ε.Γ.Σ.Α 87', 'egsa'], ['EPSG:2100', 'egsa'], ['WGS84 / UTM zone 34N', 'utm34'], ['UTM ζώνη 35', 'utm35'], ['EPSG:32634', 'utm34'],
    ['UTM', null, ['utm']], ['UTM ED50 ζώνη 34', null, ['ed50']], ['ΕΓΣΑ87 από UTM 34N', null, ['utm34']], ['τίποτα', null],
  ]) assert.deepEqual(declaredSystem(text), { sys, also }, text);
  assert.deepEqual(['EPSG:3857', 'urn:ogc:def:crs:OGC:1.3:CRS84', 'urn:ogc:def:crs:EPSG::2100', 'EPSG:27700'].map(systemOfCrs), ['merc', 'wgs', 'egsa', null]);
});

test('the numbers and the words give the system, or the likely reason why there is none', () => {
  const at = (x, y, k = 1) => [0, 100, 100, 0].flatMap((d, i) => [(x + d) * k, (y + (i > 1 ? 60 : 0)) * k]);
  const read = (xy, more) => { const { sys, scale, by, error } = readSystem({ xy, ...more }); return error || `${sys} ${scale} ${by}`; };
  const [, , e34, n34, , , e07, n07] = TRUTH[0];
  assert.equal(read(at(397100, 4335100)), 'egsa 1 assumed');
  assert.equal(read(at(397100, 4335100), { text: 'ΕΓΣΑ87' }), 'egsa 1 text');
  assert.equal(read(at(e34, n34), { text: 'UTM 34N' }), 'utm34 1 text');
  assert.equal(read(at(e07, n07)), 'tm07 1 numbers');
  assert.equal(read(at(397100, 4335100, 1000), { unit: 0.001 }), 'egsa 0.001 assumed');
  assert.equal(read(at(397100, 4335100, 1000)), 'units');
  assert.equal(read(at(4335100, 397100)), 'swap');
  assert.equal(read(at(397100, 335100)), 'cutoff');
  assert.equal(read(at(2616000, 4595000)), 'merc');
  assert.equal(read(at(0, 0)), 'local');
  // a local drawing whose numbers could be degrees: only when they are in Greece, and close together
  assert.equal(read([10, 10, 60, 10, 60, 40, 10, 40]), 'local');
  assert.equal(read([19, 34, 29, 34, 29, 42, 19, 42]), 'local');
  assert.equal(read([23.5, 38.1, 23.51, 38.1, 23.51, 38.11]), 'wgs 1 numbers');
});
