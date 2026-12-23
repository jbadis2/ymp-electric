/**
 * PV Layout — the battery storage on the map, to scale: a container with the lines of its racks,
 * a cabinet with its door side, a PCS with the diagonal of a converter; name, selection and ghost.
 */
import { storageCorners } from './storage.js?v=__BUILD__';

const EDGE = '#171d19', HALO = 'rgba(10, 11, 10, 0.78)', LIME = '#c8f03c';
const BODY = { container: 'rgba(143, 211, 200, 0.95)', cabinet: 'rgba(227, 234, 232, 0.95)', pcs: 'rgba(181, 189, 245, 0.95)' };   // as on the project sheet
const mix = ([ax, ay], [bx, by], k) => [ax + (bx - ax) * k, ay + (by - ay) * k];
const span = ([ax, ay], [bx, by]) => Math.hypot(bx - ax, by - ay);

function trace(ctx, points) {
  ctx.beginPath();
  points.forEach(([x, y], i) => { if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
  ctx.closePath();
}
const screen = (map, item) => storageCorners(item).map((p) => map.lonLatToScreen(...p));

/** The marks of the type, inside the outline: [[from, to]]. */
function marks(type, [a, b, c, d], width) {
  if (width < 7) return [];
  if (type === 'pcs') return [[d, b]];
  if (type === 'cabinet') return [[mix(a, d, 0.24), mix(b, c, 0.24)]];
  return [1, 2, 3, 4, 5].map((k) => [mix(a, b, k / 6), mix(d, c, k / 6)]);
}

function focus(ctx, ring, { line, glow }) {
  trace(ctx, ring);
  ctx.lineWidth = 7; ctx.strokeStyle = glow; ctx.stroke();
  ctx.lineWidth = 2.4; ctx.strokeStyle = line; ctx.stroke();
}

/** view: { items, names: Map id → { name, short }, selected: id | null, ghost: item | null } */
export function drawStorage(ctx, map, { items, selected, ghost }) {
  if (!items.length && !ghost) return;
  ctx.save();
  ctx.setLineDash([]);
  ctx.lineJoin = 'round';
  for (const item of items) {
    const ring = screen(map, item);
    if (ring.every(([x]) => x < -9) || ring.every(([x]) => x > map.width + 9) || ring.every(([, y]) => y < -9) || ring.every(([, y]) => y > map.height + 9)) continue;
    trace(ctx, ring);
    ctx.lineWidth = 3.2; ctx.strokeStyle = HALO; ctx.stroke();
    ctx.fillStyle = BODY[item.type]; ctx.fill();
    ctx.lineWidth = 1.4; ctx.strokeStyle = EDGE; ctx.stroke();
    ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(23, 29, 25, 0.5)';
    for (const [from, to] of marks(item.type, ring, Math.min(span(ring[0], ring[1]), span(ring[1], ring[2])))) {
      ctx.beginPath(); ctx.moveTo(...from); ctx.lineTo(...to); ctx.stroke();
    }
    if (item.id === selected) focus(ctx, ring, { line: LIME, glow: 'rgba(200, 240, 60, 0.45)' });
  }
  if (ghost) {
    trace(ctx, screen(map, ghost));
    ctx.fillStyle = 'rgba(200, 240, 60, 0.18)'; ctx.fill();
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 3; ctx.strokeStyle = HALO; ctx.stroke();
    ctx.lineWidth = 1.6; ctx.strokeStyle = LIME; ctx.stroke();
  }
  ctx.restore();
}

/** Each name along its item, over the cables; only the number where it does not fit, nothing when small. */
export function drawStorageLabels(ctx, map, { items, names }) {
  if (!items.length) return;
  ctx.save();
  ctx.setLineDash([]);
  ctx.lineJoin = 'round';
  ctx.font = '700 11px "JetBrains Mono", ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const item of items) {
    const [a, b, c] = screen(map, item), [x, y] = mix(a, c, 0.5);
    if (Math.min(span(a, b), span(b, c)) < 13 || x < 0 || y < 0 || x > map.width || y > map.height) continue;
    // along the side nearest to level, else along the other one; never upside down
    const sides = [[a, b], [b, c]].map(([from, to]) => {
      const angle = Math.atan2(to[1] - from[1], to[0] - from[0]);
      return { room: span(from, to) - 6, angle: angle > Math.PI / 2 + 1e-6 ? angle - Math.PI : angle < -Math.PI / 2 + 1e-6 ? angle + Math.PI : angle };
    }).sort((p, q) => Math.abs(p.angle) - Math.abs(q.angle));
    const { name, short } = names.get(item.id) || {};
    const fits = [name, short].flatMap((text) => sides.map(({ room, angle }) => ({ text, room, angle })))
      .find(({ text, room }) => text && ctx.measureText(text).width <= room);
    if (!fits) continue;
    const { text, angle } = fits;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.lineWidth = 4; ctx.strokeStyle = HALO; ctx.strokeText(text, 0, 0);
    ctx.fillStyle = '#ffffff'; ctx.fillText(text, 0, 0);
    ctx.restore();
  }
  ctx.restore();
}

/** What the eraser is about to take. */
export function drawStorageFocus(ctx, map, items, look) {
  ctx.save();
  ctx.setLineDash([]);
  for (const item of items) focus(ctx, screen(map, item), look);
  ctx.restore();
}
