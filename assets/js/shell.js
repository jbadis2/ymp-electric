import { LANGS, setLang, getLang, t, applyStatic } from './i18n.js?v=__BUILD__';
import { createPitchTool } from './tools/pitch/app.js?v=__BUILD__';
import { createSizingTool } from './tools/sizing/app.js?v=__BUILD__';
import { createSldTool } from './tools/sld/app.js?v=__BUILD__';
import { createLayoutTool } from './tools/layout/app.js?v=__BUILD__';
import { initHome } from './home.js?v=__BUILD__';

const LANG_KEY = 'ymp:lang';
const THEME_KEY = 'ymp:theme';
const HOME = 'home';

const FACTORIES = {
  pitch: createPitchTool,
  sizing: createSizingTool,
  sld: createSldTool,
  layout: createLayoutTool,
};

const $ = (sel) => document.querySelector(sel);

let toastTimer;
function toast(msg, shown = 2400) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), shown);
}

function initialLang() {
  const fromHash = new URLSearchParams(location.hash.slice(1)).get('lang');
  if (LANGS.includes(fromHash)) return fromHash;
  try {
    const stored = localStorage.getItem(LANG_KEY);
    if (LANGS.includes(stored)) return stored;
  } catch { }
  return (navigator.language || '').toLowerCase().startsWith('el') ? 'el' : 'en';
}
setLang(initialLang());

function applyTheme(th) {
  if (th === 'light' || th === 'dark') document.documentElement.dataset.theme = th;
  else delete document.documentElement.dataset.theme;
}
const currentTheme = () => document.documentElement.dataset.theme
  || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
try { applyTheme(localStorage.getItem(THEME_KEY)); } catch { }
$('#btn-theme').addEventListener('click', () => {
  const next = currentTheme() === 'dark' ? 'light' : 'dark';
  applyTheme(next);
  try { localStorage.setItem(THEME_KEY, next); } catch { }
});

const sections = [...document.querySelectorAll('.tool[data-tool]')];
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

const OWN = { ymp: true };
let hashTimer;
function changed({ immediate = false } = {}) {
  clearTimeout(hashTimer);
  const updateHash = () => {
    try { history.replaceState(OWN, '', shareUrl()); } catch { }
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

function showTool(id) {
  if (id !== HOME && !(id in tools)) id = HOME;
  if (active !== id) {
    tools[active]?.onHide?.();
    if (active) for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
  }
  active = id;
  for (const sec of sections) sec.hidden = sec.dataset.tool !== id;
  document.documentElement.dataset.tool = id;
  $('#brand-tag').textContent = toolTitle(id);
  document.title = pageTitle(id);
  tools[id]?.onShow?.();
}

function goTo(id) {
  if (id === active) return;
  showTool(id);
  try { history.pushState(OWN, '', shareUrl()); } catch { }
  window.scrollTo(0, 0);
}
const homeCards = [...document.querySelectorAll('[data-home-tool]')];
for (const card of homeCards) {
  card.addEventListener('click', () => goTo(card.dataset.homeTool));
}
document.addEventListener('keydown', (e) => {
  if (active !== HOME || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target.closest?.('input, textarea, select, [contenteditable]')) return;
  const card = homeCards[Number(e.key) - 1];
  if (card) { e.preventDefault(); goTo(card.dataset.homeTool); }
});
document.querySelector('.brand').addEventListener('click', () => goTo(HOME));
$('#btn-home').addEventListener('click', () => goTo(HOME));
window.addEventListener('popstate', (e) => {
  if (!e.state?.ymp) return;
  showTool(new URLSearchParams(location.hash.slice(1)).get('tool') || HOME);
  changed({ immediate: true });
});
window.addEventListener('pagehide', () => tools[active]?.onHide?.());
window.addEventListener('pageshow', (e) => { if (e.persisted) tools[active]?.onShow?.(); });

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
  try { localStorage.setItem(LANG_KEY, lang); } catch { }
  syncLang();
  for (const tool of Object.values(tools)) tool.onLangChange?.();
  changed();
}));

let screenLang = null;
const speak = (lang) => { setLang(lang); syncLang(); tools[active].onLangChange(); };
window.addEventListener('beforeprint', () => {
  if (screenLang || getLang() === 'en' || !['pitch', 'sizing'].includes(active)) return;
  screenLang = getLang();
  speak('en');
});
window.addEventListener('afterprint', () => {
  if (!screenLang) return;
  const lang = screenLang;
  screenLang = null;
  speak(lang);
});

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
$('#btn-print').addEventListener('click', () => (tools[active]?.print ? tools[active].print() : window.print()));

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

async function ensureLatestBuild() {
  const build = document.documentElement.dataset.build;
  if (!build || build.startsWith('__')) return;
  const params = new URLSearchParams(location.search);
  if (params.has('u')) {
    params.delete('u');
    const search = params.toString();
    history.replaceState(null, '', `${location.pathname}${search ? `?${search}` : ''}${location.hash}`);
  }
  try {
    const res = await fetch(`version.txt?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return;
    const latest = (await res.text()).trim();
    if (!/^[0-9a-f]{6,40}$/.test(latest) || latest === build) return;
    if (sessionStorage.getItem('ymp:reloaded-for') === latest) return;
    sessionStorage.setItem('ymp:reloaded-for', latest);
    location.replace(`${location.pathname}?u=${latest}${location.hash}`);
  } catch { }
}
ensureLatestBuild();

initHome();

$('#year').textContent = String(new Date().getFullYear());
for (const tool of Object.values(tools)) tool.onLangChange?.();
syncLang();
showTool(applyHash() || HOME);
try { history.replaceState(OWN, '', location.href); } catch { }
