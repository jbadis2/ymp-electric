/**
 * Pitch Calculator — tool module for the YMP Electric shell.
 *
 * Tool contract (shared with every tool in assets/js/tools/<id>/app.js):
 *   createXxxTool({ root, toast, changed }) → {
 *     id,                      // 'pitch' | 'sizing' …
 *     onShow(),                // tool became visible (redraw size-dependent parts)
 *     onLangChange(),          // language switched: re-format inputs and re-render
 *     hashParams(),            // → URLSearchParams with this tool's state (no tool/lang keys)
 *     applyHash(params),       // restore state from URLSearchParams
 *   }
 * The shell owns the URL hash, language, theme, share, print and toasts.
 * All DOM lookups stay inside `root`; ids are prefixed "pc-".
 */
import { calculate, validate, DEFAULTS, MODES } from './calc.js?v=__BUILD__';
import { renderSection } from './diagrams.js?v=__BUILD__';
import { createView } from './view.js?v=__BUILD__';
import { t, numberFormat, parseNum } from '../../i18n.js?v=__BUILD__';
import './strings.js?v=__BUILD__';

const STORAGE_KEY = 'ymp:pitch:v1';
const FIELDS = ['latitude', 'gamma', 'moduleDim', 'stack', 'beta'];
const URL_KEYS = { latitude: 'lat', gamma: 'gamma', moduleDim: 'dim', stack: 'stack', beta: 'beta' };

