const calm = () => document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches;
const EASE = 'cubic-bezier(.2, .8, .25, 1)';
const held = new WeakMap(), rolls = new WeakMap();
let turn = 0;

export function swap(node, key, make, size = 1) {
  const last = held.get(node);
  if (last?.key === key) return;
  turn = (turn + 1) % 1000;
  for (const old of node.querySelectorAll('.cb-gone')) old.remove();
  const before = [...node.children];
  node.insertAdjacentHTML('beforeend', make(turn));
  held.set(node, { key, size });
  if (!before.length) return;
  if (calm()) { for (const old of before) old.remove(); return; }
  const grow = Math.min(1.35, Math.max(0.74, (size / last.size) ** 0.3));
  for (const old of before) {
    old.classList.add('cb-gone');
    old.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `scale(${grow})` }], { duration: 300, easing: EASE, fill: 'forwards' });
    setTimeout(() => old.remove(), 300);
  }
  for (const fresh of node.querySelectorAll(':scope > :not(.cb-gone)')) fresh.animate([{ opacity: 0, transform: `scale(${1 / grow})` }, { opacity: 1, transform: 'none' }], { duration: 420, easing: EASE });
}

export function roll(node, from, to, list, show) {
  clearTimeout(rolls.get(node));
  const a = list.indexOf(from), b = list.indexOf(to);
  if (a < 0 || b < 0 || a === b || calm()) { node.textContent = show(to); return; }
  const way = Math.sign(b - a), pause = Math.min(60, 300 / Math.abs(b - a));
  let at = a;
  const step = () => {
    at += way;
    node.textContent = show(list[at]);
    if (at !== b) rolls.set(node, setTimeout(step, pause));
  };
  step();
}

export function settle(node, text) {
  clearTimeout(rolls.get(node));
  node.textContent = text;
}

export function tilt(stage) {
  let frame = 0;
  const lean = (x, y) => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => { stage.style.setProperty('--cb-x', x.toFixed(3)); stage.style.setProperty('--cb-y', y.toFixed(3)); });
  };
  stage.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'mouse' || calm()) return;
    const box = stage.getBoundingClientRect();
    lean((event.clientX - box.left) / box.width * 2 - 1, (event.clientY - box.top) / box.height * 2 - 1);
  });
  stage.addEventListener('pointerleave', () => lean(0, 0));
}
