/**
 * PV Layout — the site equipment on the map: the plan symbol of each thing (site-objects.js) at true
 * size, and while that would be only a few pixels a small round marker with its icon, always as large.
 */
import { GATE_POST, headAngles, objectOutline, objectPlace, objectPlan } from './site-objects.js?v=__BUILD__';
import { OBJECT_ICONS } from './object-icons.js?v=__BUILD__';

const EDGE = '#171d19', HALO = 'rgba(10, 11, 10, 0.78)', LIME = '#c8f03c', WHITE = '#ffffff', DARK = '#26302a';
const WATER = '#7fd0d6', BASIN = '#2b8c96', RED = '#e0343c', WALL = '#eef1ec', GLOW = '#fff3b8';
/** Marker: its ground, and its icon and rim. */
const MARKER = { tank: [BASIN, WHITE], fire: [RED, WHITE], gate: [WHITE, EDGE], control: [WALL, EDGE] };
export const MARK = 11;                                     // px: radius of a marker
const REACH = { camera: 3, light: 2.2, weather: 1.6 };      // m: how wide the symbol of a mast is

/** The pen of an item: from its own axes to the screen, and the pixels of a metre there. */
function penOf(map, item) {
  const place = objectPlace(item), at = (p) => map.lonLatToScreen(...place(p));
  const [ax, ay] = at([0, 0]), [bx, by] = at([10, 0]);
  return { at, scale: Math.hypot(bx - ax, by - ay) / 10, centre: [ax, ay] };
}
/** Is it drawn as a marker at this zoom? The things with a ground of their own are to scale a little longer. */
const small = (item, scale) => (REACH[item.type] || item.length) * scale < (['tank', 'control', 'gate'].includes(item.type) ? 20 : 36);
export const isMarker = (map, item) => small(item, penOf(map, item).scale);

function inside(ring, x, y) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}
/** Is the pointer on the item as it is drawn? A gate and a mast are thinner than a pointer is steady. `reach`: px around a marker. */
export function onObject(map, item, [x, y], reach = MARK + 1) {
  const { at, scale, centre } = penOf(map, item);
  if (small(item, scale)) return Math.hypot(centre[0] - x, centre[1] - y) <= reach;
  if (item.type === 'gate') {
    const [a, b] = [-1, 1].map((side) => at([side * (item.length / 2 + GATE_POST), 0])), d = [b[0] - a[0], b[1] - a[1]];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * d[0] + (y - a[1]) * d[1]) / (d[0] ** 2 + d[1] ** 2)));
    return Math.hypot(x - a[0] - d[0] * t, y - a[1] - d[1] * t) <= 7;
  }
  return Math.hypot(centre[0] - x, centre[1] - y) <= 9 || inside(objectOutline(item).map(at), x, y);
}

const strokes = (ctx, list) => { for (const [width, style] of list) { ctx.lineWidth = width; ctx.strokeStyle = style; ctx.stroke(); } };
function path(ctx, points, closed) {
  ctx.beginPath();
  points.forEach(([x, y], i) => { if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
  if (closed) ctx.closePath();
}
function disc(ctx, [x, y], r) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); }

const icons = {};
function icon(ctx, type, [x, y], size, color) {
  icons[type] ||= new Path2D(OBJECT_ICONS[type]);
  ctx.save();
  ctx.translate(x - size / 2, y - size / 2);
  ctx.scale(size / 24, size / 24);
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.lineWidth = 2.3; ctx.strokeStyle = color;
  ctx.stroke(icons[type]);
  ctx.restore();
}
function marker(ctx, type, centre, ghost) {
  const [body, ink] = ghost ? ['rgba(200, 240, 60, 0.22)', LIME] : MARKER[type] || [DARK, WHITE];
  disc(ctx, centre, MARK + 1.6);
  ctx.fillStyle = HALO; ctx.fill();
  disc(ctx, centre, MARK);
  ctx.fillStyle = body; ctx.fill();
  if (ghost) ctx.setLineDash([4, 3]);
  strokes(ctx, [[1.4, ink]]);
  ctx.setLineDash([]);
  icon(ctx, type, centre, 15, ink);
}