export function createPitchTool({ root, toast, changed }) {
  /* ── formatting (follows the interface language) ─────────────────── */
  let F;
  const fmt = {
    m: (v) => `${F.m.format(v)} m`,
    deg: (v) => `${F.deg.format(v)}°`,
    pct: (v) => `${F.pct.format(v * 100)}%`,
    input: (v) => F.plain.format(v),
    len: (v) => `${F.plain.format(v)} m`,
  };
  const buildFormatters = () => {
    F = { m: numberFormat(3, 3), deg: numberFormat(1, 2), pct: numberFormat(0, 0), plain: numberFormat(0, 4) };
  };
  buildFormatters();

  /* ── state ───────────────────────────────────────────────────────── */
  const defaultTexts = () => {
    const out = {};
    for (const m of MODES) {
      out[m] = {};
      for (const [k, v] of Object.entries(DEFAULTS[m])) out[m][k] = fmt.input(v);
    }
    return out;
  };
  const state = { mode: 'flat', inputs: defaultTexts() };

  const reformatInputs = () => {
    for (const m of MODES) {
      for (const f of Object.keys(state.inputs[m])) {
        const n = parseNum(state.inputs[m][f]);
        if (Number.isFinite(n)) state.inputs[m][f] = fmt.input(n);
      }
    }
  };

  try {
    const s = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (s && typeof s === 'object') {
      if (MODES.includes(s.mode)) state.mode = s.mode;
      for (const m of MODES) {
        for (const f of FIELDS) {
          const v = s.inputs?.[m]?.[f];
          if (typeof v === 'string' && f in state.inputs[m]) state.inputs[m][f] = v.slice(0, 20);
        }
      }
    }
  } catch { /* storage unavailable or corrupt → defaults */ }

  const save = () => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ mode: state.mode, inputs: state.inputs })); } catch { /* ignore */ }
  };

  /* ── DOM ─────────────────────────────────────────────────────────── */
  const $ = (sel) => root.querySelector(sel);
  const form = $('#pc-form');
  const els = {
    tabs: [...root.querySelectorAll('.mode')],
    betaRange: $('#pc-beta-range'),
    diagram: $('#pc-diagram'),
    title: $('.diagram-card h3'),
    results: $('.results'),
  };
  const out = (id) => $(`#pc-out-${id}`);
  const setText = (id, v) => { out(id).textContent = v; };
  /** A figure with its unit apart (0,725 m), so the unit can be set smaller. */
  const setFigure = (id, v) => {
    const [num, unit] = v.split(/(?= m$)/);
    if (!unit) { setText(id, v); return; }
    const u = document.createElement('span');
    u.className = 'pc-unit';
    u.textContent = unit;
    out(id).replaceChildren(num, u);
  };

  let last = null;   // { mode, input, result } of the last valid calculation

  const readInput = (mode) => {
    const input = {};
    for (const f of Object.keys(DEFAULTS[mode])) input[f] = parseNum(state.inputs[mode][f]);
    return input;
  };

  function syncForm() {
    root.dataset.mode = state.mode;
    for (const tab of els.tabs) {
      const on = tab.dataset.mode === state.mode;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
    }
    const vals = state.inputs[state.mode];
    for (const f of FIELDS) {
      const el = form.elements[f];
      if (el && f in vals) el.value = vals[f];
    }
    const b = parseNum(vals.beta);
    if (Number.isFinite(b)) els.betaRange.value = String(b);
  }

  function errorText(e) {
    const params = {};
    for (const [k, v] of Object.entries(e.params || {})) params[k] = fmt.input(v);
    return t(`err.${e.code}`, params);
  }

  function showErrors(errors) {
    for (const wrap of form.querySelectorAll('[data-field]')) {
      const f = wrap.dataset.field;
      const err = errors.find((e) => e.field === f);
      const msg = err ? errorText(err) : '';
      wrap.querySelector('.err').textContent = msg;
      const input = form.elements[f];
      if (input) input.setAttribute('aria-invalid', msg ? 'true' : 'false');
      wrap.classList.toggle('invalid', Boolean(msg));
    }
  }

  function render() {
    const mode = state.mode;
    const input = readInput(mode);
    const errors = validate(mode, input);
    showErrors(errors);

    $('#pc-pitch-label').innerHTML = t(`pc.pitch.${mode}`);
    $('#pc-diagram-badge').textContent = t(`pc.mode.${mode}`);

    const Lok = Number.isFinite(input.moduleDim) && Number.isFinite(input.stack);
    setText('L', Lok ? `${fmt.input(input.moduleDim)} × ${fmt.input(input.stack)} = ${fmt.m(input.moduleDim * input.stack)}` : '—');

    if (errors.length) {
      els.results.classList.add('stale');
      last = null;
      for (const id of ['pitch', 'alpha', 'gap', 'gcr']) setText(id, '—');
      $('#pc-design-note').textContent = t('pc.design.invalid');
      const p = document.createElement('p');
      p.className = 'empty';
      p.textContent = t('pc.diagram.empty');
      els.diagram.replaceChildren(p);
      return;
    }
    els.results.classList.remove('stale');

    const r = calculate(mode, input);
    last = { mode, input, result: r };

    out('pitch').textContent = F.m.format(r.pitch);
    setText('alpha', fmt.deg(r.alpha));
    setFigure('gap', fmt.m(r.gap));
    $('#pc-row-gcr').hidden = r.gcr == null;
    if (r.gcr != null) setText('gcr', fmt.pct(r.gcr));

    let note = t('pc.design', { day: t(`pc.design.${r.designDay}`), alpha: fmt.deg(r.alpha) });
    if (mode === 'pitched') note += t('pc.design.roof', { angle: fmt.deg(r.alpha + input.gamma) });
    if (r.noShade) note += t('pc.design.noShade');
    $('#pc-design-note').textContent = note.replaceAll(' · ', '\u00a0· ');   // a line never starts with the dot
    $('#pc-note-basis').textContent = t(`pc.note.${r.designDay}`);

    drawDiagram();
  }

  let sheet = false;   // true while the page is being printed
  let view;            // the 3D view; null where WebGL is not available
  function drawDiagram() {
    if (!last || root.hidden) return;
    const { mode, input, result } = last;
    els.title.textContent = t(sheet ? 'pc.diagram.title' : 'pc.view.title');
    if (sheet) { renderSection(els.diagram, mode, input, result, fmt, { sheet }); return; }
    if (view === undefined) {
      const canvas = document.createElement('canvas'), overlay = document.createElement('div');
      canvas.className = 'pc-3d'; overlay.className = 'pc-over';
      try { view = { ...createView(canvas, overlay), parts: [canvas, overlay] }; } catch { view = null; }
      canvas.addEventListener('webglcontextlost', () => { view = null; drawDiagram(); });
    }
    if (!view) {
      els.title.textContent = t('pc.diagram.title');
      renderSection(els.diagram, mode, input, result, fmt);
      return;
    }
    if (view.parts[0].parentNode !== els.diagram) els.diagram.replaceChildren(...view.parts);
    view.show(mode, input, result, fmt, els.diagram.clientWidth, els.diagram.clientHeight);
  }

  /* pointing at an input or a result picks out its quantity in the drawing */
  const QUANTITY = {
    latitude: 'alpha', gamma: 'gamma', moduleDim: 'L', stack: 'L', beta: 'beta',
    pitch: 'd', gap: 'c', alpha: 'alpha', gcr: 'L d',
  };
  root.addEventListener('pointerover', (e) => {
    const of = e.target.closest('[data-field], [data-q]');
    const q = of && QUANTITY[of.dataset.q || of.dataset.field];
    if (q) els.diagram.dataset.pick = q;
    else delete els.diagram.dataset.pick;
  });
  root.addEventListener('pointerleave', () => { delete els.diagram.dataset.pick; });

  const commit = () => { save(); changed(); };

  /* ── events ──────────────────────────────────────────────────────── */
  function setMode(mode) {
    if (!MODES.includes(mode) || mode === state.mode) return;
    state.mode = mode;
    syncForm();
    render();
    commit();
  }

  els.tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => setMode(tab.dataset.mode));
    tab.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      const next = els.tabs[(i + (e.key === 'ArrowRight' ? 1 : els.tabs.length - 1)) % els.tabs.length];
      next.focus();
      setMode(next.dataset.mode);
    });
  });

  form.addEventListener('input', (e) => {
    const el = e.target;
    if (el === els.betaRange) {
      state.inputs[state.mode].beta = el.value;
      form.elements.beta.value = el.value;
    } else if (FIELDS.includes(el.name)) {
      state.inputs[state.mode][el.name] = el.value;
      if (el.name === 'beta') {
        const b = parseNum(el.value);
        if (Number.isFinite(b)) els.betaRange.value = String(b);
      }
    }
    render();
    commit();
  });

  form.addEventListener('focusout', (e) => {
    const el = e.target;
    if (!FIELDS.includes(el.name)) return;
    const n = parseNum(el.value);
    if (Number.isFinite(n)) {
      el.value = fmt.input(n);
      state.inputs[state.mode][el.name] = el.value;
      commit();
    }
  });

  form.addEventListener('submit', (e) => e.preventDefault());

  $('#pc-reset').addEventListener('click', () => {
    state.inputs[state.mode] = defaultTexts()[state.mode];
    syncForm();
    render();
    commit();
    toast(t('toast.reset'));
  });

  let lastBox = '';
  new ResizeObserver(() => {
    const { clientWidth: w, clientHeight: h } = els.diagram;
    if (sheet || !w || `${w}×${h}` === lastBox) return;
    lastBox = `${w}×${h}`;
    drawDiagram();
  }).observe(els.diagram);
  window.addEventListener('beforeprint', () => { sheet = true; drawDiagram(); });
  window.addEventListener('afterprint', () => { sheet = false; drawDiagram(); });

  syncForm();
  render();

  /* ── tool API for the shell ──────────────────────────────────────── */
  return {
    id: 'pitch',
    onShow() { drawDiagram(); },
    onLangChange() {
      buildFormatters();
      reformatInputs();
      save();
      syncForm();
      render();
    },
    hashParams() {
      const p = new URLSearchParams({ m: state.mode });
      const vals = state.inputs[state.mode];
      for (const f of FIELDS) {
        if (!(f in vals)) continue;
        const n = parseNum(vals[f]);
        if (Number.isFinite(n)) p.set(URL_KEYS[f], String(n));
      }
      return p;
    },
    applyHash(p) {
      const mode = p.get('m');
      if (!MODES.includes(mode)) return;
      state.mode = mode;
      for (const f of FIELDS) {
        const v = parseNum(p.get(URL_KEYS[f]));
        if (Number.isFinite(v) && f in state.inputs[mode]) state.inputs[mode][f] = fmt.input(v);
      }
      save();
      syncForm();
      render();
    },
  };
}
