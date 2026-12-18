import { inverterColor } from '../inverter-plan.js?v=__BUILD__';
import { acCableShape, laneShape, trenchCableLanes } from './cable-graphics.js?v=__BUILD__';

const TRENCH = '#bfb08c';
const DC = '#ffc768';
const AC = '#ceadf3';
const LINK = '#e4e8e6';
const JACKET = '#1b1f1c';
const STRING = '#c8f03c';   // manual strings on the plan: YMP lime
const PLUS = '#c8102e';     // + terminal: a warm red
const MINUS = '#16181b';    // − terminal: black
const PLUS_LIGHT = '#f08a96';   // + and − conductors under the tables, lighter on the dark jacket
const MINUS_LIGHT = '#8ea2cf';
const laneCache = new WeakMap();
const boxCache = new WeakMap();

/** Lon/lat bounds of a drawn line, cached per line. */
function bounds(points) {
  let box = boxCache.get(points);
  if (!box) {
    box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [lon, lat] of points) {
      box[0] = Math.min(box[0], lon); box[1] = Math.min(box[1], lat);
      box[2] = Math.max(box[2], lon); box[3] = Math.max(box[3], lat);
    }
    boxCache.set(points, box);
  }
  return box;
}

/**
 * Screen offsets of a home-run conductor: its lane in metres once that is
 * wide enough to see, else a pixel and a half, the bundle within its corridor.
 */
function laneOffsets(lanes, metresPerPixel) {
  return lanes.map(({ offset, count, width, gap = 0 }) => (count > 1
    ? offset * Math.min(Math.max(gap / metresPerPixel, 1.5), Math.max((0.7 * width) / metresPerPixel, 10) / (count - 1)) : 0));
}

/** A polyline moved sideways by d pixels, with mitred corners. */
function offsetLine(points, d) {
  if (!d || points.length < 2) return points;
  const normals = [];
  for (let i = 1; i < points.length; i++) {
    const dx = points[i][0] - points[i - 1][0], dy = points[i][1] - points[i - 1][1], len = Math.hypot(dx, dy) || 1;
    normals.push([-dy / len, dx / len]);
  }
  return points.map(([x, y], i) => {
    const a = normals[Math.max(0, i - 1)], b = normals[Math.min(normals.length - 1, i)];
    let nx = a[0] + b[0], ny = a[1] + b[1];
    const len = Math.hypot(nx, ny);
    if (len < 1e-6) [nx, ny] = b; else { nx /= len; ny /= len; }
    const scale = 1 / Math.max(0.35, nx * b[0] + ny * b[1]);
    return [x + nx * d * scale, y + ny * d * scale];
  });
}

