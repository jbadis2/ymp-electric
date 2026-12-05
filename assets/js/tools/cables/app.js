/**
 * Cable Sizing — tool module for the YMP Electric shell (ids/classes cb-, keys cb.).
 *
 * Two modes: an a.c. circuit (sizeAc) and a PV d.c. string (sizePv). The form is
 * built from the field descriptors below; fields that do not apply to the
 * current choices are hidden. Results are recomputed on every change.
 * All calculation lives in calc.js; this file only reads inputs and draws.
 */
import { AC_DEFAULTS, designCurrent, METHODS, PV_DEFAULTS, sizeAc, sizePv } from './calc.js?v=__BUILD__';
import { DATA } from './data.js?v=__BUILD__';
import { applyStatic, getLang, numberFormat, parseNum, t } from '../../i18n.js?v=__BUILD__';
import './strings.js?v=__BUILD__';

const STORAGE_KEY = 'ymp:cables:v1';

const opts = (keys, prefix = 'cb.o.') => keys.map(k => ({ v: String(k), key: `${prefix}${k}` }));
const isBuried = s => s.method === 'D1' || s.method === 'D2';

/* Field descriptors: name, kind (num | sel | seg | chk), unit, options, visibility. */
const AC_GROUPS = [
  { key: 'cb.g.circuit', fields: [
    { name: 'system', kind: 'sel', options: opts(['1ph', '3ph', '3phN']) },
    { name: 'basis', kind: 'seg', options: opts(['I', 'P']) },
    { name: 'IB', kind: 'num', unit: 'A', show: s => s.basis === 'I' },
    { name: 'P', kind: 'num', unit: 'kW', show: s => s.basis === 'P' },
    { row: ['cosphi', 'length'] },
    { name: 'cosphi', kind: 'num' },
    { name: 'length', kind: 'num', unit: 'm' },
  ] },
  { key: 'cb.g.cable', fields: [
    { name: 'conductor', kind: 'seg', options: [{ v: 'Cu', text: 'Cu' }, { v: 'Al', text: 'Al' }] },
    { name: 'insulation', kind: 'seg', options: opts(['PVC', 'XLPE']) },
    { name: 'construction', kind: 'seg', options: opts(['multi', 'single']) },
    { name: 'parallel', kind: 'num' },
  ] },
  { key: 'cb.g.install', fields: [
    { name: 'method', kind: 'sel', options: s => METHODS.filter(m => methodFits(m, s.construction)).map(m => ({ v: m, key: `cb.m.${m}` })) },
    { name: 'arrangement', kind: 'sel', options: s => (s.method === 'G' ? opts(['horizontal', 'vertical']) : opts(['trefoil', 'flat'])),
      show: s => (s.method === 'F' && s.system !== '1ph') || s.method === 'G' },
    { name: 'ambient', kind: 'num', unit: '°C', show: s => !isBuried(s) },
    { row: ['groundTemp', 'soilRho'] },
    { name: 'groundTemp', kind: 'num', unit: '°C', show: isBuried },
    { name: 'soilRho', kind: 'sel', show: isBuried, options: () => DATA.kSoil.rho.map(r => ({ v: String(r), text: `${fmtNum(r)} K·m/W` })) },
    { name: 'groupRow', kind: 'sel', show: s => !isBuried(s), options: groupRowOptions },
    { name: 'layout', kind: 'sel', show: s => !isBuried(s) && s.groupRow === 'trays',
      options: s => Object.keys((s.method === 'F' ? DATA.g21 : DATA.g20).data)
        .filter(k => s.method !== 'F' || k.includes('trefoil') === (s.arrangement === 'trefoil'))
        .map(k => ({ v: k, key: `cb.l.${k}` })) },
    { row: ['groupN', 'trays'] },
    { name: 'groupN', kind: 'num' },
    { name: 'trays', kind: 'num', show: s => !isBuried(s) && s.groupRow === 'trays' },
    { name: 'clearance', kind: 'sel', show: isBuried,
      options: s => (s.method === 'D1' ? DATA.g19.clearance : DATA.g18.clearance).map(c => ({ v: c, key: `cb.c.${c}` })) },
    { name: 'h3', kind: 'num', unit: '%', show: s => s.system === '3phN' },
  ] },
  { key: 'cb.g.protection', fields: [
    { name: 'device', kind: 'sel', options: opts(['MCB-B', 'MCB-C', 'MCB-D', 'gG', 'CB']) },
    { name: 'In', kind: 'num', unit: 'A', placeholder: 'cb.f.In.auto' },
    { name: 'Ia', kind: 'num', unit: 'A', show: s => s.device === 'gG' || s.device === 'CB' },
  ] },
  { key: 'cb.g.fault', fields: [
    { name: 'earthing', kind: 'seg', options: [{ v: 'TT', text: 'TT' }, { v: 'TN', text: 'TN' }] },
    { name: 'RA', kind: 'num', unit: 'Ω', show: s => s.earthing === 'TT' },
    { name: 'Ze', kind: 'num', unit: 'Ω', show: s => s.earthing === 'TN' },
    { name: 'rcd', kind: 'sel', options: () => [{ v: '0', key: 'cb.o.none' }, ...[10, 30, 100, 300, 500].map(m => ({ v: String(m / 1000), text: `${m} mA` }))] },
    { name: 'finalCircuit', kind: 'chk' },
    { name: 'sockets', kind: 'chk', show: s => s.finalCircuit },
    { name: 'IkMax', kind: 'num', unit: 'kA' },
    { row: ['tClear', 'I2t'] },
    { name: 'tClear', kind: 'num', unit: 's' },
    { name: 'I2t', kind: 'num', unit: 'A²s' },
  ] },
  { key: 'cb.g.vd', fields: [
    { name: 'vdBasis', kind: 'sel', options: opts(['elot', 'legacy', 'custom']) },
    { name: 'supply', kind: 'seg', options: opts(['public', 'private']), show: s => s.vdBasis === 'elot' },
    { name: 'load', kind: 'seg', options: opts(['other', 'lighting']), show: s => s.vdBasis === 'elot' },
    { name: 'vdCustom', kind: 'num', unit: '%', show: s => s.vdBasis === 'custom' },
    { name: 'upstreamVd', kind: 'num', unit: '%' },
    { name: 'rMode', kind: 'sel', options: opts(['annexG', 'r228']) },
  ] },
];

