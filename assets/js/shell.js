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
  if (active === HOME) return `${location.origin}${location.pathname}`;
  const p = new URLSearchParams({ tool: active });
  p.set('lang', getLang());
  const extra = tools[active]?.hashParams() || new URLSearchParams();
  for (const [k, v] of extra) p.set(k, v);
  return `${location.origin}${location.pathname}#${p.toString()}`;
}

let hashTimer;
function changed({ immediate = false } = {}) {
  clearTimeout(hashTimer);
  const updateHash = () => {
    try { history.replaceState(null, '', shareUrl()); } catch { /* ignore */ }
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
  if (active !== id) tools[active]?.onHide?.();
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
  if (id === HOME) { requestAnimationFrame(lampRest); pitchSvg?.reset(); }
  if (fromUser) { changed(); window.scrollTo(0, 0); }
}

// Navigation: home → a tool → back (browser Back or the logo) → home.
// Each move is a browser history step, so the Back button works as expected.
function goTo(id) {
  if (id === active) return;
  showTool(id);
  try { history.pushState(null, '', shareUrl()); } catch { /* ignore */ }
  window.scrollTo(0, 0);
}
const homeCards = [...document.querySelectorAll('[data-home-tool]')];
for (const card of homeCards) {
  card.addEventListener('click', () => goTo(card.dataset.homeTool));
  // Spotlight follows the cursor; the photo drifts a little the other way.
  card.addEventListener('pointermove', (e) => {
    const r = card.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    const y = (e.clientY - r.top) / r.height;
    card.style.setProperty('--mx', `${(x * 100).toFixed(1)}%`);
    card.style.setProperty('--my', `${(y * 100).toFixed(1)}%`);
    card.style.setProperty('--px', `${((0.5 - x) * 14).toFixed(1)}px`);
    card.style.setProperty('--py', `${((0.5 - y) * 10).toFixed(1)}px`);
  });
  card.addEventListener('pointerleave', () => {
    card.style.setProperty('--px', '0px');
    card.style.setProperty('--py', '0px');
  });
}
// Card illustrations are still pictures; they play only while the card is hovered or
// focused. Staggered delays (data-n, in ms) go in through the CSSOM: the CSP forbids
// inline style attributes.
for (const el of document.querySelectorAll('.ill [data-n]')) el.style.setProperty('--n', el.dataset.n);

// Pitch illustration: on hover the sun runs along its arc; the ray through the top edge
// of the first row and the shadows follow the real geometry. The rows are spaced so that
// at the lowest sun (25°) the shadow just reaches the second row. When the cursor
// leaves, the sun eases back.
const pitchIll = $('#ill-pitch');
const pitchSvg = (() => {
  if (!pitchIll) return null;
  const q = (id) => pitchIll.querySelector(`#${id}`);
  const el = { sun: q('p-sun-g'), ray: q('p-ray'), s1: q('p-shade1'), s2: q('p-shade2') };
  const rows = [{ bx: 60, tx: 123.4 }, { bx: 208, tx: 271.4 }];
  const G = 150, BY = 140, TY = 110.4, AMIN = 25, AMAX = 62, AREST = 45, MID = (AMIN + AMAX) / 2, AMP = (AMAX - AMIN) / 2;
  const card = pitchIll.closest('.home-card');
  let deg = AREST, hovered = false, t = 0, last = 0, raf = 0;
  function draw() {
    const a = deg * Math.PI / 180, k = 1 / Math.tan(a);
    rows.forEach((r, i) => {
      const b = r.bx + (G - BY) * k, tip = r.tx + (G - TY) * k;
      el[`s${i + 1}`].setAttribute('points', `${r.bx},${BY} ${r.tx},${TY} ${tip.toFixed(1)},${G} ${b.toFixed(1)},${G}`);
    });
    const tip = rows[0].tx + (G - TY) * k;
    const sx = rows[0].tx - 100 * Math.cos(a), sy = TY - 100 * Math.sin(a);
    el.sun.setAttribute('transform', `translate(${sx.toFixed(1)} ${sy.toFixed(1)})`);
    el.ray.setAttribute('x1', sx.toFixed(1)); el.ray.setAttribute('y1', sy.toFixed(1));
    el.ray.setAttribute('x2', tip.toFixed(1)); el.ray.setAttribute('y2', G);
  }
  function frame(now) {
    const dt = last ? Math.min(now - last, 50) : 16; last = now;
    if (hovered) {
      // start from the resting sun and head down first, so the shadow soon reaches row 2
      if (!t) t = Math.asin((MID - AREST) / AMP) / (2 * Math.PI) * 9000;
      t += dt;
      deg = MID - AMP * Math.sin((t / 9000) * 2 * Math.PI);
    } else {
      deg += (AREST - deg) * Math.min(1, dt / 120);
      if (Math.abs(AREST - deg) < 0.05) deg = AREST;
    }
    draw();
    raf = hovered || deg !== AREST ? requestAnimationFrame(frame) : 0;
    if (!raf) last = 0;
  }
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  function play(on) {
    if (still.matches) return;
    hovered = on; if (on) t = 0;
    if (!raf) raf = requestAnimationFrame(frame);
  }
  card.addEventListener('pointerenter', (e) => { if (e.pointerType !== 'touch') play(true); });
  card.addEventListener('pointerleave', () => play(false));
  card.addEventListener('focus', () => play(true));
  card.addEventListener('blur', () => play(false));
  draw();
  return { reset() { hovered = false; deg = AREST; draw(); } };
})();

// Blueprint lamp (home only): the lit patch of grid trails the cursor with a soft ease.
// No cursor (touch) or cursor out of the window → it rests, dimmed, by the title.
const lamp = $('#home-blueprint');
const lampPos = { x: 0, y: 0, tx: 0, ty: 0, raf: 0, placed: false };
function lampRest() {
  const h = $('.home-title')?.getBoundingClientRect();
  if (!h || !h.width) return;
  lampPos.tx = h.left + window.scrollX + Math.min(h.width, 360) * 0.55;
  lampPos.ty = h.top + window.scrollY + h.height / 2;
  if (!lampPos.placed) { lampPos.x = lampPos.tx; lampPos.y = lampPos.ty; lampPos.placed = true; }
  lampMove();
}
function lampFrame() {
  const ease = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 0.14;
  lampPos.x += (lampPos.tx - lampPos.x) * ease;
  lampPos.y += (lampPos.ty - lampPos.y) * ease;
  lamp.style.setProperty('--cx', `${lampPos.x.toFixed(1)}px`);
  lamp.style.setProperty('--cy', `${lampPos.y.toFixed(1)}px`);
  const far = Math.abs(lampPos.tx - lampPos.x) + Math.abs(lampPos.ty - lampPos.y) > 0.5;
  lampPos.raf = far ? requestAnimationFrame(lampFrame) : 0;
}
function lampMove() { if (!lampPos.raf) lampPos.raf = requestAnimationFrame(lampFrame); }
document.addEventListener('pointermove', (e) => {
  if (active !== HOME || e.pointerType === 'touch') return;
  lampPos.tx = e.pageX; lampPos.ty = e.pageY;
  lamp.classList.add('on');
  lampMove();
});
document.addEventListener('pointerout', (e) => {
  if (e.relatedTarget) return;                    // still inside the page
  lamp.classList.remove('on');
  lampRest();
});
window.addEventListener('resize', () => { if (!lamp.classList.contains('on')) lampRest(); });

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
window.addEventListener('popstate', () => showTool(applyHash() || HOME));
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
    toast(t('toast.copied'));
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

/* ── boot ─────────────────────────────────────────────────────────────── */
$('#year').textContent = String(new Date().getFullYear());
for (const tool of Object.values(tools)) tool.onLangChange?.();   // initial language formatting
syncLang();
showTool(applyHash() || HOME);
