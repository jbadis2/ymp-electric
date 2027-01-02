import { getLang, numberFormat, parseNum, t } from '../../i18n.js?v=__BUILD__';
import { cableLayers } from './cable-art.js?v=__BUILD__';
import { DEFAULTS, GAPS, LAYINGS, MIN_SIZE, SIZES, SOILS, canShine, conductorTemp, defaultTemp, inGround, resistance, sizeCable, sizeGroup } from './calc.js?v=__BUILD__';
import { roll, settle as rest, swap, tilt } from './motion.js?v=__BUILD__';
import { layingScene } from './scene.js?v=__BUILD__';
import { readNumber } from './numbers.js?v=__BUILD__';
import { markup } from './view.js?v=__BUILD__';
import './strings.js?v=__BUILD__';

const STORAGE_KEY = 'ymp:cables:v1';
const NUMBERS = ['voltage', 'current', 'power', 'isc', 'length', 'limit', 'cosphi', 'temp', 'group', 'parallel', 'rating'];
const CHOICES = {
  kind: ['dc', 'ac1', 'ac3'], load: ['current', 'power'], material: ['cu', 'al'], insulation: ['xlpe', 'pvc'], cores: [3, 4, 5, 1],
  laying: [...new Set([...LAYINGS.dc, ...LAYINGS.ac])], soil: SOILS, gap: GAPS, sun: [1, 0], device: ['breaker', 'fuse'],
};
const START = {
  dc: { voltage: 750, current: 13, isc: 14, length: 40, limit: 1, laying: 'surface', cores: 1, load: 'current' },
  ac1: { voltage: 230, current: 32, power: 7, length: 25, limit: 1, laying: 'conduit', cores: 3, material: 'cu', load: 'current' },
  ac3: { voltage: 400, current: 145, power: 100, length: 100, limit: 1, laying: 'duct', cores: 4, material: 'al', load: 'current' },
};
const BLANK = { ...DEFAULTS, temp: null, rating: null };
const startOne = (kind) => ({ ...BLANK, ...START[kind], kind });
const startPlan = () => ({
  dc: { ...BLANK, ...START.dc, kind: 'dc', vmp: null, current: null, isc: null, group: null },
  ac: { ...BLANK, ...START.ac3, kind: 'ac3', current: null, group: null, amps: {} },
});

