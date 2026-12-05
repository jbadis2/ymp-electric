/**
 * Cable sizing engine — LV a.c. circuits and PV d.c. strings.
 *
 * Basis: ΕΛΟΤ 60364:2020+Δ1:2023 (HD 60364-5-52:2011 = IEC 60364-5-52:2009
 * tables, 4-41, 4-43, 5-54) and, for PV, IEC 60364-7-712 / IEC 62548 rules as
 * reported by secondary sources, EN 50618 Table A.3 for H1Z2Z2-K.
 * Every table value comes from data.js (generated from the research JSON).
 *
 * Rules the engine never breaks:
 *  - no interpolation or extrapolation of a table: an intermediate input takes
 *    the next tabulated value on the safe side (higher temperature, higher soil
 *    resistivity, more circuits); a value outside a table is an error;
 *  - a size that a table does not list for the method is skipped, never guessed;
 *  - a check that lacks the data it needs is reported as "not checked", never
 *    as passed;
 *  - every result carries the notes (confidence, conflicts) of the data it used.
 *
 * Pure functions, no DOM. Messages are codes; the interface translates them.
 */
import { DATA } from './data.js?v=__BUILD__';

export const SIZES = [1.5, 2.5, 4, 6, 10, 16, 25, 35, 50, 70, 95, 120, 150, 185, 240, 300, 400, 500, 630];
export const U0 = 230;                      // V, line to neutral (230/400 V network)
export const MCB_RATINGS = [6, 10, 13, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125];
export const FUSE_RATINGS = [2, 4, 6, 10, 16, 20, 25, 32, 35, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630];
export const METHODS = ['A1', 'A2', 'B1', 'B2', 'C', 'D1', 'D2', 'E', 'F', 'G'];
/** Max normal conductor temperature by insulation (°C). */
export const THETA_MAX = { PVC: 70, XLPE: 90 };
/** Minimum cross-section of fixed wiring for power and lighting circuits (Table 52.2). */
export const MIN_SIZE = { Cu: 1.5, Al: 16 };

const sizeKey = (s) => String(s);
const roundUpKey = (keys, value) => keys.map(Number).sort((a, b) => a - b).find(k => k >= value - 1e-9);

/* ─────────────────────────── table look-ups ─────────────────────────── */

/** Ampacity table and column for a method. Returns { table, column } or an error code. */
export function ampacityColumn({ method, insulation, conductor, loaded, construction, arrangement }) {
  const ins = insulation === 'PVC' ? 'PVC' : 'XLPE';
  if (['A1', 'A2', 'B1', 'B2', 'C', 'D1', 'D2'].includes(method)) {
    // A1/B1: single-core (insulated conductors); A2/B2: multicore cable.
    if ((method === 'A1' || method === 'B1') && construction === 'multi') return { error: 'method_construction' };
    if ((method === 'A2' || method === 'B2') && construction === 'single') return { error: 'method_construction' };
    const id = { PVC: { 2: 'B52_2', 3: 'B52_4' }, XLPE: { 2: 'B52_3', 3: 'B52_5' } }[ins][loaded];
    return { table: id, column: method };
  }
  const id = { PVC: { Cu: 'B52_10', Al: 'B52_11' }, XLPE: { Cu: 'B52_12', Al: 'B52_13' } }[ins][conductor];
  if (method === 'E') {
    if (construction !== 'multi') return { error: 'methodE_multicore' };
    return { table: id, column: loaded === 2 ? 'E_multicore_2loaded' : 'E_multicore_3loaded' };
  }
  if (construction !== 'single') return { error: 'methodFG_single' };
  if (method === 'F') {
    if (loaded === 2) return { table: id, column: 'F_singlecore_2loaded_touching' };
    return { table: id, column: arrangement === 'flat' ? 'F_singlecore_3loaded_flat_touching' : 'F_singlecore_3loaded_trefoil' };
  }
  if (method === 'G') {
    if (loaded === 2) return { error: 'methodG_2loaded' };
    return { table: id, column: arrangement === 'vertical' ? 'G_singlecore_3loaded_flat_spaced_vertical' : 'G_singlecore_3loaded_flat_spaced_horizontal' };
  }
  return { error: 'method' };
}

/** Tabulated current I0 (A) or null when the table gives no value. */
export function tabulatedCurrent(sel, conductor, size) {
  const tb = DATA.ampacity[sel.table];
  const row = tb?.data?.[conductor]?.[sizeKey(size)];
  const v = row ? row[sel.column] : null;
  return Number.isFinite(v) ? v : null;
}

