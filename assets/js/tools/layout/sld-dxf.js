/**
 * PV Layout single-line DXF. This is a topology export, not a geographical plan
 * or an installation/permit drawing. Only the authored AC endpoints/stations,
 * inverters, strings, ratings and conductor-route lengths are represented.
 * The AC node is schematic; the station compartments are modelled, but their
 * internal electrical specifications and upstream network are not.
 *
 * R12 ASCII, editable LINE, POLYLINE, SOLID and TEXT entities; A3 landscape
 * frames in model space (mm), tiled with stable cross-references between sheets.
 */
import { encodeText } from '../sld/dxf.js?v=__BUILD__';

export const SLD_DXF_LAYERS = Object.freeze({
  FRAME: 'PV-SLD-FRAME', TEXT: 'PV-SLD-TEXT', AC: 'PV-SLD-AC',
  DC: 'PV-SLD-DC', INVERTER: 'PV-SLD-INVERTER', STRING: 'PV-SLD-STRING',
  OUTLET: 'PV-SLD-OUTLET', NOTES: 'PV-SLD-NOTES', SUBSTATION: 'PV-SLD-SUBSTATION',
});
const L = SLD_DXF_LAYERS;
const W = 420, H = 297, GAP = 20;
const OVERVIEW_CAPACITY = 16, STRING_CAPACITY = 13;
const FONT = 'PV-SLD', BOLD = 'PV-SLD-BOLD';
const integerCode = (code) => (code >= 60 && code <= 99) || (code >= 170 && code <= 179);
const decimal = (n) => String(Math.round(n * 10000) / 10000);
const length = (n) => `${n.toFixed(2)} m`;
const power = (n) => `${Number(n.toFixed(3))} kWp`;
const invTag = ({ id }) => `INV-${id + 1}`;
const strTag = ({ id }) => `STR ${id + 1}`;
const ssTag = ({ id }) => `SS-${id + 1}`;
const acRating = (inv) => Number.isFinite(inv.acKw) ? `${inv.acKw} kW AC` : 'AC rating not set';
const totalStrings = (inverters) => inverters.reduce((n, inverter) => n + inverter.strings.length, 0);
const chunks = (items, size) => Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));
const sheetRef = (n) => `SLD-${String(n).padStart(2, '0')}`;
const clean = (value) => String(value ?? '').replace(/[\r\n\t]+/g, ' ').trim();
const labelled = (label, value) => clean(value) ? `${label}: ${clean(value)}` : '';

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

