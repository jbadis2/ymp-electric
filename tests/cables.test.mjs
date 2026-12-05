// Cable sizing engine. Expected values come from published worked examples
// (research/cable-sizing/B-pv-cables-greece/data/test_vectors.json, "recomputed"
// column) and from hand calculation with the formulas of IEC 60364-5-52 Annex G,
// 4-43 and 5-54. Each test names its source.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { DATA } from '../assets/js/tools/cables/data.js';
import {
  adiabaticSize, ampacityColumn, groupingFactor, harmonics, kLine, peSize, pvArrayOcpdRange,
  PV_DEFAULTS, pvStringProtectionNeeded, pvVocMax, rTheta, sizeAc, sizePv, soilFactor, tabulatedCurrent,
  temperatureFactor, voltageDrop,
} from '../assets/js/tools/cables/calc.js';

const close = (actual, expected, tol, msg) => assert.ok(Math.abs(actual - expected) <= tol, `${msg ?? ''} ${actual} ≠ ${expected} ± ${tol}`);
// Isolate one criterion: short run, no short-circuit data, TT with RCD.
const base = { length: 1, IkMax: 0, earthing: 'TT', RA: 10, rcd: 0.03 };

/* ── data: the app tables are the research tables ───────────────────────── */

const research = join(fileURLToPath(new URL('..', import.meta.url)), '..', 'research', 'cable-sizing');
test('data.js matches the research JSON value for value', { skip: !existsSync(research) && 'research folder not present (CI)' }, async () => {
  const { buildData } = await import('../scripts/build-cable-data.mjs');
  assert.deepEqual(JSON.parse(JSON.stringify(buildData())), JSON.parse(JSON.stringify(DATA)));
});

test('spot values of IEC 60364-5-52:2009 tables (independent check)', () => {
  // B.52.4 PVC, 3 loaded, Cu, method C: 24 / 32 / 41 / 57 / 76 A for 2.5–16 mm²
  assert.deepEqual([2.5, 4, 6, 10, 16].map(s => tabulatedCurrent({ table: 'B52_4', column: 'C' }, 'Cu', s)), [24, 32, 41, 57, 76]);
  // B.52.2 PVC, 2 loaded, Cu, B1: 17.5 / 24 A; C: 19.5 / 27 A
  assert.equal(tabulatedCurrent({ table: 'B52_2', column: 'B1' }, 'Cu', 1.5), 17.5);
  assert.equal(tabulatedCurrent({ table: 'B52_2', column: 'C' }, 'Cu', 2.5), 27);
  // B.52.10 PVC Cu, E multicore 3 loaded: 35 mm² = 126 A, 95 mm² = 238 A (TV01, TV02)
  assert.equal(tabulatedCurrent({ table: 'B52_10', column: 'E_multicore_3loaded' }, 'Cu', 35), 126);
  assert.equal(tabulatedCurrent({ table: 'B52_10', column: 'E_multicore_3loaded' }, 'Cu', 95), 238);
  // B.52.14: PVC 40 °C 0.87, XLPE 40 °C 0.91; B.52.17 row 1, 7 circuits 0.54
  assert.equal(DATA.kAir.data['40'].PVC, 0.87);
  assert.equal(DATA.kAir.data['40'].XLPE, 0.91);
  assert.equal(groupingFactor({ table: 'B52_17', row: '1', n: 7 }, { method: 'C' }).value, 0.54);
  // Table 43A
  assert.equal(kLine('PVC', 'Cu', 50), 115);
  assert.equal(kLine('PVC', 'Cu', 400), 103);
  assert.equal(kLine('XLPE', 'Cu', 50), 143);
  assert.equal(kLine('XLPE', 'Al', 50), 94);
  assert.equal(kLine('PVC', 'Al', 50), 76);
});

/* ── look-up rules: no interpolation, safe-side rounding, hard limits ───── */

