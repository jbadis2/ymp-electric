/**
 * PV Sizing Calculator — tool module for the YMP Electric shell.
 *
 * Calculation and validation come unchanged from calc.js (port of the
 * "Solar Sizing Calculator" workbook). The interface is result-first:
 * headline results, a modules-per-string stepper with the allowed range, and
 * one card per inverter type (inverters with the same module count) showing
 * the strings, the modules left over and the balanced suggestion.
 * Theme, language, share link, print, toasts and the URL hash belong to the
 * shell. All DOM lookups stay inside `root`.
 */
import { buildSizingInverterPlan, calculate, DEFAULTS, LIMITS, sizingInverterGroups, validate } from './calc.js?v=__BUILD__';
import { getLang, getLocale, t } from './i18n.js?v=__BUILD__';
import {
  MAX_PLAN_INVERTERS, MAX_PLAN_MODULES, MAX_PLAN_MODULE_WP, MIN_PLAN_MODULE_WP,
} from '../inverter-plan.js?v=__BUILD__';

const STORAGE_KEY = 'ymp:sizing:v1';
const MAX_CHIPS = 14;   // string chips drawn per card before "+N"

/* Form steps (Project → Module → Inverter): the fields each step needs for the
   calculation. Names are optional. */
const STEPS = {
  project: ['C3'],
  module: ['C7', 'C8', 'C9', 'C13', 'C14'],
  inverter: ['C18', 'C19', 'C20', 'C21', 'C22'],
};

