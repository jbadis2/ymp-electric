import { pageViews } from './page-cells.js?v=__BUILD__';
import { readModules } from './module-data.js?v=__BUILD__';
import { readInverters } from './inverter-data.js?v=__BUILD__';
import { repairedPage } from './broken-digits.js?v=__BUILD__';

const MAX_SCANS = 8;

function crossed(items) {
  const flat = items.filter((item) => item.turn === 0 && /[\p{L}\d]{2}/u.test(item.str)).sort((a, b) => a.y - b.y);
  let count = 0;
  for (let i = 0; i < flat.length; i++) {
    for (let k = i + 1; k < flat.length && flat[k].y - flat[i].y < 0.4 * flat[i].size; k++) {
      const [a, b] = [flat[i], flat[k]];
      const shared = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
      if (shared > 0.5 * Math.min(a.width, b.width) && a.str.trim() !== b.str.trim() && !a.str.includes(b.str.trim()) && !b.str.includes(a.str.trim())) count++;
    }
  }
  return count;
}

export function unreadable({ items }) {
  const broken = items.filter(({ str }) => (str.match(/[\u0000\u0002-\u0008\u000e-\u001f\ufffd\ue000-\uf8ff]/g) ?? []).length > 0.15 * str.length && !/^[\ue000-\uf8ff\s]{1,2}$/.test(str)).length;
  return broken >= 6 || crossed(items) >= 6;
}

function gaps(model) {
  const { C18, C19, C20, C21, C22 } = model.values;
  return [C18, C19, C20, C21 ?? model.low, C22 ?? model.high].filter((value) => value == null).length;
}

function read(pages) {
  const views = pageViews(pages);
  const modules = readModules(views);
  const inverters = modules.some((m) => m.sure) ? [] : readInverters(views);
  const clean = (model) => !pages.find((p) => p.number === model.page)?.doubtful;
  const sure = modules.filter((m) => m.sure && clean(m));
  const whole = inverters.filter((m) => clean(m) && gaps(m) === 0);
  const score = modules.length ? 100 * sure.length + modules.length : inverters.reduce((sum, m) => sum + (clean(m) ? 6 - gaps(m) : 0), 0);
  const complete = modules.length ? sure.length === modules.length && modules.every((m) => m.values.C13 && m.values.pmax) : inverters.length > 0 && whole.length >= inverters.length / 2;
  const solid = modules.length ? sure.length === modules.length && modules.every((m) => m.values.C13 || m.values.pmax)
    : inverters.length > 0 && inverters.every(clean) && inverters.filter((m) => gaps(m) <= 2).length >= inverters.length / 2;
  return { kind: modules.length ? 'module' : inverters.length ? 'inverter' : null, models: modules.length ? modules : inverters, score, complete, solid, views };
}

const HINT = /voc|vmp|isc|mpp|stc|noct|nmot|volt|ταση|spannung|tension|power|ισχ|leistung|input|εισοδ|electric|ηλεκτρ|technical|τεχνικ/gi;

function scanOrder(pages, found) {
  const weight = new Map(pages.map(({ number, items, doubtful }) => {
    const text = items.map((item) => item.str).join(' ');
    const sparse = text.length < 300 ? 25 : 0;
    return [number, (found.models.some((m) => m.page === number) ? 60 : 0) + (doubtful ? 30 : 0) + sparse + Math.min(30, (text.match(HINT) ?? []).length)];
  }));
  return pages.map((p) => p.number).sort((a, b) => weight.get(b) - weight.get(a) || a - b).slice(0, MAX_SCANS);
}

function twins(kind, model, other) {
  if (kind === 'module') return model.power === other.power;
  return (model.values.C18 && model.values.C18.value === other.values.C18?.value) || (Boolean(model.name) && model.name === other.name);
}