test('intermediate inputs take the next tabulated value on the safe side', () => {
  assert.equal(temperatureFactor({ buried: false, insulation: 'PVC', temp: 41 }).value, 0.79);   // 45 °C row
  assert.equal(temperatureFactor({ buried: true, insulation: 'XLPE', temp: 22 }).value, 0.96);   // 25 °C row
  assert.equal(soilFactor({ method: 'D2', rho: 1.2 }).value, 1.28);                               // 1.5 K·m/W
  assert.equal(groupingFactor({ table: 'B52_17', row: '1', n: 10 }, { method: 'B1' }).value, 0.45); // 12 circuits
  assert.equal(groupingFactor({ table: 'B52_17', row: '2', n: 14 }, { method: 'C' }).value, 0.70);  // rows 2–5 stop at 9
});

test('values outside a table are errors, not extrapolations', () => {
  assert.equal(temperatureFactor({ buried: false, insulation: 'PVC', temp: 65 }).error, 'temp_insulation');
  assert.equal(temperatureFactor({ buried: false, insulation: 'XLPE', temp: 85 }).error, 'temp_insulation');
  assert.equal(temperatureFactor({ buried: false, insulation: 'XLPE', temp: 100 }).error, 'temp_range');
  assert.equal(soilFactor({ method: 'D1', rho: 3.5 }).error, 'soil_range');
  assert.equal(groupingFactor({ table: 'B52_17', row: '1', n: 21 }, { method: 'C' }).error, 'group_n_range');
  assert.equal(groupingFactor({ table: 'B52_17', row: '4', n: 3 }, { method: 'C' }).error, 'group_row_method');
});

test('sizes a method does not list are skipped (Al, D2, 2.5–10 mm²)', () => {
  assert.equal(tabulatedCurrent({ table: 'B52_4', column: 'D2' }, 'Al', 10), null);
  assert.equal(tabulatedCurrent({ table: 'B52_4', column: 'D2' }, 'Al', 16) > 0, true);
});

test('method / construction combinations', () => {
  assert.equal(ampacityColumn({ method: 'E', insulation: 'PVC', conductor: 'Cu', loaded: 3, construction: 'single' }).error, 'methodE_multicore');
  assert.equal(ampacityColumn({ method: 'G', insulation: 'PVC', conductor: 'Cu', loaded: 2, construction: 'single' }).error, 'methodG_2loaded');
  assert.equal(ampacityColumn({ method: 'F', insulation: 'XLPE', conductor: 'Cu', loaded: 3, construction: 'single', arrangement: 'flat' }).column, 'F_singlecore_3loaded_flat_touching');
});

test('B.52.18 (16 circuits, 0.5 m) uses the printed 0.38 and flags the conflict', () => {
  const g = groupingFactor({ table: 'B52_18', n: 16, clearance: '0.5m' }, { method: 'D2' });
  assert.equal(g.value, 0.38);
  assert.equal(g.conflict, true);
});

/* ── thermal sizing (published examples) ─────────────────────────────────── */

test('TV01: 100 A, E multicore Cu PVC, 40 °C, 7 circuits → 95 mm², Iz 111.81 A', () => {
  const r = sizeAc({ ...base, system: '3ph', IB: 100, method: 'E', insulation: 'PVC', construction: 'multi', ambient: 40, group: { table: 'B52_17', row: '1', n: 7 }, device: 'CB', In: 100 });
  assert.equal(r.ok, true);
  assert.equal(r.sizes.thermal, 95);
  close(r.Iz, 111.81, 0.005);
  close(100 / r.kTotal, 212.86, 0.005, 'corrected current');
});

