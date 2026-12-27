import { storageCorners } from './storage.js?v=__BUILD__';
import { isObject } from './site-objects.js?v=__BUILD__';
import { drawObject, drawObjectFocus, drawObjectGhost, isMarker, labelBeside } from './object-overlay.js?v=__BUILD__';

const EDGE = '#171d19', HALO = 'rgba(10, 11, 10, 0.78)', LIME = '#c8f03c', BLACK = '#000000';
const BODY = { container: 'rgba(143, 211, 200, 0.95)', cabinet: 'rgba(227, 234, 232, 0.95)', pcs: 'rgba(181, 189, 245, 0.95)' };
const LIT = { line: LIME, glow: 'rgba(200, 240, 60, 0.45)' };
const mix = ([ax, ay], [bx, by], k) => [ax + (bx - ax) * k, ay + (by - ay) * k];
const span = ([ax, ay], [bx, by]) => Math.hypot(bx - ax, by - ay);

function trace(ctx, points) {
  ctx.beginPath();
  points.forEach(([x, y], i) => { if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
  ctx.closePath();
}
const screen = (map, item) => storageCorners(item).map((p) => map.lonLatToScreen(...p));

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

export function drawStorage(ctx, map, { items, selected, ghost }) {
  if (!items.length && !ghost) return;
  ctx.save();
  ctx.setLineDash([]);
  ctx.lineJoin = 'round';
  for (const item of items) {
    if (isObject(item)) {
      if (isMarker(map, item)) continue;
      drawObject(ctx, map, item);
      if (item.id === selected) drawObjectFocus(ctx, map, item, LIT);
      continue;
    }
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
    if (item.id === selected) focus(ctx, ring, LIT);
  }
  if (ghost && isObject(ghost)) drawObjectGhost(ctx, map, ghost);
  else if (ghost) {
    trace(ctx, screen(map, ghost));
    ctx.fillStyle = 'rgba(200, 240, 60, 0.18)'; ctx.fill();
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 3; ctx.strokeStyle = HALO; ctx.stroke();
    ctx.lineWidth = 1.6; ctx.strokeStyle = LIME; ctx.stroke();
  }
  ctx.restore();
}

export function drawObjectMarkers(ctx, map, { items, selected }) {
  const markers = items.filter((item) => isObject(item) && isMarker(map, item));
  if (!markers.length) return;
  ctx.save();
  ctx.setLineDash([]);
  for (const item of markers.sort((a, b) => Number(a.id === selected) - Number(b.id === selected))) {
    drawObject(ctx, map, item);
    if (item.id === selected) drawObjectFocus(ctx, map, item, LIT);
  }
  ctx.restore();
}

export function drawStorageLabels(ctx, map, { items, names }) {
  if (!items.length) return;
  ctx.save();
  ctx.setLineDash([]);
  ctx.lineJoin = 'round';
  ctx.font = '700 11px "JetBrains Mono", ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const taken = [];
  for (const item of items) {
    if (isObject(item) && !(['tank', 'control'].includes(item.type) && along(item))) { beside(item); continue; }
    if (!isObject(item)) along(item);
  }
  ctx.restore();

  function beside(item) {
    const spot = labelBeside(map, item), { name } = names.get(item.id) || {};
    if (!spot || !name || spot.x < 0 || spot.y < 0 || spot.x > map.width || spot.y > map.height) return;
    const half = ctx.measureText(name).width / 2 + 3, [ox, oy] = spot.out;
    const x = spot.x + ox * (spot.gap + half * Math.abs(ox)), y = spot.y + oy * spot.gap;
    if (x < half || x > map.width - half || taken.some(([tx, ty, th]) => Math.abs(tx - x) < th + half && Math.abs(ty - y) < 15)) return;
    taken.push([x, y, half]);
    ctx.lineWidth = 4; ctx.strokeStyle = HALO; ctx.strokeText(name, x, y);
    ctx.fillStyle = '#ffffff'; ctx.fillText(name, x, y);
  }
  function along(item) {
    const [a, b, c] = screen(map, item), [x, y] = mix(a, c, 0.5);
    if (Math.min(span(a, b), span(b, c)) < 13 || x < 0 || y < 0 || x > map.width || y > map.height) return false;
    const sides = [[a, b], [b, c]].map(([from, to]) => {
      const angle = Math.atan2(to[1] - from[1], to[0] - from[0]);
      return { room: span(from, to) - 6, angle: angle > Math.PI / 2 + 1e-6 ? angle - Math.PI : angle < -Math.PI / 2 + 1e-6 ? angle + Math.PI : angle };
    }).sort((p, q) => Math.abs(p.angle) - Math.abs(q.angle));
    const { name, short } = names.get(item.id) || {};
    const fits = (isObject(item) ? [name] : [name, short]).flatMap((text) => sides.map(({ room, angle }) => ({ text, room, angle })))
      .find(({ text, room }) => text && ctx.measureText(text).width <= room);
    if (!fits) return false;
    const { text, angle } = fits;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    const light = item.type === 'control';
    if (!light) { ctx.lineWidth = 4; ctx.strokeStyle = HALO; ctx.strokeText(text, 0, 0); }
    ctx.fillStyle = light ? EDGE : '#ffffff'; ctx.fillText(text, 0, 0);
    ctx.restore();
    return true;
  }
}

export function drawStorageSpot(ctx, map, { spot }) {
  if (!spot) return;
  const [x, y] = map.lonLatToScreen(...spot);
  ctx.save();
  ctx.setLineDash([]);
  ctx.lineCap = 'butt';
  for (const [arm, width, style] of [[4.6, 2.8, '#ffffff'], [4, 1.5, BLACK]]) {
    ctx.beginPath();
    ctx.moveTo(x - arm, y); ctx.lineTo(x + arm, y);
    ctx.moveTo(x, y - arm); ctx.lineTo(x, y + arm);
    ctx.lineWidth = width; ctx.strokeStyle = style; ctx.stroke();
  }
  ctx.restore();
}

export function drawStorageFocus(ctx, map, items, look) {
  ctx.save();
  ctx.setLineDash([]);
  for (const item of items) if (isObject(item)) drawObjectFocus(ctx, map, item, look); else focus(ctx, screen(map, item), look);
  ctx.restore();
}