export function createCablesTool({ root, toast, changed, design, open }) {
  root.innerHTML = markup;
  const views = Object.fromEntries([...root.querySelectorAll('[data-view]')].map((node) => [node.dataset.view, node]));
  const scopes = { one: views.one, dc: views.plan.querySelector('[data-scope="dc"]'), ac: views.plan.querySelector('[data-scope="ac"]') };
  const state = { mode: 'one', one: startOne('ac3'), pin: null, plan: startPlan(), pins: { dc: null, ac: null }, tab: 'dc' };
  const typed = { one: {}, dc: {}, ac: {} };
  let plan = null, solved = { dc: null, ac: null };

  const fmt = (value, digits = 2, least = digits) => (Number.isFinite(value) ? numberFormat(least, digits).format(value) : '—');
  const input = (value) => (value == null ? '' : numberFormat(0, 6).format(value));
  const inputs = (scope) => (scope === 'one' ? state.one : state.plan[scope]);

  function clean(raw, base) {
    const out = { ...base };
    for (const key of NUMBERS) if (raw?.[key] === null || Number.isFinite(raw?.[key])) out[key] = raw[key];
    for (const [key, values] of Object.entries(CHOICES)) if (values.includes(raw?.[key])) out[key] = raw[key];
    return settle(out);
  }
  function settle(own) {
    const dc = own.kind === 'dc';
    if (!LAYINGS[dc ? 'dc' : 'ac'].includes(own.laying)) own.laying = START[own.kind].laying;
    if (dc) { own.cores = 1; own.load = 'current'; own.parallel = 1; own.rating = null; }
    else if (own.kind === 'ac1') own.cores = 3;
    else if (own.cores === 3) own.cores = 4;
    return own;
  }
  function load() {
    let raw = null;
    try { raw = JSON.parse(localStorage.getItem(STORAGE_KEY)); } catch { }
    if (!raw || typeof raw !== 'object') return;
    state.mode = raw.mode === 'plan' ? 'plan' : 'one';
    state.one = clean(raw.one, startOne(CHOICES.kind.includes(raw.one?.kind) ? raw.one.kind : 'ac3'));
    state.pin = SIZES.includes(raw.pin) ? raw.pin : null;
    const base = startPlan();
    for (const key of ['dc', 'ac']) {
      state.plan[key] = clean({ ...raw.plan?.[key], kind: base[key].kind }, base[key]);
      state.pins[key] = SIZES.includes(raw.pins?.[key]) ? raw.pins[key] : null;
    }
    if (Number.isFinite(raw.plan?.dc?.vmp)) state.plan.dc.vmp = raw.plan.dc.vmp;
    for (const [kw, amps] of Object.entries(raw.plan?.ac?.amps || {})) if (Number.isFinite(amps)) state.plan.ac.amps[kw] = amps;
  }
  function save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ mode: state.mode, one: state.one, pin: state.pin, plan: state.plan, pins: state.pins })); } catch { }
    changed();
  }

  const picture = (own, size) => {
    const dc = own.kind === 'dc', single = !dc && own.cores === 1;
    return {
      kind: dc ? 'dc' : 'ac', cores: dc ? 2 : single ? 3 : own.cores, layout: dc ? 'pair' : single ? 'trefoil' : 'multi',
      material: dc ? 'cu' : own.material, insulation: dc ? 'xlpe' : own.insulation, size, pe: !dc && !single, neutral: own.cores === 5 || own.kind === 'ac1',
    };
  };
  const typeOf = (own, size) => {
    const s = input(size);
    if (own.kind === 'dc') return `H1Z2Z2-K 2 × (1×${s}) mm²`;
    const metal = own.material === 'al' ? 'Al' : 'Cu', many = own.parallel > 1 ? `${own.parallel} × ` : '';
    const body = own.cores === 1 ? `3 × (1×${s})` : `${own.cores}×${s}`;
    return `${many}${many && own.cores === 1 ? `[${body}]` : many ? `(${body})` : body} mm² ${metal}/${own.insulation.toUpperCase()} 0.6/1 kV${own.cores === 1 ? ' + PE' : ''}`;
  };
  const shown = new WeakMap();
  function draw(node, make, options, uid) {
    swap(node, JSON.stringify(options), (turn) => make({ ...options, uid: `${uid}${turn}` }), options.size);
  }
  const layers = (options) => { const { art, flow } = cableLayers(options); return art + flow; };
  function stage(box, own, look, circuits, uid) {
    draw(box.querySelector('[data-art]'), layers, look, `${uid}a`);
    const place = { laying: own.laying, count: Number.isFinite(circuits) ? circuits : 1, gap: own.kind === 'dc' ? 0 : own.gap, sun: canShine(own.kind, own.laying) && own.sun === 1, soil: own.soil };
    draw(box.querySelector('[data-cut]'), ({ uid: id, size }) => layingScene({ ...look, size }, place, id), { ...look, ...place }, `${uid}c`);
  }
  function pace(box, ratio) {
    box.querySelector('[data-stage]').style.setProperty('--cb-run', `${(4.2 - 2.9 * Math.min(1, Math.max(0, ratio || 0))).toFixed(2)}s`);
  }
  function bar(box, key, value) {
    const node = box.querySelector(`[data-bar="${key}"]`);
    node.style.setProperty('--v', Number.isFinite(value) ? Math.min(1, Math.max(0, value)).toFixed(4) : 0);
    node.classList.toggle('over', value > 1 + 1e-9);
  }
  function number(box, size) {
    const node = box.querySelector('[data-out="size"]'), last = shown.get(node);
    shown.set(node, size);
    if (size == null) rest(node, '—');
    else if (last !== size) roll(node, last, size, SIZES, input);
    else if (node.textContent === '—') rest(node, input(size));
  }
  const put = (box, key, value) => { const node = box.querySelector(`[data-out="${key}"]`); if (node) node.textContent = value; };

  function syncInputs(scope) {
    const box = scopes[scope], own = inputs(scope), dc = own.kind === 'dc';
    for (const node of box.querySelectorAll('input[name]')) {
      if (node.closest('[data-amps]')) continue;
      const key = node.name;
      if (node !== document.activeElement) node.value = typed[scope][key] ?? input(own[key]);
      node.placeholder = key === 'temp' ? input(defaultTemp(own)) : key === 'rating' ? t('cb.auto')
        : key === 'group' && scope !== 'one' ? input(together(scope)) : '';
    }
    for (const button of box.querySelectorAll('[data-set]')) button.setAttribute('aria-pressed', String(String(own[button.dataset.set]) === button.dataset.value));
    const show = (key, on) => { for (const node of box.querySelectorAll(key)) node.hidden = !on; };
    show('[data-layings="dc"]', dc);
    show('[data-layings="ac"]', !dc);
    show('[data-row="soil"]', inGround(own.laying));
    show('[data-row="sun"]', canShine(own.kind, own.laying));
    show('[data-row="gap"]', !dc && inGround(own.laying) && (own.group ?? together(scope)) * own.parallel > 1);
    show('[data-row="cores"]', own.kind === 'ac3');
    show('[data-row="material"], [data-row="insulation"], [data-row="device"], [data-field="cosphi"], [data-field="parallel"], [data-field="rating"]', !dc);
    if (scope === 'one') {
      show('[data-row="load"]', !dc);
      show('[data-field="isc"]', dc);
      show('[data-field="current"]', own.load === 'current');
      show('[data-field="power"]', own.load === 'power');
      box.querySelector('[data-field="isc"]').parentElement.classList.toggle('cb-three', dc);
    }
    const label = (key, name) => { const node = box.querySelector(`[data-field="${key}"] .lbl`); if (node) { node.dataset.i18n = name; node.textContent = t(name); } };
    label('voltage', dc ? 'cb.voltage.dc' : 'cb.voltage.ac');
    label('current', dc ? 'cb.current.dc' : 'cb.current.ac');
    label('temp', inGround(own.laying) ? 'cb.temp.ground' : 'cb.temp.air');
    label('group', dc ? 'cb.group.dc' : 'cb.group');
    for (const node of box.querySelectorAll('[data-number]')) node.textContent = input(Number(node.dataset.number));
  }

  function showErrors(box, errors) {
    for (const node of box.querySelectorAll('[data-field]')) {
      const error = errors.find(({ field }) => field === node.dataset.field);
      const blank = error?.code === 'required' && !node.querySelector('input').value.trim();
      const message = !error || blank ? '' : ['isc', 'rating', 'many', 'crowd'].includes(error.code) ? t(`cb.err.${error.code}`, { n: error.n })
        : t(`err.${error.code}`, { min: input(error.min), max: input(error.max) });
      node.querySelector('.err').textContent = message;
      node.classList.toggle('invalid', Boolean(message));
      node.classList.toggle('cb-blank', Boolean(blank));
      node.querySelector('input').setAttribute('aria-invalid', String(Boolean(message)));
      if (message) { const more = node.closest('details'); if (more) more.open = true; }
    }
  }

  function sizeButtons(box, rows, chosen, auto, metal, note) {
    const same = [...box.children].map(({ dataset }) => dataset.size).join() === rows.map(({ size }) => size).join();
    if (!same) box.replaceChildren(...rows.map(({ size }) => {
      const button = document.createElement('button'), disc = document.createElement('span');
      button.type = 'button';
      button.dataset.size = size;
      disc.className = 'cb-disc';
      disc.style.setProperty('--d', `${(5 + 1.72 * Math.sqrt(size)).toFixed(1)}px`);
      button.append(disc, ...['b', 'small', 'i'].map((tag) => document.createElement(tag)));
      return button;
    }));
    box.dataset.metal = metal;
    rows.forEach((row, i) => {
      const button = box.children[i];
      button.className = `cb-size${row.ok ? ' ok' : ''}${row.size === auto ? ' auto' : ''}`;
      button.setAttribute('aria-pressed', String(row.size === chosen));
      button.querySelector('b').textContent = input(row.size);
      button.querySelector('small').textContent = note(row);
      button.title = t('cb.size.pick', { s: input(row.size) });
    });
  }

  function warm(box, result, row) {
    const node = box.querySelector('[data-out="hot"]'), over = Boolean(row?.okCurrent && row.temp > 90.5);
    const cool = over ? result.rows.find(({ ok, temp }) => ok && temp <= 90) : null;
    node.hidden = !over;
    node.textContent = !over ? '' : t(cool ? 'cb.hot' : 'cb.hot.none', { t: fmt(row.temp, 0), s: cool ? input(cool.size) : '' });
  }
  const device = (own) => t(own.device === 'fuse' ? 'cb.how.fuse' : 'cb.how.rating');

  const offered = new WeakSet();
  function offerParallel(box, own, needed) {
    if (!needed) { offered.delete(box); return; }
    if (own.kind === 'dc' || offered.has(box)) return;
    offered.add(box);
    box.querySelector('.cb-more').open = true;
  }

  function renderOne() {
    const own = state.one, box = views.one, hero = box.querySelector('[data-hero]');
    syncInputs('one');
    const result = sizeCable(own);
    showErrors(box, result.ok ? [] : result.errors);
    const row = result.ok ? result.rows.find(({ size }) => size === state.pin) || result.rows.find(({ size }) => size === result.size) : null;
    const pinned = Boolean(row && state.pin === row.size && state.pin !== result.size);
    const least = MIN_SIZE[own.kind === 'dc' ? 'dc' : own.material];
    const look = picture(own, row?.size ?? result.rows?.at(-1)?.size ?? Math.max(least, 16));
    stage(hero, own, look, own.group * own.parallel, 'cb1');
    pace(hero, row ? result.ib / row.iz : 0);
    bar(hero, 'drop', row ? row.percent / own.limit : NaN);
    bar(hero, 'load', row ? result.need / row.iz : NaN);
    hero.classList.toggle('bad', result.ok && !row?.ok);
    hero.classList.toggle('off', !row);
    hero.querySelector('[data-out-unit]').hidden = !row;
    box.querySelector('[data-auto]').hidden = !pinned;
    number(hero, row?.size);
    put(hero, 'type', row ? typeOf(own, row.size) : '');
    put(hero, 'why', !result.ok ? t(result.errors.some(({ code }) => code !== 'required') ? 'cb.fix' : 'cb.fill')
      : !row ? t(own.kind === 'dc' ? 'cb.none.dc' : 'cb.none', { max: input(result.rows.at(-1).size) })
        : !row.okCurrent ? t('cb.bad.current') : !row.okDrop ? t('cb.bad.drop') : pinned ? t('cb.chosen') : t(`cb.governs.${result.governs}`));
    put(hero, 'percent', row ? `${fmt(row.percent)} %` : '—');
    put(hero, 'volts', row ? `${fmt(row.volts)} V` : '');
    put(hero, 'iz', row ? `${fmt(row.iz, 0)} A` : '—');
    put(hero, 'need', !row ? '' : own.kind === 'dc' ? t('cb.m.need', { a: fmt(result.need, 1, 0) }) : `${device(own)} ${input(result.rating)} A`);
    put(hero, 'loss', row ? watts(row.loss) : '—');
    put(hero, 'lossPercent', row ? t('cb.m.ofload', { p: fmt(row.lossPercent) }) : '');
    put(hero, 'reach', row?.reach != null ? `${fmt(Math.floor(row.reach), 0)} m` : '—');
    put(hero, 'reachAt', row ? t('cb.m.reach.at', { p: input(own.limit) }) : '');
    warm(hero, result, row);
    offerParallel(box, own, result.ok && !row);
    sizeButtons(box.querySelector('[data-sizes]'), result.ok ? result.rows : [], row?.size, result.size, own.kind === 'dc' ? 'tin' : own.material,
      (item) => (item.okCurrent ? `${fmt(item.percent)} %` : t('cb.plan.weak')));
    put(box, 'basis', t(own.kind === 'dc' ? 'cb.basis.dc' : 'cb.basis.ac'));
    explain(box.querySelector('[data-how]'), own, result, row);
  }
  const watts = (value) => (value >= 1000 ? `${fmt(value / 1000)} kW` : `${fmt(value, 0)} W`);

  function explain(node, own, result, row) {
    const lines = [];
    if (row) {
      const { factors, steps, method } = result.env, dc = own.kind === 'dc', table = { surface: 'EN 50618', air: 'EN 50618' }[method] || method;
      lines.push([t('cb.how.ib'), `${fmt(result.ib)} A`]);
      if (dc) lines.push([t('cb.how.isc'), `${fmt(result.need)} A`]);
      else lines.push([device(own), `${input(result.rating)} A`]);
      lines.push([`${t('cb.how.base')} (${table})`, `${own.parallel > 1 ? `${own.parallel} × ` : ''}${input(row.base)} A`]);
      lines.push([t('cb.how.temp', { v: input(steps.temp) }), `× ${fmt(factors.temp)}`]);
      if (inGround(own.laying)) lines.push([t('cb.how.soil', { v: input(own.soil) }), `× ${fmt(factors.soil)}`]);
      if (factors.sun !== 1) lines.push([t('cb.sun.1'), `× ${fmt(factors.sun)}`]);
      if (factors.group !== 1) lines.push([t('cb.how.group'), `× ${fmt(factors.group)}`]);
      lines.push([t('cb.how.iz'), `${fmt(row.iz, 1)} A`, true]);
      const hot = conductorTemp(own, SIZES.indexOf(row.size), result.ib);
      lines.push([t('cb.how.r', { t: fmt(hot, 0) }), `${fmt(resistance(own, SIZES.indexOf(row.size), hot) * 1000, 4)} Ω/km`]);
      lines.push([t('cb.how.du'), `${fmt(row.volts)} V · ${fmt(row.percent)} %`, true]);
    }
    node.replaceChildren(...lines.map(([name, value, strong]) => {
      const div = document.createElement('div'), dt = document.createElement('dt'), dd = document.createElement('dd');
      if (strong) div.className = 'strong';
      dt.textContent = name; dd.textContent = value;
      div.append(dt, dd);
      return div;
    }));
  }

  const runs = (own) => own.parallel * (own.kind !== 'dc' && own.cores === 1 ? 3 : 1);
  const signature = (source) => (source ? JSON.stringify([source.dc, source.ac]) : '');
  const together = (scope) => Math.max(1, plan?.together?.[scope] || 1);
  const kwKey = (kw) => (kw == null ? '-' : String(kw));
  const kinds = () => [...new Set((plan?.ac || []).map(({ kw }) => kwKey(kw)))].sort((a, b) => Number(a) - Number(b));
  function readPlan() {
    plan = design?.() || null;
    if (plan && !plan.dc.length && !plan.ac.length) plan = { ...plan, empty: true };
  }

  function ampFields() {
    const box = scopes.ac.querySelector('[data-amps]'), keys = kinds();
    if (box.dataset.keys !== keys.join()) {
      box.dataset.keys = keys.join();
      const model = views.one.querySelector('[data-field="current"]');
      box.replaceChildren(...keys.map((key) => {
        const node = model.cloneNode(true);
        node.hidden = false;
        node.dataset.field = `amps:${key}`;
        node.classList.remove('invalid');
        node.querySelector('.lbl').removeAttribute('data-i18n');
        node.querySelector('input').name = `amps:${key}`;
        return node;
      }));
    }
    for (const node of box.children) {
      const key = node.dataset.field.slice(5), field = node.querySelector('input');
      node.querySelector('.lbl').textContent = key === '-' ? t('cb.plan.inverter') : t('cb.plan.inverter.kw', { kw: input(Number(key)) });
      if (field !== document.activeElement) field.value = typed.ac[`amps:${key}`] ?? input(state.plan.ac.amps[key]);
    }
  }

  function solvePlan(scope) {
    const own = { ...state.plan[scope], group: state.plan[scope].group ?? together(scope) };
    const list = plan[scope];
    if (!list.length) return { none: true };
    if (scope === 'dc') {
      const first = { ...own, voltage: (own.vmp ?? NaN) * list[0].modules };
      return sizeGroup(first, list.map((item) => ({ id: item.id, metres: item.metres, input: { voltage: own.vmp * item.modules } })));
    }
    const errors = kinds().filter((key) => !Number.isFinite(own.amps[key])).map((key) => ({ field: `amps:${key}`, code: 'required' }));
    if (errors.length) return { ok: false, errors };
    return sizeGroup({ ...own, current: own.amps[kwKey(list[0].kw)] }, list.map((item) => ({ id: item.id, metres: item.metres, input: { current: own.amps[kwKey(item.kw)] } })));
  }

  function renderPart(scope) {
    const box = views.plan.querySelector(`[data-part="${scope}"]`), own = state.plan[scope], result = solvePlan(scope);
    const errors = (result.errors || []).map((error) => (scope === 'dc' && error.field === 'voltage' ? { ...error, field: 'vmp', ...(error.code === 'range' && { code: 'range', min: 0.1, max: 1500 / Math.max(...plan.dc.map(({ modules }) => modules)) }) }
      : scope === 'ac' && error.field === 'current' ? { ...error, field: `amps:${kinds()[0]}` } : error));
    showErrors(scopes[scope], errors);
    const row = result.ok ? result.rows.find(({ size }) => size === state.pins[scope]) || result.rows.find(({ size }) => size === result.size) : null;
    solved[scope] = row ? { row, result } : null;
    stage(box, own, picture(own, row?.size ?? (scope === 'dc' ? 6 : 95)), (own.group ?? together(scope)) * own.parallel, `cbp${scope}`);
    pace(box, row ? row.tight.ib / row.tight.iz : 0);
    box.classList.toggle('off', !row);
    box.classList.toggle('bad', Boolean(result.ok && !row?.ok));
    box.querySelector('[data-out-unit]').hidden = !row;
    number(box, row?.size);
    put(box, 'type', row ? typeOf(own, row.size) : '');
    put(box, 'why', result.none ? t(`cb.plan.no${scope}`) : !result.ok ? t(errors.some(({ code }) => code !== 'required') ? 'cb.fix' : 'cb.fill')
      : !row ? t(scope === 'dc' ? 'cb.none.dc' : 'cb.none', { max: input(result.rows.at(-1).size) })
        : !row.okCurrent ? t('cb.bad.current') : !row.okDrop ? t('cb.bad.drop')
          : state.pins[scope] === row.size && row.size !== result.size ? t('cb.chosen') : t(`cb.governs.${result.governs}`));
    warm(box, result, row);
    put(box, 'device', device(own));
    put(box, 'rating', row ? `${[...new Set(row.list.map(({ rating }) => input(rating)))].join(' / ')} A` : '—');
    offerParallel(scopes[scope], own, result.ok && !row);
    const nameOf = (id) => plan[scope].find((item) => item.id === id)?.name || '—';
    const critical = row && (result.governs === 'current' ? row.tight : row.worst);
    put(box, 'metres', row ? `${fmt(result.metres * runs(own) / own.parallel, 0)} m` : '—');
    put(box, 'worst', row ? `${fmt(row.worst.percent)} %` : '—');
    put(box, 'by', critical ? nameOf(critical.id) : '—');
    put(box, 'group', row ? `${result.env.circuits} · × ${fmt(result.env.factors.group)}` : '—');
    put(box, 'loss', row ? `${watts(row.loss)} · ${fmt(100 * row.loss / result.power)} %` : '—');
    sizeButtons(box.querySelector('[data-sizes]'), result.ok ? result.rows : [], row?.size, result.size, own.kind === 'dc' ? 'tin' : own.material,
      (item) => (item.ok ? t('cb.plan.fits') : !item.okCurrent ? t('cb.plan.weak') : t('cb.plan.over', { n: item.over })));
    const left = box.querySelector('[data-out="left"]'), missing = plan.missing[scope];
    left.hidden = !missing;
    left.textContent = missing ? t(`cb.plan.missing.${scope}`, { n: missing }) : '';
  }

  function renderRows() {
    for (const button of views.plan.querySelectorAll('[data-tab]')) button.setAttribute('aria-pressed', String(button.dataset.tab === state.tab));
    const own = solved[state.tab], names = new Map((plan?.[state.tab] || []).map((item) => [item.id, item.name]));
    const list = own ? [...own.row.list].sort((a, b) => b.percent - a.percent) : [];
    views.plan.querySelector('[data-rows]').replaceChildren(...list.map((item) => {
      const tr = document.createElement('tr');
      if (!item.ok) tr.className = 'bad';
      for (const value of [names.get(item.id), fmt(item.metres, 1), fmt(item.ib, 1), fmt(item.volts), fmt(item.percent), t(item.ok ? 'cb.plan.good' : 'cb.plan.bad')]) {
        const td = document.createElement('td');
        td.textContent = value;
        tr.append(td);
      }
      return tr;
    }));
    views.plan.querySelector('[data-excel]').disabled = !solved.dc && !solved.ac;
  }

  function storedModule() {
    try {
      const values = JSON.parse(localStorage.getItem('ymp:sizing:v1'))?.inputs || {};
      const kwp = parseNum(values.C7), vmp = parseNum(values.C9);
      return kwp > 0 && vmp > 0 ? { vmp, current: Math.round(kwp * 1e5 / vmp) / 100 } : null;
    } catch { return null; }
  }

  function renderPlan() {
    views.plan.querySelector('[data-from]').hidden = !storedModule();
    syncInputs('dc');
    syncInputs('ac');
    ampFields();
    put(scopes.dc.parentElement, 'name', plan.name || t('cb.plan.unnamed'));
    put(scopes.dc.parentElement, 'counts', t('cb.plan.counts', { s: plan.dc.length + plan.missing.dc, i: plan.inverters }));
    scopes.dc.hidden = !plan.dc.length;
    scopes.ac.hidden = !plan.ac.length;
    renderPart('dc');
    renderPart('ac');
    if (!plan[state.tab].length) state.tab = state.tab === 'dc' ? 'ac' : 'dc';
    renderRows();
  }
  function markChanged() {
    const live = design?.(), note = views.plan.querySelector('[data-out="changed"]');
    const differs = Boolean(plan && !plan.empty && signature(live) !== signature(plan));
    note.hidden = !differs;
    note.textContent = differs ? t('cb.plan.changed') : '';
    views.plan.querySelector('[data-refresh]').hidden = !differs;
  }

  function render() {
    for (const button of root.querySelectorAll('[data-mode]')) button.setAttribute('aria-selected', String(button.dataset.mode === state.mode));
    const usable = plan && !plan.empty && !plan.stale;
    views.one.hidden = state.mode !== 'one';
    views.plan.hidden = state.mode !== 'plan' || !usable;
    views.empty.hidden = state.mode !== 'plan' || Boolean(usable);
    if (state.mode === 'one') renderOne();
    else if (usable) { renderPlan(); markChanged(); }
    else put(views.empty, 'empty', t(plan?.stale ? 'cb.plan.stale' : 'cb.plan.none'));
  }

  for (const [scope, box] of Object.entries(scopes)) {
    box.addEventListener('input', ({ target }) => {
      if (!target.name) return;
      const own = inputs(scope), raw = target.value.trim(), value = raw ? readNumber(raw, target.name, getLang()) : null;
      typed[scope][target.name] = target.value;
      if (target.name.startsWith('amps:')) state.plan.ac.amps[target.name.slice(5)] = value;
      else own[target.name] = value;
      if (scope === 'one') state.pin = null; else state.pins[scope] = null;
      render();
      save();
    });
    box.addEventListener('focusout', ({ target }) => {
      const value = target.name ? readNumber(target.value, target.name, getLang()) : NaN;
      if (!Number.isFinite(value)) return;
      delete typed[scope][target.name];
      target.value = input(value);
    });
    box.addEventListener('submit', (event) => event.preventDefault());
    box.addEventListener('click', ({ target }) => {
      const button = target.closest('[data-set]');
      if (!button) return;
      const { set, value } = button.dataset, own = inputs(scope);
      const next = ['cores', 'soil', 'gap', 'sun'].includes(set) ? Number(value) : value;
      if (own[set] === next) return;
      if (set === 'kind') { state.one = startOne(next); typed.one = {}; }
      else {
        if (set === 'laying' && inGround(next) !== inGround(own.laying)) { own.temp = null; delete typed[scope].temp; }
        if (set === 'insulation' && own.temp > 60) { own.temp = null; delete typed[scope].temp; }
        own[set] = next;
        settle(own);
      }
      if (scope === 'one') state.pin = null; else state.pins[scope] = null;
      render();
      save();
    });
  }
  views.plan.addEventListener('submit', (event) => event.preventDefault());
  root.addEventListener('click', ({ target }) => {
    const mode = target.closest('[data-mode]'), size = target.closest('[data-size]'), tab = target.closest('[data-tab]');
    if (mode) { state.mode = mode.dataset.mode; if (state.mode === 'plan') readPlan(); }
    else if (size) {
      const value = Number(size.dataset.size), part = size.closest('[data-part]')?.dataset.part;
      if (part) state.pins[part] = value; else state.pin = value;
    } else if (tab) state.tab = tab.dataset.tab;
    else if (target.closest('[data-auto]')) state.pin = null;
    else if (target.closest('[data-refresh]')) readPlan();
    else if (target.closest('[data-open]')) { open?.('layout'); return; }
    else if (target.closest('[data-reset]')) { state.one = startOne(state.one.kind); state.pin = null; typed.one = {}; toast(t('toast.reset')); }
    else if (target.closest('[data-sizing]')) { Object.assign(state.plan.dc, storedModule()); delete typed.dc.vmp; delete typed.dc.current; }
    else if (target.closest('[data-excel]')) { excel(); return; }
    else return;
    const held = size && [size.closest('[data-sizes]'), size.dataset.size];
    render();
    held?.[0].querySelector(`[data-size="${held[1]}"]`)?.focus();
    save();
  });

  async function excel() {
    const { cableSizesXlsx } = await import('./report.js?v=__BUILD__');
    const now = new Date(), two = (n) => String(n).padStart(2, '0');
    const parts = ['dc', 'ac'].filter((key) => solved[key]).map((key) => {
      const { row } = solved[key], names = new Map(plan[key].map((item) => [item.id, item.name]));
      return {
        title: key === 'dc' ? 'DC' : 'AC', sheet: key === 'dc' ? 'DC' : 'AC', size: input(row.size), type: typeOf(state.plan[key], row.size), limit: input(state.plan[key].limit),
        metres: row.list.reduce((sum, { metres }) => sum + metres, 0) * runs(state.plan[key]), runs: runs(state.plan[key]), list: row.list.map((item) => ({ ...item, name: names.get(item.id) })),
      };
    });
    const bytes = cableSizesXlsx(parts, { name: plan.name, day: `${two(now.getDate())}/${two(now.getMonth() + 1)}/${now.getFullYear()}` });
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${t('cb.x.file')}-${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}.xlsx`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  for (const node of root.querySelectorAll('[data-stage]')) tilt(node);
  load();

  return {
    id: 'cables',
    onShow() { if (state.mode === 'plan' && (!plan || plan.empty || plan.stale)) readPlan(); render(); },
    onLangChange() { typed.one = {}; typed.dc = {}; typed.ac = {}; if (!root.hidden) render(); },
    hashParams() {
      const params = new URLSearchParams(), own = state.one;
      if (state.mode !== 'one') return params;
      for (const key of [...Object.keys(CHOICES), ...NUMBERS]) if (own[key] != null && Number.isNaN(own[key]) === false) params.set(key, String(own[key]));
      if (state.pin) params.set('size', String(state.pin));
      return params;
    },
    applyHash(params) {
      if (!CHOICES.kind.includes(params.get('kind'))) return;
      const raw = { kind: params.get('kind') };
      for (const key of NUMBERS) if (params.has(key)) raw[key] = parseNum(params.get(key));
      for (const key of Object.keys(CHOICES)) if (params.has(key)) raw[key] = ['cores', 'soil', 'gap', 'sun'].includes(key) ? Number(params.get(key)) : params.get(key);
      state.mode = 'one';
      state.one = clean(raw, startOne(raw.kind));
      const size = Number(params.get('size'));
      state.pin = SIZES.includes(size) ? size : null;
      typed.one = {};
      if (!root.hidden) render();
    },
  };
}