test('TV02: third harmonic 0 / 28 / 40 / 60 % → 35 / 50 / 70 / 95 mm²', () => {
  const cases = [[0, 35], [28, 50], [40, 70], [60, 95]];
  for (const [h3, size] of cases) {
    const r = sizeAc({ ...base, system: '3phN', IB: 115, method: 'E', insulation: 'PVC', construction: 'multi', h3, device: 'CB', In: 115 });
    assert.equal(r.sizes.thermal, size, `h3 = ${h3} %`);
  }
  close(harmonics({ h3: 40, IB: 115, applies: true }).IN, 138, 1e-9);
  close(harmonics({ h3: 60, IB: 115, applies: true }).IN, 207, 1e-9);
  // band edges take the stricter band: 15 → 15–33, 33 → 15–33 (IB/0.86 > 0.99·IB/0.86), 45 → 33–45
  assert.equal(harmonics({ h3: 15, IB: 100, applies: true }).band, '15-33');
  assert.equal(harmonics({ h3: 33, IB: 100, applies: true }).band, '15-33');
  assert.equal(harmonics({ h3: 45, IB: 100, applies: true }).band, '33-45');
});

test('overload coordination: In ≤ Iz and I2 ≤ 1.45 Iz (gG fuse 1.6 In)', () => {
  // gG 32 A needs Iz ≥ 1.6·32/1.45 = 35.3 A: method C PVC 3 loaded → 6 mm² (41 A); 4 mm² (32 A) fails.
  const r = sizeAc({ ...base, system: '3ph', IB: 30, method: 'C', insulation: 'PVC', device: 'gG', In: 32 });
  assert.equal(r.sizes.thermal, 6);
  // MCB 32 A: I2 = 1.45 In → 4 mm² (32 A) is enough.
  assert.equal(sizeAc({ ...base, system: '3ph', IB: 30, method: 'C', insulation: 'PVC', device: 'MCB-C', In: 32 }).sizes.thermal, 4);
});

/* ── voltage drop (Annex G) ──────────────────────────────────────────────── */

test('Annex G voltage drop, hand calculation', () => {
  // 3~, 32 A, 40 m, 4 mm² Cu, cosφ 0.9: u = (0.0225/4·40·0.9 + 0.08e-3·40·0.43589)·32
  const sin = Math.sqrt(1 - 0.81);
  const u = (0.0225 / 4 * 40 * 0.9 + 0.08e-3 * 40 * sin) * 32;
  const vd = voltageDrop({ system: '3phN', IB: 32, L: 40, S: 4, cosphi: 0.9, conductor: 'Cu', insulation: 'PVC' });
  close(vd.volts, u, 1e-12);
  close(vd.pct, 100 * u / 230, 1e-12);
  // 1~: b = 2
  const vd1 = voltageDrop({ system: '1ph', IB: 16, L: 30, S: 2.5, cosphi: 1, conductor: 'Cu', insulation: 'PVC' });
  close(vd1.volts, 2 * 0.0225 / 2.5 * 30 * 16, 1e-12);
  // parallel conductors halve the drop
  const vd2 = voltageDrop({ system: '3ph', IB: 50, L: 50, S: 10, cosphi: 0.85, conductor: 'Cu', insulation: 'PVC', parallel: 2 });
  const vd2s = voltageDrop({ system: '3ph', IB: 50, L: 50, S: 10, cosphi: 0.85, conductor: 'Cu', insulation: 'PVC' });
  close(vd2.volts, vd2s.volts / 2, 1e-12);
});

test('voltage drop limits (Table Ζ.52.1) and upstream drop', () => {
  // 1~ lighting, public supply → 3 %; 16 A, 30 m: 1.5 mm² 6.26 %, 2.5 3.76 %, 4 2.35 % → 4 mm²
  const r = sizeAc({ ...base, length: 30, system: '1ph', IB: 16, cosphi: 1, method: 'C', load: 'lighting', device: 'MCB-B', In: 16 });
  assert.equal(r.vd.limit, 3);
  assert.equal(r.sizes.vd, 4);
  assert.equal(r.S, 4);
  assert.deepEqual(r.governing, ['vd']);
  // with 1 % already used upstream, 4 mm² (2.35 %) no longer fits a 3 % budget → 6 mm²
  assert.equal(sizeAc({ ...base, length: 30, system: '1ph', IB: 16, cosphi: 1, method: 'C', load: 'lighting', device: 'MCB-B', In: 16, upstreamVd: 1 }).sizes.vd, 6);
  // legacy ΕΛΟΤ HD 384: 4 %
  assert.equal(sizeAc({ ...base, length: 30, system: '1ph', IB: 16, cosphi: 1, method: 'C', vdBasis: 'legacy', device: 'MCB-B', In: 16 }).vd.limit, 4);
});

