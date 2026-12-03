/**
 * PV Sizing Calculator — tool module for the YMP Electric shell.
 *
 * Adapted from "Sizing Calculator/assets/js/app.js" (ChatGPT) to the tool
 * contract described in tools/pitch/app.js. The calculation, validation,
 * datasheet import and table logic are unchanged; theme, language buttons,
 * share link, print, toasts and the URL hash now belong to the shell.
 * All DOM lookups stay inside `root`.
 */
import { balanceStrings, calculate, DEFAULTS, inverterRows, LIMITS, validate } from './calc.js?v=__BUILD__';
import { setupDatasheets } from './datasheet-ui.js?v=__BUILD__';
import { getLang, getLocale, t } from './i18n.js?v=__BUILD__';

const STORAGE_KEY = 'ymp:sizing:v1';
const fields = Object.keys(DEFAULTS);
const numericFields = Object.keys(LIMITS);
const pageSize = 100;

/* Form steps (Project → Module → Inverter): the fields each step needs for the
   calculation. Other fields in a step (names, Isc, Imp, efficiency) are optional. */
const STEPS = {
  project: ['C3'],
  module: ['C7', 'C8', 'C9', 'C13', 'C14'],
  inverter: ['C18', 'C19', 'C20', 'C21', 'C22'],
};

export function createSizingTool({ root, toast, changed }) {
  const $ = selector => root.querySelector(selector);
  const byId = id => root.querySelector(`#${id}`);
  const form = $('#sz-form');
  const results = $('.results');
  const balanceToggle = $('#sz-show-balance');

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
  const outputs = {
    F3: fmt.kw, F6: fmt.int, F7: fmt.int, F8: fmt.int, F9: fmt.int,
    F12: fmt.int, F13: fmt.int, F14: fmt.int, F15: fmt.int, F18: fmt.v, F19: fmt.v, F22: fmt.ratio,
  };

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

  const state = { inputs: defaultTexts(), showBalance: false, visibleRows: pageSize };

  function loadStored() {
    try {
      const stored = JSON.parse(localStorage.getItem(STORAGE_KEY));
      for (const field of fields) {
        const value = stored?.inputs?.[field];
        if (typeof value === 'string') state.inputs[field] = field in LIMITS ? value : value.slice(0, 80);
      }
      state.showBalance = stored?.showBalance === true;
    } catch { /* Storage is optional. */ }
  }

  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        inputs: state.inputs, showBalance: state.showBalance,
      }));
    } catch { /* Storage is optional. */ }
    changed();
  }

  function syncForm() {
    for (const field of fields) form.elements.namedItem(field).value = state.inputs[field];
    balanceToggle.checked = state.showBalance;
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

  function showStatus(id, message) {
    const element = byId(id);
    element.textContent = message;
    element.hidden = !message;
  }

  function display(value, format = fmt.int) {
    return Number.isFinite(value) ? format(value) : '—';
  }

  function renderStringStatus(input, result) {
    const { H6 } = input;
    const { F7, F8, F9 } = result;
    const below = Number.isFinite(H6) && Number.isFinite(F8) && H6 < F8;
    const above = Number.isFinite(H6) && Number.isFinite(F9) && H6 > F9;
    const within = Number.isFinite(H6) && Number.isFinite(F8) && Number.isFinite(F9) && !below && !above;
    for (const element of [$('[data-field="H6"]'), $('#sz-string-status')]) {
      element.classList.toggle('sz-ok', within);
      element.classList.toggle('sz-bad', below || above);
    }
    showStatus('sz-string-status', above ? t('strings.above')
      : below ? t('strings.below')
      : within ? t('strings.within')
      : H6 === null && F7 > 0 ? t('strings.enter') : '');
  }

  function balanceText(row, result) {
    const plan = balanceStrings(row, result);
    if (plan) return plan.map(({ count, panels }) => `${fmt.int(count)} × ${fmt.int(panels)}`).join(' + ');
    if (!Number.isFinite(row.L)) return '—';
    return t(row.L === 0 ? 'distribution.noFull' : 'distribution.outside');
  }

  function renderTable(result, panelsPerString) {
    const rows = inverterRows(result, panelsPerString, 0, state.visibleRows);
    const hasRows = rows.length > 0;
    $('#sz-distribution-table').hidden = !hasRows;
    $('#sz-more-inverters').hidden = !hasRows || rows.length >= result.F7;
    balanceToggle.disabled = !hasRows;
    $('#sz-balance-column').hidden = !state.showBalance;
    $('#sz-balance-note').hidden = !hasRows || !state.showBalance;

    const fragment = document.createDocumentFragment();
    for (const row of rows) {
      const element = document.createElement('tr');
      const inverter = document.createElement('th');
      inverter.scope = 'row';
      inverter.textContent = fmt.int(row.J);
      element.append(inverter);
      for (const key of ['K', 'L', 'M']) {
        const cell = document.createElement('td');
        cell.textContent = display(row[key]);
        if (key === 'M' && Number.isFinite(row.M) && row.M > 0) cell.classList.add('sz-remainder');
        element.append(cell);
      }
      if (state.showBalance) {
        const cell = document.createElement('td');
        cell.textContent = balanceText(row, result);
        element.append(cell);
      }
      fragment.append(element);
    }
    $('#sz-inverter-rows').replaceChildren(fragment);
    showStatus('sz-table-status', hasRows ? '' : t('distribution.waiting'));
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

    for (const [id, format] of Object.entries(outputs)) byId(id).textContent = display(result[id], format);
    $('#sz-kwp').hidden = !Number.isFinite(result.F3);
    $('#sz-design-note').textContent = errors.length ? t('results.invalid')
      : missingPower ? t('results.missing')
      : noInverters ? t('results.noInverters') : '';
    renderStringStatus(input, result);
    renderTable(result, input.H6);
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
    const stepFields = [...root.querySelectorAll(`.sz-step[data-step="${id}"] [data-field]`)].map(el => el.dataset.field);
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

  form.addEventListener('input', ({ target }) => {
    if (target === balanceToggle) {
      state.showBalance = target.checked;
    } else if (fields.includes(target.name)) {
      state.inputs[target.name] = target.value;
      if (['C3', 'C7', 'C18'].includes(target.name)) state.visibleRows = pageSize;
    } else {
      return;
    }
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

  $('#sz-reset').addEventListener('click', () => {
    datasheets.reset();
    state.inputs = defaultTexts();
    state.showBalance = false;
    state.visibleRows = pageSize;
    syncForm();
    render();
    openFirstIncomplete();
    persist();
    toast(t('toast.reset'));
  });

  $('#sz-more-inverters').addEventListener('click', () => {
    state.visibleRows += pageSize;
    render();
  });

  const datasheets = setupDatasheets(form, values => {
    for (const [field, value] of Object.entries(values)) {
      state.inputs[field] = typeof value === 'number' ? fmt.input(value) : value;
    }
    state.visibleRows = pageSize;
    syncForm();
    render();
    persist();
    toast(t('pdf.applied'));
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
      datasheets.translate();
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
      if (state.showBalance) params.set('balance', '1');
      return params;
    },
    applyHash(params) {
      if (!fields.some(field => params.has(field)) && !params.has('balance')) return;
      state.inputs = defaultTexts();
      for (const field of fields) {
        if (!params.has(field)) continue;
        const value = params.get(field);
        state.inputs[field] = field in LIMITS ? localizedNumber(value) : value.slice(0, 80);
      }
      state.showBalance = params.get('balance') === '1';
      state.visibleRows = pageSize;
      syncForm();
      render();
      openFirstIncomplete();
    },
  };
}