// The drawing instructions use a page-local top-down frame. CAD is y-up.
class Sheet {
  constructor(writer, x, y) { this.w = writer; this.x = x; this.y = y; }
  pt(x, y) { return [this.x + x, this.y + H - y]; }
  line(layer, x1, y1, x2, y2) {
    this.w.g(0, 'LINE').g(8, layer).pt(...this.pt(x1, y1)).pt(...this.pt(x2, y2), 11);
  }
  rect(layer, x, y, width, height, pen = 0) {
    this.w.g(0, 'POLYLINE').g(8, layer).g(66, 1).pt(0, 0).g(70, 1);
    if (pen) this.w.g(40, pen).g(41, pen);
    for (const [px, py] of [[x, y], [x + width, y], [x + width, y + height], [x, y + height]]) {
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
  /** Keep cap height readable, shrinking width (only if needed) to fit a column. */
  text(layer, value, x, y, h = 2.6, { width = W - 12 - x, align = 0, bold = false } = {}) {
    const s = clean(value);
    if (!s) return;
    const p = this.pt(x, y);
    const advance = [...s].reduce((n, ch) => n + (/[ .,;:|il1'()]/.test(ch) ? 0.46 : /[mwMW@%]/.test(ch) ? 1.15 : 0.88), 0) * h;
    const factor = Math.min(1, width / (advance * (bold ? 1.05 : 1)));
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
  w.g(0, 'TABLE').g(2, 'LTYPE').g(70, 1);
  w.g(0, 'LTYPE').g(2, 'CONTINUOUS').g(70, 0).g(3, 'Solid line').g(72, 65).g(73, 0).g(40, 0);
  w.g(0, 'ENDTAB');
  // Distinguishable on white/black CAD backgrounds; monochrome plotting also works.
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

function frame(sheet, model, number, count, heading) {
  const project = model.project || {};
  sheet.rect(L.FRAME, 5, 5, W - 10, H - 10, 0.35);
  sheet.line(L.FRAME, 5, 34, 415, 34);
  sheet.text(L.TEXT, 'PV SINGLE-LINE DIAGRAM  |  ' + heading, 12, 12, 4, { width: 290, bold: true });
  sheet.text(L.TEXT, `${sheetRef(number)} / ${count}`, 408, 12, 3.2, { width: 90, align: 2, bold: true });
  sheet.text(L.TEXT, clean(project.name) || 'PV layout', 12, 20, 3.5, { width: 396, bold: true });
  sheet.text(L.TEXT, `${model.moduleCount} modules x ${model.moduleWp} Wp  |  ${power(model.kwp)} DC  |  ${model.inverters.length} inverters  |  ${totalStrings(model.inverters)} strings`, 12, 26, 2.8, { width: 396 });
  sheet.text(L.TEXT, labelled('PV module', project.model), 12, 31, 2.6, { width: 396 });
  // The warnings are repeated on every A3 frame, even when plotted separately.
  sheet.line(L.FRAME, 5, 250, 415, 250);
  sheet.text(L.NOTES, 'LAYOUT TOPOLOGY ONLY - ENGINEERING VERIFICATION REQUIRED. Not an issued electrical design.', 12, 255, 2.8, { width: 396, bold: true });
  sheet.text(L.NOTES, model.substations?.length
    ? 'AC collection and station internals are schematic. MPPT, voltage, winding/protection details, earthing and the upstream grid are not modelled.'
    : 'AC collection is conceptual. MPPT, voltage, transformer/MV, protection, earthing and the upstream grid are not modelled.', 12, 260, 2.6, { width: 396 });
  sheet.text(L.NOTES, model.lengthBasis === 'installed'
    ? 'One DC + and - home run per string. AC/DC installed lengths include allowances/slack, exclude purchase reserve. Cable sections are not modelled.'
    : 'DC lines represent one + and one - home run per string; AC/DC labels are layout route lengths. Cable sections are not modelled.', 12, 265, 2.6, { width: 396 });
  const warningLabels = {
    'outside-site': 'routes outside site',
    'crosses-table': 'routes crossing PV tables',
    'empty-substations': 'substations without connected inverters',
  };
  const warnings = (model.warnings || []).map((key) => warningLabels[key] || clean(key)).filter(Boolean);
  if (warnings.length) sheet.text(L.NOTES, `REVIEW: ${warnings.join('; ')}. Check the original layout.`, 12, 270, 2.6, { width: 396, bold: true });
  sheet.line(L.FRAME, 5, 273, 415, 273);
  sheet.line(L.FRAME, 210, 273, 210, 292);
  sheet.text(L.TEXT, labelled('Client', project.client), 12, 278, 2.6, { width: 190 });
  sheet.text(L.TEXT, labelled('Location', project.location), 216, 278, 2.6, { width: 192 });
  sheet.text(L.TEXT, labelled('Designer', project.designer), 12, 283, 2.6, { width: 190 });
  sheet.text(L.TEXT, labelled('Drawing', project.dwg), 216, 283, 2.6, { width: 192 });
  sheet.text(L.TEXT, labelled('Revision', project.rev), 12, 288, 2.6, { width: 190 });
  sheet.text(L.TEXT, labelled('Date', project.date), 216, 288, 2.6, { width: 192 });
}

function drawOverview(sheet, model, { station, items, part, partCount }, detailPages) {
  const center = 210;
  let nodeY = 57;
  if (station) {
    sheet.text(L.SUBSTATION, `${ssTag(station)} | Substation`, 12, 43, 3.5, { width: 119, bold: true });
    if (clean(station.name) && clean(station.name) !== ssTag(station)) sheet.text(L.TEXT, station.name, 12, 49, 3, { width: 119 });
    if (partCount > 1) sheet.text(L.TEXT, `Part ${part}/${partCount} (same station)`, 12, 55, 2.7, { width: 119 });
    sheet.rect(L.SUBSTATION, 136, 37, 148, 48, 0.25);
    // Generic MV switchgear and LV board compartments from the station model;
    // transformer windings and ratings are NOT invented.
    sheet.rect(L.SUBSTATION, 183, 41, 54, 9, 0.25);
    sheet.text(L.SUBSTATION, 'MV switchgear', center, 47, 2.9, { width: 49, align: 1 });
    sheet.text(L.TEXT, 'Upstream not modelled', 242, 46, 2.6, { width: 38 });
    sheet.line(L.AC, center, 50, center, 52);
    sheet.circle(L.SUBSTATION, center, 57.5, 5.5);
    sheet.circle(L.SUBSTATION, center, 63.5, 5.5);
    sheet.text(L.SUBSTATION, `Transformer ${station.kva} kVA`, 219, 61, 2.9, { width: 60, bold: true });
    sheet.line(L.AC, center, 69, center, 72);
    sheet.rect(L.OUTLET, 183, 72, 54, 9, 0.25);
    sheet.text(L.OUTLET, 'LV board', center, 78, 2.9, { width: 49, align: 1, bold: true });
    nodeY = 81;
  } else {
    // Legacy project: one modelled AC panel, with no station equipment.
    sheet.rect(L.OUTLET, 151, 40, 118, 17, 0.3);
    sheet.text(L.OUTLET, clean(model.outlet?.name) || 'AC panel', center, 46, 3.5, { width: 108, align: 1, bold: true });
    sheet.text(L.TEXT, partCount > 1 ? `Part ${part}/${partCount} (same AC outlet)` : 'Modelled AC outlet', center, 52, 2.6, { width: 108, align: 1 });
  }
  if (!items.length) {
    sheet.text(L.NOTES, 'No connected inverters in the layout', center, 96, 3, { width: 150, align: 1 });
    return;
  }
  const rowY = (i) => (station ? 101 : 68) + Math.floor(i / 2) * 19.2;
  sheet.line(L.AC, center, nodeY, center, rowY(items.length - 1));
  items.forEach((inv, i) => {
    const left = i % 2 === 0, y = rowY(i), boxX = left ? 12 : 320;
    const edge = left ? boxX + 88 : boxX;
    sheet.line(L.AC, center, y, edge, y);
    sheet.dot(L.AC, center, y);
    sheet.text(L.TEXT, `AC ${length(inv.acMetres)}`, (center + edge) / 2, y - 2, 2.8, { width: 100, align: 1 });
    sheet.rect(L.INVERTER, boxX, y - 7, 88, 14, 0.25);
    sheet.text(L.INVERTER, `${invTag(inv)} | ${acRating(inv)}`, boxX + 4, y - 2, 3, { width: 80, bold: true });
    sheet.text(L.TEXT, `${inv.moduleCount} modules | ${power(inv.kwp)} | ${inv.strings.length} STR`, boxX + 4, y + 3, 2.6, { width: 80 });
    const pages = detailPages.get(inv.id);
    const refs = pages.length === 1 ? sheetRef(pages[0]) : `${sheetRef(pages[0])}-${sheetRef(pages.at(-1))}`;
    sheet.text(L.TEXT, `DC details: ${refs}`, boxX + 4, y + 11, 2.6, { width: 80 });
  });
}

function drawStringPanel(sheet, part, index, acPage, wp, station) {
  const { inverter: inv, strings, number, count } = part;
  const x = index ? 216 : 12;
  const textWidth = 192;
  const tag = invTag(inv);
  sheet.text(L.TEXT, `${tag}${count > 1 ? `  |  Part ${number}/${count} (same inverter)` : ''}`, x, 41, 3.6, { width: textWidth, bold: true });
  if (clean(inv.name) && clean(inv.name) !== tag) sheet.text(L.TEXT, inv.name, x, 47, 3, { width: textWidth });
  sheet.text(L.TEXT, `${inv.moduleCount} modules | ${power(inv.kwp)} DC | ${acRating(inv)} | ${inv.strings.length} strings total`, x, 53, 2.7, { width: textWidth });
  const target = station ? `${ssTag(station)} LV board` : 'AC outlet';
  sheet.text(L.TEXT, `AC ${length(inv.acMetres)}  |  To ${target} (see ${sheetRef(acPage)})`, x + 23, 60, 2.7, { width: textWidth - 23 });
  const boxX = x + 4, boxW = 35, boxY = 68;
  const rowY = (i) => 84 + 12.35 * i;
  const boxBottom = Math.max(100, rowY(strings.length - 1) + 6.5);
  // A single outline per inverter part, AC output on top, separate DC inputs
  // at its boundary. No string is shorted onto a common DC trunk in this view.
  sheet.rect(L.INVERTER, boxX, boxY, boxW, boxBottom - boxY, 0.3);
  sheet.line(L.AC, boxX + boxW / 2, 58, boxX + boxW / 2, boxY);
  sheet.text(L.INVERTER, 'AC', boxX + boxW / 2, 74, 3, { width: 29, align: 1, bold: true });
  sheet.line(L.INVERTER, boxX + 7, 77, boxX + boxW - 7, 85);
  sheet.text(L.INVERTER, 'DC', boxX + boxW / 2, 92, 3, { width: 29, align: 1, bold: true });
  strings.forEach((str, i) => {
    const y = rowY(i), symbolX = x + 78, labelX = x + 95;
    sheet.line(L.DC, boxX + boxW, y, symbolX, y);
    // Two short conductor ticks mark a DC pair, with the polarities labelled
    // separately below. The PV rectangle represents the complete series string.
    sheet.line(L.DC, x + 55, y + 1.8, x + 57, y - 1.8);
    sheet.line(L.DC, x + 58, y + 1.8, x + 60, y - 1.8);
    sheet.rect(L.STRING, symbolX, y - 4.2, 12, 8.4, 0.2);
    sheet.line(L.STRING, symbolX + 4, y - 4.2, symbolX + 4, y + 4.2);
    sheet.line(L.STRING, symbolX + 8, y - 4.2, symbolX + 8, y + 4.2);
    sheet.line(L.STRING, symbolX, y, symbolX + 12, y);
    sheet.text(L.TEXT, `${strTag(str)} | ${str.moduleCount} x ${wp} Wp | ${power(str.kwp)}`, labelX, y - 1.1, 2.9, { width: textWidth - 95, bold: true });
    sheet.text(L.TEXT, `DC+ ${length(str.positiveMetres)} / DC- ${length(str.negativeMetres)}`, labelX, y + 3.5, 2.7, { width: textWidth - 95 });
  });
}

/**
 * @param {object} model Result of the successful SLD readiness/model builder.
 * @returns {string} R12 ASCII DXF string (CRLF).
 */
export function buildSldDXF(model) {
  if (!model?.inverters?.length || model.inverters.some((inv) => !inv.strings?.length)) throw new TypeError('A complete SLD model is required');
  const stations = model.substations || [];
  const stationById = new Map(stations.map((station) => [station.id, station]));
  const groups = stations.length ? stations.map((station) => ({ station, inverters: model.inverters.filter((inv) => inv.substationId === station.id) }))
    : [{ station: null, inverters: model.inverters }];
  const overviewPages = groups.flatMap(({ station, inverters }) => {
    const groups = inverters.length ? chunks(inverters, OVERVIEW_CAPACITY) : [[]];
    return groups.map((items, i) => ({ station, items, part: i + 1, partCount: groups.length }));
  });
  const acPages = new Map(), detailPageRefs = new Map();
  overviewPages.forEach(({ items }, i) => items.forEach((inv) => acPages.set(inv.id, i + 1)));
  const parts = model.inverters.flatMap((inverter) => {
    const groups = chunks(inverter.strings, STRING_CAPACITY);
    return groups.map((strings, i) => ({ inverter, strings, number: i + 1, count: groups.length }));
  });
  const detailPages = chunks(parts, 2);
  detailPages.forEach((items, i) => items.forEach(({ inverter }) => {
    const page = overviewPages.length + i + 1;
    const refs = detailPageRefs.get(inverter.id) || [];
    if (refs.at(-1) !== page) refs.push(page);
    detailPageRefs.set(inverter.id, refs);
  }));
  const count = overviewPages.length + detailPages.length;
  const cols = Math.min(3, Math.ceil(Math.sqrt(count))), rows = Math.ceil(count / cols);
  const width = cols * W + (cols - 1) * GAP, height = rows * H + (rows - 1) * GAP;
  const w = new Writer();
  writeHeader(w, width, height);
  writeTables(w, width, height);
  w.g(0, 'SECTION').g(2, 'BLOCKS').g(0, 'ENDSEC');
  w.g(0, 'SECTION').g(2, 'ENTITIES');
  const sheet = (i) => new Sheet(w, (i % cols) * (W + GAP), (rows - 1 - Math.floor(i / cols)) * (H + GAP));
  overviewPages.forEach((overview, i) => {
    const page = sheet(i);
    frame(page, model, i + 1, count, 'AC OVERVIEW');
    drawOverview(page, model, overview, detailPageRefs);
  });
  detailPages.forEach((items, i) => {
    const page = sheet(overviewPages.length + i);
    frame(page, model, overviewPages.length + i + 1, count, 'INVERTER DC DETAILS');
    if (items.length > 1) page.line(L.FRAME, 210, 34, 210, 250);
    items.forEach((part, index) => drawStringPanel(page, part, index, acPages.get(part.inverter.id), model.moduleWp, stationById.get(part.inverter.substationId)));
  });
  return w.g(0, 'ENDSEC').g(0, 'EOF').toString();
}
