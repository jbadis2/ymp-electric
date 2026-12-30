export const L = (x1, y1, x2, y2, o = {}) => ({ t: 'line', x1, y1, x2, y2, ...o });
export const P = (pts, closed = false, o = {}) => ({ t: 'pline', pts, closed, ...o });
export const R = (x, y, w, h, o = {}) => P([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], true, o);
export const C = (cx, cy, r) => ({ t: 'circle', cx, cy, r });
export const D = (cx, cy, r) => ({ t: 'dot', cx, cy, r });
export const T = (x, y, h, s, align = 'center', valign = 'middle') => ({ t: 'text', x, y, h, s, align, valign });

export function sine(cx, cy, w, amp, n = 16) {
  const pts = [];
  for (let i = 0; i <= n; i++) pts.push([cx - w / 2 + (w * i) / n, cy - amp * Math.sin((2 * Math.PI * i) / n)]);
  return P(pts);
}

export function arc(cx, cy, r, a0, a1, n = 12) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return P(pts);
}

export const dcMark = (x, y) => [L(x - 3, y - 1, x + 3, y - 1), L(x - 3, y + 1, x - 1.8, y + 1), L(x - 0.6, y + 1, x + 0.6, y + 1), L(x + 1.8, y + 1, x + 3, y + 1)];
export const acMark = (x, y, w = 6) => [sine(x, y, w, 1.2)];
export const earthMark = (x, y) => [L(x - 4, y, x + 4, y), L(x - 2.5, y + 1.75, x + 2.5, y + 1.75), L(x - 1, y + 3.5, x + 1, y + 3.5)];
export const S = (pts) => ({ t: 'solid', pts });

export const ports2 = (h = 15) => [
  { id: 'a', x: 0, y: -h, d: 'up' },
  { id: 'b', x: 0, y: h, d: 'down' },
];

export const PIV = 4;
export const blade = () => [L(0, 15, 0, PIV), L(0, PIV, -4.75, -5.5)];
export const qDisconnector = () => [L(0, -15, 0, -5), L(-2, -5, 2, -5)];
export const qSwitchDisc = () => [L(0, -15, 0, -7.5), L(-1.9, -7.5, 1.9, -7.5), C(0, -6.25, 1.25)];
export const qBreaker = () => [L(0, -15, 0, -5), L(-1.4, -6.4, 1.4, -3.6), L(1.4, -6.4, -1.4, -3.6)];
export const qContactor = () => [L(0, -15, 0, -8.2), arc(0, -6.6, 1.6, 90, 270)];

export function bladeFuse() {
  const [px, py, qx, qy] = [0, PIV, -4.75, -5.5];
  const len = Math.hypot(qx - px, qy - py);
  const ux = (qx - px) / len, uy = (qy - py) / len;
  const vx = -uy, vy = ux;
  const mx = (px + qx) / 2, my = (py + qy) / 2;
  const a = 3, b = 1;
  return P([
    [mx - ux * a - vx * b, my - uy * a - vy * b],
    [mx + ux * a - vx * b, my + uy * a - vy * b],
    [mx + ux * a + vx * b, my + uy * a + vy * b],
    [mx - ux * a + vx * b, my - uy * a + vy * b],
  ], true);
}

export function arrowFilled(x1, y1, x2, y2, s = 1.6) {
  const a = Math.atan2(y2 - y1, x2 - x1), k = 0.4;
  const bx = x2 - s * Math.cos(a), by = y2 - s * Math.sin(a);
  return [L(x1, y1, bx, by), S([[x2, y2], [x2 - s * Math.cos(a - k), y2 - s * Math.sin(a - k)], [x2 - s * Math.cos(a + k), y2 - s * Math.sin(a + k)]])];
}