const PV_GROUPS = [
  { key: 'cb.g.module', fields: [
    { row: ['Isc', 'Voc'] },
    { name: 'Isc', kind: 'num', unit: 'A' },
    { name: 'Voc', kind: 'num', unit: 'V' },
    { row: ['Impp', 'Vmpp'] },
    { name: 'Impp', kind: 'num', unit: 'A' },
    { name: 'Vmpp', kind: 'num', unit: 'V' },
    { name: 'betaVoc', kind: 'num', unit: '%/°C' },
    { name: 'ocpr', kind: 'num', unit: 'A' },
  ] },
  { key: 'cb.g.string', fields: [
    { row: ['nModules', 'strings'] },
    { name: 'nModules', kind: 'num' },
    { name: 'strings', kind: 'num' },
    { name: 'Tmin', kind: 'num', unit: '°C' },
    { name: 'fuse', kind: 'num', unit: 'A', placeholder: 'cb.f.In.auto' },
    { name: 'ocpdDown', kind: 'num', unit: 'A', placeholder: 'cb.o.none' },
  ] },
  { key: 'cb.g.install', fields: [
    { name: 'install', kind: 'sel', options: opts(['air', 'surface', 'adjacent']) },
    { row: ['length', 'ambient'] },
    { name: 'length', kind: 'num', unit: 'm' },
    { name: 'ambient', kind: 'num', unit: '°C' },
    { name: 'pvGroupRow', kind: 'sel', label: 'cb.f.groupRow', options: () => ['1', '2', '3', '4', '5'].map(r => ({ v: r, key: `cb.r.${r}` })) },
    { name: 'groupN', kind: 'num' },
    { row: ['vdLimit', 'theta'] },
    { name: 'vdLimit', kind: 'num', unit: '%' },
    { name: 'theta', kind: 'num', unit: '°C' },
  ] },
];

const ICONS = {
  'cb.g.circuit': 'M4 12h4l2-5 4 10 2-5h4',
  'cb.g.cable': 'M3 8h9a4 4 0 0 1 0 8H3M12 12h9',
  'cb.g.install': 'M3 20h18M5 20V9l7-5 7 5v11M9 20v-6h6v6',
  'cb.g.protection': 'M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z',
  'cb.g.fault': 'M12 3v9M6 12h12M8 16h8M10 20h4',
  'cb.g.vd': 'M4 6h16M4 6l8 12 8-12',
  'cb.g.module': 'M3 5h18v12H3zM3 11h18M9 5v12M15 5v12',
  'cb.g.string': 'M4 7h4v10H4zM10 7h4v10h-4zM16 7h4v10h-4z',
  default: 'M5 12h14',
};
const OPEN_DEFAULT = { ac: ['cb.g.circuit', 'cb.g.cable', 'cb.g.install'], pv: ['cb.g.module', 'cb.g.string', 'cb.g.install'] };

/** Multicore: A2, B2, C, D1, D2, E. Single-core: A1, B1, C, D1, D2, F, G. */
function methodFits(m, construction) {
  return construction === 'multi' ? !['A1', 'B1', 'F', 'G'].includes(m) : !['A2', 'B2', 'E'].includes(m);
}
const METHOD_SWAP = { A1: 'A2', A2: 'A1', B1: 'B2', B2: 'B1', E: 'F', F: 'E', G: 'E' };

function groupRowOptions(s) {
  const rows = { A1: ['1'], A2: ['1'], B1: ['1'], B2: ['1'], C: ['1', '2', '3'], E: ['1', '4', '5', 'trays'],
    F: s.system === '1ph' ? ['1', '4', '5'] : ['1', '4', '5', 'trays'], G: ['1'] }[s.method] || ['1'];
  return rows.map(r => ({ v: r, key: `cb.r.${r}` }));
}

let nf = {};
function fmtNum(v, max = 2, min = 0) {
  if (!Number.isFinite(v)) return '—';
  const k = `${min}:${max}`;
  nf[k] ||= numberFormat(min, max);
  return nf[k].format(v);
}

