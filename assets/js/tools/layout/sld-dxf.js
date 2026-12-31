import { numberFormat, t } from '../../i18n.js?v=__BUILD__';
import { encodeText } from '../sld/dxf.js?v=__BUILD__';

export const SLD_DXF_LAYERS = Object.freeze({
  FRAME: 'PV-SLD-FRAME', TEXT: 'PV-SLD-TEXT', AC: 'PV-SLD-AC',
  DC: 'PV-SLD-DC', INVERTER: 'PV-SLD-INVERTER', STRING: 'PV-SLD-STRING',
  OUTLET: 'PV-SLD-OUTLET', NOTES: 'PV-SLD-NOTES', SUBSTATION: 'PV-SLD-SUBSTATION',
});
const L = SLD_DXF_LAYERS;
const FONT = 'PV-SLD', BOLD = 'PV-SLD-BOLD', DASHED = 'DASHED';
const PAPERS = [[420, 297], [594, 420], [841, 594], [1189, 841], [1682, 1189], [2378, 1682]];
const EDGE = 10, BINDING = 20, PAD = 8, STRIP = 48, TITLE_W = 180, STAMP_W = 60, NOTES_W = 150;
const CELL = 42, STEM = 8, BOX = 14, FEED = 14, LEAD = 16, PV_H = 22, LINE = 3.7;
const HEAD = 48, HEAD_PLAIN = 16, TOP = 14, HEAD_W = 120, STATION_GAP = 16, SHELF_GAP = 12, ROW_GAP = 8, TIE = 6, FAN = 2.5;
const integerCode = (code) => (code >= 60 && code <= 99) || (code >= 170 && code <= 179);
const decimal = (n) => String(Math.round(n * 10000) / 10000);
const word = (key, params) => t(`ly.sx.${key}`, params);
const power = (n) => `${numberFormat(0, 3).format(n)} kWp`;
const invTag = ({ id }) => `INV-${id + 1}`;
const ssTag = ({ id }) => t('ly.ss.n', { n: id + 1 });
const acRating = (inv) => Number.isFinite(inv.acKw) ? `${numberFormat(0, 4).format(inv.acKw)} kW AC` : word('noRating');
const totalStrings = (inverters) => inverters.reduce((n, inverter) => n + inverter.strings.length, 0);
const clean = (value) => String(value ?? '').replace(/[\r\n\t]+/g, ' ').trim();
const advance = (value, h) => [...value].reduce((n, ch) => n + (/[ .,;:|il1'()]/.test(ch) ? 0.46 : /[mwMW@%]/.test(ch) ? 1.15 : 0.88), 0) * h;

function wrap(value, width, h = 2.5) {
  const lines = [];
  for (const part of clean(value).split(' ')) {
    const next = lines.length ? `${lines.at(-1)} ${part}` : part;
    if (lines.length && advance(next, h) <= width) lines[lines.length - 1] = next;
    else lines.push(part);
  }
  return lines.filter(Boolean);
}

function numberRanges(ids) {
  const ranges = [];
  for (const id of [...ids].sort((a, b) => a - b)) {
    if (ranges.length && ranges.at(-1)[1] === id - 1) ranges.at(-1)[1] = id;
    else ranges.push([id, id]);
  }
  return ranges.map(([a, b]) => (a === b ? `${a + 1}` : `${a + 1}-${b + 1}`)).join(', ');
}

class Writer {
  constructor() { this.groups = []; }
  g(code, value) {
    this.groups.push(String(code), typeof value !== 'number' ? String(value)
      : integerCode(code) ? String(Math.round(value)) : decimal(value));
    return this;
  }
  pt(x, y, base = 10) { return this.g(base, x).g(base + 10, y).g(base + 20, 0); }
  toString() { return this.groups.join('\r\n') + '\r\n'; }
}

class Sheet {
  constructor(writer, width, height) { this.w = writer; this.width = width; this.height = height; }
  pt(x, y) { return [x, this.height - y]; }
  line(layer, x1, y1, x2, y2, dashed = false) {
    this.w.g(0, 'LINE').g(8, layer);
    if (dashed) this.w.g(6, DASHED);
    this.w.pt(...this.pt(x1, y1)).pt(...this.pt(x2, y2), 11);
  }
  rect(layer, x, y, width, height, pen = 0) {
    this.path(layer, [[x, y], [x + width, y], [x + width, y + height], [x, y + height]], pen, true);
  }
  path(layer, points, pen = 0, closed = false) {
    this.w.g(0, 'POLYLINE').g(8, layer).g(66, 1).pt(0, 0).g(70, closed ? 1 : 0);
    if (pen) this.w.g(40, pen).g(41, pen);
    for (const [px, py] of points) {
      this.w.g(0, 'VERTEX').g(8, layer).pt(...this.pt(px, py));
    }
    this.w.g(0, 'SEQEND').g(8, layer);
  }
  dot(layer, x, y) {
    const r = 0.75;
    this.w.g(0, 'SOLID').g(8, layer).pt(...this.pt(x - r, y - r)).pt(...this.pt(x + r, y - r), 11)
      .pt(...this.pt(x - r, y + r), 12).pt(...this.pt(x + r, y + r), 13);
  }
  circle(layer, x, y, radius) {
    this.w.g(0, 'CIRCLE').g(8, layer).pt(...this.pt(x, y)).g(40, radius);
  }
  text(layer, value, x, y, h = 2.5, { width = this.width - EDGE - 2 - x, align = 0, bold = false } = {}) {
    const s = clean(value);
    if (!s) return;
    const p = this.pt(x, y);
    const factor = Math.min(1, width / (advance(s, h) * (bold ? 1.05 : 1)));
    this.w.g(0, 'TEXT').g(8, layer).pt(...p).g(40, h).g(1, encodeText(s)).g(50, 0).g(41, factor).g(7, bold ? BOLD : FONT);
    if (align) this.w.g(72, align).pt(...p, 11).g(73, 0);
  }
}

function writeHeader(w, width, height) {
  w.g(0, 'SECTION').g(2, 'HEADER');
  w.g(9, '$ACADVER').g(1, 'AC1009');
  w.g(9, '$DWGCODEPAGE').g(3, 'ANSI_1253');
  w.g(9, '$INSBASE').pt(0, 0);
  w.g(9, '$EXTMIN').pt(0, 0);
  w.g(9, '$EXTMAX').pt(width, height);
  w.g(9, '$LIMMIN').g(10, 0).g(20, 0);
  w.g(9, '$LIMMAX').g(10, width).g(20, height);
  w.g(9, '$TILEMODE').g(70, 1);
  w.g(9, '$FILLMODE').g(70, 1);
  w.g(9, '$LUNITS').g(70, 2);
  w.g(9, '$LUPREC').g(70, 2);
  w.g(9, '$TEXTSTYLE').g(7, FONT);
  w.g(9, '$TEXTSIZE').g(40, 2.6);
  w.g(9, '$CLAYER').g(8, '0');
  w.g(9, '$LTSCALE').g(40, 1);
  w.g(0, 'ENDSEC');
}

function writeTables(w, width, height) {
  w.g(0, 'SECTION').g(2, 'TABLES');
  const aspect = 1.6;
  w.g(0, 'TABLE').g(2, 'VPORT').g(70, 1);
  w.g(0, 'VPORT').g(2, '*ACTIVE').g(70, 0).g(10, 0).g(20, 0).g(11, 1).g(21, 1)
    .g(12, width / 2).g(22, height / 2).g(13, 0).g(23, 0).g(14, 1).g(24, 1)
    .g(15, 10).g(25, 10).g(16, 0).g(26, 0).g(36, 1).g(17, 0).g(27, 0).g(37, 0)
    .g(40, Math.max(height, width / aspect) * 1.04).g(41, aspect).g(42, 50).g(43, 0).g(44, 0)
    .g(50, 0).g(51, 0).g(71, 0).g(72, 1000).g(73, 1).g(74, 3).g(75, 0).g(76, 0).g(77, 0).g(78, 0);
  w.g(0, 'ENDTAB');
  w.g(0, 'TABLE').g(2, 'LTYPE').g(70, 2);
  w.g(0, 'LTYPE').g(2, 'CONTINUOUS').g(70, 0).g(3, 'Solid line').g(72, 65).g(73, 0).g(40, 0);
  w.g(0, 'LTYPE').g(2, DASHED).g(70, 0).g(3, 'Dashed line').g(72, 65).g(73, 2).g(40, 4.5).g(49, 3).g(49, -1.5);
  w.g(0, 'ENDTAB');
  const layers = [['0', 7], [L.FRAME, 7], [L.TEXT, 7], [L.AC, 5], [L.DC, 1],
    [L.INVERTER, 7], [L.STRING, 7], [L.OUTLET, 7], [L.NOTES, 7], [L.SUBSTATION, 7]];
  w.g(0, 'TABLE').g(2, 'LAYER').g(70, layers.length);
  for (const [name, color] of layers) w.g(0, 'LAYER').g(2, name).g(70, 0).g(62, color).g(6, 'CONTINUOUS');
  w.g(0, 'ENDTAB');
  w.g(0, 'TABLE').g(2, 'STYLE').g(70, 3);
  for (const [name, font] of [['STANDARD', 'txt'], [FONT, 'arial.ttf'], [BOLD, 'arialbd.ttf']]) {
    w.g(0, 'STYLE').g(2, name).g(70, 0).g(40, 0).g(41, 1).g(50, 0).g(71, 0).g(42, 2.6).g(3, font).g(4, '');
  }
  w.g(0, 'ENDTAB');
  w.g(0, 'TABLE').g(2, 'APPID').g(70, 1).g(0, 'APPID').g(2, 'ACAD').g(70, 0).g(0, 'ENDTAB');
  w.g(0, 'ENDSEC');
}

const WARNINGS = ['outside-site', 'crosses-block', 'crosses-table', 'empty-substations', 'loose-modules', 'empty-inverters'];
export function sldWarnings(model) {
  const params = { n: numberFormat(0).format(model.looseModules || 0), list: numberRanges(model.inverters.filter(({ strings }) => !strings.length).map(({ id }) => id)) };
  return (model.warnings || []).map((key) => (WARNINGS.includes(key) ? word(`warn.${key}`, params) : clean(key))).filter(Boolean);
}
const BAR = 0.9, DEVICE = 0.35;

function measureInverter(inverter) {
  const byCount = new Map();
  for (const { id, moduleCount } of inverter.strings) {
    if (!byCount.has(moduleCount)) byCount.set(moduleCount, []);
    byCount.get(moduleCount).push(id);
  }
  const textWidth = CELL - STEM - 7;
  const groups = [...byCount].map(([moduleCount, ids]) => ({
    moduleCount, count: ids.length, labels: wrap(`STR ${numberRanges(ids)}`, textWidth),
  }));
  const tag = invTag(inverter), name = clean(inverter.name);
  const names = name && name !== tag ? wrap(name, CELL - STEM - BOX / 2 - 3) : [];
  const infoHeight = 3 + LINE * (names.length + 2);
  const lead = Math.max(LEAD, infoHeight - BOX + 13) + Math.max(0, groups.length - 1) * FAN;
  const pvHeight = Math.max(PV_H, ...groups.map(({ labels }) => 3 + LINE * (labels.length + 1)));
  return { inverter, tag, names, groups, lead, width: Math.max(1, groups.length) * CELL, height: FEED + BOX + (groups.length ? lead + pvHeight : LINE) };
}

function splitRows(units, limit) {
  const rows = [];
  for (const unit of units) {
    const row = rows.at(-1);
    if (row && row.width + unit.width <= limit) { row.units.push(unit); row.width += unit.width; } else rows.push({ units: [unit], width: unit.width });
  }
  return rows;
}

function measureStation(station, units, limit) {
  const usable = limit - 2 * TIE;
  const count = splitRows(units, usable).length;
  const widest = Math.max(...units.map(({ width }) => width));
  let target = Math.max(widest, Math.ceil(units.reduce((n, { width }) => n + width, 0) / count));
  while (target < usable && splitRows(units, target).length > count) target += CELL / 2;
  const rows = splitRows(units, Math.min(Math.max(target, widest), Math.max(usable, widest)));
  for (const row of rows) row.height = Math.max(...row.units.map(({ height }) => height));
  const head = station ? HEAD : HEAD_PLAIN;
  return {
    station, rows, head,
    width: Math.max(HEAD_W, ...rows.map(({ width }) => width + 2 * TIE)),
    height: head + rows.reduce((n, { height }) => n + height, 0) + ROW_GAP * (rows.length - 1),
  };
}

function arrange(groups, width) {
  const place = (limit) => {
    const shelves = [];
    for (const group of groups) {
      const block = measureStation(group.station, group.units, limit);
      const shelf = shelves.at(-1);
      if (shelf && shelf.width + STATION_GAP + block.width <= limit) {
        shelf.blocks.push(block);
        shelf.width += STATION_GAP + block.width;
        shelf.height = Math.max(shelf.height, block.height);
      } else shelves.push({ blocks: [block], width: block.width, height: block.height });
    }
    return shelves;
  };
  let shelves = place(width), trunk = 0;
  if (shelves.length > 1) {
    trunk = STATION_GAP;
    shelves = place(width - trunk);
  }
  return {
    shelves, trunk,
    width: trunk + Math.max(...shelves.map((shelf) => shelf.width)),
    height: TOP + shelves.reduce((n, { height }) => n + height, 0) + SHELF_GAP * (shelves.length - 1),
  };
}

function choosePaper(groups) {
  const across = BINDING + EDGE + 2 * PAD, down = 2 * EDGE + 2 * PAD + STRIP;
  for (const [width, height] of PAPERS) {
    const plan = arrange(groups, width - across);
    if (plan.width <= width - across && plan.height <= height - down) return { width, height, plan };
  }
  const [largest, tallest] = PAPERS.at(-1);
  const plan = arrange(groups, largest - across);
  return { width: Math.max(largest, Math.ceil(plan.width + across)), height: Math.max(tallest, Math.ceil(plan.height + down)), plan };
}

function drawFrame(sheet, model) {
  const project = model.project || {};
  const right = sheet.width - EDGE, bottom = sheet.height - EDGE, top = bottom - STRIP;
  const title = right - TITLE_W, stamp = title - STAMP_W, notes = stamp - NOTES_W;
  sheet.rect(L.FRAME, BINDING, EDGE, right - BINDING, bottom - EDGE, 0.7);
  sheet.line(L.FRAME, notes, top, right, top);
  for (const x of [notes, stamp, title]) if (x > BINDING) sheet.line(L.FRAME, x, top, x, bottom);

  sheet.text(L.TEXT, word('title'), title + 4, top + 7.5, 3.5, { width: TITLE_W - 8, bold: true });
  sheet.text(L.TEXT, clean(project.name) || t('ly.x.title'), title + 4, top + 19.5, 5, { width: TITLE_W - 8, bold: true });
  sheet.line(L.FRAME, title, top + 12, right, top + 12);
  const fields = [['client', project.client], ['location', project.location], ['designer', project.designer], ['drawing', project.dwg], ['revision', project.rev], ['date', project.date]];
  fields.forEach(([key, value], i) => {
    const x = title + (i % 2) * TITLE_W / 2, y = top + 24 + Math.floor(i / 2) * 8;
    if (i % 2 === 0) sheet.line(L.FRAME, title, y, right, y);
    sheet.text(L.TEXT, `${word(key)}: ${clean(value)}`, x + 4, y + 5.3, 2.5, { width: TITLE_W / 2 - 8 });
  });
  sheet.line(L.FRAME, title + TITLE_W / 2, top + 24, title + TITLE_W / 2, bottom);
  sheet.text(L.TEXT, word('stamp'), stamp + STAMP_W / 2, top + 5, 2.5, { width: STAMP_W - 6, align: 1 });

  const warnings = sldWarnings(model);
  const paragraphs = [
    [word('totals', { modules: model.moduleCount, wp: numberFormat(0, 4).format(model.moduleWp), power: power(model.kwp), inverters: model.inverters.length, strings: totalStrings(model.inverters) }), true],
    [clean(project.model) && `${word('module')}: ${clean(project.model)}`, false],
    [word('note'), false],
    [model.substations?.length ? word('note.stations') : word('note.ac'), false],
    [warnings.length && word('review', { list: warnings.join('; ') }), true],
  ];
  const lines = paragraphs.flatMap(([value, bold]) => (value ? wrap(value, NOTES_W - 8).map((line) => [line, bold]) : []));
  const pitch = Math.min(LINE, (STRIP - 5) / lines.length);
  lines.forEach(([line, bold], i) => sheet.text(L.NOTES, line, notes + 4, top + 5 + pitch * i, 2.5, { width: NOTES_W - 8, bold }));
}

function drawGrid(sheet, x, y, label) {
  sheet.path(L.AC, [[x - 2, y - TOP + 5], [x, y - TOP], [x + 2, y - TOP + 5]], 0, true);
  sheet.line(L.AC, x, y - TOP + 5, x, y, true);
  sheet.text(L.TEXT, label, x + 5, y - TOP + 4, 3.5, { width: 60, bold: true });
}

function drawStrings(sheet, { moduleCount, count, labels }, x, y) {
  if (count > 1) {
    const mark = y - 4.5;
    sheet.line(L.DC, x - 1.8, mark + 1.8, x + 1.8, mark - 1.8);
    sheet.text(L.TEXT, String(count), x - 2.4, mark + 0.6, 2.5, { width: STEM - 2.4, align: 2 });
  }
  const half = 3, tall = 8, second = y + PV_H - tall;
  for (const top of moduleCount > 1 ? [y, second] : [y]) {
    sheet.rect(L.STRING, x - half, top, 2 * half, tall, 0.25);
    sheet.line(L.STRING, x - half, top, x, top + 3);
    sheet.line(L.STRING, x, top + 3, x + half, top);
  }
  if (moduleCount > 1) sheet.line(L.STRING, x, y + tall, x, second, true);
  sheet.text(L.TEXT, word(count > 1 ? 'strings' : 'string', { n: count }), x + 6, y + 3, 2.5, { width: CELL - STEM - 7, bold: true });
  sheet.text(L.TEXT, `x ${word('modules', { n: moduleCount })}`, x + 6, y + 3 + LINE, 2.5, { width: CELL - STEM - 7 });
  labels.forEach((label, i) => sheet.text(L.TEXT, label, x + 6, y + 3 + LINE * (i + 2), 2.5, { width: CELL - STEM - 7 }));
}

function drawInverter(sheet, unit, left, bar) {
  const { inverter, groups } = unit;
  const center = left + STEM;
  const top = bar + FEED, bottom = top + BOX, boxLeft = center - BOX / 2, boxRight = center + BOX / 2;
  sheet.dot(L.AC, center, bar);
  sheet.line(L.AC, center, bar, center, top);
  sheet.rect(L.INVERTER, boxLeft, top, boxRight - boxLeft, BOX, DEVICE);
  sheet.line(L.INVERTER, boxLeft, bottom, boxRight, top);
  const wave = Array.from({ length: 13 }, (_, i) => [boxLeft + 2 + i / 2.4, top + 4 - 1.1 * Math.sin(i * Math.PI / 6)]);
  sheet.path(L.INVERTER, wave);
  sheet.line(L.INVERTER, boxRight - 7, bottom - 4.6, boxRight - 2, bottom - 4.6);
  for (const dx of [7, 5, 3]) sheet.line(L.INVERTER, boxRight - dx, bottom - 3, boxRight - dx + 1, bottom - 3);
  const x = boxRight + 2, width = CELL - STEM - BOX / 2 - 3;
  sheet.text(L.INVERTER, unit.tag, x, top + 3.2, 3.5, { width, bold: true });
  [...unit.names, acRating(inverter), `${power(inverter.kwp)} DC`]
    .forEach((line, i) => sheet.text(L.TEXT, line, x, top + 3.2 + 0.6 + LINE * (i + 1), 2.5, { width }));
  const count = groups.length, level = bottom + unit.lead - 8;
  groups.forEach((group, i) => {
    const port = center + Math.min(3, (BOX / 2 - 1.5) / Math.max(1, count - 1)) * i, target = center + i * CELL, turn = level - i * FAN;
    if (i) sheet.path(L.DC, [[port, bottom], [port, turn], [target, turn], [target, bottom + unit.lead]]);
    else sheet.line(L.DC, center, bottom, center, bottom + unit.lead);
    drawStrings(sheet, group, target, bottom + unit.lead);
  });
}

function drawStation(sheet, block, left, top) {
  const { station, rows } = block, center = left + block.width / 2;
  let bar = top + block.head;
  if (station) {
    const board = top + 12, coil = board + 7;
    sheet.line(L.AC, center, top, center, board, true);
    sheet.path(L.SUBSTATION, [[center - 18, board], [center + 18, board]], BAR);
    sheet.text(L.SUBSTATION, word('mv'), center + 21, board + 1.2, 2.5, { width: 38 });
    sheet.line(L.AC, center, board, center, coil);
    sheet.circle(L.SUBSTATION, center, coil + 5, 5);
    sheet.circle(L.SUBSTATION, center, coil + 11.5, 5);
    sheet.line(L.AC, center, coil + 16.5, center, bar);
    const room = Math.min(110, block.width / 2 - 10);
    const names = clean(station.name) && ![ssTag(station), `SS-${station.id + 1}`].includes(clean(station.name)) ? [station.name] : [];
    sheet.text(L.SUBSTATION, ssTag(station), center + 9, coil + 5, 5, { width: room, bold: true });
    [...names, word('transformer', { kva: numberFormat(0, 4).format(station.kva) })]
      .forEach((line, i) => sheet.text(L.TEXT, line, center + 9, coil + 10 + 4.6 * i, 3.5, { width: room }));
  } else sheet.line(L.AC, center, top, center, bar, true);
  const widest = Math.max(...rows.map(({ width }) => width));
  const barLeft = center - widest / 2 - TIE;
  rows.forEach((row, i) => {
    if (i) {
      const next = bar + rows[i - 1].height + ROW_GAP;
      sheet.path(L.OUTLET, [[barLeft, bar], [barLeft, next]], BAR);
      bar = next;
    }
    const start = i || rows.length > 1 ? center - widest / 2 : center - row.width / 2;
    sheet.path(L.OUTLET, [[start - TIE, bar], [Math.max(start + row.width, i ? 0 : center) + TIE, bar]], BAR);
    if (!i) sheet.text(L.OUTLET, station ? word('lv') : t('ly.el.outlet'), start - TIE, bar - 2.5, 3.5, { width: Math.max(30, center - start), bold: true });
    let x = start;
    for (const unit of row.units) { drawInverter(sheet, unit, x, bar); x += unit.width; }
  });
}

export function buildSldDXF(model) {
  if (!model?.inverters?.length || !model.inverters.some((inv) => inv.strings?.length)) throw new TypeError('A complete SLD model is required');
  const stations = model.substations || [];
  const members = (id) => model.inverters.filter((inv) => inv.substationId === id).map(measureInverter);
  const groups = stations.length ? stations.map((station) => ({ station, units: members(station.id) })).filter(({ units }) => units.length)
    : [{ station: null, units: model.inverters.map(measureInverter) }];
  const { width, height, plan } = choosePaper(groups);
  const w = new Writer();
  writeHeader(w, width, height);
  writeTables(w, width, height);
  w.g(0, 'SECTION').g(2, 'BLOCKS').g(0, 'ENDSEC');
  w.g(0, 'SECTION').g(2, 'ENTITIES');
  const sheet = new Sheet(w, width, height);
  drawFrame(sheet, model);
  const areaWidth = width - BINDING - EDGE, areaHeight = height - 2 * EDGE - STRIP;
  const left = BINDING + (areaWidth - plan.width) / 2;
  let y = EDGE + (areaHeight - plan.height) / 2 + TOP;
  const grid = word(stations.length ? 'grid.mv' : 'grid');
  const first = y, trunk = left + 4;
  plan.shelves.forEach((shelf, i) => {
    const start = plan.trunk ? left + plan.trunk : left + (plan.width - shelf.width) / 2;
    const centers = [];
    let x = start;
    for (const block of shelf.blocks) {
      drawStation(sheet, block, x, y);
      centers.push(x + block.width / 2);
      x += block.width + STATION_GAP;
    }
    if (plan.trunk) {
      sheet.line(L.AC, trunk, y, centers.at(-1), y, true);
      if (i) sheet.line(L.AC, trunk, y - plan.shelves[i - 1].height - SHELF_GAP, trunk, y, true);
    } else {
      if (centers.length > 1) sheet.line(L.AC, centers[0], y, centers.at(-1), y, true);
      drawGrid(sheet, centers.length > 1 ? (centers[0] + centers.at(-1)) / 2 : centers[0], y, grid);
    }
    y += shelf.height + SHELF_GAP;
  });
  if (plan.trunk) drawGrid(sheet, trunk, first, grid);
  return w.g(0, 'ENDSEC').g(0, 'EOF').toString();
}