/** The symbol at true size. */
function symbol(ctx, item, { at, scale }) {
  const { type, length: L } = item, { rings, circles, lines } = objectPlan(item);
  const ring = (points, fill, list) => { path(ctx, points.map(at), true); if (fill) { ctx.fillStyle = fill; ctx.fill(); } strokes(ctx, list); };
  const line = (points, list) => { path(ctx, points.map(at), false); strokes(ctx, list); };
  const circle = ({ at: p, r }, fill, list, least = 0) => { disc(ctx, at(p), Math.max(least, r * scale)); if (fill) { ctx.fillStyle = fill; ctx.fill(); } strokes(ctx, list); };
  const pole = () => { circle(circles[0], WHITE, [], 4.6); circle(circles[0], DARK, [], 3.2); };
  const base = () => ring(objectOutline(item), '#cfd5cf', [[3.2, HALO], [1.2, EDGE]]);
  if (type === 'camera') {
    for (const view of rings) ring(view, 'rgba(173, 222, 255, 0.5)', [[2.6, HALO], [1.3, WHITE]]);
    base(); pole();
  } else if (type === 'light') {
    // the light it throws, then its arms and lamps
    for (const a of headAngles(item)) {
      const [x, y] = [Math.cos(a), Math.sin(a)], far = [x * 1.05, y * 1.05], out = [x * 2.1, y * 2.1];
      path(ctx, [[far[0] - y * 0.25, far[1] + x * 0.25], [out[0] - y * 0.75, out[1] + x * 0.75], [out[0] + y * 0.75, out[1] - x * 0.75], [far[0] + y * 0.25, far[1] - x * 0.25]].map(at), true);
      ctx.fillStyle = 'rgba(255, 243, 184, 0.34)'; ctx.fill();
    }
    base();
    for (const arm of lines) line(arm, [[4.4, HALO], [2, WHITE]]);
    for (const lamp of rings) ring(lamp, GLOW, [[3, HALO], [1.3, EDGE]]);
    pole();
  } else if (type === 'rod') {
    circle(circles[1], '#cfd5cf', [[3.2, HALO], [1.3, EDGE]]);
    for (const ray of lines) line(ray, [[1.2, EDGE]]);
    pole();
  } else if (type === 'weather') {
    for (const part of lines) line(part, [[4.8, HALO], [2, WHITE]]);
    circle(circles[1], '#9fe0ea', [[3, HALO], [1.3, EDGE]], 3);
    pole();
  } else if (type === 'control') {
    ring(rings[0], WALL, [[3.4, HALO], [1.5, EDGE]]);
    ring(rings[1], null, [[0.9, 'rgba(23, 29, 25, 0.55)']]);
    if (scale > 5) line(lines[0], [[3.4, HALO], [1.4, WHITE]]);
  } else if (type === 'fire') {
    ring(rings[0], RED, [[3.4, HALO], [1.4, EDGE]]);
    for (const part of lines) line(part, [[1.3, WHITE]]);
    for (const bottle of circles) circle(bottle, WHITE, []);
  } else if (type === 'tank') {
    circle(circles[0], BASIN, [[3.4, HALO], [1.5, EDGE]]);
    circle(circles[1], WATER, []);
    if (scale * L > 34) {
      // two still ripples, and the manhole, clear of the name across the middle
      for (const r of [0.3, 0.18]) { const p = at([-L * 0.05, L * 0.04]); ctx.beginPath(); ctx.arc(...p, r * L * scale, Math.PI * 0.95, Math.PI * 1.6); strokes(ctx, [[1.3, 'rgba(255, 255, 255, 0.75)']]); }
      circle({ at: [L * 0.2, L * 0.26], r: circles[2].r }, WALL, [[1.2, EDGE]]);
    }
  } else if (type === 'gate') {
    // over the line of the boundary, which stops at the posts
    line([[-L / 2, 0], [L / 2, 0]], [[10, HALO]]);
    for (const part of lines) line(part, [[3.2, HALO], [1.2, 'rgba(255, 255, 255, 0.85)']]);
    for (const leaf of rings.slice(2)) ring(leaf, WHITE, [[6.4, EDGE], [3.8, WHITE]]);
    for (const post of rings.slice(0, 2)) {
      const [x, y] = at([(post[0][0] + post[1][0]) / 2, 0]), half = Math.max(4, (GATE_POST * scale) / 2);
      ctx.save();
      ctx.translate(x, y);
      const [[px, py], [qx, qy]] = [at(post[0]), at(post[1])];
      ctx.rotate(Math.atan2(qy - py, qx - px));
      ctx.beginPath(); ctx.rect(-half, -half, 2 * half, 2 * half);
      ctx.fillStyle = EDGE; ctx.fill(); strokes(ctx, [[1.6, WHITE]]);
      ctx.restore();
    }
  }
}