/* Defaults as text (inputs are text so that "2,5" works). */
const L = v => (getLang() === 'el' ? String(v).replace('.', ',') : String(v));
function acDefaults() {
  const d = AC_DEFAULTS;
  return {
    system: d.system, basis: 'I', IB: L(d.IB), P: '', cosphi: L(d.cosphi), length: L(d.length),
    conductor: d.conductor, insulation: d.insulation, construction: d.construction, parallel: '1',
    method: d.method, arrangement: d.arrangement, ambient: L(d.ambient), groundTemp: L(d.groundTemp), soilRho: String(d.soilRho),
    groupRow: '1', layout: 'perforated_horizontal_touching', groupN: '1', trays: '1', clearance: 'nil_touching', h3: '0',
    device: d.device, In: '', Ia: '', earthing: d.earthing, RA: L(d.RA), Ze: L(d.Ze), rcd: String(d.rcd),
    finalCircuit: true, sockets: false, IkMax: L(d.IkMax), tClear: '', I2t: '',
    vdBasis: d.vdBasis, supply: d.supply, load: d.load, vdCustom: L(d.vdCustom), upstreamVd: '0', rMode: d.rMode,
  };
}
function pvDefaults() {
  const d = PV_DEFAULTS;
  return {
    Isc: L(d.Isc), Voc: L(d.Voc), Impp: L(d.Impp), Vmpp: L(d.Vmpp), betaVoc: L(d.betaVoc),
    ocpr: L(d.ocpr), nModules: L(d.nModules), strings: L(d.strings), Tmin: L(d.Tmin), fuse: '', ocpdDown: '',
    install: d.install, length: L(d.length), ambient: L(d.ambient), pvGroupRow: '1', groupN: '1',
    vdLimit: L(d.vdLimit), theta: L(d.theta),
  };
}

