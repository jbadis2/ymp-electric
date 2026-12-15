import { cablePoints, footprint, ports } from './model.js?v=__BUILD__';
import { accessConflicts, accessZones, hasAccessConflict, obstructedAccess } from './access.js?v=__BUILD__';

const FEATURE_STYLE = {
  boundary: ['#deed85', '#deed8510', []],
  fence: ['#ecdfba', null, [6, 4]],
  zone: ['#ff887d', '#ff887d35', [5, 3]],
  road: ['#aebac7', null, []],
};

const inkFor = (kind) => kind === 'dc' ? '#ffd07d' : '#79caff';

function stroke(ctx, points, color, width = 1.5, dash = [], close = false, fill = null) {
  if (!points.length) return;
  ctx.beginPath();
  ctx.moveTo(...points[0]);
  for (const point of points.slice(1)) ctx.lineTo(...point);
  if (close) ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.setLineDash(dash);
  ctx.stroke();
  ctx.setLineDash([]);
}

function dot(ctx, [x, y], radius, color) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}

function text(ctx, label, [x, y], color = '#f6f7ef') {
  ctx.font = '12px system-ui, sans-serif';
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#181e21';
  ctx.strokeText(label, x, y);
  ctx.fillStyle = color;
  ctx.fillText(label, x, y);
}

function equipment(ctx, item, projectPoint, { active, ghost = false, showPorts } = {}) {
  const shape = footprint(item).map(projectPoint);
  const color = active ? '#e5f78e' : '#7ee5d1';
  ctx.save();
  if (ghost) ctx.globalAlpha = .6;
  stroke(ctx, shape, color, active ? 2 : 1.25, [], true, '#143f43');
  if (item.type === 'container' || item.type === 'containerAc') {
    for (const fraction of [.25, .5, .75]) {
      const cross = (a, b) => [a[0] + (b[0] - a[0]) * fraction, a[1] + (b[1] - a[1]) * fraction];
      stroke(ctx, [cross(shape[0], shape[1]), cross(shape[3], shape[2])], color, .6);
    }
  }
  if (item.type !== 'ac' && item.type !== 'dc') stroke(ctx, [shape[0], shape[1]], '#f4f3d9', 2);
  if (showPorts) {
    for (const port of ports(item)) {
      dot(ctx, projectPoint(port.point), 6, '#142025');
      dot(ctx, projectPoint(port.point), 3.5, inkFor(port.kind));
    }
  }
  const x = Math.min(...shape.map((point) => point[0]));
  const y = Math.min(...shape.map((point) => point[1]));
  text(ctx, item.id, [x, y - 6], color);
  ctx.restore();
}

function gridStep(scale) {
  const magnitude = 10 ** Math.floor(Math.log10(scale * 65));
  return ([1, 2, 5, 10].find((factor) => magnitude * factor >= scale * 65) || 10) * magnitude;
}

function drawAccess(ctx, project, item, projectPoint, { active, ghost = false, obstructed = [] } = {}) {
  const blocked = active ? accessConflicts(project, item).filter(hasAccessConflict).map(({ side }) => side) : obstructed;
  for (const zone of accessZones(item)) {
    const points = zone.points.map(projectPoint);
    const conflict = blocked.includes(zone.side);
    const color = conflict ? '#ff887d' : '#9ad9ac';
    const fill = conflict ? '#ff62503d' : active ? '#7ee5a64d' : '#7ee5a61c';
    stroke(ctx, points, color, active ? 1.4 : 1, [4, 4], true, fill);
    if (active && !ghost && Math.min(...points.map((point, i) => {
      const next = points[(i + 1) % points.length];
      return Math.hypot(next[0] - point[0], next[1] - point[1]);
    })) >= 24) {
      const [x, y] = points.reduce(([sumX, sumY], point) => [sumX + point[0] / 4, sumY + point[1] / 4], [0, 0]);
      ctx.textAlign = 'center';
      text(ctx, Number(zone.distance.toFixed(2)) + ' m', [x, y + 4], color);
      ctx.textAlign = 'start';
    }
  }
}

