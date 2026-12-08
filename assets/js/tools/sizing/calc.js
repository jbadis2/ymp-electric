/** Pure calculation engine for the Excel sheet "Solar Sizing Calculator". */
import {
  MAX_PLAN_INVERTERS, MAX_PLAN_MODULES, MAX_PLAN_MODULE_WP, MIN_PLAN_MODULE_WP, parseInverterPlan,
} from '../inverter-plan.js?v=__BUILD__';

export const DIVIDE_BY_ZERO = '#DIV/0!';
export const INVALID_VALUE = '#VALUE!';

export const DEFAULTS = {
  C1: '', C3: 8.65, C6: '', C7: null, C8: null, C9: null, C10: null, C11: null,
  C12: null, C13: null, C14: null, C17: '', C18: null, C19: null, C20: null,
  C21: null, C22: null, H6: null,
};

const positive = { min: Number.MIN_VALUE, max: Infinity, integer: false };
const nonnegative = { min: 0, max: Infinity, integer: false };
const count = { min: 1, max: Number.MAX_SAFE_INTEGER, integer: true };
const coefficient = { min: -Infinity, max: 0, integer: false };

export const LIMITS = {
  C3: positive, C7: positive, C8: positive, C9: positive, C10: nonnegative, C11: nonnegative,
  C12: { min: 0, max: 100, integer: false }, C13: coefficient, C14: coefficient,
  C18: positive, C19: count, C20: count, C21: positive, C22: positive, H6: count,
};

/** Validate filled fields. Blank cells are handled by the calculation and interface. */
export function validate(input) {
  const errors = [];
  for (const [field, { min, max, integer }] of Object.entries(LIMITS)) {
    const value = input[field];
    if (value == null || value === '') continue;
    let code;
    if (!Number.isFinite(value)) code = 'required';
    else if (integer && (!Number.isSafeInteger(value) || value < min)) code = 'integer';
    else if (value < min || value > max) {
      if (min === Number.MIN_VALUE) code = 'positive';
      else if (max === 0) code = 'coefficient';
      else if (max === 100) code = 'percent';
      else code = 'nonnegative';
    }
    if (code) errors.push({ field, code, params: {} });
  }
  return errors;
}

function arithmetic(operation, ...values) {
  const error = values.find(value => value === DIVIDE_BY_ZERO || value === INVALID_VALUE);
  if (error) return error;
  if (values.some(value => value !== null && typeof value !== 'number')) return INVALID_VALUE;
  return operation(...values.map(value => value ?? 0));
}

const multiply = (a, b) => arithmetic((x, y) => x * y, a, b);
const subtract = (a, b) => arithmetic((x, y) => x - y, a, b);
const divide = (a, b) => arithmetic((x, y) => y === 0 ? DIVIDE_BY_ZERO : x / y, a, b);
const roundDown = value => arithmetic(Math.trunc, value);
const roundUp = value => arithmetic(x => Math.sign(x) * Math.ceil(Math.abs(x)), value);

function temperatureVoltage(voltage, coefficient, delta) {
  return voltage === null ? '' : arithmetic(
    (v, percent) => v * (1 + percent / 100 * delta), voltage, coefficient,
  );
}

export function calculate(input) {
  const {
    C3 = null, C7 = null, C8 = null, C9 = null, C13 = null, C14 = null,
    C18 = null, C19 = null, C20 = null, C21 = null, C22 = null,
  } = input;

  const F6 = C3 === null ? '' : roundDown(divide(C3, C7)); // IF(C3="","",ROUNDDOWN(C3/C7,0))
  const F3 = F6 === '' ? '' : multiply(F6, C7);           // IF(F6="","",F6*C7)
  // F7 = IF(C3="","",IF(F6*C7/(ROUNDDOWN(C3/C18,0)*C18)<=1.2,ROUNDDOWN(C3/C18,0),ROUNDUP(C3/C18,0)))
  let F7 = '';
  if (C3 !== null) {
    const targetInverters = divide(C3, C18);
    const lower = roundDown(targetInverters);
    const ratio = divide(multiply(F6, C7), multiply(lower, C18));
    F7 = typeof ratio === 'number' ? (ratio <= 1.2 ? lower : roundUp(targetInverters)) : ratio;
  }

  const F18 = temperatureVoltage(C8, C13, -35);           // IF(C8="","",C8*(1+((C13/100)*-35)))
  const F19 = temperatureVoltage(C9, C14, 40);            // IF(C9="","",C9*(1+((C14/100)*40)))
  const F8 = C21 === null ? '' : roundUp(divide(C21, F19)); // IF(C21="","",ROUNDUP(C21/F19,0))
  const F9 = C22 === null ? '' : roundUp(divide(C22, F18)); // IF(C22="","",ROUNDUP(C22/F18,0))
  const F12 = F6 === '' ? '' : roundDown(divide(F6, F7));  // IF(F6="","",ROUNDDOWN(F6/F7,0))
  const F13 = C19 === null ? '' : multiply(C19, C20);     // IF(C19="","",C19*C20)
  const F14 = F12 === '' ? '' : multiply(F12, F7);        // IF(F12="","",F12*F7)
  const F15 = F6 === '' ? '' : subtract(F6, F14);          // IF(F6="","",F6-F14)
  const F22 = divide(F3, multiply(C18, F7));              // F3/(C18*F7)

  return { F3, F6, F7, F8, F9, F12, F13, F14, F15, F18, F19, F22 };
}

