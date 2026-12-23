/**
 * Main menu — the pictures behind the tools.
 *
 * One solar park fills the page. Pointing at a tool, or focusing it, shows that tool's
 * own view; the park comes back afterwards. The pictures are still images: nothing runs
 * while nothing happens. Only the park loads with the page, the views follow after it.
 */
const PARK = 'park';
const root = document.documentElement;
const dark = matchMedia('(prefers-color-scheme: dark)');
const hover = matchMedia('(hover: hover)');
const light = () => (root.dataset.theme || (dark.matches ? 'dark' : 'light')) === 'light';
const src = (name) => `assets/img/home/${name}-${light() ? 'day' : 'dusk'}.webp?v=${root.dataset.build}`;

export function initHome() {
  try { sessionStorage.removeItem('ymp:menu'); } catch { /* storage off */ }   // key of the trial version
  const stage = document.getElementById('home-stage');
  const cards = [...document.querySelectorAll('.home-card[data-home-tool]:not(.home-card-locked)')];
  const pics = new Map([PARK, ...cards.map((c) => c.dataset.homeTool)].map((name) => {
    const img = new Image();
    img.alt = ''; img.decoding = 'async'; img.draggable = false;
    img.dataset.pic = name;
    stage.append(img);
    return [name, img];
  }));

  const load = (name) => {
    const img = pics.get(name), url = src(name);
    if (img.getAttribute('src') !== url) img.src = url;
  };
  let shown = PARK;
  const views = () => {
    if (hover.matches && root.dataset.tool === 'home') for (const name of pics.keys()) load(name);
  };
  pics.get(PARK).addEventListener('load', views);
  // Only when the menu is on screen, and again when the theme changes.
  const sync = () => {
    if (root.classList.contains('is-light') !== light()) root.classList.toggle('is-light', light());
    if (root.dataset.tool === 'home') { load(PARK); load(shown); }
  };

  const show = (name) => {
    shown = name;
    if (root.dataset.tool === 'home') load(name);
    for (const [n, img] of pics) img.classList.toggle('on', n === name);
  };
  let timer = 0;
  const point = (name, wait) => { clearTimeout(timer); timer = setTimeout(show, wait, name); };
  for (const c of cards) {
    c.addEventListener('pointerenter', (e) => { if (e.pointerType !== 'touch') point(c.dataset.homeTool, 60); });
    c.addEventListener('focus', () => { if (c.matches(':focus-visible')) point(c.dataset.homeTool, 0); });
    c.addEventListener('pointerleave', () => point(PARK, 160));
    c.addEventListener('blur', () => point(PARK, 160));
  }
  new MutationObserver((changes) => {
    if (changes.some((m) => m.attributeName === 'data-tool')) { clearTimeout(timer); show(PARK); }
    sync();
  }).observe(root, { attributes: true, attributeFilter: ['data-theme', 'data-tool'] });
  dark.addEventListener('change', sync);
  sync();
}
