/**
 * YMP Electric — application shell.
 *
 * Owns everything shared by the tools: tool switcher, language (EL/EN),
 * theme, toasts, the share link and printing. Each tool lives in
 * <section class="tool" data-tool="<id>"> and is created from
 * assets/js/tools/<id>/app.js (see the contract in tools/pitch/app.js).
 *
 * URL hash:  #tool=<id>&lang=<el|en>&<tool-specific params…>
 */
import { LANGS, setLang, getLang, t, applyStatic } from './i18n.js?v=__BUILD__';
import { createPitchTool } from './tools/pitch/app.js?v=__BUILD__';
import { createSizingTool } from './tools/sizing/app.js?v=__BUILD__';

const LANG_KEY = 'ymp:lang';
const THEME_KEY = 'ymp:theme';
const TOOL_KEY = 'ymp:tool';

const FACTORIES = {
  pitch: createPitchTool,
  sizing: createSizingTool,
};

const $ = (sel) => document.querySelector(sel);

/* ── toast ────────────────────────────────────────────────────────────── */
let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
}

/* ── language ─────────────────────────────────────────────────────────── */
function initialLang() {
  const fromHash = new URLSearchParams(location.hash.slice(1)).get('lang');
  if (LANGS.includes(fromHash)) return fromHash;
  try {
    const stored = localStorage.getItem(LANG_KEY);
    if (LANGS.includes(stored)) return stored;
  } catch { /* ignore */ }
  return (navigator.language || '').toLowerCase().startsWith('el') ? 'el' : 'en';
}
setLang(initialLang());

/* ── theme ────────────────────────────────────────────────────────────── */
function applyTheme(th) {
  if (th === 'light' || th === 'dark') document.documentElement.dataset.theme = th;
  else delete document.documentElement.dataset.theme;
}
const currentTheme = () => document.documentElement.dataset.theme
  || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
try { applyTheme(localStorage.getItem(THEME_KEY)); } catch { /* ignore */ }
$('#btn-theme').addEventListener('click', () => {
  const next = currentTheme() === 'dark' ? 'light' : 'dark';
  applyTheme(next);
  try { localStorage.setItem(THEME_KEY, next); } catch { /* ignore */ }
});

/* ── tools ────────────────────────────────────────────────────────────── */
const sections = [...document.querySelectorAll('.tool[data-tool]')];
const toolBtns = [...document.querySelectorAll('[data-tool-btn]')];
const tools = {};
let active = null;

function shareUrl() {
  const p = new URLSearchParams({ tool: active });
  p.set('lang', getLang());
  const extra = tools[active]?.hashParams() || new URLSearchParams();
  for (const [k, v] of extra) p.set(k, v);
  return `${location.origin}${location.pathname}#${p.toString()}`;
}

let hashTimer;
function changed() {
  clearTimeout(hashTimer);
  hashTimer = setTimeout(() => {
    try { history.replaceState(null, '', shareUrl()); } catch { /* ignore */ }
  }, 250);
}

for (const sec of sections) {
  const id = sec.dataset.tool;
  if (FACTORIES[id]) tools[id] = FACTORIES[id]({ root: sec, toast, changed });
}

function showTool(id, { fromUser = false } = {}) {
  if (!(id in tools)) id = Object.keys(tools)[0];
  active = id;
  for (const sec of sections) sec.hidden = sec.dataset.tool !== id;
  for (const b of toolBtns) {
    const on = b.dataset.toolBtn === id;
    b.setAttribute('aria-selected', String(on));
    b.tabIndex = on ? 0 : -1;
  }
  document.documentElement.dataset.tool = id;
  $('#brand-tag').textContent = t(`tool.${id}`);
  document.title = `${t(`tool.${id}`)} · YMP Electric`;
  try { localStorage.setItem(TOOL_KEY, id); } catch { /* ignore */ }
  tools[id].onShow?.();
  if (fromUser) changed();
}

for (const b of toolBtns) b.disabled = !(b.dataset.toolBtn in tools);   // tool not integrated yet

toolBtns.forEach((b, i) => {
  b.addEventListener('click', () => showTool(b.dataset.toolBtn, { fromUser: true }));
  b.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const next = toolBtns[(i + (e.key === 'ArrowRight' ? 1 : toolBtns.length - 1)) % toolBtns.length];
    next.focus();
    showTool(next.dataset.toolBtn, { fromUser: true });
  });
});

/* ── language switch ──────────────────────────────────────────────────── */
const langBtns = [...document.querySelectorAll('[data-lang]')];
function syncLang() {
  applyStatic();
  for (const b of langBtns) b.setAttribute('aria-pressed', String(b.dataset.lang === getLang()));
  if (active) {
    $('#brand-tag').textContent = t(`tool.${active}`);
    document.title = `${t(`tool.${active}`)} · YMP Electric`;
  }
}
langBtns.forEach((b) => b.addEventListener('click', () => {
  const lang = b.dataset.lang;
  if (lang === getLang()) return;
  setLang(lang);
  try { localStorage.setItem(LANG_KEY, lang); } catch { /* ignore */ }
  syncLang();
  for (const tool of Object.values(tools)) tool.onLangChange?.();
  changed();
}));

/* ── share + print ────────────────────────────────────────────────────── */
$('#btn-share').addEventListener('click', async () => {
  const url = shareUrl();
  try {
    await navigator.clipboard.writeText(url);
    toast(t('toast.copied'));
  } catch {
    window.prompt(t('prompt.copy'), url);
  }
});
$('#btn-print').addEventListener('click', () => window.print());

/* ── hash routing ─────────────────────────────────────────────────────── */
function applyHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  const id = p.get('tool');
  if (id && id in tools) {
    tools[id].applyHash?.(p);
    return id;
  }
  return null;
}

window.addEventListener('hashchange', () => {
  if (location.href === shareUrl()) return;
  const lang = new URLSearchParams(location.hash.slice(1)).get('lang');
  if (LANGS.includes(lang) && lang !== getLang()) {
    setLang(lang);
    syncLang();
    for (const tool of Object.values(tools)) tool.onLangChange?.();
  }
  const id = applyHash();
  if (id) showTool(id);
});

/* ── brand intro: tidy up once the reveal animation has finished ───────── */
const intro = $('#ymp-intro');
if (document.documentElement.classList.contains('intro-play')) {
  intro.addEventListener('animationend', (e) => {
    if (e.animationName !== 'ymp-intro-reveal') return;
    document.documentElement.classList.remove('intro-play');
    intro.remove();
  });
} else {
  intro.remove();
}

/* ── boot ─────────────────────────────────────────────────────────────── */
$('#year').textContent = String(new Date().getFullYear());
for (const tool of Object.values(tools)) tool.onLangChange?.();   // initial language formatting
syncLang();
let startTool = applyHash();
if (!startTool) {
  try { startTool = localStorage.getItem(TOOL_KEY); } catch { /* ignore */ }
}
showTool(startTool);