/* ── short circuit (4-43) and PE (5-54) ──────────────────────────────────── */

test('TV07: 50 mm² Cu PVC withstands a let-through of 0.75 kA²s (k²S² = 33.06 kA²s)', () => {
  close(kLine('PVC', 'Cu', 50) ** 2 * 50 ** 2 / 1e6, 33.06, 0.005);
  // smallest PVC Cu size for 0.75 kA²s: k²S² ≥ 750 000 → 10 mm² (6 mm² gives 476 100)
  const r = sizeAc({ ...base, system: '3ph', IB: 10, method: 'C', device: 'MCB-C', In: 10, IkMax: 30, I2t: 750000 });
  assert.equal(r.sizes.sc, 10);
});

test('TV12: 13.6 kA for 2.6 s, k 143 → 153.4 mm² → 185 mm²', () => {
  close(adiabaticSize(13600, 2.6, 143), 153.35, 0.01);
  const r = sizeAc({ ...base, system: '3ph', IB: 50, method: 'C', insulation: 'XLPE', device: 'CB', In: 63, IkMax: 13.6, tClear: 2.6 });
  assert.equal(r.sizes.sc, 185);
  assert.equal(r.sc.status, 'ok');
});

test('short circuit is "not checked" without clearing time or I²t, and needs I²t below 0.1 s', () => {
  const r = sizeAc({ ...base, system: '3ph', IB: 10, method: 'C', device: 'MCB-C', In: 10, IkMax: 6 });
  assert.equal(r.sc.status, 'not_checked');
  const r2 = sizeAc({ ...base, system: '3ph', IB: 10, method: 'C', device: 'MCB-C', In: 10, IkMax: 6, tClear: 0.01 });
  assert.equal(r2.sc.status, 'not_checked');
  assert.ok(r2.notes.some(n => n.code === 'sc_need_i2t'));
});

test('TV10 / TV11: adiabatic PE sizes', () => {
  close(adiabaticSize(426, 0.1, 115), 1.171, 0.001);
  close(adiabaticSize(297, 3.8, 115), 5.034, 0.001);
});

test('Table 54.2 PE sizes', () => {
  assert.deepEqual([1.5, 16, 25, 35, 50, 70, 95, 120, 185, 240].map(peSize), [1.5, 16, 16, 16, 25, 35, 50, 70, 95, 120]);
});

/* ── fault loop (4-41) ───────────────────────────────────────────────────── */

test('TN fault loop: Zs = Ze + |(R_L + R_PE) + j·2λ|·L at 70 °C, Zs·Ia ≤ U0', () => {
  // 1~, 2.5 mm² Cu PVC, PE 2.5, 25 m, Ze 0.35 Ω, MCB B20 → Ia 100 A, Zs max 2.3 Ω
  const r = sizeAc({ length: 25, IkMax: 0, system: '1ph', IB: 20, method: 'B1', construction: 'single', device: 'MCB-B', In: 20, earthing: 'TN', Ze: 0.35, rcd: 0 });
  const r70 = 7.41 * (1 + 0.00393 * 50) / 1000;
  close(r.loop.Zs, 0.35 + Math.hypot(2 * r70 * 25, 2 * 0.08e-3 * 25), 1e-12);
  assert.equal(r.loop.ZsMax, 2.3);
  assert.equal(r.loop.ok, true);
  close(rTheta('Cu', 2.5, 70), 7.41 * 1.1965, 1e-12);
  // a long run forces a larger size: 250 m → 2.5 mm² gives 4.78 Ω > 2.3 Ω
  const long = sizeAc({ length: 250, IkMax: 0, system: '1ph', IB: 20, method: 'B1', construction: 'single', device: 'MCB-B', In: 20, earthing: 'TN', Ze: 0.35, rcd: 0, vdBasis: 'custom', vdCustom: 100 });
  assert.ok(long.S > 2.5);
  assert.ok(long.loop.Zs <= 2.3);
  assert.ok(long.governing.includes('loop'));
});

