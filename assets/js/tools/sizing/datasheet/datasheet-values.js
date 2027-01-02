export const SHEET_FIELDS = {
  module: ['C6', 'C7', 'C8', 'C9', 'C13', 'C14'],
  inverter: ['C17', 'C18', 'C19', 'C20', 'C21', 'C22'],
};

const baseName = (file) => file.replace(/\.pdf$/i, '').replace(/[_\s]+/g, ' ').trim();

function moduleName(model, file, many) {
  const power = String(model.power);
  const own = new RegExp(`(?<!\\d)${power.replace('.', '\\.')}(?!\\d)`);
  let plain = (model.name || '').replace(/^.* - (?=\S+$)/, '').replace(/x{3,}\s*\(.*$/i, power).replace(/x{3}/i, power)
    .replace(/\(?(?<!\d)(\d{2,3}) ?[-~/] ?(\d{2,3})(?!\d)\)?/g, (all, a, b) => (Number(a) <= model.power && model.power <= Number(b) && Number(b) - Number(a) < 120 ? power : all)).trim();
  plain = plain.replace(/(\d{3})\|(\d{3})(?=\p{L})/u, power);
  if (/[\u3400-\u9fff]/.test(plain)) plain = '';
  const tokens = plain.split(/\s+/).filter((token) => /\d/.test(token) && /\p{L}/u.test(token));
  if (tokens.length > 1) plain = tokens.find((token) => own.test(token) && token.length > 4) ?? plain;
  plain = plain.replace(/[,;:]+$/, '');
  if (plain.length > 44) plain = '';
  if (plain.length < 4) return many ? `${baseName(file)} ${power} W` : baseName(file);
  return !many || plain.includes(power) ? plain : `${plain} ${power} W`;
}

const from = (hit, origin = 'sheet') => (hit ? { value: hit.value, origin, page: hit.page ?? null, text: hit.text ?? '' } : null);

function moduleValues(model, file, many) {
  const { C7, C8, C9, C13, C14, pmax } = model.values;
  return {
    C6: { value: moduleName(model, file, many), origin: 'sheet', page: model.page, text: '' },
    C7: from(C7), C8: model.sure ? from(C8) : null, C9: model.sure ? from(C9) : null,
    C13: from(C13), C14: from(C14) ?? from(pmax, 'pmax'),
  };
}

export function powerFitsName(name, kw) {
  const numbers = [...String(name).matchAll(/\d+(?:[.,]\d+)?/g)].map(([n]) => Number(n.replace(',', '.')));
  const near = numbers.some((n) => [n, n / 1000, n / 10].some((size) => size > 0 && Math.abs(size - kw) <= 0.4 * kw));
  return near || !numbers.some((n) => n >= 3);
}

function inverterValues(model, file) {
  const { C18, C19, C20, C21, C22 } = model.values;
  const at = (value, hit) => (value == null ? null : { value, page: hit?.page ?? model.page, text: '' });
  let start = from(C21) ?? from(at(model.low, C21), 'mppt');
  let most = from(C22) ?? from(at(model.high, C22), 'mppt');
  const wrong = (start && most && start.value >= most.value) || (model.high != null && most && model.high > most.value * 1.001) || (model.high != null && start && start.value >= model.high);
  if (wrong) { start = null; most = null; }
  const uneven = Array.isArray(model.strings) && model.strings.length > 1 && C20;
  return {
    C17: { value: model.name || baseName(file), origin: 'sheet', page: model.page, text: '' },
    C18: C18 && powerFitsName(model.name, C18.value) ? from(C18) : null, C19: from(C19),
    C20: uneven ? { ...from(C20, 'uneven'), split: model.strings.join('+') } : from(C20), C21: start, C22: most,
  };
}

export function sheetOptions({ kind, models }, file) {
  const sorted = kind === 'module' ? [...models].sort((a, b) => a.power - b.power) : models;
  return sorted.map((model) => {
    const values = kind === 'module' ? moduleValues(model, file, models.length > 1) : inverterValues(model, file);
    if (model.scanned) for (const value of Object.values(values)) if (value?.origin === 'sheet') value.origin = 'scan';
    const size = kind === 'module' ? `${model.power} W` : model.name || (model.values.C18 ? `${model.values.C18.value} kW` : baseName(file));
    return { label: size, title: (kind === 'module' ? values.C6 : values.C17).value, values };
  });
}

const key = (text) => String(text).toUpperCase().replace(/[^A-Z0-9Α-Ω]/g, '');

export function chosenByFile(options, kind, file) {
  if (options.length === 1) return 0;
  const name = baseName(file);
  const tokens = kind === 'module' ? [...name.matchAll(/\d{2,4}(?:[.,]\d)?/g)].map(([n]) => Number(n.replace(',', '.'))) : [];
  const hits = options.map((option, index) => ({ index, hit: kind === 'module'
    ? tokens.includes(Math.round(option.values.C7.value * 10000) / 10)
    : key(option.label).length > 4 && key(name).includes(key(option.label)) })).filter(({ hit }) => hit);
  return hits.length === 1 ? hits[0].index : -1;
}

export function sharedValues(options) {
  const [first, ...rest] = options;
  return Object.fromEntries(Object.entries(first.values).map(([field, value]) => [field,
    value && rest.every((option) => option.values[field]?.value === value.value) ? value : null]));
}
