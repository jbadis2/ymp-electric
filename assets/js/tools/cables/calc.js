import { SIZES, airTemp, ampacity, groundTemp, grouping, pv, r20, soil } from './data.js?v=__BUILD__';

export { SIZES };
export const LAYINGS = {
  dc: ['surface', 'air', 'duct'],
  ac: ['tray', 'wall', 'conduit', 'duct', 'ground'],
};
export const GAPS = [0, 0.25, 0.5];
export const SOILS = soil.map(([value]) => value);
export const BREAKERS = [6, 10, 13, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3200];
export const FUSES = [6, 10, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250];
export const DC_MARGIN = 1.25;
const SUN = 0.85;
export const MIN_SIZE = { dc: 4, cu: 1.5, al: 16 };
export const MAX_TOGETHER = 20;
const HOTTEST = 120;
const MAX_SIZE = { dc: 95, cu: 300, al: 300 };
const RHO = { cu: 0.0225, al: 0.036 };
const ALPHA = { cu: 0.00393, al: 0.00403 };
const HOT = { pvc: 70, xlpe: 90 };
const REACTANCE = 0.00008;
const CLOSE = 1e-9;

export const DEFAULTS = {
  kind: 'ac3', voltage: 400, load: 'current', current: 145, power: 100, cosphi: 1, isc: 14, length: 100, limit: 1,
  material: 'al', insulation: 'xlpe', cores: 4, laying: 'duct', temp: null, soil: 2.5, gap: 0, sun: 1, group: 1, parallel: 1,
  device: 'breaker', rating: null,
};
export const LIMITS = {
  voltage: { dc: [12, 1500], ac1: [100, 1000], ac3: [100, 1000] },
  current: [0.1, 3200], power: [0.01, 2200], isc: [0.1, 1000], cosphi: [0.1, 1], length: [0.1, 5000], limit: [0.1, 20],
  group: [1, 1000], parallel: [1, 6], rating: [1, 3200],
};
export const canShine = (kind, laying) => kind !== 'dc' && ['tray', 'wall', 'conduit'].includes(laying);
export const inGround = (laying) => laying === 'duct' || laying === 'ground';
export const isSingle = ({ kind, cores }) => kind === 'dc' || cores === 1;
export function tempRange({ kind, laying, insulation }) {
  if (kind === 'dc' && !inGround(laying)) return [-40, 90];
  return [-20, insulation === 'pvc' && kind !== 'dc' ? 60 : 80];
}
export function defaultTemp({ kind, laying }) {
  if (inGround(laying)) return 25;
  return kind === 'dc' ? 70 : 40;
}

const atLeast = (table, value, column = 1) => {
  const row = table.find(([at, ...rest]) => at >= value - CLOSE && rest[column - 1] != null);
  return row ? { at: row[0], value: row[column] } : null;
};
const groupOf = (table, n, gap = 0) => {
  const row = table.find(([at]) => at >= n) || table.at(-1);
  return row[1 + GAPS.indexOf(gap)];
};

export function fusing(rating, device) {
  if (device !== 'fuse') return rating;
  const factor = rating <= 4 ? 2.1 : rating < 16 ? 1.9 : 1.6;
  return Math.max(rating, factor * rating / 1.45);
}

export function designCurrent({ kind, load, current, power, voltage, cosphi }) {
  if (load !== 'power') return current;
  const watts = power * 1000;
  if (kind === 'dc') return watts / voltage;
  return watts / (voltage * cosphi * (kind === 'ac3' ? Math.sqrt(3) : 1));
}

function environment(input) {
  const { kind, laying, insulation, material, group, parallel } = input;
  const dc = kind === 'dc', single = isSingle(input), ground = inGround(laying);
  const temp = input.temp ?? defaultTemp(input);
  const circuits = group * parallel;
  const loaded = kind === 'ac3' ? 3 : 2;
  if (dc && !ground) {
    const heat = atLeast(pv.temp, temp);
    return {
      base: circuits > 1 ? pv.surface : pv[laying], method: laying, temp, circuits, steps: { temp: heat.at },
      factors: { temp: heat.value, soil: 1, sun: 1, group: groupOf(grouping.bunched, circuits) },
    };
  }
  const family = dc ? ampacity.xlpe.cu : ampacity[insulation][material];
  const method = { tray: single ? 'F' : 'E', wall: 'C', conduit: single ? 'B1' : 'B2', duct: 'D1', ground: 'D2' }[laying];
  const heat = atLeast(ground ? groundTemp : airTemp, temp, !dc && insulation === 'pvc' ? 1 : 2);
  const earth = ground ? soil.find(([value]) => value >= input.soil - CLOSE) : null;
  const factors = { temp: heat.value, soil: earth ? earth[laying === 'duct' ? 1 : 2] : 1, sun: canShine(kind, laying) && input.sun ? SUN : 1, group: 1 };
  if (laying === 'tray') factors.group = groupOf(grouping.tray, circuits);
  else if (laying === 'ground') factors.group = groupOf(grouping.ground, circuits, input.gap);
  else if (laying === 'duct') {
    factors.group = groupOf(single ? grouping.ductSingle : grouping.ductMulti, circuits, dc ? 0 : input.gap);
    if (dc) factors.group = Math.min(factors.group, groupOf(grouping.bunched, circuits));
  } else factors.group = groupOf(grouping.bunched, circuits);
  return { base: family[method][loaded], method, temp, circuits, steps: { temp: heat.at, soil: earth?.[0] ?? null }, factors };
}