test('TT with RCD: RA·IΔn ≤ 50 V and the ΕΛΟΤ note 5·IΔn (300 mA → 33 Ω)', () => {
  const ok = sizeAc({ ...base, RA: 30, rcd: 0.3, system: '1ph', IB: 10, method: 'C', device: 'MCB-B', In: 10 });
  close(ok.loop.raMaxGr, 33.33, 0.01);
  assert.equal(ok.loop.ok, true);
  const strict = sizeAc({ ...base, RA: 40, rcd: 0.3, system: '1ph', IB: 10, method: 'C', device: 'MCB-B', In: 10 });
  assert.equal(strict.loop.ok, false);
  assert.equal(strict.loop.okStd, true);
  assert.ok(strict.notes.some(n => n.code === 'tt_greek_note_fail'));
});

/* ── PV d.c. ─────────────────────────────────────────────────────────────── */

test('TV13: string Voc at −10 °C (β = −0.107 V/K on 29.4 V) for 17 modules', () => {
  const betaPct = -0.107 / 29.4 * 100;
  close(pvVocMax({ Voc: 29.4, betaVoc: betaPct, Tmin: -10, nModules: 1 }), 33.145, 1e-9);
  close(pvVocMax({ Voc: 29.4, betaVoc: betaPct, Tmin: -10, nModules: 17 }), 17 * 33.145, 1e-9);
});

test('TV15: string protection needed from 3 strings (Isc 8.9 A, reverse rating 15 A)', () => {
  assert.equal(pvStringProtectionNeeded({ Isc: 8.9, strings: 2, ocpr: 15 }), false);
  assert.equal(pvStringProtectionNeeded({ Isc: 8.9, strings: 3, ocpr: 15 }), true);
});

test('TV16: array OCPD range 20.25–38.88 A (3 strings × 5.4 A)', () => {
  const [lo, hi] = pvArrayOcpdRange({ Isc: 5.4, strings: 3 });
  close(lo, 20.25, 1e-9);
  close(hi, 38.88, 1e-9);
});

test('PV string cable: EN 50618 A.3 with the lower temperature factor, d.c. drop at 90 °C', () => {
  const r = sizePv({ Isc: 14, Voc: 49.5, Impp: 13.2, Vmpp: 41.5, betaVoc: -0.25, Tmin: -10, nModules: 18, strings: 2, ocpr: 25, length: 30, ambient: 70, install: 'air', groupN: 1, groupRow: '1', vdLimit: 1 });
  assert.equal(r.ok, true);
  assert.equal(r.fuseNeeded, false);                 // (2−1)·1.25·14 = 17.5 ≤ 25
  close(r.IzReq, 17.5, 1e-9);
  assert.equal(r.kT.value, 0.91);
  assert.equal(r.sThermal, 1.5);                     // 30 A · 0.91 = 27.3 ≥ 17.5
  // drop on 2.5 mm²: 2·30 m·8.21 Ω/km·(1+0.00393·70)·13.2 A / 747 V = 1.110 % > 1 % → 4 mm²
  const r25 = 8.21 * (1 + 0.00393 * 70) / 1000;
  close(100 * 2 * 30 * r25 * 13.2 / 747, 1.110, 0.001);
  assert.equal(r.sVd, 4);
  assert.equal(sizePv({ ambient: 95 }).errors[0], 'pv_temp_range');
});

