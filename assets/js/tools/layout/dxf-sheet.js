import { numberFormat } from '../../i18n.js?v=__BUILD__';
import { drawLegend, LEGEND_HEAD, LEGEND_LAYER, LEGEND_ROW, textWidth } from './dxf-legend.js?v=__BUILD__';

const WIDTH = 420, HEIGHT = 297, LEFT = 20, EDGE = 10, COLUMN = 106, STRIP = 22, AIR = 5;
const COLUMN_X = WIDTH - EDGE - COLUMN, TOP = HEIGHT - EDGE;
export const PLAN_ROOM = [COLUMN_X - LEFT - 2 * AIR, TOP - EDGE - STRIP - 2 * AIR];
const DATA_HEAD = 8, DATA_ROW = 6, STAMP = 28;

const TITLE_BLOCK = [
  [12, [['title', 1, 3.5]]],
  [11, [['project', 1, 3]]],
  [10, [['client', 1, 2.5]]],
  [10, [['location', 1, 2.5]]],
  [10, [['designer', 0.64, 2.5], ['date', 0.36, 2.5]]],
  [10, [['crs', 0.5, 2.5], ['scale', 0.27, 2.5], ['paper', 0.23, 2.5]]],
  [11, [['brand', 0.42, 3.5], ['dwg', 0.36, 3], ['rev', 0.22, 3]]],
];
const BLOCK = TITLE_BLOCK.reduce((sum, [height]) => sum + height, 0);

const LABELS = {
  title: 'Drawing title', project: 'Project', client: 'Client', location: 'Location', designer: 'Designer', date: 'Date', crs: 'Coordinate system',
  scale: 'Scale', paper: 'Paper', dwg: 'Drawing no.', rev: 'Rev.', stamp: 'Signature / stamp', data: 'Project data',
};

const fitted = (s, h, room, bold) => Math.min(h, (h * room) / (textWidth(s, h, bold) || 1));

function niceLength(m) {
  const p = 10 ** Math.floor(Math.log10(m));
  return [5, 2.5, 2, 1].map((k) => k * p).find((v) => v <= m) || p;
}

function northArrow(dw, L, [x, y], u) {
  const h = 11 * u, w = 3.2 * u;
  const tip = [x, y + h], left = [x - w, y], right = [x + w, y], notch = [x, y + h * 0.3];
  dw.solid(L, [tip, notch, right]);
  dw.poly(L, [tip, right, notch, left]);
  dw.text(L, 'N', [x, y + h + 1.5 * u], 3.5 * u, { align: 1, bold: true });
}

function scaleBar(dw, L, [x, y], length, u) {
  const h = 1.6 * u, th = 2.2 * u, seg = length / 4;
  const { format: fmt } = numberFormat(0, 1);
  for (let i = 0; i < 4; i++) {
    const a = x + i * seg, b = a + seg;
    const box = [[a, y], [b, y], [b, y + h], [a, y + h]];
    if (i % 2 === 0) dw.solid(L, box);
    dw.poly(L, box);
  }
  for (const k of [0, 2, 4]) {
    const m = seg * k;
    dw.text(L, k === 4 ? `${fmt(m)} m` : fmt(m), [x + seg * k, y + h + 1.2 * u], th, { align: 1 });
  }
}

function projectData(dw, N, at, u, { heading, rows }, top, k) {
  const pad = 3, th = 2.3 * k, head = DATA_HEAD * k, row = DATA_ROW * k, bottom = top - head - rows.length * row;
  const labels = Math.min(0.45 * COLUMN, Math.max(...rows.map(([label]) => textWidth(label, th))) + 2 * pad), line = (layer, a, b) => dw.line(layer, at(...a), at(...b));
  const text = (s, x, y, h, room, bold) => dw.text(N.TITLE, s, at(x, y), fitted(s, h, room, bold) * u, { middle: true, bold });
  text(heading, COLUMN_X + pad, top - head / 2, 3 * k, COLUMN - 2 * pad, true);
  line(N.FRAME, [COLUMN_X, top - head], [COLUMN_X + COLUMN, top - head]);
  line(N.TITLE_GRID, [COLUMN_X + labels, top - head], [COLUMN_X + labels, bottom]);
  rows.forEach(([label, value], i) => {
    const y = top - head - (i + 0.5) * row;
    if (i) line(N.TITLE_GRID, [COLUMN_X, y + row / 2], [COLUMN_X + COLUMN, y + row / 2]);
    if (label) text(label, COLUMN_X + pad, y, th, labels - 2 * pad, false);
    if (value) text(value, COLUMN_X + labels + pad, y, th, COLUMN - labels - 2 * pad, true);
  });
  line(N.FRAME, [COLUMN_X, bottom], [COLUMN_X + COLUMN, bottom]);
}