const ratio = ({ factors }) => factors.temp * factors.soil * factors.sun * factors.group;

function skin(perMetre) {
  const s = (8 * Math.PI * 50 * 1e-7 / perMetre) ** 2, p = s * 0.64;
  const ys = s / (192 + 0.8 * s), f = p / (192 + 0.8 * p), k = 0.85 ** 2;
  return 1 + ys + f * k * (0.312 * k + 1.18 / (f + 0.27));
}
export function conductorTemp(input, i, ib, env = environment(input)) {
  if (input.kind !== 'dc') return HOT[input.insulation];
  if (inGround(input.laying) || env.base[i] == null) return 90;
  return Math.min(HOTTEST, Math.max(90, env.temp + (HOTTEST - env.temp) * (ib / (env.base[i] * ratio(env) * input.parallel)) ** 2));
}
export function resistance({ kind, material, insulation }, i, hottest = 90) {
  if (kind === 'dc') return r20.pv[i] * (1 + ALPHA.cu * (hottest - 20)) / 1000;
  const cold = r20[material][i];
  if (cold == null) return RHO[material] / SIZES[i];
  const hot = cold * (1 + ALPHA[material] * (HOT[insulation] - 20)) / 1000;
  return Math.max(RHO[material] / SIZES[i], hot * skin(hot));
}

export const allowed = (input) => {
  const key = input.kind === 'dc' ? 'dc' : input.material;
  return SIZES.map((size, i) => i).filter((i) => SIZES[i] >= MIN_SIZE[key] && SIZES[i] <= MAX_SIZE[key]);
};

export function validate(input, { group = false } = {}) {
  const errors = [];
  if (!LIMITS.voltage[input.kind] || !LAYINGS[input.kind === 'dc' ? 'dc' : 'ac'].includes(input.laying)) return [{ field: 'laying', code: 'required' }];
  if (input.kind !== 'dc' && (!HOT[input.insulation] || !RHO[input.material])) return [{ field: 'material', code: 'required' }];
  const check = (field, [min, max], whole = false) => {
    const value = input[field];
    if (!Number.isFinite(value)) errors.push({ field, code: 'required' });
    else if (value < min || value > max) errors.push({ field, code: 'range', min, max });
    else if (whole && !Number.isInteger(value)) errors.push({ field, code: 'integer' });
  };
  check('voltage', LIMITS.voltage[input.kind]);
  check(input.load === 'power' ? 'power' : 'current', input.load === 'power' ? LIMITS.power : LIMITS.current);
  if (input.kind === 'dc') {
    check('isc', LIMITS.isc);
    if (!errors.length && input.isc < designCurrent(input) - CLOSE) errors.push({ field: 'isc', code: 'isc' });
  } else {
    check('cosphi', LIMITS.cosphi);
    if (input.rating != null) {
      check('rating', LIMITS.rating);
      if (!errors.length && input.rating < designCurrent(input) - CLOSE) errors.push({ field: 'rating', code: 'rating' });
    }
  }
  if (!group) check('length', LIMITS.length);
  check('limit', LIMITS.limit);
  if (!GAPS.includes(input.gap)) errors.push({ field: 'gap', code: 'required' });
  if (inGround(input.laying) && !SOILS.includes(input.soil)) errors.push({ field: 'soil', code: 'required' });
  check('group', LIMITS.group, true);
  check('parallel', input.kind === 'dc' ? [1, 1] : LIMITS.parallel, true);
  if (!errors.length && input.laying !== 'tray' && input.group * input.parallel > MAX_TOGETHER) errors.push({ field: 'group', code: 'crowd', n: input.group * input.parallel });
  if (input.temp != null) check('temp', tempRange(input));
  if (!errors.length && input.kind !== 'dc' && input.rating == null) {
    const list = input.device === 'fuse' ? FUSES : BREAKERS;
    if (designCurrent(input) > list.at(-1)) errors.push({ field: input.load === 'power' ? 'power' : 'current', code: 'many' });
  }
  return errors;
}

function demand(input) {
  const ib = designCurrent(input);
  if (input.kind === 'dc') return { ib, rating: null, need: input.isc * DC_MARGIN };
  const list = input.device === 'fuse' ? FUSES : BREAKERS;
  const rating = input.rating ?? list.find((value) => value >= ib - CLOSE);
  return { ib, rating, need: fusing(rating, input.device) };
}