/** Temperature factor: air (B.52.14) or ground (B.52.15). Next higher tabulated temperature. */
export function temperatureFactor({ buried, insulation, temp }) {
  const t = buried ? DATA.kGround : DATA.kAir;
  const keys = Object.keys(t.data);
  const ins = insulation === 'PVC' ? 'PVC' : 'XLPE';
  const min = Math.min(...keys.map(Number));
  const key = temp <= min ? min : roundUpKey(keys, temp);
  if (key == null) return { error: 'temp_range' };
  const f = t.data[String(key)][ins];
  if (f == null) return { error: 'temp_insulation' };
  return { value: f, ref: `${t.table} (${key} °C)`, usedTemp: key, rounded: key !== temp };
}

/** Soil thermal resistivity factor (B.52.16): next higher tabulated resistivity. */
export function soilFactor({ method, rho }) {
  const t = DATA.kSoil;
  const idx = t.rho.findIndex(r => r >= rho - 1e-9);
  if (idx < 0) return { error: 'soil_range' };
  const row = method === 'D1' ? t.D1 : t.D2;
  return { value: row[idx], ref: `${t.table} (${t.rho[idx]} K·m/W)`, usedRho: t.rho[idx], rounded: t.rho[idx] !== rho };
}

/**
 * Grouping factor.
 *   air / enclosed (A–C, E, F):  { table:'B52_17', row:'1'..'5', n }
 *   buried direct (D2):          { table:'B52_18', n, clearance }
 *   buried ducts (D1):           { table:'B52_19', n, clearance }   (construction picks multicore/single-core rows)
 *   trays (E):                   { table:'B52_20', layout, trays, n }
 *   trays (F):                   { table:'B52_21', layout, trays, n }
 */
export function groupingFactor(g, { method, construction, arrangement, loaded = 3 }) {
  const n = g?.n ?? 1;
  if (!(n >= 1) || !Number.isInteger(n)) return { error: 'group_n' };
  if (n === 1 && (g.table === 'B52_18' || g.table === 'B52_19' || !g.table)) {
    return { value: 1, ref: '—' };
  }
  if (g.table === 'B52_17') {
    const t = DATA.g17;
    const rowKey = Object.keys(t.rows).find(k => k.startsWith(`${g.row}_`));
    if (!rowKey) return { error: 'group_row' };
    const allowed = { 1: ['A1', 'A2', 'B1', 'B2', 'C', 'E', 'F'], 2: ['C'], 3: ['C'], 4: ['E', 'F'], 5: ['E', 'F'] }[g.row];
    const row = t.rows[rowKey];
    if (!allowed.includes(method)) {
      // A single circuit that is not grouped needs no row (method G, D…), unless the row itself reduces.
      if (n === 1 && row[0] === 1) return { value: 1, ref: '—' };
      return { error: 'group_row_method' };
    }
    if (n === 1 && row[0] === 1) return { value: 1, ref: '—' };
    let idx = t.n.findIndex(v => v >= n);
    if (idx < 0) return { error: 'group_n_range' };
    let value = row[idx];
    if (value == null) {           // rows 2–5: no further reduction beyond 9 circuits
      idx = t.n.indexOf(9);
      value = row[idx];
    }
    return { value, ref: `${t.table} row ${g.row} (${t.n[idx]})`, rounded: t.n[idx] !== n };
  }
  if (g.table === 'B52_18') {
    if (method !== 'D2') return { error: 'group_row_method' };
    const t = DATA.g18;
    const keys = Object.keys(t.data).map(Number);
    const key = roundUpKey(keys, n);
    if (key == null) return { error: 'group_n_range' };
    const ci = t.clearance.indexOf(g.clearance);
    if (ci < 0) return { error: 'group_clearance' };
    const value = t.data[String(key)][ci];
    const conflict = key === 16 && g.clearance === '0.5m';
    return { value, ref: `${t.table} (${key}, ${g.clearance})`, rounded: key !== n, conflict };
  }
  if (g.table === 'B52_19') {
    if (method !== 'D1') return { error: 'group_row_method' };
    const t = DATA.g19;
    const tab = construction === 'single' ? t.singlecore : t.multicore;
    const keys = Object.keys(tab).map(Number);
    const key = roundUpKey(keys, n);
    if (key == null) return { error: 'group_n_range' };
    const ci = t.clearance.indexOf(g.clearance);
    if (ci < 0) return { error: 'group_clearance' };
    return { value: tab[String(key)][ci], ref: `${t.table} ${construction === 'single' ? 'B' : 'A'} (${key}, ${g.clearance})`, rounded: key !== n, singleSource: key >= 7 };
  }
  if (g.table === 'B52_20' || g.table === 'B52_21') {
    const t = g.table === 'B52_20' ? DATA.g20 : DATA.g21;
    if (g.table === 'B52_20' && method !== 'E') return { error: 'group_row_method' };
    if (g.table === 'B52_21' && method !== 'F') return { error: 'group_row_method' };
    const layout = t.data[g.layout];
    if (!layout) return { error: 'group_layout' };
    if (g.table === 'B52_21') {
      // Touching rows go with the flat-touching ampacity, trefoil rows with the trefoil one (three-phase only).
      const want = g.layout.includes('trefoil') ? 'trefoil' : 'flat';
      if (loaded !== 3 || arrangement !== want) return { error: 'group_layout_formation' };
    }
    const trayKey = roundUpKey(Object.keys(layout), g.trays ?? 1);
    if (trayKey == null) return { error: 'group_trays_range' };
    const idx = t.n.findIndex(v => v >= n);
    if (idx < 0) return { error: 'group_n_range' };
    const value = layout[String(trayKey)][idx];
    if (value == null) return { error: 'group_n_range' };
    const singleSource = g.table === 'B52_20' && (trayKey === 6 || g.layout.startsWith('unperforated'));
    return { value, ref: `${t.table} ${g.layout} (${trayKey} tray, ${t.n[idx]})`, rounded: t.n[idx] !== n || trayKey !== (g.trays ?? 1), singleSource };
  }
  return { error: 'group_row' };
}

