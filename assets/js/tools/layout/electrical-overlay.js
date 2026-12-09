import { inverterColor } from '../inverter-plan.js?v=__BUILD__';

const TRENCH = '#f1a465';
const DC = '#73e5ce';
const AC = '#d7b6ff';

export function drawElectricalOverlay(ctx, map, { data, focus, axis, draft }) {
  const project = (point) => map.lonLatToScreen(...point);
  const path = (points) => {
    if (points.length < 2) return;
    ctx.beginPath();
    ctx.moveTo(...project(points[0]));
    for (const point of points.slice(1)) ctx.lineTo(...project(point));
    ctx.stroke();
  };
  const stroke = (color, width, dash = []) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.setLineDash(dash);
  };
  const label = (name, x, y) => {
    ctx.font = '600 11px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    stroke('#171d19', 3);
    ctx.strokeText(name, x, y);
    ctx.fillStyle = '#fff';
    ctx.fillText(name, x, y);
  };
  ctx.save();
  ctx.lineJoin = ctx.lineCap = 'round';
  if (axis) {
    stroke('#d8e6e1', 1, [4, 5]);
    path(axis);
  }
  stroke(TRENCH, 3.5, [7, 5]);
  for (const line of data.trenches) path(line);
  for (const route of data.dc) {
    const active = route.inverter === focus?.inverter && route.string === focus.string;
    ctx.globalAlpha = focus?.inverter >= 0 && !active ? 0.28 : 0.9;
    stroke(route.kind === 'links' ? DC : '#b4f1ad', active ? 2.4 : 1.25, route.kind === 'negative' ? [4, 3] : []);
    path(route.points);
  }
  for (const route of data.ac) {
    const active = route.inverter === focus?.inverter;
    ctx.globalAlpha = focus?.inverter >= 0 && !active ? 0.45 : 1;
    stroke(AC, active ? 3 : 1.8);
    path(route.points);
  }
  ctx.globalAlpha = 1;
  const labels = [];
  for (const { inverter, point, color } of data.inverters) {
    const [x, y] = project(point);
    if (x < -40 || y < -25 || x > map.width + 40 || y > map.height + 35) continue;
    ctx.fillStyle = color || inverterColor(inverter);
    ctx.fillRect(x - 7, y - 5, 14, 10);
    stroke(focus?.inverter === inverter ? '#ffe14a' : '#f1f8f6', focus?.inverter === inverter ? 2 : 1);
    ctx.strokeRect(x - 7, y - 5, 14, 10);
    labels.push({ inverter, x, y: y - 8 });
  }
  const labelCells = new Set();
  labels.sort((a, b) => Number(b.inverter === focus?.inverter) - Number(a.inverter === focus?.inverter));
  for (const { inverter, x, y } of labels) {
    const row = Math.round(y / 16);
    const cell = Math.floor(x / 8);
    if ([-4, -3, -2, -1, 0, 1, 2, 3, 4].some((d) => labelCells.has(`${row},${cell + d}`))) continue;
    labelCells.add(`${row},${cell}`);
    label(`INV-${inverter + 1}`, x, y);
  }
  if (data.outlet) {
    const [x, y] = project(data.outlet);
    ctx.fillStyle = AC;
    ctx.fillRect(x - 6, y - 6, 12, 12);
    stroke('#f1f8f6', 1.4);
    ctx.strokeRect(x - 6, y - 6, 12, 12);
    label('AC', x, y - 9);
  }
  if (draft) {
    const paint = draft.action === 'trench' ? TRENCH : '#fff';
    stroke(paint, 1.5, [5, 4]);
    path(draft.point ? [...draft.points, draft.point] : draft.points);
    ctx.fillStyle = paint;
    for (const point of draft.point ? [...draft.points, draft.point] : draft.points) {
      ctx.beginPath();
      ctx.arc(...project(point), 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}