/** One item where it stands, to scale or as a marker. */
export function drawObject(ctx, map, item) {
  const pen = penOf(map, item), [x, y] = pen.centre, far = 40 + (item.length + 3) * pen.scale;
  if (x < -far || y < -far || x > map.width + far || y > map.height + far) return;
  if (small(item, pen.scale)) marker(ctx, item.type, pen.centre); else symbol(ctx, item, pen);
}

/** Its outline in a colour: the selection, and what the eraser is about to take. */
export function drawObjectFocus(ctx, map, item, { line, glow }) {
  const pen = penOf(map, item);
  if (small(item, pen.scale)) disc(ctx, pen.centre, MARK + 2);
  else if (item.type === 'gate') { const half = item.length / 2 + GATE_POST + 3 / pen.scale, w = 7 / pen.scale; path(ctx, [[-half, -w], [half, -w], [half, w], [-half, w]].map(pen.at), true); }
  else if (item.type === 'tank') disc(ctx, pen.centre, (item.length / 2) * pen.scale);
  else if (['camera', 'light', 'rod', 'weather'].includes(item.type)) disc(ctx, pen.centre, Math.max(12, (item.length / 2) * pen.scale + 6));
  else path(ctx, objectOutline(item).map(pen.at), true);
  strokes(ctx, [[7, glow], [2.4, line]]);
}

/** The item about to be placed. */
export function drawObjectGhost(ctx, map, item) {
  const pen = penOf(map, item);
  if (small(item, pen.scale)) { marker(ctx, item.type, pen.centre, true); return; }
  const { rings, circles, lines } = objectPlan(item);
  const pass = (list, dash) => {
    ctx.setLineDash(dash);
    for (const ring of rings) { path(ctx, ring.map(pen.at), true); strokes(ctx, list); }
    for (const { at, r } of circles) { disc(ctx, pen.at(at), Math.max(2.5, r * pen.scale)); strokes(ctx, list); }
    for (const part of lines) { path(ctx, part.map(pen.at), false); strokes(ctx, list); }
    ctx.setLineDash([]);
  };
  if (item.type === 'tank') disc(ctx, pen.centre, (item.length / 2) * pen.scale); else path(ctx, objectOutline(item).map(pen.at), true);
  ctx.fillStyle = 'rgba(200, 240, 60, 0.18)'; ctx.fill();
  pass([[3.4, HALO]], []);
  pass([[item.type === 'gate' ? 2.2 : 1.6, LIME]], item.type === 'gate' ? [] : [5, 4]);
}

/** Where its name goes: under a thing too small to carry it, outside the plot for a gate. Null while there is no room. */
export function labelBeside(map, item) {
  const { at, scale, centre: [x, y] } = penOf(map, item);
  if (scale < 6) return null;                               // px a metre: from further away only the icons
  if (item.type === 'gate') {
    const [fx, fy] = at([0, -1]), d = Math.hypot(fx - x, fy - y) || 1;
    return { x, y, out: [(fx - x) / d, (fy - y) / d], gap: 15 };
  }
  const reach = small(item, scale) ? MARK : item.type === 'fire' ? (Math.hypot(item.length, item.width) / 2) * scale : Math.max(10, ({ camera: 1.45, light: 2.1 }[item.type] || item.length / 2) * scale);
  return { x, y, out: [0, 1], gap: reach + 10 };
}
