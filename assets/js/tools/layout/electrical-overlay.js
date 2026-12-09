import { inverterColor } from '../inverter-plan.js?v=__BUILD__';
import { acCableShape, trenchCableLanes } from './cable-graphics.js?v=__BUILD__';

const TRENCH = '#da9c5e';
const AC = '#ceadf3';
const DC = '#f3d16f';
const laneCache = new WeakMap();

export function drawElectricalOverlay(ctx, map, { data, focus, axis, draft, trenches = [] }) {
  const project = (point) => map.lonLatToScreen(...point);
  const trace = (points) => {
    if (points.length < 2) return;
    ctx.beginPath();
    ctx.moveTo(...points[0]);
    for (let i = 1; i < points.length; i++) ctx.lineTo(...points[i]);
  };
  const path = (points) => { if (points.length >= 2) { trace(points.map(project)); ctx.stroke(); } };
  const stroke = (color, width, dash = []) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.setLineDash(dash);
  };
  const label = (name, x, y, fill = '#fff') => {
    ctx.font = '600 11px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    stroke('#171d19', 3);
    ctx.strokeText(name, x, y);
    ctx.fillStyle = fill;
    ctx.fillText(name, x, y);
  };
  const cable = (points, color, width, jacket) => {
    trace(points);
    stroke(jacket, width + 1.35);
    ctx.stroke();
    stroke(color, width);
    ctx.stroke();
  };
  let acLanes = laneCache.get(data.ac);
  if (!acLanes) {
    acLanes = trenchCableLanes(data.ac);
    laneCache.set(data.ac, acLanes);
  }
  ctx.save();
  ctx.lineJoin = ctx.lineCap = 'round';
  if (axis) {
    stroke('#d8e6e1', 1, [4, 5]);
    path(axis);
  }
  for (const line of trenches) {
    stroke('#392c22', 7);
    path(line);
    stroke(TRENCH, 5);
    path(line);
    stroke('#685147', 2.4, [5, 5]);
    path(line);
  }
  const hasSelection = focus?.inverter >= 0;
  const dcActive = ({ inverter, string }) => hasSelection && inverter === focus.inverter && (focus.string < 0 || string === focus.string);
  const acActive = ({ inverter }) => hasSelection && inverter === focus.inverter;
  for (const active of hasSelection ? [false, true] : [false]) {
    for (const route of data.dc) {
      if (dcActive(route) !== active) continue;
      const link = route.kind === 'links';
      const color = link ? '#ede5cf' : DC;
      const width = active ? 2 : 1.4;
      const raw = route.points.map(project);
      if (raw.length < 2) continue;
      ctx.globalAlpha = hasSelection && !active ? 0.34 : 1;
      cable(raw, color, width, '#2b271d');
      if (active && link && map.metresPerPixel() < 0.5) {
        ctx.fillStyle = color;
        ctx.beginPath();
        for (const [x, y] of raw) { ctx.moveTo(x + 2, y); ctx.arc(x, y, 2, 0, Math.PI * 2); }
        ctx.fill();
      }
    }
    for (const route of acLanes) {
      if (acActive(route) !== active) continue;
      const points = acCableShape(route.points.map(project), route.lanes, 3.8, 15);
      if (points.length < 2) continue;
      ctx.globalAlpha = hasSelection && !active ? 0.48 : 1;
      cable(points, AC, active ? 2.3 : 1.65, '#30233e');
      if (active) {
        const first = points[0], second = points[1];
        const distance = Math.hypot(second[0] - first[0], second[1] - first[1]);
        if (distance > 26) label(`AC · INV-${route.inverter + 1}`, (first[0] + second[0]) / 2, (first[1] + second[1]) / 2 - 4, '#e1caff');
      }
    }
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
    ctx.fillRect(x - 9, y - 9, 18, 18);
    stroke('#f1f8f6', 1.4);
    ctx.strokeRect(x - 9, y - 9, 18, 18);
    label('AC', x, y - 11);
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