test('TN with an RCD: the RCD provides disconnection, Zs·IΔn ≤ U0', () => {
  const r = sizeAc({ length: 25, IkMax: 0, system: '1ph', IB: 20, method: 'B1', construction: 'single', device: 'MCB-B', In: 20, earthing: 'TN', Ze: 0.35, rcd: 0.03 });
  assert.equal(r.loop.IaRef, 'IΔn');
  close(r.loop.ZsMax, 230 / 0.03, 1e-9);
  assert.equal(r.loop.ok, true);
});

test('fault-loop size is the smallest size that meets Zs·Ia ≤ U0, not the chosen size', () => {
  // 3~ 32 A in the ground with a 0.4 s / 6 kA short-circuit duty: the short circuit governs (35 mm²);
  // the loop alone is met by a smaller size.
  const r = sizeAc({ length: 40, system: '3phN', IB: 32, method: 'D2', group: { table: 'B52_18', n: 4, clearance: 'nil_touching' }, device: 'MCB-C', In: 40, earthing: 'TN', Ze: 0.3, rcd: 0, IkMax: 6, tClear: 0.4 });
  assert.equal(r.S, 35);
  assert.ok(r.sizes.loop < 35);
  assert.deepEqual(r.governing, ['sc']);
});

/* ── regressions from the independent audit (research/cable-sizing/D-audit) ── */

test('audit C1: TN with Ze left empty is "not checked", never Ze = 0', () => {
  const r = sizeAc({ system: '1ph', IB: 16, device: 'MCB-C', length: 60, method: 'C', earthing: 'TN', rcd: 0, Ze: null, IkMax: 6, I2t: 2e4 });
  assert.equal(r.loop, null);
  assert.ok(r.notes.some(n => n.code === 'loop_need_ze'));
  assert.equal(sizeAc({ system: '1ph', IB: 16, device: 'MCB-C', length: 60, method: 'C', earthing: 'TN', rcd: 0, Ze: 0.8, IkMax: 6, I2t: 2e4 }).S, 6);
});

test('audit C2: B.52.17 row 3 (under a wooden ceiling) gives 0.95 for one circuit, a.c. and PV', () => {
  const a = sizeAc({ system: '1ph', IB: 110.7, device: 'MCB-D', method: 'C', ambient: 35, group: { table: 'B52_17', row: '3', n: 1 } });
  assert.equal(a.kG.value, 0.95);
  assert.equal(a.sizes.thermal, 50);                 // 35 mm²: 138·0.94·0.95 = 123.3 A < 125 A
  assert.equal(sizeAc({ system: '3ph', IB: 23.5, device: 'CB', In: 23.5, method: 'C', group: { table: 'B52_17', row: '3', n: 1 } }).sizes.thermal, 4);
  const pv = sizePv({ Isc: 19.04, Impp: 17.69, strings: 1, ocpr: 20, install: 'adjacent', groupRow: '3', groupN: 1, ambient: 20 });
  assert.equal(pv.kG.value, 0.95);
  assert.equal(pv.sThermal, 2.5);
  // rows whose single-circuit factor is 1 still need no matching method (G is never grouped)
  assert.equal(sizeAc({ system: '3ph', IB: 200, In: 200, device: 'CB', method: 'G', construction: 'single' }).ok, true);
});

test('audit C3: h3 = 45 % sizes like 44.9 % (stricter band)', () => {
  const at = h3 => sizeAc({ system: '3phN', construction: 'multi', method: 'C', IB: 40, device: 'MCB-C', h3 }).sizes.thermal;
  assert.equal(at(45), 16);
  assert.equal(at(44.9), 16);
});

test('audit C4: single-core 3~+N sizes the neutral for the third harmonic', () => {
  const r = sizeAc({ system: '3phN', IB: 100, device: 'gG', method: 'F', construction: 'single', arrangement: 'trefoil', h3: 60, earthing: 'TT', rcd: 0.3, RA: 30, IkMax: 3, I2t: 1e5 });
  assert.ok(r.harm.onNeutral);
  close(r.harm.IN, 180, 1e-9);
  assert.ok(r.Iz >= 180);
});