export function drawElectricalOverlay(ctx, map, { data, focus, axis, draft, trenches = [], detail = false, terminals: allTerminals = false }) {
  const project = (point) => map.lonLatToScreen(...point);
  const trace = (points, newPath = true) => {
    if (points.length < 2) return;
    if (newPath) ctx.beginPath();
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
  ctx.save();
  ctx.lineJoin = ctx.lineCap = 'round';
  if (axis) {
    stroke('#d8e6e1', 1, [4, 5]);
    path(axis);
    // the corners of the inverter line (its ends included): handles to drag
    ctx.setLineDash([]);
    ctx.fillStyle = '#171d19';
    for (const point of axis) {
      const [x, y] = project(point);
      ctx.fillRect(x - 3, y - 3, 6, 6);
      ctx.strokeRect(x - 3, y - 3, 6, 6);
    }
  }
  for (const line of trenches) {
    stroke('#392c22', 7);
    path(line);
    stroke(TRENCH, 5);
    path(line);
    stroke('#685147', 2.4, [5, 5]);
    path(line);
  }
  const hasSelection = Boolean(focus?.size || focus?.inverter >= 0);
  const selected = (inverter, string = -1) => hasSelection && (focus.has
    ? focus.has(inverter, string)
    : inverter === focus.inverter && (string < 0 || focus.string < 0 || string === focus.string));
  const dcActive = ({ inverter, string }) => selected(inverter, string);
  const acActive = ({ inverter }) => selected(inverter);
  const mpp = map.metresPerPixel();
  // Wiring under the modules: about 4 cm wide on the ground, 1 to 2.4 px.
  const underWidth = Math.min(2.4, Math.max(1, 0.04 / mpp));
  const [west, north] = map.screenToLonLat ? map.screenToLonLat(-40, -40) : [-Infinity, Infinity];
  const [east, south] = map.screenToLonLat ? map.screenToLonLat(map.width + 40, map.height + 40) : [Infinity, -Infinity];
  const onScreen = (points) => {
    const [x0, y0, x1, y1] = bounds(points);
    return x1 >= west && x0 <= east && y1 >= south && y0 <= north;
  };
  if (!detail) {
    ctx.globalAlpha = hasSelection ? 0.35 : 1;
    for (const { points, count } of data.bundles || []) {
      if (onScreen(points)) {
        cable(points.map(project), DC, Math.min(3.8, 1.65 + 0.45 * (count - 1)), JACKET);
      }
    }
    // Keep a route needing site review visible even when the shared bundle is shown.
    stroke('#ff8572', 2.4, [5, 4]);
    for (const { points, issue } of data.dc) {
      if (issue === 'outside-site' && onScreen(points)) path(points);
    }

    // Stroke all the centre lines together so shared AC sections have one opacity.
    ctx.beginPath();
    for (const route of data.acBundles || data.ac) {
      if ((data.acBundles || !acActive(route)) && onScreen(route.points)) trace(route.points.map(project), false);
    }
    stroke('#30233e', 3.65);
    ctx.stroke();
    stroke(AC, 2.3);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  if (detail || hasSelection || data.manual) {
    const active = hasSelection;
    const show = (route) => detail || dcActive(route);
    // Interconnections and returns under the modules: thin, neutral and dashed, so
    // that they read as lying under the tables; solid when selected. Only once the
    // tables are large enough. In the manual design every string stays visible
    // (dimmed beside a selection), so wired modules can be told apart.
    for (const route of data.dc) {
      if (route.kind === 'positive' || route.kind === 'negative') continue;
      const on = show(route);
      if ((!on && !data.manual) || (!on && mpp > 0.8) || !onScreen(route.points)) continue;
      const raw = route.points.map(project);
      if (raw.length < 2) continue;
      // The cable between two tables: solid, in the DC colour. The overview has drawn it already.
      if (route.kind === 'bridge') {
        if (detail || (on && active)) cable(raw, DC, active ? 2.3 : 1.65, JACKET);
        continue;
      }
      const dash = on && active ? [] : [3 * underWidth, 2.2 * underWidth];
      // manual strings in the brand lime, so they stand out from the module grid
      const overview = data.manual && !(on && active);
      const width = on && active ? 1.4 * underWidth : overview ? 1.3 * underWidth : underWidth;
      trace(raw);
      ctx.globalAlpha = on && active ? 0.75 : active ? 0.3 : 0.55;
      stroke(JACKET, width + 1.6, dash);
      ctx.stroke();
      // The return conductor is the start of a + or − home run: in its colour.
      ctx.globalAlpha = on && active ? 1 : active ? 0.45 : 0.9;
      stroke(route.kind === 'return' ? (route.polarity === 'positive' ? PLUS_LIGHT : MINUS_LIGHT) : overview ? STRING : LINK, width, dash);
      ctx.stroke();
      ctx.globalAlpha = 1;
      if (on && active && route.kind === 'links' && mpp < 0.25) {
        ctx.fillStyle = LINK;
        ctx.beginPath();
        for (const [x, y] of [raw[0], raw.at(-1)]) { ctx.moveTo(x + 2.4, y); ctx.arc(x, y, 2.4, 0, Math.PI * 2); }
        ctx.fill();
      }
    }
    // The + and − home runs, each on its own lane: red and dark blue, over a
    // thin edge in the inverter colour. All edges first, so every lane stays visible.
    const conductors = [];
    for (const route of data.dc) {
      if ((route.kind !== 'positive' && route.kind !== 'negative') || !show(route) || !onScreen(route.points)) continue;
      const raw = (route.centre || route.points).map(project);
      if (raw.length >= 2) conductors.push([route.lanes ? laneShape(raw, laneOffsets(route.lanes, mpp), 3) : raw, route]);
    }
    // Manual design: + and − of a string share one cable route; opened on
    // selection, side by side (red +, black −), each string beside the next.
    if (data.manual && conductors.length) {
      const order = [...new Set(conductors.map(([, { string }]) => string))].sort((a, b) => a - b);
      const gap = 3.2, lanes = Math.min(order.length, 6);
      conductors.forEach((entry) => {
        const { string, kind } = entry[1];
        const pair = order.indexOf(string) % lanes;
        const offset = (2 * pair + (kind === 'negative' ? 1 : 0) - (2 * lanes - 1) / 2) * gap;
        entry[0] = offsetLine(entry[0], offset);
      });
    }
    const width = Math.min(2.2, Math.max(1, 0.05 / mpp)) * (active ? 1.3 : 1);
    for (const [shape, { inverter }] of conductors) {
      stroke(inverterColor(inverter), width + 1.4);
      trace(shape);
      ctx.stroke();
    }
    for (const [shape, { kind }] of conductors) {
      stroke(kind === 'positive' ? PLUS : MINUS, width);
      trace(shape);
      ctx.stroke();
    }
    let acLanes = data.ac;
    if (!data.manual) {
      acLanes = laneCache.get(data.ac);
      if (!acLanes) {
        acLanes = trenchCableLanes(data.ac);
        laneCache.set(data.ac, acLanes);
      }
    }
    for (const route of acLanes) {
      if (!detail && !acActive(route)) continue;
      const raw = route.points.map(project);
      const points = data.manual ? raw : acCableShape(raw, route.lanes, 3.8, 15);
      if (points.length < 2) continue;
      cable(points, AC, active ? 2.3 : 1.65, '#30233e');
      if (active && !data.manual) {
        const first = points[0], second = points[1];
        const distance = Math.hypot(second[0] - first[0], second[1] - first[1]);
        if (distance > 26) label(`AC · INV-${route.inverter + 1}`, (first[0] + second[0]) / 2, (first[1] + second[1]) / 2 - 4, '#e1caff');
      }
    }
  }
  // + / − badges on the terminal modules of the strings, once a module is large enough.
  if ((detail || hasSelection || allTerminals) && mpp <= 0.2) {
    ctx.font = '700 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const { inverter, string, polarity, point } of data.terminals || []) {
      if (!detail && !allTerminals && !selected(inverter, string)) continue;
      const [x, y] = project(point);
      if (x < -10 || y < -10 || x > map.width + 10 || y > map.height + 10) continue;
      ctx.fillStyle = polarity === 'positive' ? PLUS : MINUS;
      ctx.beginPath();
      ctx.arc(x, y, 6.5, 0, Math.PI * 2);
      ctx.fill();
      stroke('#ffffff', 1);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.fillText(polarity === 'positive' ? '+' : '−', x, y + 0.5);
    }
  }
  ctx.globalAlpha = 1;
  // STR n on every string, once the tables are large enough to read it
  if ((detail || mpp <= 0.45) && data.stringLabels?.length) {
    ctx.font = '700 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const placed = [];
    for (const { string, inverter, point } of data.stringLabels) {
      const [x, y] = project(point);
      if (x < -30 || y < -10 || x > map.width + 30 || y > map.height + 10) continue;
      const text = `STR ${string + 1}`, half = text.length * 3.2 + 4;
      if (placed.some((item) => Math.abs(item.x - x) < item.half + half && Math.abs(item.y - y) < 14)) continue;
      placed.push({ x, y, half });
      const on = selected(inverter, string);
      ctx.fillStyle = on ? '#c8f03c' : 'rgba(23, 29, 25, 0.82)';
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(x - half, y - 7, half * 2, 14, 7) : ctx.rect(x - half, y - 7, half * 2, 14);
      ctx.fill();
      ctx.fillStyle = on ? '#171d19' : '#ffffff';
      ctx.fillText(text, x, y + 0.5);
    }
  }
  const labels = [];
  for (const { inverter, point, color, name } of data.inverters) {
    const [x, y] = project(point);
    if (x < -40 || y < -25 || x > map.width + 40 || y > map.height + 35) continue;
    ctx.fillStyle = color || inverterColor(inverter);
    ctx.fillRect(x - 7, y - 5, 14, 10);
    stroke(focus?.inverter === inverter ? STRING : '#f1f8f6', focus?.inverter === inverter ? 2.4 : 1);
    ctx.strokeRect(x - 7, y - 5, 14, 10);
    const text = name ? (name.length > 22 ? `${name.slice(0, 21)}…` : name) : `INV-${inverter + 1}`;
    labels.push({ inverter, x, y: y - 8, text, halfWidth: Math.max(19, text.length * 3.6) });
  }
  // A label that would overlap one already drawn is left out: the selected
  // inverters first, then in plan order.
  const shown = [];
  labels.sort((a, b) => Number(selected(b.inverter)) - Number(selected(a.inverter)));
  for (const { x, y, text, halfWidth } of labels) {
    if (shown.some((item) => Math.abs(item.x - x) < item.halfWidth + halfWidth && Math.abs(item.y - y) < 13)) continue;
    shown.push({ x, y, halfWidth });
    label(text, x, y);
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
    ctx.setLineDash([]);
    ctx.fillStyle = paint;
    for (const point of draft.dots || (draft.point ? [...draft.points, draft.point] : draft.points)) {
      ctx.beginPath();
      ctx.arc(...project(point), 3, 0, Math.PI * 2);
      ctx.fill();
    }
    // the extension cables of the string being drawn, as the saved string will show them
    for (const line of draft.bridges || []) cable(line.map(project), DC, 2.3, JACKET);
    // where the + or the − may go: small lime rings
    if (draft.marks?.length) {
      ctx.setLineDash([]);
      for (const point of draft.marks) {
        const [x, y] = project(point);
        if (x < -10 || y < -10 || x > map.width + 10 || y > map.height + 10) continue;
        ctx.beginPath();
        ctx.arc(x, y, 5, 0, Math.PI * 2);
        stroke('#171d19', 4);
        ctx.stroke();
        stroke(STRING, 2);
        ctx.stroke();
      }
    }
    if (draft.plus) {
      const [x, y] = project(draft.plus);
      ctx.fillStyle = PLUS;
      ctx.beginPath();
      ctx.arc(x, y, 7, 0, Math.PI * 2);
      ctx.fill();
      stroke('#ffffff', 1.2);
      ctx.stroke();
      ctx.font = '700 11px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffffff';
      ctx.fillText('+', x, y + 0.5);
    }
    if (draft.action === 'route' && draft.points.length >= 2) {
      stroke('#ffc768', 2);
      for (const point of [draft.points[0], draft.points.at(-1)]) {
        ctx.beginPath();
        ctx.arc(...project(point), 7, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}