/** Third-harmonic handling (Annex E, Table E.52.1). Band edges take the stricter band. */
export function harmonics({ h3, IB, applies }) {
  if (!applies || !(h3 > 0)) return { factor: 1, sizingCurrent: IB, onNeutral: false, band: '0-15' };
  if (h3 < 15) return { factor: 1, sizingCurrent: IB, onNeutral: false, band: '0-15' };
  if (h3 <= 33) return { factor: 0.86, sizingCurrent: IB, onNeutral: false, band: '15-33' };
  const IN = 3 * (h3 / 100) * IB;
  if (h3 <= 45) return { factor: 0.86, sizingCurrent: IN, onNeutral: true, band: '33-45', IN };
  return { factor: 1, sizingCurrent: IN, onNeutral: true, band: '>45', IN };
}

/** Conventional tripping current I2 for the overload check (433.1). */
export function conventionalI2(device, In) {
  if (device.startsWith('MCB')) return 1.45 * In;
  if (device === 'CB') return 1.3 * In;
  if (device === 'gG') return (In <= 4 ? 2.1 : In < 16 ? 1.9 : 1.6) * In;
  return NaN;
}

/** Short-circuit k (Table 43A) for line conductors. */
export function kLine(insulation, conductor, size) {
  const rows = DATA.k43A.rows;
  const row = insulation === 'PVC'
    ? rows.find(r => r.insulation.startsWith(size > 300 ? 'PVC, S >' : 'PVC, S <='))
    : rows.find(r => r.insulation.startsWith('EPR/XLPE'));
  return row?.[conductor] ?? null;
}

/** Max DC resistance at 20 °C (Ω/km), IEC 60228 class 2 (or class 5 tinned Cu). */
export function r20(conductor, size, cls = 2) {
  if (cls === 5) {
    const row = DATA.r20.class5.find(r => r.size === size);
    return row ? row.CuTinned : null;
  }
  const row = DATA.r20.class2.find(r => r.size === size);
  return row ? row[conductor] ?? null : null;
}

/** Resistance at θ (Ω/km): R20·(1 + α20·(θ − 20)). */
export function rTheta(conductor, size, theta, cls = 2) {
  const r = r20(conductor, size, cls);
  if (r == null) return null;
  return r * (1 + DATA.r20.alpha[cls === 5 ? 'Cu' : conductor] * (theta - 20));
}

/** Adiabatic minimum cross-section S = √(I²t)/k (mm², not rounded), valid for t ≤ 5 s. */
export function adiabaticSize(I, t, k) {
  return Math.sqrt(I * I * t) / k;
}

/** Table 54.2 simplified PE size (same material as the line conductor). */
export function peSize(S) {
  const raw = S <= 16 ? S : S <= 35 ? 16 : S / 2;
  return SIZES.find(s => s >= raw - 1e-9);
}

/** Maximum disconnection time (Table 41.1, U0 = 230 V a.c.) and scope (411.3.2.2, AMD1 scope). */
export function maxDisconnection({ earthing, finalCircuit, In, sockets }) {
  const inScope = finalCircuit && (sockets ? In <= 63 : In <= 32);
  const row = DATA.disconnection.rows.find(r => r.U0_V === '120 < U0 <= 230');
  if (inScope) return { t: earthing === 'TT' ? row.TT_ac : row.TN_ac, table: true };
  return { t: earthing === 'TT' ? DATA.disconnection.other.TT : DATA.disconnection.other.TN, table: false };
}