export function dropPerMetre(input, i, ib, env) {
  const r = resistance(input, i, conductorTemp(input, i, ib, env));
  if (input.kind === 'dc') return ib * r;
  const volts = (r * input.cosphi + REACTANCE * Math.sqrt(Math.max(0, 1 - input.cosphi ** 2))) * ib / input.parallel;
  return input.kind === 'ac3' ? volts * Math.sqrt(3) : 2 * volts;
}
function lossPerMetre(input, i, ib, env) {
  const r = resistance(input, i, conductorTemp(input, i, ib, env));
  return input.kind === 'dc' ? ib ** 2 * r : (input.kind === 'ac3' ? 3 : 2) * ib ** 2 * r / input.parallel;
}
const wattsOf = (input, ib) => (input.kind === 'dc' ? ib * input.voltage : ib * input.voltage * input.cosphi * (input.kind === 'ac3' ? Math.sqrt(3) : 1));

export function sizeCable(input) {
  const errors = validate(input);
  if (errors.length) return { ok: false, errors };
  const env = environment(input), load = demand(input);
  const k = ratio(env);
  const metres = input.kind === 'dc' ? input.length * 2 : input.length;
  const power = wattsOf(input, load.ib);
  const rows = allowed(input).filter((i) => env.base[i] != null).map((i) => {
    const iz = env.base[i] * k * input.parallel;
    const volts = dropPerMetre(input, i, load.ib, env) * metres, percent = 100 * volts / input.voltage;
    const loss = lossPerMetre(input, i, load.ib, env) * metres;
    const okCurrent = iz >= load.need - CLOSE, okDrop = percent <= input.limit + CLOSE;
    return {
      size: SIZES[i], base: env.base[i], iz, volts, percent, loss, lossPercent: 100 * loss / power,
      temp: conductorTemp(input, i, load.ib, env), reach: okCurrent ? input.length * input.limit / percent : null, okCurrent, okDrop, ok: okCurrent && okDrop,
    };
  });
  const byCurrent = rows.find((row) => row.okCurrent)?.size ?? null, byDrop = rows.find((row) => row.okDrop)?.size ?? null;
  const size = rows.find((row) => row.ok)?.size ?? null;
  return { ok: true, ...load, env, k, rows, size, byCurrent, byDrop, governs: governing(size, byCurrent, byDrop, rows[0]?.size) };
}

function governing(size, byCurrent, byDrop, least) {
  if (size == null) return byCurrent == null ? 'current' : 'drop';
  if (size === least) return 'least';
  if (byCurrent === byDrop) return 'both';
  return byCurrent > byDrop ? 'current' : 'drop';
}

export function sizeGroup(input, cables) {
  const errors = validate(input, { group: true });
  if (errors.length) return { ok: false, errors };
  if (!cables.length || cables.some(({ metres }) => !Number.isFinite(metres) || metres <= 0)) return { ok: false, errors: [{ field: 'length', code: 'required' }] };
  const circuits = [];
  for (const cable of cables) {
    const own = { ...input, ...cable.input };
    const wrong = validate(own, { group: true });
    if (wrong.length) return { ok: false, errors: wrong, cable: cable.id };
    const load = demand(own), env = environment(own);
    circuits.push({ ...cable, own, load, env, k: ratio(env) });
  }
  const rows = allowed(input).filter((i) => circuits.every(({ env }) => env.base[i] != null)).map((i) => {
    const list = circuits.map(({ id, metres, own, load, env, k }) => {
      const iz = env.base[i] * k * own.parallel;
      const volts = dropPerMetre(own, i, load.ib, env) * metres, percent = 100 * volts / own.voltage;
      const loss = lossPerMetre(own, i, load.ib, env) * metres;
      const okCurrent = iz >= load.need - CLOSE, okDrop = percent <= own.limit + CLOSE;
      return { id, metres, ib: load.ib, rating: load.rating, need: load.need, iz, volts, percent, loss, okCurrent, okDrop, ok: okCurrent && okDrop };
    });
    const worst = list.reduce((a, b) => (b.percent > a.percent ? b : a), list[0]);
    const tight = list.reduce((a, b) => (b.need / b.iz > a.need / a.iz + CLOSE ? b : a), worst);
    return {
      size: SIZES[i], temp: Math.max(...circuits.map(({ own, load, env }) => conductorTemp(own, i, load.ib, env))), list, worst, tight, loss: list.reduce((sum, { loss }) => sum + loss, 0),
      overCurrent: list.filter((item) => !item.okCurrent).length, overDrop: list.filter((item) => !item.okDrop).length,
      over: list.filter((item) => !item.ok).length,
      okCurrent: list.every((item) => item.okCurrent), okDrop: list.every((item) => item.okDrop), ok: list.every((item) => item.ok),
    };
  });
  const byCurrent = rows.find((row) => row.okCurrent)?.size ?? null, byDrop = rows.find((row) => row.okDrop)?.size ?? null;
  const size = rows.find((row) => row.ok)?.size ?? null;
  const power = circuits.reduce((sum, { own, load }) => sum + wattsOf(own, load.ib), 0);
  return {
    ok: true, circuits: circuits.length, metres: circuits.reduce((sum, { metres, own }) => sum + metres * own.parallel, 0), power,
    env: circuits[0]?.env, rows, size, byCurrent, byDrop, governs: governing(size, byCurrent, byDrop, rows[0]?.size),
  };
}