export function drawPlan(ctx, map, project, view) {
  const { projectPoint, localPoint, selection, mode, draft, hover, drag, ghost, tiles, showAccess, north } = view;
  if (map.width < 2 || map.height < 2) return;
  const step = gridStep(map.metresPerPixel());
  if (!tiles) {
    const [left, top] = localPoint(0, 0), [right, bottom] = localPoint(map.width, map.height);
    const count = (max, min) => Math.min(120, Math.max(0, Math.ceil((max - min) / step)));
    const x0 = Math.ceil(left / step) * step, y0 = Math.floor(top / step) * step;
    for (let i = 0; i < count(right, left); i++) {
      const x = x0 + i * step;
      stroke(ctx, [projectPoint([x, top]), projectPoint([x, bottom])], x === 0 ? '#3d5059' : '#2a3b42', 1);
    }
    for (let i = 0; i < count(top, bottom); i++) {
      const y = y0 - i * step;
      stroke(ctx, [projectPoint([left, y]), projectPoint([right, y])], y === 0 ? '#3d5059' : '#2a3b42', 1);
    }
  }
  for (const original of project.features) {
    const feature = drag?.item?.id === original.id ? drag.item : original;
    const [color, fill, dash] = FEATURE_STYLE[feature.kind];
    const selected = selection?.id === feature.id;
    const closed = feature.kind === 'zone' || feature.kind === 'boundary';
    const points = feature.points.map(projectPoint);
    if (feature.kind === 'road') stroke(ctx, points, '#adb9c557', Math.max(2, feature.width / map.metresPerPixel()));
    stroke(ctx, points, color, selected ? 2.5 : 1.5, dash, closed, fill);
    if (selected) points.forEach((point) => dot(ctx, point, 4, color));
  }
  // Keep cable ends and access overlays attached to the footprint being moved.
  const geometry = drag?.item && ['equipment', 'features'].includes(drag.type)
    ? { ...project, [drag.type]: project[drag.type].map((item) => item.id === drag.item.id ? drag.item : item) }
    : project;
  if (showAccess) {
    const active = geometry.equipment.find(({ id }) => id === selection?.id);
    const affected = new Map(ghost || active ? obstructedAccess(geometry, ghost || active).map(({ id, sides }) => [id, sides]) : []);
    for (const item of geometry.equipment) {
      drawAccess(ctx, geometry, item, projectPoint, { active: item === active, obstructed: affected.get(item.id) });
    }
    if (ghost) drawAccess(ctx, geometry, ghost, projectPoint, { active: true, ghost: true });
  }
  for (const route of project.routes) {
    const points = cablePoints(geometry, route);
    if (drag?.item?.id === route.id) points.splice(1, points.length - 2, ...drag.item.points);
    const active = selection?.id === route.id;
    stroke(ctx, points.map(projectPoint), inkFor(route.kind), active ? 3 : 1.8, route.kind === 'dc' ? [6, 4] : []);
    if (active) points.slice(1, -1).forEach((point) => dot(ctx, projectPoint(point), 4, inkFor(route.kind)));
  }
  for (const item of geometry.equipment) {
    const active = selection?.id === item.id;
    equipment(ctx, item, projectPoint, { active, showPorts: mode === 'cable' || active });
  }
  if (ghost) equipment(ctx, ghost, projectPoint, { ghost: true });

  if (draft && (draft.points.length || draft.from)) {
    const points = draft.from ? [draft.from.point, ...draft.points] : draft.points;
    const ink = draft.from ? inkFor(draft.from.kind) : '#e5f78e';
    const path = (hover ? [...points, hover] : points).map(projectPoint);
    stroke(ctx, path, ink, 2, [6, 4]);
    points.forEach((point) => dot(ctx, projectPoint(point), 3.6, ink));
  }

  const scale = step / map.metresPerPixel();
  const y = map.height - 21;
  if (y > 5 && scale + 15 < map.width) {
    stroke(ctx, [[15, y - 5], [15, y], [15 + scale, y], [15 + scale, y - 5]], '#f6f7ef', 1.5);
    text(ctx, step >= 1000 ? `${step / 1000} km` : `${Number(step.toPrecision(3))} m`, [15, y - 8]);
  }
  const x = map.width - 21;
  stroke(ctx, [[x, 21], [x, 43]], '#f6f7ef', 1.5);
  stroke(ctx, [[x - 5, 27], [x, 21], [x + 5, 27]], '#f6f7ef', 1.5);
  text(ctx, north, [x - 4, 17]);
}
