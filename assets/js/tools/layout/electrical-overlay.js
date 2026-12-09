import { inverterColor } from '../inverter-plan.js?v=__BUILD__';

const TRENCH = '#da9c5e';
const AC = '#dbadff';
const PAIR = { positive: '#ffac57', negative: '#70d9ff' };

// Separate the conductors by a few display pixels on a shared approach.
// The measured and exported coordinates remain the centreline.
function separate(points, offset) {
  if (!offset) return points;
  return points.map(([x, y], i) => {
    const a = points[Math.max(0, i - 1)], b = points[Math.min(i + 1, points.length - 1)];
    const dx = b[0] - a[0], dy = b[1] - a[1], length = Math.hypot(dx, dy);
    return length > 0 ? [x - offset * dy / length, y + offset * dx / length] : [x, y];
  });
}

export function drawElectricalOverlay(ctx, map, { data, focus, axis, draft }) {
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
  for (const line of data.trenches) {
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
      const color = link ? (route.string % 2 ? '#f6df92' : '#f7fbef') : PAIR[route.kind];
      const width = active ? 2.3 : 1.6;
      const dash = route.kind === 'negative' ? [5, 3] : link && route.string % 2 ? [6, 2] : [];
      const raw = route.points.map(project);
      if (raw.length < 2) continue;
      const points = separate(raw, link ? 0 : route.kind === 'positive' ? 1.5 : -1.5);
      ctx.globalAlpha = hasSelection && !active ? 0.34 : 1;
      trace(points);
      stroke('#202425', width + 1.7);
      ctx.stroke();
      stroke(color, width, dash);
      ctx.stroke();
      if (active && link && map.metresPerPixel() < 0.5) {
        ctx.fillStyle = color;
        ctx.beginPath();
        for (const [x, y] of raw) { ctx.moveTo(x + 2, y); ctx.arc(x, y, 2, 0, Math.PI * 2); }
        ctx.fill();
      }
    }
    for (const route of data.ac) {
      if (acActive(route) !== active) continue;
      ctx.globalAlpha = hasSelection && !active ? 0.48 : 1;
      stroke('#31213f', active ? 5 : 3.6);
      path(route.points);
      stroke(AC, active ? 3 : 2);
      path(route.points);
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