function voted(readings) {
  const kind = readings[0].kind;
  const sets = readings.filter((r) => r.kind === kind).map((r) => [...r.models]);
  const result = [];
  let open = false;
  while (sets.some((set) => set.length)) {
    const lead = sets.find((set) => set.length)[0];
    const group = sets.map((set) => {
      const fits = (m) => Object.keys(lead.values).filter((key) => lead.values[key] && lead.values[key].value === m.values[key]?.value).length;
      const best = set.filter((m) => twins(kind, lead, m)).sort((a, b) => fits(b) - fits(a))[0];
      if (best) set.splice(set.indexOf(best), 1);
      return best;
    }).filter(Boolean);
    if (group.length < 2) { open = true; continue; }
    const pick = (read) => read.find((value) => value != null && read.filter((v) => (v?.value ?? v) === (value.value ?? value)).length > 1) ?? null;
    const values = Object.fromEntries(Object.keys(lead.values).map((key) => [key, pick(group.map((m) => m.values[key]))]));
    const proven = kind === 'module' ? group.find((m) => m.exact) : null;
    if (proven) values.C9 ??= proven.values.C9;
    if (kind === 'inverter') values.C18 = pick(group.filter((m) => m.rated).map((m) => m.values.C18));
    if (Object.keys(values).some((key) => !values[key] && group.some((m) => m.values[key]))) open = true;
    const names = group.map((m) => m.name);
    result.push({
      ...lead, name: names.find((name) => names.filter((n) => n === name).length > 1) ?? names[0], values, scanned: true,
      ...(kind === 'module' ? { sure: Boolean(proven) || group.filter((m) => m.sure).length > 1 } : {}),
      ...(kind === 'inverter' ? { low: pick(group.map((m) => m.low)), high: pick(group.map((m) => m.high)) } : {}),
    });
  }
  return { models: result, open };
}

function filled(kind, model, plain) {
  if (plain.kind !== kind) return model;
  const text = plain.models.filter((m) => twins(kind, model, m));
  if (text.length !== 1) return model;
  const keys = Object.keys(model.values).filter((key) => model.values[key] && text[0].values[key]);
  if (keys.length < 3 || keys.some((key) => model.values[key].value !== text[0].values[key].value)) return model;
  const values = Object.fromEntries(Object.keys(model.values).map((key) => [key, model.values[key] ?? text[0].values[key]]));
  return { ...model, name: text[0].name || model.name, values, low: model.low ?? text[0].low, high: model.high ?? text[0].high, strings: model.strings ?? text[0].strings };
}

export async function readDatasheet(pages, scanner, progress = () => {}) {
  const marked = pages.map((page) => ({ ...page, doubtful: unreadable(page) }));
  const plain = read(marked);
  if (plain.complete || plain.solid || !scanner) return plain;
  let best = plain;
  let current = marked.map((page) => (page.doubtful ? { ...page, items: [] } : page));
  const scanned = new Set();
  const early = new Map();
  const seen = async (number, pass) => {
    const scan = await scanner.scan(number, pass);
    const own = marked.find((p) => p.number === number);
    return (own.doubtful && repairedPage(own, scan)) || scan;
  };
  const order = scanOrder(marked, plain);
  for (const [index, number] of order.entries()) {
    if (best.complete && !marked.find((p) => p.number === number).doubtful) continue;
    progress(index + 1, order.length);
    for (const ahead of order.slice(index, index + (scanner.lanes ?? 1))) {
      if (!early.has(ahead)) early.set(ahead, seen(ahead, 0));
      early.get(ahead).catch(() => {});
    }
    const page = await early.get(number);
    const trial = current.map((old) => (old.number === number ? page : old));
    const found = read(trial);
    if (found.score > best.score) {
      best = found;
      current = trial;
      scanned.add(number);
    }
  }
  let base = 0;
  if (best === plain) {
    const first = current;
    for (const pass of [1, 2]) {
      const again = await Promise.all(order.slice(0, 3).map((number) => seen(number, pass)));
      for (const page of again) {
        const trial = first.map((old) => (old.number === page.number ? page : old));
        const found = read(trial);
        if (found.score <= best.score) continue;
        best = found;
        current = trial;
        base = pass;
        scanned.clear();
        scanned.add(page.number);
      }
      if (best !== plain) break;
    }
  }
  if (best === plain) return plain;
  if ([...scanned].every((number) => current.find((p) => p.number === number).repaired)) return { ...best, models: best.models.map((model) => ({ ...model, scanned: true })) };
  const readings = [best];
  let result = { models: [], open: true };
  for (const pass of [1, 2, 0].filter((n) => n !== base)) {
    const again = new Map(await Promise.all([...scanned].map(async (number) => [number, await seen(number, pass)])));
    readings.push(read(current.map((old) => again.get(old.number) ?? old)));
    result = voted(readings);
    if (!result.open) break;
  }
  return { ...best, models: result.models.map((model) => filled(best.kind, model, plain)) };
}