export function inverterRows({ F7, F12, F15 }, panelsPerString, start, end) {
  if (!Number.isSafeInteger(F7) || F7 < 1) return [];

  const length = Math.max(0, Math.min(F7, end) - start);
  return Array.from({ length }, (_, index) => {
    const J = start + index + 1;
    const K = J <= F15 ? F12 + 1 : F12;                 // IF(J2<=$F$15,$F$12+1,IF(J2<=$F$7,$F$12,""))
    const L = roundDown(divide(K, panelsPerString));     // IF(K2="","",ROUNDDOWN(K2/$H$6,0))
    const M = subtract(K, multiply(L, panelsPerString)); // IF(K2="","",K2-L2*$H$6)
    return { J, K, L, M };
  });
}

// Inverter rows are ordered by module count, with at most two distinct counts.
// Each group uses one string selection for both its card and the layout export.
export function sizingInverterGroups(result, panelsPerString) {
  const { F7, F8, F9, F15 } = result;
  if (!Number.isSafeInteger(F7) || F7 < 1) return [];
  const extra = Number.isSafeInteger(F15) ? Math.min(F7, Math.max(0, F15)) : 0;
  const ranges = [[1, extra], [extra + 1, F7]];
  return ranges.filter(([from, to]) => from <= to).map(([from, to]) => {
    const [{ K: modules, L, M }] = inverterRows(result, panelsPerString, from - 1, from);
    const strings = Number.isFinite(L) ? L : 0;
    const leftover = Number.isFinite(M) ? M : 0;
    const exact = strings >= 1 && leftover === 0 && Number.isFinite(F8) && Number.isFinite(F9)
      && panelsPerString >= F8 && panelsPerString <= F9;
    const selected = exact
      ? { strings, plan: [{ count: strings, panels: panelsPerString }] }
      : bestStringLayout(modules, panelsPerString, result);
    return { from, to, modules, strings, leftover, exact, selected };
  });
}

/** Expand the selected string plans into a portable record for PV Layout. */
export function buildSizingInverterPlan(moduleWp, groups, stringCapacity) {
  if (!(moduleWp >= MIN_PLAN_MODULE_WP && moduleWp <= MAX_PLAN_MODULE_WP)
    || !Number.isSafeInteger(stringCapacity) || stringCapacity < 1) return null;
  const inverters = [];
  let totalModules = 0;
  for (const { from, to, modules, selected } of groups) {
    const count = to - from + 1;
    if (!selected || !Number.isSafeInteger(count) || count < 1 || count > MAX_PLAN_INVERTERS - inverters.length
      || !Number.isSafeInteger(modules) || modules < 1 || count * modules > MAX_PLAN_MODULES - totalModules
      || selected.strings > stringCapacity) return null;
    const strings = selected.plan.flatMap(({ count: repeats, panels }) => Array(repeats).fill(panels));
    totalModules += count * modules;
    for (let i = 0; i < count; i++) inverters.push({ strings });
  }
  return parseInverterPlan({ ymp: 'pv-inverter-plan', v: 1, moduleWp, inverters });
}

// Optional distribution. It never feeds back into the workbook calculations.
export function balanceStrings(row, { F8, F9 }) {
  const { K: panels, L: strings } = row;
  if (!Number.isSafeInteger(panels) || !Number.isSafeInteger(strings) || strings < 1 || panels < strings) {
    return null;
  }

  const lower = Math.floor(panels / strings);
  const larger = panels % strings;
  const upper = lower + Number(larger > 0);
  if ((typeof F8 === 'number' && lower < F8) || (typeof F9 === 'number' && upper > F9)) {
    return null;
  }

  return larger
    ? [{ count: strings - larger, panels: lower }, { count: larger, panels: upper }]
    : [{ count: strings, panels: lower }];
}

/**
 * Suggested string layout for one inverter (not part of the workbook).
 * Searches every possible number of strings n and keeps the layouts whose
 * string sizes differ by at most one module and stay within F8…F9. Layouts
 * that fit the inverter inputs (F13) are preferred; among them the one whose
 * average string size is closest to the chosen modules per string wins
 * (ties → fewer, longer strings). Without a preference, the fewest strings win.
 * @returns {{ strings: number, plan: {count: number, panels: number}[], fitsInputs: boolean } | null}
 */
export function bestStringLayout(panels, preferred, { F8, F9, F13 }) {
  if (!Number.isSafeInteger(panels) || panels < 1) return null;
  const min = Number.isSafeInteger(F8) && F8 > 0 ? F8 : 1;
  const max = Number.isSafeInteger(F9) && F9 > 0 ? F9 : panels;
  const inputs = Number.isSafeInteger(F13) && F13 > 0 ? F13 : Infinity;
  const target = Number.isFinite(preferred) && preferred > 0 ? preferred : null;

  let best = null;
  for (let n = Math.ceil(panels / max); n <= Math.floor(panels / min); n++) {
    const lower = Math.floor(panels / n);
    const larger = panels % n;
    const upper = lower + Number(larger > 0);
    if (lower < min || upper > max) continue;
    const candidate = {
      strings: n,
      plan: larger ? [{ count: n - larger, panels: lower }, { count: larger, panels: upper }] : [{ count: n, panels: lower }],
      fitsInputs: n <= inputs,
      distance: target === null ? 0 : Math.abs(panels / n - target),
    };
    if (!best
      || (candidate.fitsInputs && !best.fitsInputs)
      || (candidate.fitsInputs === best.fitsInputs && candidate.distance < best.distance - 1e-9)) {
      best = candidate;
    }
  }
  if (!best) return null;
  const { distance, ...layout } = best;
  return layout;
}