export function createCablesTool({ root, toast, changed }) {
  const $ = sel => root.querySelector(sel);
  const state = { mode: 'ac', ac: acDefaults(), pv: pvDefaults() };

  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (stored?.mode === 'ac' || stored?.mode === 'pv') state.mode = stored.mode;
    for (const m of ['ac', 'pv']) {
      for (const [k, v] of Object.entries(stored?.[m] || {})) {
        if (k in state[m] && typeof v === typeof state[m][k]) state[m][k] = v;
      }
    }
  } catch { /* storage is optional */ }

  const form = $('#cb-form');
  const out = $('#cb-results');
  const openGroups = { ac: new Set(OPEN_DEFAULT.ac), pv: new Set(OPEN_DEFAULT.pv) };
  let detailsOpen = false;

  function persist() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch { /* ignore */ }
    changed();
  }

  /* ── form ──────────────────────────────────────────────────────────── */
  function control(f, s) {
    const id = `cb-${state.mode}-${f.name}`;
    const label = `<span class="lbl" data-i18n="${f.label || `cb.f.${f.name}`}"></span>`;
    const options = typeof f.options === 'function' ? f.options(s) : f.options;
    if (f.kind === 'sel') {
      if (options && !options.some(o => o.v === s[f.name])) s[f.name] = options[0].v;
      const o = options.map(o => `<option value="${o.v}"${o.v === s[f.name] ? ' selected' : ''}${o.key ? ` data-i18n="${o.key}"` : ''}>${o.text ?? ''}</option>`).join('');
      return `<label class="field" data-field="${f.name}">${label}<select id="${id}" name="${f.name}">${o}</select><span class="err"></span></label>`;
    }
    if (f.kind === 'seg') {
      const o = options.map(o => `<button type="button" data-seg="${f.name}" data-v="${o.v}" aria-pressed="${o.v === s[f.name]}"${o.key ? ` data-i18n="${o.key}"` : ''}>${o.text ?? ''}</button>`).join('');
      return `<div class="field" data-field="${f.name}">${label}<div class="cb-seg" role="group">${o}</div></div>`;
    }
    if (f.kind === 'chk') {
      return `<label class="cb-check" data-field="${f.name}"><input type="checkbox" name="${f.name}" id="${id}"${s[f.name] ? ' checked' : ''}><span data-i18n="cb.f.${f.name}"></span></label>`;
    }
    const ph = f.placeholder ? ` data-ph="${f.placeholder}"` : '';
    const input = `<input class="cb-num" type="text" inputmode="decimal" id="${id}" name="${f.name}" value="${escapeAttr(s[f.name])}"${ph}>`;
    return `<label class="field" data-field="${f.name}">${label}${f.unit ? `<span class="input-unit">${input}<i>${f.unit}</i></span>` : input}<span class="err"></span></label>`;
  }

  function renderForm() {
    const s = state[state.mode];
    const groups = state.mode === 'ac' ? AC_GROUPS : PV_GROUPS;
    let html = '';
    for (const g of groups) {
      const byName = Object.fromEntries(g.fields.filter(f => f.name).map(f => [f.name, f]));
      const done = new Set();
      let body = '';
      for (const f of g.fields) {
        if (f.row) {
          const vis = f.row.map(n => byName[n]).filter(x => !x.show || x.show(s));
          if (vis.length === 2) body += `<div class="row-2">${vis.map(x => control(x, s)).join('')}</div>`;
          else if (vis.length === 1) body += control(vis[0], s);
          f.row.forEach(n => done.add(n));
          continue;
        }
        if (done.has(f.name) || (f.show && !f.show(s))) continue;
        body += control(f, s);
      }
      const open = openGroups[state.mode].has(g.key);
      html += `<details class="sz-step cb-step" data-group="${g.key}"${open ? ' open' : ''}>
        <summary class="sz-step-head">
          <span class="sz-step-icon" aria-hidden="true"><svg viewBox="0 0 24 24" class="i-step"><path d="${ICONS[g.key] || ICONS.default}"/></svg></span>
          <span class="sz-step-text"><span class="sz-step-title" data-i18n="${g.key}"></span><span class="sz-step-status" data-summary="${g.key}"></span></span>
          <svg class="sz-step-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>
        </summary>
        <fieldset class="group sz-step-body"><legend class="sr-only" data-i18n="${g.key}"></legend>${body}</fieldset>
      </details>`;
    }
    html = `<div class="sz-steps">${html}</div>`;
    form.innerHTML = html;
    applyStatic(form);
    for (const el of form.querySelectorAll('[data-ph]')) el.placeholder = t(el.dataset.ph);
  }

  function rerenderKeepFocus() {
    const active = document.activeElement;
    const name = active && form.contains(active) ? active.name || null : null;
    renderForm();
    if (name) form.querySelector(`[name="${name}"]`)?.focus();
  }

  form.addEventListener('input', (e) => {
    const el = e.target;
    if (!el.name) return;
    const s = state[state.mode];
    s[el.name] = el.type === 'checkbox' ? el.checked : el.value;
    if (el.tagName === 'SELECT' || el.type === 'checkbox') rerenderKeepFocus();
    update();
  });
  form.addEventListener('toggle', (e) => {
    const g = e.target.dataset?.group;
    if (!g) return;
    if (e.target.open) openGroups[state.mode].add(g); else openGroups[state.mode].delete(g);
  }, true);
  out.addEventListener('toggle', (e) => {
    if (e.target.classList?.contains('cb-details')) detailsOpen = e.target.open;
  }, true);

  /* One-line summaries shown on each section header. */
  function summaries() {
    const s = state[state.mode];
    const num = (v, u) => (String(v ?? '').trim() === '' ? '—' : `${String(v).trim()}${u ? ` ${u}` : ''}`);
    const lists = state.mode === 'ac' ? {
      'cb.g.circuit': [t(`cb.s.${s.system}`), s.basis === 'P' ? num(s.P, 'kW') : num(s.IB, 'A'), num(s.length, 'm')],
      'cb.g.cable': [s.conductor, s.insulation === 'PVC' ? 'PVC' : 'XLPE', t(`cb.o.${s.construction}`)],
      'cb.g.install': [s.method, isBuried(s) ? num(s.groundTemp, '°C') : num(s.ambient, '°C'), `${num(s.groupN)} ${t('cb.s.circuits')}`],
      'cb.g.protection': [t(`cb.s.${s.device}`), String(s.In).trim() ? num(s.In, 'A') : t('cb.f.In.auto')],
      'cb.g.fault': [s.earthing, s.earthing === 'TT' ? `RA ${num(s.RA, 'Ω')}` : `Ze ${num(s.Ze, 'Ω')}`, Number(s.rcd) > 0 ? `${Number(s.rcd) * 1000} mA` : t('cb.s.noRcd')],
      'cb.g.vd': [s.vdBasis === 'custom' ? num(s.vdCustom, '%') : t(`cb.s.vd.${s.vdBasis}`), s.vdBasis === 'elot' ? t(`cb.o.${s.load}`) : ''],
    } : {
      'cb.g.module': [`Isc ${num(s.Isc, 'A')}`, `Voc ${num(s.Voc, 'V')}`],
      'cb.g.string': [`${num(s.nModules)} × ${num(s.strings)}`, `Tmin ${num(s.Tmin, '°C')}`],
      'cb.g.install': [t(`cb.o.${s.install}`), num(s.length, 'm'), num(s.ambient, '°C')],
    };
    for (const el of form.querySelectorAll('[data-summary]')) {
      el.textContent = (lists[el.dataset.summary] || []).filter(Boolean).join(' · ');
    }
  }

  form.addEventListener('click', (e) => {
    const b = e.target.closest('[data-seg]');
    if (!b) return;
    const s = state[state.mode];
    const name = b.dataset.seg;
    const prev = s[name];
    s[name] = b.dataset.v;
    if (name === 'construction' && !methodFits(s.method, s.construction)) s.method = METHOD_SWAP[s.method] || 'C';
    // TN: disconnection by the protective device unless an RCD is chosen; TT relies on an RCD.
    if (name === 'earthing' && prev !== s.earthing) s.rcd = s.earthing === 'TN' ? '0' : (Number(s.rcd) > 0 ? s.rcd : '0.03');
    renderForm();
    update();
  });

  for (const b of root.querySelectorAll('[data-cb-mode]')) {
    b.addEventListener('click', () => {
      state.mode = b.dataset.cbMode;
      syncModes();
      renderForm();
      update();
    });
  }
  function syncModes() {
    for (const b of root.querySelectorAll('[data-cb-mode]')) b.setAttribute('aria-selected', String(b.dataset.cbMode === state.mode));
  }

  $('#cb-reset').addEventListener('click', () => {
    state[state.mode] = state.mode === 'ac' ? acDefaults() : pvDefaults();
    renderForm();
    update();
    toast(t('toast.reset'));
  });

  /* ── reading inputs ────────────────────────────────────────────────── */
  function requireFields(names, n, fieldErrors) {
    for (const name of names) if (n[name] == null && !fieldErrors[name]) fieldErrors[name] = 'cb.e.number';
  }
  function readNumbers(names, s, fieldErrors) {
    const n = {};
    for (const name of names) {
      const raw = String(s[name] ?? '').trim();
      if (raw === '') { n[name] = null; continue; }
      const v = parseNum(raw);
      if (!Number.isFinite(v)) { fieldErrors[name] = 'cb.e.number'; n[name] = null; } else n[name] = v;
    }
    return n;
  }

  function acInput(fieldErrors) {
    const s = state.ac;
    const n = readNumbers(['IB', 'P', 'cosphi', 'length', 'parallel', 'ambient', 'groundTemp', 'groupN', 'trays', 'h3', 'In', 'Ia', 'RA', 'Ze', 'IkMax', 'tClear', 'I2t', 'vdCustom', 'upstreamVd'], s, fieldErrors);
    requireFields(['cosphi', 'length', 'parallel', 'groupN', s.basis === 'P' ? 'P' : 'IB', isBuried(s) ? 'groundTemp' : 'ambient',
      ...(s.groupRow === 'trays' && !isBuried(s) ? ['trays'] : []), ...(s.vdBasis === 'custom' ? ['vdCustom'] : [])], n, fieldErrors);
    const IB = s.basis === 'P' ? designCurrent({ system: s.system, P: n.P, cosphi: n.cosphi }) : n.IB;
    const buried = isBuried(s);
    let group;
    if (buried) group = { table: s.method === 'D1' ? 'B52_19' : 'B52_18', n: n.groupN ?? 1, clearance: s.clearance };
    else if (s.groupRow === 'trays') group = { table: s.method === 'F' ? 'B52_21' : 'B52_20', layout: s.layout, trays: n.trays ?? 1, n: n.groupN ?? 1 };
    else group = { table: 'B52_17', row: s.groupRow, n: n.groupN ?? 1 };
    return {
      system: s.system, IB, cosphi: n.cosphi, length: n.length,
      conductor: s.conductor, insulation: s.insulation, construction: s.construction, method: s.method, arrangement: s.arrangement,
      ambient: n.ambient ?? 30, groundTemp: n.groundTemp ?? 20, soilRho: Number(s.soilRho),
      group, h3: s.system === '3phN' ? (n.h3 ?? 0) : 0, parallel: n.parallel ?? 1,
      device: s.device, In: n.In, Ia: n.Ia, earthing: s.earthing, Ze: n.Ze, RA: n.RA, rcd: Number(s.rcd),
      finalCircuit: s.finalCircuit, sockets: s.sockets, IkMax: n.IkMax, tClear: n.tClear, I2t: n.I2t,
      vdBasis: s.vdBasis, supply: s.supply, load: s.load, vdCustom: n.vdCustom, upstreamVd: n.upstreamVd ?? 0, rMode: s.rMode,
    };
  }

  function pvInput(fieldErrors) {
    const s = state.pv;
    const n = readNumbers(['Isc', 'Voc', 'Impp', 'Vmpp', 'betaVoc', 'ocpr', 'nModules', 'strings', 'Tmin', 'fuse', 'ocpdDown', 'length', 'ambient', 'groupN', 'vdLimit', 'theta'], s, fieldErrors);
    requireFields(['Isc', 'Voc', 'Impp', 'Vmpp', 'betaVoc', 'nModules', 'strings', 'Tmin', 'length', 'ambient', 'groupN', 'vdLimit', 'theta'], n, fieldErrors);
    return { ...n, install: s.install, groupRow: s.pvGroupRow, groupN: n.groupN ?? 1 };
  }

  function showFieldErrors(fieldErrors) {
    for (const lab of form.querySelectorAll('[data-field]')) {
      const key = fieldErrors[lab.dataset.field];
      const err = lab.querySelector('.err');
      if (err) err.textContent = key ? t(key) : '';
      lab.classList.toggle('invalid', Boolean(key));
    }
  }

  /* ── results ───────────────────────────────────────────────────────── */
  const sizeText = v => (v == null ? t('cb.crit.none') : `${fmtNum(v, 1)} mm²`);
  const kv = (label, value, cls = '') => `<div class="${cls}"><dt>${label}</dt><dd>${value}</dd></div>`;
  const withRef = (v, text) => (text && text !== '—' ? `${fmtNum(v, 2)} · ${ref(text)}` : fmtNum(v, 2));
  const ref = (text) => {
    let out2 = String(text ?? '');
    for (const k of new Set([...DATA.g18.clearance, ...DATA.g19.clearance])) out2 = out2.replace(`, ${k})`, `, ${t(`cb.c.${k}`)})`);
    for (const k of new Set([...Object.keys(DATA.g20.data), ...Object.keys(DATA.g21.data)])) out2 = out2.replace(k, t(`cb.l.${k}`));
    return getLangDecimal(out2);
  };
  const ICON_OK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  const ICON_BAD = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  const ICON_SKIP = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12h12"/></svg>';

  /** One criterion card: title, required size, a one-line check, optional meter. */
  function crit({ key, title, size, line, status, governing, meter }) {
    const icon = status === 'ok' ? ICON_OK : status === 'bad' ? ICON_BAD : ICON_SKIP;
    const bar = meter ? `<span class="cb-meter${meter.pct > 100 ? ' over' : ''}"><i data-w="${Math.min(100, Math.max(0, meter.pct)).toFixed(1)}"></i></span>` : '';
    return `<div class="cb-crit ${status}${governing ? ' gov' : ''}" data-crit="${key}">
      <div class="cb-crit-top"><span class="cb-crit-icon">${icon}</span><span class="cb-crit-title">${title}</span>${governing ? `<span class="cb-gov">${t('cb.res.governs')}</span>` : ''}</div>
      <b${/\d/.test(size) ? '' : ' class="txt"'}>${size}</b>
      ${bar}
      <small>${line}</small>
    </div>`;
  }

  function cableFormula(r, s) {
    const S = fmtNum(r.S, 1);
    const mat = `${s.conductor} ${s.insulation === 'PVC' ? 'PVC' : 'XLPE'}`;
    let f;
    if (s.construction === 'multi') {
      const cores = { '1ph': 3, '3ph': 4, '3phN': 5 }[s.system];
      f = r.Spe === r.S ? `${cores}G${S}` : `${cores - 1}×${S} + ${fmtNum(r.Spe, 1)}`;
    } else {
      const live = { '1ph': 2, '3ph': 3, '3phN': 4 }[s.system];
      f = `${live}×1×${S} + PE 1×${fmtNum(r.Spe, 1)}`;
    }
    return `${r.parallel > 1 ? `${r.parallel} × (${f})` : f} · ${mat}`;
  }

  function hero({ status, size, formula, metrics }) {
    return `
      <section class="card hero cb-hero ${status}">
        <div class="hero-main">
          <div class="eyebrow">${t('cb.res.cable')}</div>
          <div class="hero-value">${size}<span class="unit">mm²</span></div>
          <div class="hero-sub">${escapeHtml(formula)}</div>
          <div class="cb-status ${status}">${status === 'ok' ? ICON_OK : status === 'fail' ? ICON_BAD : ICON_SKIP}<span>${t(`cb.res.${status}`)}</span></div>
        </div>
        <dl class="metrics">${metrics}</dl>
      </section>`;
  }

  /** Meter widths through the CSSOM: the CSP forbids inline style attributes. */
  function sizeMeters() {
    for (const el of out.querySelectorAll('.cb-meter i[data-w]')) el.style.width = `${el.dataset.w}%`;
  }

  function details(rows) {
    return `<details class="card cb-details"${detailsOpen ? ' open' : ''}>
      <summary><span>${t('cb.res.calc')}</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></summary>
      <dl class="table cb-table">${rows}</dl>
    </details>`;
  }

  function renderAc(r, input) {
    const s = state.ac;
    const fails = [];
    if (!r.vd.ok) fails.push('vd');
    if (r.loop && r.loop.ok === false) fails.push('loop');
    if (r.sc.status === 'fail') fails.push('sc');
    if (r.notes.some(n => n.level === 'error')) fails.push('note');
    const partial = r.sc.status === 'not_checked' || !r.loop;
    const status = fails.length ? 'fail' : partial ? 'partial' : 'ok';
    const gov = new Set(r.governing);
    const A = v => `${fmtNum(v, 1)} A`;
    const P = v => `${fmtNum(v, 2)} %`;

    // Fault-loop card.
    let loopCard;
    if (!r.loop) loopCard = { size: t('cb.crit.notChecked'), line: t('cb.line.loopMissing'), status: 'skip' };
    else if (s.earthing === 'TT') {
      loopCard = { size: t('cb.crit.indep'), line: `RA ${fmtNum(r.loop.RA, 1)} Ω ≤ ${fmtNum(r.loop.raMaxGr, 1)} Ω`, status: r.loop.ok ? 'ok' : 'bad' };
    } else {
      loopCard = { size: r.sizes.loop != null ? sizeText(r.sizes.loop) : t('cb.crit.none'), line: `Zs ${fmtNum(r.loop.Zs, 2)} Ω ≤ ${fmtNum(r.loop.ZsMax, 2)} Ω`, status: r.loop.ok ? 'ok' : 'bad' };
    }
    const scCard = r.sc.status === 'not_checked'
      ? { size: t('cb.crit.notChecked'), line: t('cb.line.scMissing'), status: 'skip' }
      : { size: sizeText(r.sizes.sc), line: `k²S² ${r.sc.status === 'ok' ? '≥' : '<'} I²t`, status: r.sc.status === 'ok' ? 'ok' : 'bad' };

    const cards = [
      crit({ key: 'thermal', title: t('cb.crit.thermal'), size: sizeText(r.sizes.thermal), line: `Iz ${A(r.Iz)} ≥ In ${A(r.In)}`, status: 'ok', governing: gov.has('thermal') }),
      crit({ key: 'vd', title: t('cb.crit.vd'), size: sizeText(r.sizes.vd), line: `${P(r.vd.total)} ${t('cb.line.of')} ${fmtNum(r.vd.limit, 1)} %`, status: r.vd.ok ? 'ok' : 'bad', governing: gov.has('vd'), meter: { pct: 100 * r.vd.total / r.vd.limit } }),
      crit({ key: 'sc', title: t('cb.crit.sc'), ...scCard, governing: gov.has('sc') }),
      crit({ key: 'loop', title: t('cb.crit.loop'), ...loopCard, governing: gov.has('loop') }),
      crit({ key: 'min', title: t('cb.crit.min'), size: sizeText(r.sizes.min), line: `${s.conductor} ≥ ${fmtNum(r.sizes.min, 1)} mm²`, status: 'ok', governing: gov.has('min') }),
    ].join('');

    const rows = [
      kv(t('cb.k.method'), `${r.method} · ${r.table} · ${r.column}`),
      kv(t('cb.k.IB'), A(input.IB)),
      r.harm.sizingCurrent !== input.IB ? kv(t('cb.k.Isize'), A(r.harm.sizingCurrent)) : '',
      kv(t('cb.k.I0'), A(r.I0)),
      kv(t('cb.k.kT'), withRef(r.kT.value, r.kT.ref)),
      isBuried(s) ? kv(t('cb.k.kS'), withRef(r.kS.value, r.kS.ref)) : '',
      kv(t('cb.k.kG'), withRef(r.kG.value, r.kG.ref)),
      r.harm.factor !== 1 ? kv(t('cb.k.kH'), `${fmtNum(r.harm.factor, 2)} · E.52.1`) : '',
      kv(t('cb.k.kTot'), fmtNum(r.kTotal, 3)),
      kv(t('cb.k.Iz'), A(r.Iz), 'strong'),
      kv(t('cb.k.I2'), `${A(r.I2)} ≤ ${A(1.45 * r.Iz)}`),
      kv(t('cb.k.vd'), `${fmtNum(r.vd.volts, 2)} V · ${P(r.vd.pct)}`),
      r.sc.status !== 'not_checked' ? kv(t('cb.k.k'), fmtNum(r.sc.k, 0)) : '',
      r.sc.status !== 'not_checked' ? kv(t('cb.k.energy'), `${fmtExp(r.sc.energy)} ≤ ${fmtExp((r.sc.k * r.S) ** 2)} A²s`) : '',
      r.loop && s.earthing === 'TN' ? kv(t('cb.k.Ia'), `${A(r.loop.Ia)} · ${r.loop.IaRef}`) : '',
      r.loop && s.earthing === 'TT' ? kv(t('cb.k.RA'), `${fmtNum(r.loop.raMaxGr, 1)} Ω · ${fmtNum(r.loop.raMaxStd, 0)} Ω`) : '',
      kv(t('cb.k.tmax'), `${fmtNum(r.tmax.t, 2)} s`),
    ].join('');

    out.innerHTML = hero({
      status, size: fmtNum(r.S, 1), formula: cableFormula(r, s),
      metrics: [
        kv(t('cb.res.Iz'), A(r.Iz), 'accent'),
        kv(t('cb.res.In'), `${{ 'MCB-B': 'B ', 'MCB-C': 'C ', 'MCB-D': 'D ', gG: 'gG ', CB: '' }[s.device]}${fmtNum(r.In, 0)} A`),
        kv(t('cb.res.vd'), P(r.vd.total)),
        kv(t('cb.res.pe'), `${fmtNum(r.Spe, 1)} mm²`),
      ].join(''),
    }) + `<section class="cb-crits">${cards}</section>` + details(rows);
    sizeMeters();
  }

  function renderPv(r) {
    const fuseBad = !r.fuseOk;
    const fails = [];
    if (r.notes.some(n => n.level === 'error')) fails.push('note');
    if (!r.vocOk) fails.push('voc');
    if (r.sVd == null) fails.push('vd');
    if (fuseBad) fails.push('fuse');
    const status = fails.length ? 'fail' : r.fuseNeeded == null ? 'partial' : 'ok';
    const A = v => `${fmtNum(v, 1)} A`;
    const governsVd = r.sVd != null && r.sVd > r.sThermal;

    let fuseCard;
    if (r.fuseNeeded == null) fuseCard = { size: t('cb.crit.notChecked'), line: t('cb.line.ocprMissing'), status: 'skip' };
    else if (!r.fuseNeeded) fuseCard = { size: t('cb.pv.fuse.no'), line: `${A(r.reverse)} ≤ ${A(state.pv.ocpr ? parseNum(state.pv.ocpr) : NaN)}`, status: 'ok' };
    else fuseCard = { size: r.fuse ? `${fmtNum(r.fuse, 0)} A gPV` : t('cb.crit.noFuse'), line: r.fuseRange ? `${fmtNum(r.fuseRange[0], 1)} – ${fmtNum(r.fuseRange[1], 1)} A` : t('cb.line.noFuse'), status: fuseBad ? 'bad' : 'ok' };

    const cards = [
      crit({ key: 'thermal', title: t('cb.crit.thermal'), size: sizeText(r.sThermal), line: `Iz ${A(r.Iz)} ≥ ${A(r.IzReq)}`, status: 'ok', governing: !governsVd }),
      crit({ key: 'vd', title: t('cb.crit.vd'), size: sizeText(r.sVd), line: r.vdPct == null ? '—' : `${fmtNum(r.vdPct, 2)} % ${t('cb.line.of')} ${fmtNum(parseNum(state.pv.vdLimit), 1)} %`, status: r.sVd == null ? 'bad' : 'ok', governing: governsVd, meter: r.vdPct == null ? null : { pct: 100 * r.vdPct / parseNum(state.pv.vdLimit) } }),
      crit({ key: 'voc', title: t('cb.crit.voc'), size: `${fmtNum(r.vocMax, 0)} V`, line: `≤ 1500 V DC`, status: r.vocOk ? 'ok' : 'bad', meter: { pct: 100 * r.vocMax / 1500 } }),
      crit({ key: 'fuse', title: t('cb.crit.fuse'), ...fuseCard }),
    ].join('');

    const rows = [
      kv(t('cb.k.vocMax'), `${fmtNum(r.vocMax, 1)} V`),
      kv(t('cb.k.IscMax'), A(r.IscMax)),
      kv(t('cb.k.reverse'), A(r.reverse)),
      r.fuseRange ? kv(t('cb.k.fuseRange'), `${fmtNum(r.fuseRange[0], 2)} – ${fmtNum(r.fuseRange[1], 2)} A`) : '',
      kv(t('cb.k.IzReq'), A(r.IzReq)),
      kv(t('cb.k.I0'), `${A(r.I0)} · EN 50618 A.3`),
      kv(t('cb.k.kT'), `${fmtNum(r.kT.value, 2)} (${r.kT.used} °C)`),
      kv(t('cb.k.kG'), withRef(r.kG.value, r.kG.ref)),
      kv(t('cb.k.Iz'), A(r.Iz), 'strong'),
      kv(t('cb.k.Vstring'), `${fmtNum(r.Vstring, 1)} V`),
      kv(t('cb.k.vdDc'), r.vdPct == null ? '—' : `${fmtNum(r.vdPct, 2)} %`),
    ].join('');

    out.innerHTML = hero({
      status, size: fmtNum(r.S, 1), formula: `H1Z2Z2-K 1×${fmtNum(r.S, 1)} · Cu`,
      metrics: [
        kv(t('cb.res.Iz'), A(r.Iz), 'accent'),
        kv(t('cb.k.IzReq'), A(r.IzReq)),
        kv(t('cb.res.vd'), r.vdPct == null ? '—' : `${fmtNum(r.vdPct, 2)} %`),
        kv(t('cb.crit.fuse'), r.fuseNeeded == null ? '—' : r.fuseNeeded ? (r.fuse ? `${fmtNum(r.fuse, 0)} A` : t('cb.crit.noFuse')) : t('cb.pv.fuse.no')),
      ].join(''),
    }) + `<section class="cb-crits">${cards}</section>` + details(rows);
    sizeMeters();
  }

  function renderError(codes) {
    out.innerHTML = `<section class="card cb-error">${codes.map(c => `<p>${escapeHtml(t(`cb.e.${c}`))}</p>`).join('')}</section>`;
  }

  function update() {
    summaries();
    const fieldErrors = {};
    if (state.mode === 'ac') {
      const input = acInput(fieldErrors);
      showFieldErrors(fieldErrors);
      if (Object.keys(fieldErrors).length) { out.classList.add('stale'); persist(); return; }
      out.classList.remove('stale');
      const r = sizeAc(input);
      if (!r.ok) {
        const fieldOf = { IB: state.ac.basis === 'P' ? 'P' : 'IB', length: 'length', cosphi: 'cosphi', parallel: 'parallel', In: 'In', In_below_IB: 'In', group_n: 'groupN', group_n_range: 'groupN', group_trays_range: 'trays', temp_range: isBuried(state.ac) ? 'groundTemp' : 'ambient', temp_insulation: 'ambient', soil_range: 'soilRho', method_construction: 'method', group_layout_formation: 'layout' };
        const fe = {};
        for (const c of r.errors) if (fieldOf[c]) fe[fieldOf[c]] = `cb.e.${c}`;
        showFieldErrors(fe);
        renderError(r.errors);
      } else renderAc(r, input);
    } else {
      const input = pvInput(fieldErrors);
      showFieldErrors(fieldErrors);
      if (Object.keys(fieldErrors).length) { out.classList.add('stale'); persist(); return; }
      out.classList.remove('stale');
      const r = sizePv(input);
      if (!r.ok) {
        const fe = {};
        const own = ['pv_temp_range', 'no_size_thermal', 'betaVoc'];
        for (const c of r.errors) fe[c === 'pv_temp_range' ? 'ambient' : c] = own.includes(c) ? `cb.e.${c}` : 'cb.e.number';
        showFieldErrors(fe);
        const shown = r.errors.filter(c => own.includes(c));
        renderError(shown.length ? shown : ['number']);
      } else renderPv(r);
    }
    persist();
  }

  renderForm();
  syncModes();
  update();

  return {
    id: 'cables',
    onShow() { update(); },
    onLangChange() {
      nf = {};
      renderForm();
      update();
    },
    hashParams() {
      const p = new URLSearchParams();
      p.set('m', state.mode);
      p.set('d', JSON.stringify(state[state.mode]));
      return p;
    },
    applyHash(p) {
      const m = p.get('m');
      if (m !== 'ac' && m !== 'pv') return;
      state.mode = m;
      try {
        const d = JSON.parse(p.get('d') || '{}');
        for (const [k, v] of Object.entries(d)) if (k in state[m] && typeof v === typeof state[m][k]) state[m][k] = v;
      } catch { /* ignore a broken link */ }
      syncModes();
      renderForm();
      update();
    },
  };
}

function fmtExp(v) {
  if (!Number.isFinite(v)) return '—';
  if (v === 0) return '0';
  const e = Math.floor(Math.log10(Math.abs(v)));
  return `${fmtNum(v / 10 ** e, 2)} × 10${superscript(String(e))}`;
}
function superscript(s) {
  return s.replace(/-/g, '⁻').replace(/\d/g, d => '⁰¹²³⁴⁵⁶⁷⁸⁹'[d]);
}
function getLangDecimal(s) {
  return getLang() === 'el' ? s.replace(/(\d)\.(\d+)(?= K·m\/W)/g, '$1,$2') : s;
}
function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}
function escapeAttr(s) {
  return escapeHtml(s ?? '');
}