test('audit C5: PV fuse that breaks the rules, or no admissible fuse, is never "ok"', () => {
  assert.equal(sizePv({ Isc: 14, strings: 3, ocpr: 20, fuse: 25 }).fuseOk, false);
  assert.equal(sizePv({ Isc: 17, strings: 3, ocpr: 15, fuse: 20 }).fuseOk, false);
  assert.equal(sizePv({ Isc: 14, strings: 3, ocpr: 20 }).fuseOk, false);
  const d = sizePv({ Isc: 11, strings: 3, ocpr: 17 });
  assert.equal(d.fuseOk, false);
  assert.ok(d.notes.some(n => n.code === 'pv_fuse_no_rating' && n.level === 'error'));
  assert.equal(sizePv({ Isc: 14, strings: 3, ocpr: 35, fuse: 25 }).fuseOk, true);   // 21 ≤ 25 ≤ 33.6
});

test('audit C6: multicore on A1/B1 and single-core on A2/B2 are rejected', () => {
  assert.deepEqual(sizeAc({ system: '3ph', IB: 330, In: 330, device: 'CB', method: 'B1', construction: 'multi' }).errors, ['method_construction']);
  assert.deepEqual(sizeAc({ system: '3ph', IB: 30, device: 'MCB-C', method: 'A2', construction: 'single' }).errors, ['method_construction']);
  assert.equal(sizeAc({ system: '3ph', IB: 330, In: 330, device: 'CB', method: 'B2', construction: 'multi' }).S, 300);
});

test('audit C7: B.52.21 touching rows need flat formation, trefoil rows need trefoil', () => {
  const g = layout => ({ table: 'B52_21', layout, trays: 1, n: 3 });
  const base3 = { system: '3ph', IB: 225, In: 225, device: 'CB', method: 'F', construction: 'single' };
  assert.deepEqual(sizeAc({ ...base3, arrangement: 'flat', group: g('ladder_trefoil_spaced') }).errors, ['group_layout_formation']);
  assert.deepEqual(sizeAc({ ...base3, arrangement: 'trefoil', group: g('ladder_touching') }).errors, ['group_layout_formation']);
  const ok = sizeAc({ ...base3, arrangement: 'flat', group: g('ladder_touching') });
  assert.equal(ok.kG.value, 0.96);
  assert.equal(ok.S, 95);
});

test('audit M1–M3: loop reactance, per-conductor short circuit, t > 5 s not checked', () => {
  // 185 mm² XLPE, 185 m, Ze 0.01 Ω: R alone passes, |R + jX| does not → 240 mm²
  const r = sizeAc({ system: '3phN', IB: 380, In: 400, device: 'gG', Ia: 2800, method: 'E', insulation: 'XLPE', length: 185, earthing: 'TN', rcd: 0, Ze: 0.01 });
  assert.equal(r.sizes.loop, 240);
  assert.ok(r.governing.includes('loop'));
  // two parallel cables: each conductor alone must withstand I²t
  const p = sizeAc({ system: '3ph', IB: 10, method: 'C', device: 'MCB-C', In: 10, parallel: 2, IkMax: 30, I2t: 750000 });
  assert.equal(p.sizes.sc, 10);
  const long = sizeAc({ system: '3ph', IB: 20, device: 'MCB-C', method: 'C', IkMax: 1, tClear: 10 });
  assert.equal(long.sc.status, 'not_checked');
  // I²t alone is enough
  assert.equal(sizeAc({ system: '3ph', IB: 20, device: 'MCB-C', method: 'C', IkMax: null, I2t: 750000 }).sizes.sc, 10);
});

test('audit M4–M6: downstream OCPD term, adjacent default, β must be negative', () => {
  close(sizePv({ Isc: 10, strings: 2, ocpr: 25, ocpdDown: 32 }).IzReq, 12.5 + 32, 1e-9);
  assert.equal(PV_DEFAULTS.install, 'adjacent');
  assert.deepEqual(sizePv({ Voc: 50, nModules: 28, betaVoc: 0.28, Tmin: -10 }).errors, ['betaVoc']);
});
