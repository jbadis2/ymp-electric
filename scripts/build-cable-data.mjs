/**
 * Builds assets/js/tools/cables/data.js from the research JSON files.
 *
 * The cable tool never types a table value by hand: every number comes from
 * the research folder (PV_Work/research/cable-sizing), where each table has
 * its sources and a confidence tag. Run after the research data changes:
 *
 *   node scripts/build-cable-data.mjs [path-to-research/cable-sizing]
 *
 * tests/cables-data.test.mjs re-reads the same files (when present) and
 * checks that data.js still matches them value for value.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const RESEARCH = resolve(process.argv[2] || join(here, '..', '..', 'research', 'cable-sizing'));
const OUT = join(here, '..', 'assets', 'js', 'tools', 'cables', 'data.js');

const read = (rel) => JSON.parse(readFileSync(join(RESEARCH, rel), 'utf8'));
const A = (f) => read(join('A-lv-installations', 'data', f));
const B = (f) => read(join('B-pv-cables-greece', 'data', f));

/** Convert {size: [..]} rows into {size: {col: value}} for named columns. */
function byColumn(columns, rows) {
  const out = {};
  for (const [size, values] of Object.entries(rows)) {
    out[size] = Object.fromEntries(columns.map((c, i) => [c, values[i] ?? null]));
  }
  return out;
}

export function buildData() {
  const amp = A('ampacity_B52.json');
  const ampacity = {};
  for (const tb of amp.tables) {
    const key = tb.table.replace('B.52.', 'B52_');
    ampacity[key] = {
      table: tb.table,
      insulation: tb.insulation.startsWith('PVC') ? 'PVC' : 'XLPE',
      loaded: tb.loaded_conductors ?? null,
      columns: tb.columns,
      data: Object.fromEntries(Object.entries(tb.data).map(([mat, rows]) => [mat, byColumn(tb.columns, rows)])),
      confidence: tb.confidence,
    };
  }

  const air = A('correction_ambient_air_B52_14.json');
  const ground = A('correction_ground_temp_B52_15.json');
  const soil = A('correction_soil_resistivity_B52_16.json');
  const pick = (t, cols) => Object.fromEntries(Object.entries(t.data).map(([temp, v]) => [temp, Object.fromEntries(cols.map((c, i) => [c, v[i] ?? null]))]));

  const g17 = A('grouping_B52_17.json');
  const g18 = A('grouping_B52_18.json');
  const g19 = A('grouping_B52_19.json');
  const g20 = A('grouping_B52_20.json');
  const g21 = A('grouping_B52_21.json');
  const harm = A('harmonics_E52_1.json');
  const k = A('k_values.json');
  const over = A('overload_devices.json');
  const pe = A('pe_sizing_54.json');
  const disc = A('disconnection_times_41_1.json');
  const vd = A('voltage_drop_G52_1.json');
  const methods = A('installation_methods_A52_3.json');

  const r228 = B('iec60228_resistance.json');
  const pv = B('pv_cable_ampacity.json');

  return {
    meta: {
      basis: 'ΕΛΟΤ 60364:2020+Δ1:2023 (HD 60364-5-52:2011 = IEC 60364-5-52:2009 tables)',
      generated_from: 'PV_Work/research/cable-sizing (Agent A + Agent B data, 2026-12-05)',
    },
    reference: amp.reference_conditions,
    ampacity,
    kAir: { table: 'B.52.14', data: pick(air, ['PVC', 'XLPE']), confidence: air.confidence },
    kGround: { table: 'B.52.15', data: pick(ground, ['PVC', 'XLPE']), confidence: ground.confidence },
    kSoil: {
      table: 'B.52.16', rho: soil.resistivity_Km_per_W,
      D1: soil.data.D1_in_buried_ducts, D2: soil.data.D2_direct_buried, confidence: soil.confidence,
    },
    g17: { table: 'B.52.17', n: g17.number_of_circuits_or_multicore_cables, rows: g17.data, confidence: g17.confidence },
    g18: { table: 'B.52.18', clearance: g18.cable_to_cable_clearance, data: g18.data, confidence: g18.confidence, conflicts: g18.conflicts },
    g19: {
      table: 'B.52.19', clearance: g19.duct_to_duct_clearance,
      multicore: g19.A_multicore_cables_one_cable_per_duct, singlecore: g19.B_singlecore_cables_one_circuit_per_duct,
      confidence: g19.confidence, confidenceByRows: g19.confidence_by_rows,
    },
    g20: { table: 'B.52.20', n: g20.number_of_cables_per_tray, data: g20.data, confidence: g20.confidence, detail: g20.confidence_detail },
    g21: { table: 'B.52.21', n: g21.number_of_three_phase_circuits_per_tray, data: g21.data, confidence: g21.confidence },
    harmonics: { table: 'E.52.1', rows: harm.rows, confidence: harm.confidence },
    k43A: { table: '43A', rows: k.line_conductors_table_43A.rows },
    kPE: {
      separate: { table: 'A.54.2', rows: k.protective_conductors_A54_2_insulated_not_in_cable.rows, confidence: k.protective_conductors_A54_2_insulated_not_in_cable.confidence },
      core: { table: 'A.54.4', rows: k.protective_conductors_A54_4_core_in_cable.rows, confidence: k.protective_conductors_A54_4_core_in_cable.confidence },
    },
    overload: over.devices,
    pe: {
      separateMin: pe.separate_PE_minimum, penMin: pe.PEN_minimum,
      table542: pe.table_54_2_simplified, neutral: pe.neutral_524_2,
    },
    disconnection: { rows: disc.rows, other: disc.other_circuits_max_s, scope: disc.scope_411_3_2_2, conflicts: disc.conflicts },
    voltageDrop: {
      limits: vd.limits_pct, lambda: vd.parameters.lambda_mOhm_per_m.value,
      rho1: { Cu: vd.parameters.rho1.Cu_Ohm_mm2_per_m, Al: vd.parameters.rho1.Al_Ohm_mm2_per_m, confidence: vd.parameters.rho1.confidence },
      legacyPct: vd.previous_practice.value_pct,
    },
    methods: methods.items,
    r20: {
      class2: r228.class_2.map(r => ({ size: r.size_mm2, Cu: r.cu_plain, Al: r.al ?? null, confAl: r.confidence_al ?? null })),
      class5: r228.class_5.map(r => ({ size: r.size_mm2, Cu: r.cu_plain, CuTinned: r.cu_tinned })),
      alpha: { Cu: r228.temperature.alpha20_cu_per_K.value, Al: r228.temperature.alpha20_al_per_K.value },
    },
    pv: {
      table: 'EN 50618 Table A.3',
      rows: pv.table_A3_ambient_60C.map(r => ({
        size: r.size_mm2, air: r.single_free_in_air_A, surface: r.single_on_surface_A,
        adjacent: r.two_loaded_adjacent_on_surface_A, confidence: r.confidence,
      })),
      // CONFLICT in the sources: the tool uses the lower (TÜV 2 Pfg 1169) set.
      tempFactors: pv.ambient_conversion_factors.set_b_TUV_2Pfg1169_08_2007_table2.factors,
      tempFactorsAlt: pv.ambient_conversion_factors.set_a_EN50618_tableA4_per_manufacturers.factors,
    },
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const data = buildData();
  const banner = '/* Generated by scripts/build-cable-data.mjs from the research JSON — do not edit by hand. */\n';
  writeFileSync(OUT, `${banner}export const DATA = ${JSON.stringify(data, null, 1)};\n`);
  console.log(`wrote ${OUT}`);
}