/** Voltage-drop limit (Table Ζ.52.1 / G.52.1) or the legacy 4 % of ΕΛΟΤ HD 384. */
export function voltageDropLimit({ vdBasis, supply, load, custom }) {
  if (vdBasis === 'custom') return custom;
  if (vdBasis === 'legacy') return DATA.voltageDrop.legacyPct;
  const l = DATA.voltageDrop.limits[supply === 'private' ? 'B_supplied_from_private_LV_supply' : 'A_supplied_from_public_LV_network'];
  return load === 'lighting' ? l.lighting : l.other_uses;
}

/**
 * Voltage drop in % of U0 (Annex G): u = b·(ρ1·L/S·cosφ + λ·L·sinφ)·IB.
 * rMode 'annexG' uses ρ1 (1.25·ρ20); 'r228' uses IEC 60228 R at the max conductor temperature.
 */
export function voltageDrop({ system, IB, L, S, cosphi, conductor, insulation, parallel = 1, rMode = 'annexG' }) {
  const b = system === '1ph' ? 2 : 1;
  const sinphi = Math.sqrt(Math.max(0, 1 - cosphi * cosphi));
  let rPerM;                                                    // Ω/m per conductor
  if (rMode === 'r228') {
    const r = rTheta(conductor, S, THETA_MAX[insulation]);
    if (r == null) return { error: 'r228_missing' };
    rPerM = r / 1000;
  } else {
    rPerM = DATA.voltageDrop.rho1[conductor] / S;
  }
  const x = DATA.voltageDrop.lambda / 1000;                    // Ω/m
  const u = b * (rPerM / parallel * L * cosphi + x / parallel * L * sinphi) * IB;
  return { volts: u, pct: 100 * u / U0 };
}

/* ─────────────────────────── a.c. circuit ─────────────────────────── */

export const AC_DEFAULTS = {
  system: '3phN', IB: 32, cosphi: 0.9, length: 40,
  conductor: 'Cu', insulation: 'PVC', construction: 'multi', method: 'C', arrangement: 'trefoil',
  ambient: 30, groundTemp: 20, soilRho: 2.5,
  group: { table: 'B52_17', row: '1', n: 1, clearance: 'nil_touching', layout: 'perforated_horizontal_touching', trays: 1 },
  h3: 0, parallel: 1,
  device: 'MCB-C', In: null,
  earthing: 'TT', Ze: 0.3, RA: 30, rcd: 0.03, finalCircuit: true, sockets: false, Ia: null,
  IkMax: 6, tClear: null, I2t: null,
  vdBasis: 'elot', supply: 'public', load: 'other', vdCustom: 5, upstreamVd: 0, rMode: 'annexG',
};

/** Design current from power: P in kW. */
export function designCurrent({ system, P, cosphi }) {
  if (!(P > 0) || !(cosphi > 0 && cosphi <= 1)) return NaN;
  return system === '1ph' ? P * 1000 / (U0 * cosphi) : P * 1000 / (Math.sqrt(3) * 400 * cosphi);
}

function deviceRatings(device) {
  return device === 'gG' ? FUSE_RATINGS : device.startsWith('MCB') ? MCB_RATINGS : null;
}

/** Instantaneous / disconnection current Ia for the fault-loop check. */
function faultTripCurrent(device, In, Ia) {
  if (device === 'MCB-B') return { Ia: 5 * In, ref: '5·In (B)' };
  if (device === 'MCB-C') return { Ia: 10 * In, ref: '10·In (C)' };
  if (device === 'MCB-D') return { Ia: 20 * In, ref: '20·In (D)' };
  if (Ia > 0) return { Ia, ref: 'user' };
  return { Ia: null };
}

/**
 * Size an a.c. circuit. Returns every criterion with its minimum size, the
 * chosen size and the checks at that size.
 */
