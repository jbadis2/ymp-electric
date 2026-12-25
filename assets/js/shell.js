/**
 * YMP Electric — application shell.
 *
 * Owns everything shared by the tools: tool switcher, language (EL/EN),
 * theme, toasts, the share link and printing. Each tool lives in
 * <section class="tool" data-tool="<id>"> and is created from
 * assets/js/tools/<id>/app.js (see the contract in tools/pitch/app.js).
 *
 * URL hash:  #tool=<id>&lang=<el|en>&<tool-specific params…>
 * No #tool=… in the address → the home page, where the visitor picks a tool.
 */
import { LANGS, setLang, getLang, t, applyStatic } from './i18n.js?v=__BUILD__';
import { createPitchTool } from './tools/pitch/app.js?v=__BUILD__';
import { createSizingTool } from './tools/sizing/app.js?v=__BUILD__';
import { createSldTool } from './tools/sld/app.js?v=__BUILD__';
import { createLayoutTool } from './tools/layout/app.js?v=__BUILD__';
import { createPreviewTool } from './tools/preview/app.js?v=__BUILD__';
import { initHome } from './home.js?v=__BUILD__';

const LANG_KEY = 'ymp:lang';
const THEME_KEY = 'ymp:theme';
const HOME = 'home';

const FACTORIES = {
  pitch: createPitchTool,
  sizing: createSizingTool,
  sld: createSldTool,
  layout: createLayoutTool,
  preview: createPreviewTool,
};

const $ = (sel) => document.querySelector(sel);

/* ── toast ────────────────────────────────────────────────────────────── */
let toastTimer;
function toast(msg, shown = 2400) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), shown);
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
  if (active === HOME) return `${location.origin}${location.pathname}`;
  const p = new URLSearchParams({ tool: active });
  p.set('lang', getLang());
  const extra = tools[active]?.hashParams() || new URLSearchParams();
  for (const [k, v] of extra) p.set(k, v);
  return `${location.origin}${location.pathname}#${p.toString()}`;
}

// Marks the history steps of this app: Back and Forward to one change the tool, never the work in it,
// while an address typed or pasted is a link to open.
const OWN = { ymp: true };
let hashTimer;
function changed({ immediate = false } = {}) {
  clearTimeout(hashTimer);
  const updateHash = () => {
    try { history.replaceState(OWN, '', shareUrl()); } catch { /* ignore */ }
  };
  if (immediate) updateHash();
  else hashTimer = setTimeout(updateHash, 250);
}

for (const sec of sections) {
  const id = sec.dataset.tool;
  if (FACTORIES[id]) tools[id] = FACTORIES[id]({ root: sec, toast, changed });
}

const toolTitle = (id) => (id === HOME ? t('tool.home') : t(`tool.${id}`));
const pageTitle = (id) => (id === HOME ? 'YMP Electric' : `${t(`tool.${id}`)} · YMP Electric`);

function showTool(id, { fromUser = false } = {}) {
  if (id !== HOME && !(id in tools)) id = HOME;
  if (active !== id) {
    tools[active]?.onHide?.();
    if (active) for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
  }
  active = id;
  for (const sec of sections) sec.hidden = sec.dataset.tool !== id;
  for (const b of toolBtns) {
    const on = b.dataset.toolBtn === id;
    b.setAttribute('aria-selected', String(on));
    b.tabIndex = on || (id === HOME && b === toolBtns[0]) ? 0 : -1;
  }
  document.documentElement.dataset.tool = id;
  $('#brand-tag').textContent = toolTitle(id);
  document.title = pageTitle(id);
  tools[id]?.onShow?.();
  if (fromUser) { changed(); window.scrollTo(0, 0); }
}

// Navigation: home → a tool → back (browser Back or the logo) → home.
// Each move is a browser history step, so the Back button works as expected.
function goTo(id) {
  if (id === active) return;
  showTool(id);
  try { history.pushState(OWN, '', shareUrl()); } catch { /* ignore */ }
  window.scrollTo(0, 0);
}
const homeCards = [...document.querySelectorAll('[data-home-tool]')];
for (const card of homeCards) {
  card.addEventListener('click', () => goTo(card.dataset.homeTool));
}
// On the home page the keys 1, 2, 3 … open the tools in card order.
document.addEventListener('keydown', (e) => {
  if (active !== HOME || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target.closest?.('input, textarea, select, [contenteditable]')) return;
  const card = homeCards[Number(e.key) - 1];
  if (card) { e.preventDefault(); goTo(card.dataset.homeTool); }
});
document.querySelector('.brand').addEventListener('click', () => goTo(HOME));
// "Main menu" (tools only): back to the home page, without the brand intro.
$('#btn-home').addEventListener('click', () => goTo(HOME));
window.addEventListener('popstate', (e) => {
  if (!e.state?.ymp) return;            // hashchange opens it
  showTool(new URLSearchParams(location.hash.slice(1)).get('tool') || HOME);
  changed({ immediate: true });
});
window.addEventListener('pagehide', () => tools[active]?.onHide?.());
window.addEventListener('pageshow', (e) => { if (e.persisted) tools[active]?.onShow?.(); });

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
    $('#brand-tag').textContent = toolTitle(active);
    document.title = pageTitle(active);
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
    const note = tools[active]?.shareNote?.();
    toast([t('toast.copied'), note].filter(Boolean).join(' '), note ? 7000 : undefined);
  } catch {
    window.prompt(t('prompt.copy'), url);
  }
});
// A tool may print its own way (the SLD editor prints its sheet).
$('#btn-print').addEventListener('click', () => (tools[active]?.print ? tools[active].print() : window.print()));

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
  showTool(applyHash() || HOME);
});

/* ── stay on the latest deploy ─────────────────────────────────────────
   GitHub Pages lets browsers keep index.html for up to 10 minutes. On load,
   ask for version.txt (never cached) and, if a newer build is live, reopen
   the page under a fresh URL so the browser fetches the new index.html. */
async function ensureLatestBuild() {
  const build = document.documentElement.dataset.build;
  if (!build || build.startsWith('__')) return;                 // local development
  const params = new URLSearchParams(location.search);
  if (params.has('u')) {                                         // tidy the address bar
    params.delete('u');
    const search = params.toString();
    history.replaceState(null, '', `${location.pathname}${search ? `?${search}` : ''}${location.hash}`);
  }
  try {
    const res = await fetch(`version.txt?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return;
    const latest = (await res.text()).trim();
    if (!/^[0-9a-f]{6,40}$/.test(latest) || latest === build) return;
    if (sessionStorage.getItem('ymp:reloaded-for') === latest) return;   // never loop
    sessionStorage.setItem('ymp:reloaded-for', latest);
    location.replace(`${location.pathname}?u=${latest}${location.hash}`);
  } catch { /* offline or blocked: keep the current page */ }
}
ensureLatestBuild();

initHome();

/* ── boot ─────────────────────────────────────────────────────────────── */
$('#year').textContent = String(new Date().getFullYear());
for (const tool of Object.values(tools)) tool.onLangChange?.();   // initial language formatting
syncLang();
showTool(applyHash() || HOME);
try { history.replaceState(OWN, '', location.href); } catch { /* ignore */ }