export function createSizingTool({ root, toast, changed }) {
  const $ = selector => root.querySelector(selector);
  const form = $('#sz-form');
  const results = $('.results');
  const exportButton = $('#sz-export-layout');
  const exportStatus = $('#sz-export-status');
  let exportData = null;
  // Only the fields that exist in the form (the workbook's Isc, Imp and
  // efficiency cells are not used by any formula and are not shown).
  const fields = Object.keys(DEFAULTS).filter(field => form.elements.namedItem(field));
  const numericFields = Object.keys(LIMITS).filter(field => fields.includes(field));

  let numbers;
  function rebuildFormatters() {
    const nf = (digits, max = digits) => new Intl.NumberFormat(getLocale(), {
      minimumFractionDigits: digits, maximumFractionDigits: max, useGrouping: false,
    });
    numbers = { fixed: nf(2), int: nf(0), input: nf(0, 20) };
  }
  rebuildFormatters();
  const fmt = {
    kw: value => numbers.fixed.format(value),
    v: value => `${numbers.fixed.format(value)} V`,
    ratio: value => numbers.fixed.format(value),
    int: value => numbers.int.format(value),
    input: value => numbers.input.format(value),
  };
  const outputs = { F3: fmt.kw, F6: fmt.int, F7: fmt.int, F22: fmt.ratio };

  function normalizeNumber(raw) {
    return String(raw ?? '').trim().replace(/\s/g, '').replace(',', '.').replace('−', '-');
  }

  function parseNum(raw) {
    const text = normalizeNumber(raw);
    if (!/^-?(\d+\.?\d*|\.\d+)$/.test(text)) return NaN;
    return Number(text);
  }

  function localizedNumber(value) {
    const plain = normalizeNumber(value);
    return getLang() === 'el' ? plain.replace('.', ',') : plain;
  }

  function reformatInputs() {
    for (const field of numericFields) {
      const value = state.inputs[field];
      if (Number.isFinite(parseNum(value))) state.inputs[field] = localizedNumber(value);
    }
  }

  function defaultTexts() {
    return Object.fromEntries(fields.map(field => {
      const value = DEFAULTS[field];
      return [field, typeof value === 'number' ? fmt.input(value) : value ?? ''];
    }));
  }

  const state = { inputs: defaultTexts() };

  function loadStored() {
    try {
      const stored = JSON.parse(localStorage.getItem(STORAGE_KEY));
      for (const field of fields) {
        const value = stored?.inputs?.[field];
        if (typeof value === 'string') state.inputs[field] = field in LIMITS ? value : value.slice(0, 80);
      }
    } catch { /* Storage is optional. */ }
  }

  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ inputs: state.inputs }));
    } catch { /* Storage is optional. */ }
    changed();
  }

  function syncForm() {
    for (const field of fields) form.elements.namedItem(field).value = state.inputs[field];
  }

  function showErrors(errors) {
    const messages = new Map(errors.map(({ field, code, params }) => [field, t(`err.${code}`, params)]));
    for (const label of form.querySelectorAll('[data-field]')) {
      const field = label.dataset.field;
      const message = messages.get(field) ?? '';
      label.querySelector('.err').textContent = message;
      label.classList.toggle('invalid', Boolean(message));
      form.elements.namedItem(field).setAttribute('aria-invalid', String(Boolean(message)));
    }
  }

  const display = (value, format = fmt.int) => (Number.isFinite(value) ? format(value) : '—');
  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  };

  /* ── modules per string: allowed range bar + status ──────────────────── */
  function renderRange(input, result) {
    const { H6 } = input;
    const { F8, F9, F13, F18, F19 } = result;
    const hasRange = Number.isFinite(F8) && Number.isFinite(F9);
    $('#sz-range').hidden = !hasRange;

    const below = hasRange && Number.isFinite(H6) && H6 < F8;
    const above = hasRange && Number.isFinite(H6) && H6 > F9;
    const within = hasRange && Number.isFinite(H6) && !below && !above;
    const field = $('[data-field="H6"]');
    field.classList.toggle('sz-ok', within);
    field.classList.toggle('sz-bad', below || above);
    const status = $('#sz-string-status');
    status.className = `sz-status${within ? ' sz-ok' : below || above ? ' sz-bad' : ''}`;
    status.textContent = above ? t('strings.above') : below ? t('strings.below') : within ? t('strings.within') : '';

    const capacity = $('#sz-capacity');
    capacity.hidden = !Number.isFinite(F13);
    if (Number.isFinite(F13)) capacity.textContent = t('strings.capacity', { n: fmt.int(F13) });

    if (!hasRange) return;
    $('#sz-range-text').textContent = t('strings.range', { min: fmt.int(F8), max: fmt.int(F9) });
    $('#sz-volts').textContent = [
      Number.isFinite(F18) ? t('strings.cold', { v: fmt.v(F18) }) : '',
      Number.isFinite(F19) ? t('strings.hot', { v: fmt.v(F19) }) : '',
    ].filter(Boolean).join(' · ');

    // Scale: 0 … a little beyond the larger of the max limit and the chosen value.
    const top = Math.max(F9, Number.isFinite(H6) ? H6 : 0) * 1.15 || 1;
    const pos = value => `${Math.max(0, Math.min(100, (value / top) * 100)).toFixed(2)}%`;
    const fill = $('#sz-range-fill');
    fill.style.left = pos(F8);
    fill.style.width = `calc(${pos(F9)} - ${pos(F8)})`;
    const dot = $('#sz-range-dot');
    dot.hidden = !Number.isFinite(H6);
    if (Number.isFinite(H6)) dot.style.left = pos(H6);
    dot.classList.toggle('bad', below || above);
  }

  /* ── one card per inverter type ─────────────────────────────────────── */
  function chip(text, className) {
    return el('span', `sz-chip${className ? ` ${className}` : ''}`, text);
  }

  function stringChips(plan, leftover) {
    const box = el('div', 'sz-chips');
    let displayed = 0, total = 0;
    for (const { count, panels } of plan) {
      total += count;
      const visible = Math.min(count, MAX_CHIPS - displayed);
      for (let i = 0; i < visible; i++) box.append(chip(fmt.int(panels)));
      displayed += visible;
    }
    if (total > displayed) box.append(chip(`+${fmt.int(total - displayed)}`, 'more'));
    if (leftover > 0) box.append(chip(`+${fmt.int(leftover)}`, 'left'));
    return box;
  }

  function renderGroups(groups, H6, result) {
    const box = $('#sz-groups');
    const cards = groups.map(({ from, to, modules, strings, leftover, exact, selected }) => {
      const count = to - from + 1;
      const card = el('article', 'sz-group');
      const head = el('header', 'sz-group-head');
      head.append(el('span', 'sz-group-name', count === 1
        ? t('group.one', { n: fmt.int(from) })
        : t('group.many', { from: fmt.int(from), to: fmt.int(to) })));
      if (count > 1) head.append(el('span', 'sz-group-count', `× ${fmt.int(count)}`));
      const moduleCount = el('p', 'sz-group-modules');
      moduleCount.append(el('b', '', fmt.int(modules)), ` ${t('group.modules')}`);
      card.append(head, moduleCount);

      const words = {
        s: fmt.int(strings), n: fmt.int(H6 ?? 0), left: fmt.int(leftover),
        strings: t(strings === 1 ? 'group.string' : 'group.strings'),
        verb: t(leftover === 1 ? 'group.left1' : 'group.leftN'),
      };

      if (selected) {
        card.append(stringChips(selected.plan, 0));
        if (exact) {
          card.append(el('p', 'sz-group-balance', t('group.layout', words)));
        } else {
          card.append(el('p', 'sz-group-balance', t('group.recommended', {
            plan: selected.plan.map(p => `${fmt.int(p.count)} × ${fmt.int(p.panels)}`).join(' + '),
          })));
          if (H6 !== null) card.append(el('p', 'sz-group-line', t(strings === 0 ? 'group.tooLong' : 'group.withH6', words)));
        }
      } else {
        if (H6 !== null) card.append(stringChips([{ count: strings, panels: H6 }], leftover));
        card.classList.add('is-warn');
        card.append(el('p', 'sz-group-warn', t('group.none', {
          min: display(result.F8), max: display(result.F9),
        })));
      }

      if (Number.isFinite(result.F13) && (selected?.strings ?? strings) > result.F13) {
        card.classList.add('is-warn');
        card.append(el('p', 'sz-group-warn', t('group.overCapacity', { n: fmt.int(result.F13) })));
      }
      return card;
    });
    box.replaceChildren(...cards);
  }

  function renderExport(input, result, groups) {
    const { F6, F7, F8, F9, F13 } = result;
    const moduleWp = input.C7 * 1000;
    const complete = groups.length > 0 && Object.values(STEPS).every(step => step.every(field => Number.isFinite(input[field])));
    const valid = complete && [F6, F8, F9, F13].every(value => Number.isSafeInteger(value) && value > 0)
      && F8 <= F9 && groups.every(({ modules, selected }) => selected && selected.strings <= F13
        && selected.plan.reduce((sum, { count, panels }) => sum + count * panels, 0) === modules);
    const supported = moduleWp >= MIN_PLAN_MODULE_WP && moduleWp <= MAX_PLAN_MODULE_WP
      && F7 <= MAX_PLAN_INVERTERS && F6 <= MAX_PLAN_MODULES;
    exportData = valid && supported ? { moduleWp, groups, stringCapacity: F13 } : null;
    exportButton.disabled = !exportData;
    exportStatus.textContent = !valid ? t('export.unavailable')
      : !supported ? t('export.unsupported') : '';
    exportStatus.hidden = !exportStatus.textContent;
  }

  function render() {
    const input = Object.fromEntries(numericFields.map(field => {
      const text = state.inputs[field];
      return [field, text.trim() ? parseNum(text) : null];
    }));
    const errors = validate(input);
    const missingPower = [input.C3, input.C7, input.C18].some(value => value === null);
    const result = errors.length || missingPower ? {} : calculate(input);
    const noInverters = !Number.isSafeInteger(result.F7) || result.F7 < 1;
    showErrors(errors);
    results.classList.toggle('stale', errors.length > 0 || missingPower || noInverters);

    for (const [id, format] of Object.entries(outputs)) $(`#${id}`).textContent = display(result[id], format);
    $('#sz-kwp').hidden = !Number.isFinite(result.F3);
    const note = $('#sz-design-note');
    note.textContent = errors.length ? t('results.invalid')
      : missingPower ? t('results.missing')
      : noInverters ? t('results.noInverters') : '';
    note.hidden = !note.textContent;

    renderRange(input, result);
    const H6 = Number.isSafeInteger(input.H6) && input.H6 > 0 ? input.H6 : null;
    const groups = noInverters ? [] : sizingInverterGroups(result, H6);
    renderGroups(groups, H6, result);
    renderExport(input, result, groups);
    renderSteps(input, errors);
  }

  /* ── form steps ─────────────────────────────────────────────────────── */
  const steps = [...root.querySelectorAll('.sz-step')];

  function stepSummary(id, input) {
    const text = field => (state.inputs[field] || '').trim();
    if (id === 'project') return [text('C1'), `${fmt.input(input.C3)} kWp`].filter(Boolean).join(' · ');
    if (id === 'module') return [text('C6'), `${fmt.input(input.C7)} kWp`].filter(Boolean).join(' · ');
    return [text('C17'), `${fmt.input(input.C18)} kW`].filter(Boolean).join(' · ');
  }

  function stepState(id, input, errors) {
    const stepFields = [...root.querySelectorAll(`.sz-step[data-step="${id}"] [data-field]`)].map(node => node.dataset.field);
    const hasError = errors.some(e => stepFields.includes(e.field));
    const needed = STEPS[id];
    const filled = needed.filter(field => Number.isFinite(input[field])).length;
    return { hasError, done: !hasError && filled === needed.length, filled, total: needed.length };
  }

  function renderSteps(input, errors) {
    for (const step of steps) {
      const id = step.dataset.step;
      const s = stepState(id, input, errors);
      step.classList.toggle('is-done', s.done);
      step.classList.toggle('has-error', s.hasError);
      step.querySelector('[data-step-status]').textContent = s.hasError ? t('step.error')
        : s.done ? stepSummary(id, input)
        : t('step.progress', { n: fmt.int(s.filled), total: fmt.int(s.total) });
    }
  }

  /** Open the first step that still needs input (all closed when everything is filled). */
  function openFirstIncomplete() {
    const target = steps.find(step => !step.classList.contains('is-done'));
    for (const step of steps) step.open = step === target;
  }

  for (const [index, step] of steps.entries()) {
    step.querySelector('[data-step-next]')?.addEventListener('click', () => {
      const next = steps[index + 1];
      step.open = false;
      if (!next) return;
      next.open = true;
      const summary = next.querySelector('summary');
      summary.focus();
      summary.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
  }

  /* ── events ─────────────────────────────────────────────────────────── */
  form.addEventListener('input', ({ target }) => {
    if (!fields.includes(target.name)) return;
    state.inputs[target.name] = target.value;
    render();
    persist();
  });

  form.addEventListener('focusout', ({ target }) => {
    if (!numericFields.includes(target.name) || !Number.isFinite(parseNum(target.value))) return;
    const text = localizedNumber(target.value);
    target.value = text;
    state.inputs[target.name] = text;
    persist();
  });
  form.addEventListener('submit', event => event.preventDefault());

  exportButton.addEventListener('click', () => {
    if (!exportData) return;
    const { moduleWp, groups, stringCapacity } = exportData;
    const plan = buildSizingInverterPlan(moduleWp, groups, stringCapacity);
    if (!plan) { toast(t('export.failed')); return; }
    const url = URL.createObjectURL(new Blob([JSON.stringify(plan, null, 2)], { type: 'application/json' }));
    const link = el('a');
    link.href = url;
    link.download = 'pv-inverter-plan.json';
    link.hidden = true;
    root.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  // − / + next to "modules per string"
  for (const button of root.querySelectorAll('[data-h6-step]')) {
    button.addEventListener('click', () => {
      const current = parseNum(state.inputs.H6);
      const fallback = parseNum(String(calculate(Object.fromEntries(numericFields.map(f => [f, parseNum(state.inputs[f]) || null]))).F8));
      const base = Number.isFinite(current) ? current : (Number.isFinite(fallback) ? fallback : 1);
      const next = Math.max(1, Math.round(base) + (Number.isFinite(current) ? Number(button.dataset.h6Step) : 0));
      state.inputs.H6 = fmt.input(next);
      form.elements.namedItem('H6').value = state.inputs.H6;
      render();
      persist();
    });
  }

  $('#sz-reset').addEventListener('click', () => {
    state.inputs = defaultTexts();
    syncForm();
    render();
    openFirstIncomplete();
    persist();
    toast(t('toast.reset'));
  });

  loadStored();
  syncForm();
  render();
  openFirstIncomplete();

  /* ── tool API for the shell ──────────────────────────────────────── */
  return {
    id: 'sizing',
    onShow() {},
    onLangChange() {
      rebuildFormatters();
      reformatInputs();
      syncForm();
      render();
    },
    hashParams() {
      const params = new URLSearchParams();
      for (const field of fields) {
        const value = state.inputs[field];
        if (value) {
          const number = field in LIMITS ? parseNum(value) : NaN;
          params.set(field, Number.isFinite(number) ? normalizeNumber(value) : value);
        } else if (DEFAULTS[field] != null && DEFAULTS[field] !== '') {
          params.set(field, '');
        }
      }
      return params;
    },
    applyHash(params) {
      if (!fields.some(field => params.has(field))) return;
      state.inputs = defaultTexts();
      for (const field of fields) {
        if (!params.has(field)) continue;
        const value = params.get(field);
        state.inputs[field] = field in LIMITS ? localizedNumber(value) : value.slice(0, 80);
      }
      syncForm();
      render();
      openFirstIncomplete();
    },
  };
}