export function sizeAc(raw) {
  const p = { ...AC_DEFAULTS, ...raw, group: { ...AC_DEFAULTS.group, ...(raw.group || {}) } };
  for (const k of ['In', 'Ia', 'Ze', 'RA', 'rcd', 'IkMax', 'tClear', 'I2t', 'h3', 'upstreamVd']) if (!Number.isFinite(p[k])) p[k] = null;
  const notes = [];
  const errors = [];
  const note = (code, params = {}, level = 'warn') => notes.push({ code, params, level });

  if (!(p.IB > 0)) errors.push('IB');
  if (!(p.length > 0)) errors.push('length');
  if (!(p.cosphi > 0 && p.cosphi <= 1)) errors.push('cosphi');
  if (!(Number.isInteger(p.parallel) && p.parallel >= 1)) errors.push('parallel');
  if (errors.length) return { ok: false, errors, notes };

  const buried = p.method === 'D1' || p.method === 'D2';
  const loaded = p.system === '1ph' ? 2 : 3;
  const sel = ampacityColumn({ ...p, loaded });
  if (sel.error) return { ok: false, errors: [sel.error], notes };

  // Correction factors.
  const kT = temperatureFactor({ buried, insulation: p.insulation, temp: buried ? p.groundTemp : p.ambient });
  if (kT.error) return { ok: false, errors: [kT.error], notes };
  if (kT.rounded) note('temp_rounded', { used: kT.usedTemp }, 'info');
  let kS = { value: 1, ref: '—' };
  if (buried) {
    kS = soilFactor({ method: p.method, rho: p.soilRho });
    if (kS.error) return { ok: false, errors: [kS.error], notes };
    if (kS.rounded) note('soil_rounded', { used: kS.usedRho }, 'info');
  }
  // Parallel conductors count as separate circuits in the group (523.7 / B.52.18 note).
  const gIn = { ...p.group, n: (p.group.n || 1) * p.parallel };
  if (p.parallel > 1 && (!p.group.table || (p.group.n || 1) === 1)) {
    gIn.table = buried ? (p.method === 'D1' ? 'B52_19' : 'B52_18') : (p.group.table || 'B52_17');
  }
  const kG = groupingFactor(gIn, { ...p, loaded });
  if (kG.error) return { ok: false, errors: [kG.error], notes };
  if (kG.rounded) note('group_rounded', {}, 'info');
  if (kG.conflict) note('b5218_conflict', {}, 'warn');
  if (kG.singleSource) note('group_single_source', { ref: kG.ref }, 'warn');

  const harmApplies = p.system === '3phN';
  const harm = harmonics({ h3: p.h3, IB: p.IB, applies: harmApplies });
  if (harm.onNeutral) note('harm_neutral', { IN: harm.IN }, 'warn');

  const kTotal = kT.value * kS.value * kG.value * harm.factor;
  const perConductor = (I) => I / p.parallel;

  // Protective device.
  let In = p.In;
  if (p.device === 'CB') {
    if (!(In > 0)) return { ok: false, errors: ['In'], notes };
  } else if (!(In > 0)) {
    In = deviceRatings(p.device).find(r => r >= p.IB - 1e-9);
    if (In == null) return { ok: false, errors: ['In_range'], notes };
    note('In_auto', { In }, 'info');
  }
  if (In < p.IB - 1e-9) return { ok: false, errors: ['In_below_IB'], notes };
  const I2 = conventionalI2(p.device, In);

  // Thermal criterion (incl. overload coordination).
  const thermalRows = [];
  let sThermal = null;
  for (const S of SIZES) {
    const I0 = tabulatedCurrent(sel, p.conductor, S);
    if (I0 == null) continue;
    const Iz = I0 * kTotal * p.parallel;
    const okLoad = perConductor(harm.sizingCurrent) <= I0 * kTotal + 1e-9;
    const okIn = In <= Iz + 1e-9;
    const okI2 = I2 <= 1.45 * Iz + 1e-9;
    thermalRows.push({ S, I0, Iz, ok: okLoad && okIn && okI2 });
    if (sThermal == null && okLoad && okIn && okI2) sThermal = S;
  }
  if (sThermal == null) return { ok: false, errors: ['no_size_thermal'], notes };

  // Minimum size (Table 52.2).
  const sMin = MIN_SIZE[p.conductor];
  if (p.conductor === 'Al') note('al_min_unverified', {}, 'warn');

  // Voltage drop.
  const vdLimit = voltageDropLimit({ vdBasis: p.vdBasis, supply: p.supply, load: p.load, custom: p.vdCustom });
  if (p.vdBasis === 'legacy') note('vd_legacy', {}, 'warn');
  if (p.rMode === 'annexG') note('rho1_unverified', {}, 'info');
  let sVd = null;
  for (const S of SIZES) {
    if (tabulatedCurrent(sel, p.conductor, S) == null) continue;
    const vd = voltageDrop({ system: p.system, IB: p.IB, L: p.length, S, cosphi: p.cosphi, conductor: p.conductor, insulation: p.insulation, parallel: p.parallel, rMode: p.rMode });
    if (vd.error) continue;
    if ((p.upstreamVd || 0) + vd.pct <= vdLimit + 1e-9) { sVd = S; break; }
  }
  if (sVd == null) note('no_size_vd', {}, 'error');

  // Short-circuit withstand at the origin (434.5.2 / 4-43).
  let sSc = null;
  let scStatus = 'not_checked';
  // Each parallel conductor is checked alone: a fault on one of them is fed from both ends.
  const Ik = (p.IkMax || 0) * 1000;                    // A
  const scEnergy = p.I2t > 0 ? p.I2t : Ik > 0 && p.tClear > 0 ? Ik * Ik * p.tClear : null;
  if (scEnergy == null) note('sc_not_checked', {}, 'warn');
  else if (!(p.I2t > 0) && p.tClear < 0.1) note('sc_need_i2t', {}, 'warn');
  else if (!(p.I2t > 0) && p.tClear > 5) note('sc_t_over5', {}, 'warn');
  else {
    for (const S of SIZES) {
      if (tabulatedCurrent(sel, p.conductor, S) == null) continue;
      const k = kLine(p.insulation, p.conductor, S);
      if (k * k * S * S >= scEnergy - 1e-6) { sSc = S; break; }
    }
    scStatus = sSc == null ? 'fail' : 'ok';
  }

  // Candidate size = largest of the criteria; then fault-loop check (may push it up).
  const candidates = [sThermal, sMin, sVd ?? sThermal, sSc ?? 0];
  let S = Math.max(...candidates);
  if (!SIZES.includes(S)) S = SIZES.find(s => s >= S);
  while (S != null && tabulatedCurrent(sel, p.conductor, S) == null) S = SIZES[SIZES.indexOf(S) + 1];
  if (S == null) return { ok: false, errors: ['no_size_thermal'], notes };

  // Fault loop / automatic disconnection (411).
  const tmax = maxDisconnection({ earthing: p.earthing, finalCircuit: p.finalCircuit, In, sockets: p.sockets });
  function loopAt(Sx) {
    const Spe = peSize(Sx);
    const theta = THETA_MAX[p.insulation];
    const rL = rTheta(p.conductor, Sx, theta);
    const rPE = rTheta(p.conductor, Spe, theta);
    if (rL == null || rPE == null) return null;
    const R = (rL + rPE) / p.parallel * p.length / 1000;                    // Ω
    const X = 2 * DATA.voltageDrop.lambda / 1000 / p.parallel * p.length;   // Ω
    return { Spe, R, X, Zcable: Math.hypot(R, X) };
  }
  let loop = null;
  let sLoop = null;
  const trip = faultTripCurrent(p.device, In, p.Ia);
  if (p.earthing === 'TN') {
    // 411.4.4: Zs·Ia ≤ U0. An RCD may provide the disconnection (411.4.5): Ia = IΔn.
    const useRcd = p.rcd > 0;
    const Ia = useRcd ? p.rcd : trip.Ia;
    const IaRef = useRcd ? 'IΔn' : trip.ref;
    if (Ia == null) note('loop_need_ia', {}, 'warn');
    else if (!(Number.isFinite(p.Ze) && p.Ze >= 0)) note('loop_need_ze', {}, 'warn');
    else {
      const at = (Sx) => {
        const l = loopAt(Sx);
        if (!l) return null;
        const Zs = p.Ze + l.Zcable;
        return { ...l, Zs, Ia, IaRef, ZsMax: U0 / Ia, ok: Zs * Ia <= U0 + 1e-9 };
      };
      for (const Sx of SIZES) {                       // smallest size that meets the loop condition
        if (tabulatedCurrent(sel, p.conductor, Sx) == null) continue;
        const l = at(Sx);
        if (l?.ok) { sLoop = Sx; break; }
      }
      if (sLoop == null) note('loop_fail', {}, 'error');
      if (sLoop != null && sLoop > S) S = sLoop;
      loop = at(S);
    }
  } else {
    // TT: with an RCD the condition does not depend on the cable size.
    if (p.rcd > 0) {
      const raMaxStd = 50 / p.rcd;
      const raMaxGr = 50 / (5 * p.rcd);                      // ΕΛΟΤ 60364 national note (5·IΔn)
      loop = { RA: p.RA, rcd: p.rcd, raMaxStd, raMaxGr, ok: p.RA <= raMaxGr + 1e-9, okStd: p.RA <= raMaxStd + 1e-9 };
      if (!(p.RA > 0)) { note('loop_need_ra', {}, 'warn'); loop = null; }
      else if (!loop.ok) note(loop.okStd ? 'tt_greek_note_fail' : 'tt_fail', {}, 'error');
    } else {
      note('tt_no_rcd', {}, 'warn');
    }
  }

  // Final checks at the chosen size.
  const I0 = tabulatedCurrent(sel, p.conductor, S);
  const Iz = I0 * kTotal * p.parallel;
  const vd = voltageDrop({ system: p.system, IB: p.IB, L: p.length, S, cosphi: p.cosphi, conductor: p.conductor, insulation: p.insulation, parallel: p.parallel, rMode: p.rMode });
  const vdTotal = (p.upstreamVd || 0) + (vd.pct ?? NaN);
  const Spe = peSize(S);
  const neutral = p.system === '3phN' ? S : p.system === '1ph' ? S : null;
  if (p.system === '3phN' && S > (p.conductor === 'Cu' ? 16 : 25)) note('neutral_full', {}, 'info');
  if (p.parallel > 1) note('parallel_rules', {}, 'warn');
  if (p.earthing === 'TN') note('tn_private_only', {}, 'info');
  if (!tmax.table) note('tmax_other', { t: tmax.t }, 'info');

  const governing = [];
  if (S === sThermal) governing.push('thermal');
  if (S === sVd) governing.push('vd');
  if (sSc != null && S === sSc) governing.push('sc');
  if (S === sMin && sThermal < sMin) governing.push('min');
  if (sLoop != null && S === sLoop && sLoop > Math.max(...candidates)) governing.push('loop');

  return {
    ok: true,
    S, parallel: p.parallel, Spe, neutral, loaded, In, I2,
    method: p.method, table: DATA.ampacity[sel.table].table, column: sel.column,
    I0, Iz, kT, kS, kG, harm, kTotal,
    sizes: { thermal: sThermal, vd: sVd, sc: sSc, min: sMin, loop: sLoop },
    thermalRows,
    vd: { pct: vd.pct, volts: vd.volts, total: vdTotal, limit: vdLimit, ok: vdTotal <= vdLimit + 1e-9 },
    sc: { status: scStatus, k: kLine(p.insulation, p.conductor, S), Ik, energy: scEnergy },
    loop, tmax,
    checks: {
      overload: { ok: p.IB <= In && In <= Iz + 1e-9 && I2 <= 1.45 * Iz + 1e-9 },
    },
    governing,
    notes,
  };
}

