import { objectPlan, isObject } from './site-objects.js?v=__BUILD__';
import { boxOf } from './label-spots.js?v=__BUILD__';

export const LEGEND_LAYER = 'PV-LEGEND';

export const textWidth = (s, h, bold) => [...String(s)].reduce((sum, ch) =>
  sum + (/[ .,:;·|il1'()[\]/]/.test(ch) ? 0.3 : /[—…@W]/.test(ch) ? 1.05 : /[A-ZΑ-ΩΆΈΉΊΌΎΏΪΫmwM%]/.test(ch) ? 0.8 : 0.57), 0) * (h / 0.716) * (bold ? 1.07 : 1);

function arcOf(points) {
  if (points.length < 5) return null;
  const [[ax, ay], [bx, by], [cx, cy]] = [points[0], points[points.length >> 1], points.at(-1)];
  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (Math.abs(d) < 1e-9) return null;
  const [a, b, c] = [ax * ax + ay * ay, bx * bx + by * by, cx * cx + cy * cy];
  const x = (a * (by - cy) + b * (cy - ay) + c * (ay - by)) / d, y = (a * (cx - bx) + b * (ax - cx) + c * (bx - ax)) / d, r = Math.hypot(ax - x, ay - y);
  if (points.some((p) => Math.abs(Math.hypot(p[0] - x, p[1] - y) - r) > 1e-6)) return null;
  let [from, to] = [Math.atan2(ay - y, ax - x), Math.atan2(cy - y, cx - x)];
  if (d < 0) [from, to] = [to, from];
  return { centre: [x, y], r, from, to: to < from ? to + 2 * Math.PI : to };
}

export function drawPlan(dw, layer, plan, [x, y] = [0, 0], k = 1) {
  const to = (points) => points.map(([u, v]) => [x + k * u, y + k * v]);
  for (const ring of plan.rings) dw.poly(layer, to(ring));
  for (const { at, r } of plan.circles) dw.circle(layer, to([at])[0], k * r);
  for (const points of plan.lines) {
    const arc = arcOf(points);
    if (arc) dw.arc(layer, to([arc.centre])[0], k * arc.r, arc.from, arc.to);
    else if (points.length === 2) dw.line(layer, ...to(points));
    else dw.poly(layer, to(points), false);
  }
}
export const planPoints = (plan) => [...plan.rings.flat(), ...plan.lines.flat(),
  ...plan.circles.flatMap(({ at: [u, v], r }) => [[u - r, v - r], [u + r, v - r], [u + r, v + r], [u - r, v + r]])];

export function deviceMarks(dw, layer, shape, outlet, at, w, h) {
  if (outlet) { dw.solid(layer, shape.slice(0, 3)); return; }
  dw.line(layer, at([-w, -0.3 * h]), at([w, -0.3 * h]));
  dw.line(layer, at([-0.5 * w, 0.35 * h]), at([0.5 * w, 0.35 * h]));
}

const rect = ([x, y], w, h) => [[x - w / 2, y - h / 2], [x + w / 2, y - h / 2], [x + w / 2, y + h / 2], [x - w / 2, y + h / 2]];

export function legendRows(layers, { u, cableWidth, names: N, colors, storage = [], stations = [], inverters = 0 }) {
  const shown = new Map(), modules = [];
  for (const [name, { color, ltype, off }] of layers) {
    const base = name.replace(/-INV-\d+$/, '');
    if (off) continue;
    if (base === N.MODULES) modules.push(color);
    if (!shown.has(base)) shown.set(base, { color, ltype });
  }
  const rows = [], W = 14 * u, H = 4.4 * u, L = LEGEND_LAYER;
  const row = (layer, key, draw, count) => {
    const look = shown.get(layer);
    if (look) rows.push({ layer, key, count, draw(dw, centre, s = 1) { dw.look = look; draw(dw, centre, s); dw.look = null; } });
  };
  const run = (width = 0) => (dw, [x, y]) => dw.poly(L, [[x - W / 2, y], [x + W / 2, y]], false, 128, { width });
  const word = (text, h, color = null) => (dw, at, s) => dw.text(L, text, at, h * s, { align: 1, middle: true, bold: true, color });
  const fitted = (points, draw) => (dw, [x, y], s) => {
    const [x0, y0, x1, y1] = boxOf(points), k = Math.min(W / (x1 - x0 || 1), (H * s) / (y1 - y0 || 1));
    draw(dw, [x - (k * (x0 + x1)) / 2, y - (k * (y0 + y1)) / 2], k);
  };
  const equipment = (outlet) => (dw, [x, y], s) => {
    const w = 0.5 * H * s / 0.75, h = 0.5 * H * s, shape = rect([x, y], 2 * w, 2 * h);
    dw.poly(L, shape);
    deviceMarks(dw, L, shape, outlet, ([p, q]) => [x + p, y + q], w, h);
  };

  row(N.BOUNDARY, 'boundary', run());
  row(N.ROADS_FILL, 'road', (dw, at, s) => dw.solid(L, rect(at, W, 0.8 * H * s)));
  row(N.MODULES, modules.length > 1 ? 'modulesByInverter' : 'modules', (dw, [x, y], s) => {
    const some = modules.length > 1 ? modules.slice(0, 5) : [modules[0], modules[0], modules[0]], w = 0.55 * H * s;
    some.forEach((color, i) => { dw.look = { color }; dw.poly(L, rect([x + (i - (some.length - 1) / 2) * w, y], w, H * s)); });
  });
  row(N.STRINGS, 'stringNumber', word('STR 1', 1.8 * u));
  row(N.TERMINALS, 'terminals', (dw, [x, y], s) => {
    word('+', 3 * u, colors.dcPos)(dw, [x - 3 * u, y], s); word('−', 3 * u, colors.dcNeg)(dw, [x + 3 * u, y], s);
  });
  row(N.DC_ROUTES, 'dcRoute', run(cableWidth));
  row(N.DC, 'dc', run());
  row(N.DC_POS, 'dcPos', run());
  row(N.DC_NEG, 'dcNeg', run());
  row(N.DC_STRING, 'dcString', run());
  row(N.DC_BRIDGE, 'dcBridge', run());
  row(N.DC_JUMPER, 'dcJumper', (dw, [x, y]) => dw.line(L, [x - 2 * u, y], [x + 2 * u, y]));
  row(N.DC_RISERS, 'dcRiser', (dw, at, s) => dw.circle(L, at, u * s));
  row(N.AC_ROUTES, 'acRoute', run(cableWidth));
  row(N.AC, 'ac', run());
  row(N.TRENCHES, 'trench', run());
  row(N.INVERTERS, 'inverter', equipment(false), inverters);
  row(N.OUTLET, 'outlet', equipment(true), 1);
  row(N.LEADERS, 'leader', run());
  if (stations.length) {
    const [{ ring, walls, lv }] = stations;
    row(N.SUBSTATION, 'substation', fitted(ring, (dw, [x, y], k) => {
      const to = ([p, q]) => [x + k * p, y + k * q];
      dw.poly(L, ring.map(to));
      for (const [a, b] of walls) dw.line(L, to(a), to(b));
      dw.poly(L, rect(lv, 0.6, 0.6).map(to));
    }), stations.length);
  }

  const kinds = new Map();
  for (const item of storage) {
    const kind = item.type === 'gate' ? `gate.${item.option}` : item.type;
    kinds.set(kind, [...(kinds.get(kind) || []), item]);
  }
  for (const [kind, items] of kinds) {
    const [item] = items;
    if (!isObject(item)) {
      const size = rect([0, 0], item.length, item.width);
      row(N.STORAGE, kind, fitted(size, (dw, [x, y], k) => dw.poly(L, size.map(([p, q]) => [x + k * p, y + k * q]))), items.length);
    } else {
      const plan = objectPlan(item);
      row(N.OBJECTS[item.type][0], kind, fitted(planPoints(plan), (dw, at, k) => drawPlan(dw, L, plan, at, k)), items.length);
    }
  }
  return rows;
}

export const LEGEND_ROW = 6.2, LEGEND_HEAD = 9;

export function drawLegend(dw, rows, { title, label }, [x, top], least, u, gridColor, fixed = {}) {
  const L = LEGEND_LAYER, row = fixed.row ?? LEGEND_ROW * u, k = Math.min(1, row / (LEGEND_ROW * u)), pad = 3 * u, cell = 19 * u, th = 2.5 * u * k, tt = 3 * u * k, head = LEGEND_HEAD * u * k;
  const texts = rows.map(({ key }) => label(key)), counts = rows.some(({ count }) => count) ? 12 * u : 0;
  const width = fixed.width ?? Math.max(least, cell + Math.max(...texts.map((s) => textWidth(s, th))) + 2 * pad + counts), bottom = top - head - rows.length * row;
  const grid = (a, b) => { dw.look = { color: gridColor }; dw.line(L, a, b); dw.look = null; };
  dw.members = [];
  dw.poly(L, [[x, bottom], [x + width, bottom], [x + width, top], [x, top]]);
  dw.text(L, title, [x + pad, top - head / 2], tt, { middle: true, bold: true });
  dw.line(L, [x, top - head], [x + width, top - head]);
  grid([x + cell, top - head], [x + cell, bottom]);
  rows.forEach(({ draw, count }, i) => {
    const y = top - head - (i + 0.5) * row;
    if (i) grid([x, y + row / 2], [x + width, y + row / 2]);
    draw(dw, [x + cell / 2, y], k);
    const room = width - cell - 2 * pad - (count ? counts : 0);
    dw.text(L, texts[i], [x + cell + pad, y], Math.min(th, (th * room) / textWidth(texts[i], th)), { middle: true });
    if (count) dw.text(L, String(count), [x + width - pad, y], th, { align: 2, middle: true, bold: true });
  });
  const { members } = dw;
  dw.members = null;
  return { width, bottom, members };
}