function titleBlock(dw, N, at, u, values, labels) {
  const pad = 2;
  let top = EDGE + BLOCK;
  for (const [height, cells] of TITLE_BLOCK) {
    let x = COLUMN_X;
    cells.forEach(([field, share, h], i) => {
      const width = share * COLUMN, room = width - 2 * pad, value = String(values[field] ?? '').trim(), brand = field === 'brand';
      if (i) dw.line(N.TITLE_GRID, at(x, top), at(x, top - height));
      if (!brand) dw.text(N.TITLE, labels[field], at(x + pad, top - 3.1), fitted(labels[field], 1.6, room, false) * u);
      if (value) dw.text(N.TITLE, value, at(x + pad, brand ? top - height / 2 : top - height + 1.9 + h / 2), fitted(value, h, room, true) * u, { middle: true, bold: true });
      x += width;
    });
    dw.line(top === EDGE + BLOCK ? N.FRAME : N.TITLE_GRID, at(COLUMN_X, top), at(COLUMN_X + COLUMN, top));
    top -= height;
  }
}

function frame(dw, N, at, u) {
  const rect = (x0, y0, x1, y1) => [at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)], width = 0.5 * u, right = WIDTH - EDGE;
  dw.poly(N.FRAME_EDGE, rect(0, 0, WIDTH, HEIGHT));
  dw.poly(N.FRAME, rect(LEFT, EDGE, right, TOP), true, 0, { width });
  for (const [a, b] of [[[WIDTH / 2, TOP], [WIDTH / 2, TOP + 5]], [[WIDTH / 2, EDGE], [WIDTH / 2, EDGE - 5]],
    [[LEFT, HEIGHT / 2], [LEFT - 5, HEIGHT / 2]], [[right, HEIGHT / 2], [right + 5, HEIGHT / 2]]]) dw.poly(N.FRAME, [at(...a), at(...b)], false, 0, { width });
}

export function drawSheet(dw, names, { info, legend, ratio, u, gridColor }) {
  const [x0, y0, x1, y1] = dw.levelBox, middle = [(LEFT + COLUMN_X) / 2, (EDGE + STRIP + TOP) / 2];
  const corner = [(x0 + x1) / 2 - middle[0] * u, (y0 + y1) / 2 - middle[1] * u], at = (x, y) => [corner[0] + x * u, corner[1] + y * u];
  const labels = { ...LABELS, ...info.labels }, rows = info.rows || [], groups = [];

  const legendHeight = legend ? LEGEND_HEAD + legend.rows.length * LEGEND_ROW : 0, dataHeight = rows.length ? DATA_HEAD + rows.length * DATA_ROW : 0;
  const k = Math.min(1, (TOP - EDGE - BLOCK - STAMP) / (legendHeight + dataHeight || 1));
  if (legend) {
    const { members } = drawLegend(dw, legend.rows, legend, at(COLUMN_X, TOP), COLUMN * u, u, gridColor, { row: LEGEND_ROW * k * u, width: COLUMN * u });
    groups.push({ name: LEGEND_LAYER, members });
  }
  const members = [];
  dw.members = members;
  frame(dw, names, at, u);
  dw.line(names.FRAME, at(COLUMN_X, EDGE), at(COLUMN_X, TOP));
  if (rows.length) projectData(dw, names, at, u, { heading: labels.data, rows }, TOP - legendHeight * k, k);
  const stamp = EDGE + BLOCK + STAMP;
  dw.line(names.FRAME, at(COLUMN_X, stamp), at(COLUMN_X + COLUMN, stamp));
  dw.text(names.TITLE, labels.stamp, at(COLUMN_X + 2, stamp - 3.1), 1.6 * u);
  titleBlock(dw, names, at, u, { ...info, title: info.subtitle, project: info.title, scale: `1:${ratio}`, paper: 'A3', brand: 'PlotVolt' }, labels);
  dw.members = null;
  groups.push({ name: names.FRAME, members });

  northArrow(dw, names.NORTH, at(LEFT + AIR + 4, EDGE + 3), u);
  scaleBar(dw, names.SCALE, at(LEFT + AIR + 16, EDGE + 5), niceLength(90 * u), u);
  return { groups, page: { width: WIDTH, height: HEIGHT, corner: dw.toDrawing(corner), angle: dw.angle, ratio, u } };
}