/* ─────────────────────────── PV d.c. string ─────────────────────────── */

export const PV_DEFAULTS = {
  Isc: 14, Voc: 49.5, Impp: 13.2, Vmpp: 41.5, betaVoc: -0.25, Tmin: -10, nModules: 18,
  strings: 2, ocpr: 25, fuse: null, ocpdDown: null, length: 30, ambient: 70, install: 'adjacent',
  groupN: 1, groupRow: '1', vdLimit: 1, theta: 90,
};
export const PV_FUSE_RATINGS = [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 16, 20, 25, 30, 32, 40];
export const PV_CABLE_UDC = 1500;               // V d.c., H1Z2Z2-K (EN 50618)

/** PV ambient factor (EN 50618 A.4, lower TÜV set): next higher tabulated ambient. */
export function pvTempFactor(ambient) {
  const f = DATA.pv.tempFactors;
  if (ambient <= 60) return { value: 1, used: 60 };
  if (ambient > 90) return { error: 'pv_temp_range' };           // rated ambient −40…+90 °C
  const row = f.find(r => (r.ambient_C ?? r.ambient_C_up_to) >= ambient - 1e-9);
  if (!row) return { error: 'pv_temp_range' };
  return { value: row.f, used: row.ambient_C ?? row.ambient_C_up_to };
}

