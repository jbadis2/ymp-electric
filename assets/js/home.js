const REST = '-90deg';

export function initHome() {
  try { sessionStorage.removeItem('ymp:menu'); } catch { }
  const root = document.documentElement;
  const plate = document.getElementById('home-plate');
  const spots = [...plate.querySelectorAll('.home-pos[data-home-tool]')];

  const turn = (spot) => {
    for (const s of spots) s.classList.toggle('on', s === spot);
    plate.classList.toggle('set', Boolean(spot));
    plate.style.setProperty('--turn', spot ? getComputedStyle(spot).getPropertyValue('--a') : REST);
  };

  let timer = 0;
  const point = (spot, wait) => { clearTimeout(timer); timer = setTimeout(turn, wait, spot); };
  for (const s of spots) {
    s.addEventListener('pointerenter', (e) => { if (e.pointerType !== 'touch') point(s, 40); });
    s.addEventListener('pointerdown', () => point(s, 0));
    s.addEventListener('focus', () => { if (s.matches(':focus-visible')) point(s, 0); });
    s.addEventListener('pointerleave', () => point(null, 220));
    s.addEventListener('blur', () => point(null, 220));
  }
  new MutationObserver(() => point(null, 0)).observe(root, { attributes: true, attributeFilter: ['data-tool'] });
  addEventListener('resize', () => { const on = spots.find((s) => s.classList.contains('on')); if (on) turn(on); });
}
