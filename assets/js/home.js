const PARK = 'park';
const root = document.documentElement;
const hover = matchMedia('(hover: hover)');
const src = (name) => `assets/img/home/${name}-dusk.webp?v=${root.dataset.build}`;

export function initHome() {
  try { sessionStorage.removeItem('ymp:menu'); } catch { }
  const stage = document.getElementById('home-stage');
  const cards = [...document.querySelectorAll('.home-card[data-home-tool]')];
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
  const sync = () => {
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
  new MutationObserver(() => {
    clearTimeout(timer);
    show(PARK);
    sync();
  }).observe(root, { attributes: true, attributeFilter: ['data-tool'] });
  sync();
}