/** String protection is needed when the reverse current from the other strings exceeds the module rating. */
export function pvStringProtectionNeeded({ Isc, strings, ocpr }) {
  return (strings - 1) * 1.25 * Isc > ocpr + 1e-9;
}

/** Array / sub-array OCPD range: 1.25·Isc_array ≤ In ≤ 2.4·Isc_array (secondary sources). */
export function pvArrayOcpdRange({ Isc, strings }) {
  return [1.25 * Isc * strings, 2.4 * Isc * strings];
}

/** Max string open-circuit voltage at Tmin with βVoc in %/K (negative). */
export function pvVocMax({ Voc, betaVoc, Tmin, nModules }) {
  return nModules * Voc * (1 + (betaVoc / 100) * (Tmin - 25));
}

export function sizePv(raw) {
  const p = { ...PV_DEFAULTS, ...raw };
  const notes = [];
  const note = (code, params = {}, level = 'warn') => notes.push({ code, params, level });
  const errors = [];
  for (const f of ['Isc', 'Voc', 'Impp', 'Vmpp', 'nModules', 'strings', 'length']) if (!(p[f] > 0)) errors.push(f);
  if (!Number.isInteger(p.nModules)) errors.push('nModules');
  if (!Number.isInteger(p.strings)) errors.push('strings');
  if (!(p.betaVoc < 0)) errors.push('betaVoc');                  // Voc falls as the temperature rises
  if (errors.length) return { ok: false, errors, notes };

  // Max open-circuit voltage at Tmin.
  const vocMax = pvVocMax(p);
  const vocOk = vocMax <= PV_CABLE_UDC + 1e-9;

  // String overcurrent protection (IEC 60364-7-712 / IEC 62548, secondary sources).
  const IscMax = 1.25 * p.Isc;
  const reverse = (p.strings - 1) * IscMax;
  const fuseNeeded = p.ocpr > 0 ? pvStringProtectionNeeded(p) : null;
  if (!(p.ocpr > 0)) note('pv_need_ocpr', {}, 'warn');
  const fuseMin = 1.5 * p.Isc;
  const fuseMax = Math.min(2.4 * p.Isc, p.ocpr > 0 ? p.ocpr : Infinity);
  const fuseRange = fuseMin <= fuseMax + 1e-9 ? [fuseMin, fuseMax] : null;
  const fuseSuggest = fuseRange ? PV_FUSE_RATINGS.find(r => r >= fuseMin - 1e-9 && r <= fuseMax + 1e-9) ?? null : null;
  const fuse = p.fuse > 0 ? p.fuse : (fuseNeeded ? fuseSuggest : null);
  // A given fuse must lie in 1.5·Isc … min(2.4·Isc, module max series fuse); a needed fuse must exist.
  let fuseOk = true;
  if (p.fuse > 0) fuseOk = p.fuse >= fuseMin - 1e-9 && p.fuse <= fuseMax + 1e-9;
  if (fuseNeeded && fuse == null) fuseOk = false;
  if (fuseNeeded && !fuseRange) note('pv_fuse_no_range', {}, 'error');
  else if (fuseNeeded && fuse == null) note('pv_fuse_no_rating', {}, 'error');
  if (!fuseOk && p.fuse > 0) note('pv_fuse_out_of_range', {}, 'error');
  note('pv_rules_secondary', {}, 'info');

  // Required current-carrying capacity of the string cable.
  // Without string fuses: 1.25·Isc·(Np − 1) plus the In of the nearest downstream OCPD (if any).
  const down = Number.isFinite(p.ocpdDown) && p.ocpdDown > 0 ? p.ocpdDown : 0;
  const IzReq = fuse > 0 ? Math.max(fuse, IscMax) : Math.max(IscMax, IscMax * (p.strings - 1) + down);

  const kT = pvTempFactor(p.ambient);
  if (kT.error) return { ok: false, errors: [kT.error], notes };
  if (p.ambient > 60) note('pv_temp_conflict', {}, 'warn');
  let kG = { value: 1, ref: '—' };
  if (p.groupN >= 1) {
    kG = groupingFactor({ table: 'B52_17', row: p.groupRow, n: p.groupN }, { method: p.groupRow === '1' ? 'C' : p.groupRow <= '3' ? 'C' : 'E' });
    if (kG.error) return { ok: false, errors: [kG.error], notes };
  }
  const col = p.install === 'surface' ? 'surface' : p.install === 'adjacent' ? 'adjacent' : 'air';
  let S = null; let I0 = null;
  for (const row of DATA.pv.rows) {
    if (row[col] * kT.value * kG.value >= IzReq - 1e-9) { S = row.size; I0 = row[col]; break; }
  }
  if (S == null) return { ok: false, errors: ['no_size_thermal'], notes };

  // d.c. voltage drop (two conductors), class 5 tinned Cu at θ.
  let sVd = null; let vdPct = null;
  const Vstring = p.nModules * p.Vmpp;
  for (const row of DATA.pv.rows) {
    if (row.size < S) continue;
    const r = rTheta('Cu', row.size, p.theta, 5);
    if (r == null) continue;
    const pct = 100 * (2 * p.length * (r / 1000) * p.Impp) / Vstring;
    if (pct <= p.vdLimit + 1e-9) { sVd = row.size; vdPct = pct; break; }
  }
  note('pv_vd_guidance', {}, 'info');
  const Sfinal = sVd ?? null;
  if (Sfinal == null) note('no_size_vd', {}, 'error');
  const finalRow = DATA.pv.rows.find(r => r.size === (Sfinal ?? S));
  return {
    ok: true,
    S: Sfinal ?? S, sThermal: S, sVd,
    vocMax, vocOk, IscMax, reverse, fuseNeeded, fuseRange, fuseSuggest, fuse, fuseOk,
    IzReq, I0: finalRow[col], Iz: finalRow[col] * kT.value * kG.value, kT, kG,
    vdPct: Sfinal != null ? vdPct : null, Vstring,
    notes,
  };
}
