export const STYLE = 'PV', STYLE_BOLD = 'PV-BOLD';
export const DASHED = 'PV-DASHED', DASHDOT = 'PV-DASHDOT';

const num = (v) => {
  const r = Math.round(v * 1e7) / 1e7;
  return Object.is(r, -0) ? '0.0' : (Number.isInteger(r) ? r.toFixed(1) : String(r));
};
const isIntCode = (c) => (c >= 60 && c <= 99) || (c >= 170 && c <= 179) || (c >= 270 && c <= 289) || (c >= 370 && c <= 389);

export class Writer {
  constructor() { this.o = []; }
  g(code, val) {
    const v = typeof val !== 'number' ? String(val) : isIntCode(code) ? String(Math.round(val)) : num(val);
    this.o.push(String(code), v);
    return this;
  }
  pt(x, y, base = 10) { return this.g(base, x).g(base + 10, y).g(base + 20, 0); }
  toString() { return this.o.join('\r\n') + '\r\n'; }
}

const HANDLE = {
  MODEL: '1F', PAPER: '1B', DICTIONARY: 'C', GROUPS: 'D', PLOT_STYLES: 'E', PLOT_STYLE: 'F',
  LAYOUTS: '1A', MODEL_LAYOUT: '22', PAPER_LAYOUT: '1E', VIEW: '20', SHEET: '21', WINDOW: '23',
};
const FIRST = 0x100;
export class Handles {
  constructor() { this.last = FIRST - 1; }
  next() { this.last++; return this.last.toString(16).toUpperCase(); }
}

export function entity(w, handles, type, layer, subclass, color = null, owner = HANDLE.MODEL, ltype = null) {
  const handle = handles.next();
  w.g(0, type).g(5, handle).g(330, owner).g(100, 'AcDbEntity').g(8, layer);
  if (ltype != null) w.g(6, ltype);
  if (color != null) w.g(62, color);
  w.g(100, subclass);
  return handle;
}

function writeHeader(w, [x0, y0, x1, y1], textHeight, seed, page) {
  w.g(0, 'SECTION').g(2, 'HEADER');
  w.g(9, '$ACADVER').g(1, 'AC1015');
  w.g(9, '$DWGCODEPAGE').g(3, 'ANSI_1253');
  w.g(9, '$INSBASE').pt(0, 0);
  w.g(9, '$EXTMIN').pt(x0, y0);
  w.g(9, '$EXTMAX').pt(x1, y1);
  w.g(9, '$LIMMIN').g(10, x0).g(20, y0);
  w.g(9, '$LIMMAX').g(10, x1).g(20, y1);
  w.g(9, '$LIMCHECK').g(70, 0);
  w.g(9, '$TILEMODE').g(70, 1);
  w.g(9, '$FILLMODE').g(70, 1);
  w.g(9, '$LUNITS').g(70, 2);
  w.g(9, '$LUPREC').g(70, 3);
  w.g(9, '$MEASUREMENT').g(70, 1);
  w.g(9, '$INSUNITS').g(70, 6);
  w.g(9, '$TEXTSTYLE').g(7, STYLE);
  w.g(9, '$TEXTSIZE').g(40, textHeight);
  w.g(9, '$CLAYER').g(8, '0');
  w.g(9, '$LTSCALE').g(40, 1);
  if (page) w.g(9, '$PSLTSCALE').g(70, 0);
  w.g(9, '$PLINEGEN').g(70, 1);
  w.g(9, '$HANDSEED').g(5, seed);
  w.g(0, 'ENDSEC');
}

const VIEWPORT_LAYER = 'PV-VIEWPORT';
const SHEET_NAME = 'A3';
const turn = ([x, y], angle) => [x * Math.cos(angle) - y * Math.sin(angle), x * Math.sin(angle) + y * Math.cos(angle)];
const sheetCentre = ({ width, height, corner, angle, u }) => {
  const [dx, dy] = turn([(width * u) / 2, (height * u) / 2], angle);
  return [corner[0] + dx, corner[1] + dy];
};

const VIEW_ASPECT = 1.6;
const viewTarget = ({ levelBox: [x0, y0, x1, y1], toDrawing }) => toDrawing([(x0 + x1) / 2, (y0 + y1) / 2]);

function writeTables(w, handles, drawing, layers, u, page) {
  const { levelBox: [x0, y0, x1, y1], angle, blocks } = drawing;
  let owner = '';
  const table = (name, count, subclass) => {
    owner = handles.next();
    w.g(0, 'TABLE').g(2, name).g(5, owner).g(330, '0').g(100, 'AcDbSymbolTable').g(70, count);
    if (subclass) w.g(100, subclass);
  };
  const record = (type, subclass, name, handle) => w.g(0, type).g(type === 'DIMSTYLE' ? 105 : 5, handle || handles.next()).g(330, owner)
    .g(100, 'AcDbSymbolTableRecord').g(100, subclass).g(2, name);
  const end = () => w.g(0, 'ENDTAB');

  w.g(0, 'SECTION').g(2, 'TABLES');
  const height = Math.max(y1 - y0, (x1 - x0) / VIEW_ASPECT, 1) * 1.08;
  table('VPORT', 1);
  const [tx, ty] = viewTarget(drawing), degrees = (angle * 180) / Math.PI;
  record('VPORT', 'AcDbViewportTableRecord', '*ACTIVE', page && HANDLE.VIEW).g(70, 0)
    .g(10, 0).g(20, 0).g(11, 1).g(21, 1)
    .g(12, 0).g(22, 0)
    .g(13, 0).g(23, 0).g(14, 1).g(24, 1).g(15, 10).g(25, 10)
    .g(16, 0).g(26, 0).g(36, 1).g(17, tx).g(27, ty).g(37, 0)
    .g(40, height).g(41, VIEW_ASPECT).g(42, 50).g(43, 0).g(44, 0).g(50, (degrees + 360) % 360).g(51, -degrees)
    .g(71, 0).g(72, 1000).g(73, 1).g(74, 3).g(75, 0).g(76, 0).g(77, 0).g(78, 0);
  end();
  const types = [
    ['ByBlock', '', []], ['ByLayer', '', []],
    ['CONTINUOUS', 'Solid line', []],
    [DASHED, 'PV dashed __ __ __', [3 * u, -1.5 * u]],
    [DASHDOT, 'PV dash dot __ . __ .', [6 * u, -1.5 * u, 0, -1.5 * u]],
  ];
  table('LTYPE', types.length);
  for (const [name, text, dashes] of types) {
    record('LTYPE', 'AcDbLinetypeTableRecord', name).g(70, 0).g(3, text).g(72, 65).g(73, dashes.length)
      .g(40, dashes.reduce((s, x) => s + Math.abs(x), 0));
    for (const x of dashes) w.g(49, x).g(74, 0);
  }
  end();
  const names = [['0', { color: 7, ltype: 'CONTINUOUS' }], ...layers];
  if (page) names.push([VIEWPORT_LAYER, { color: 8, ltype: 'CONTINUOUS', unplotted: true }]);
  table('LAYER', names.length);
  for (const [name, { color, ltype, off, unplotted, weight }] of names) {
    record('LAYER', 'AcDbLayerTableRecord', name).g(70, 0).g(62, off ? -color : color).g(6, ltype);
    if (unplotted) w.g(290, '0');
    if (weight != null) w.g(370, weight);
    w.g(390, HANDLE.PLOT_STYLE);
  }
  end();
  const fonts = [['STANDARD', 'txt'], [STYLE, 'arial.ttf'], [STYLE_BOLD, 'arialbd.ttf']];
  table('STYLE', fonts.length);
  for (const [name, font] of fonts) {
    record('STYLE', 'AcDbTextStyleTableRecord', name).g(70, 0).g(40, 0).g(41, 1).g(50, 0).g(71, 0).g(42, 2.5).g(3, font).g(4, '');
  }
  end();
  table('VIEW', page ? 1 : 0);
  if (page) {
    const [cx, cy] = sheetCentre(page);
    record('VIEW', 'AcDbViewTableRecord', SHEET_NAME).g(70, 0).g(40, page.height * u).g(10, 0).g(20, 0).g(41, page.width * u)
      .g(11, 0).g(21, 0).g(31, 1).pt(cx, cy, 12).g(42, 50).g(43, 0).g(44, 0).g(50, (-page.angle * 180) / Math.PI).g(71, 0).g(281, 0).g(72, 0);
  }
  end();
  table('UCS', 0); end();
  table('APPID', 1);
  record('APPID', 'AcDbRegAppTableRecord', 'ACAD').g(70, 0);
  end();
  table('DIMSTYLE', 1, 'AcDbDimStyleTable');
  record('DIMSTYLE', 'AcDbDimStyleTableRecord', 'STANDARD').g(70, 0);
  end();
  table('BLOCK_RECORD', 2 + blocks.length);
  for (const [name, handle, layout] of [['*Model_Space', HANDLE.MODEL, HANDLE.MODEL_LAYOUT], ['*Paper_Space', HANDLE.PAPER, HANDLE.PAPER_LAYOUT]]) {
    record('BLOCK_RECORD', 'AcDbBlockTableRecord', name, handle);
    if (page) w.g(340, layout);
  }
  for (const { name, handle } of blocks) record('BLOCK_RECORD', 'AcDbBlockTableRecord', name, handle);
  end();
  w.g(0, 'ENDSEC');
}

function writeBlocks(w, handles, blocks) {
  w.g(0, 'SECTION').g(2, 'BLOCKS');
  const spaces = [{ name: '*Model_Space', handle: HANDLE.MODEL }, { name: '*Paper_Space', handle: HANDLE.PAPER, paper: true }];
  for (const { name, handle: owner, paper, body } of [...spaces, ...blocks]) {
    const common = (type) => {
      w.g(0, type).g(5, handles.next()).g(330, owner).g(100, 'AcDbEntity');
      if (paper) w.g(67, 1);
      w.g(8, '0');
    };
    common('BLOCK');
    w.g(100, 'AcDbBlockBegin').g(2, name).g(70, 0).pt(0, 0).g(3, name).g(1, '');
    if (body) w.o.push(...body.o);
    common('ENDBLK');
    w.g(100, 'AcDbBlockEnd');
  }
  w.g(0, 'ENDSEC');
}

function writeViewports(w, page) {
  const { width, height, angle, u } = page;
  const viewport = (handle, layer, id, size, target, viewHeight, twist, flags) => {
    w.g(0, 'VIEWPORT').g(5, handle).g(330, HANDLE.PAPER).g(100, 'AcDbEntity').g(67, 1).g(410, SHEET_NAME).g(8, layer)
      .g(100, 'AcDbViewport').pt(width / 2, height / 2).g(40, size[0]).g(41, size[1]).g(68, id).g(69, id);
    const [cx, cy] = id === 1 ? [width / 2, height / 2] : [0, 0];
    w.g(12, cx).g(22, cy).g(13, 0).g(23, 0).g(14, 10).g(24, 10).g(15, 10).g(25, 10)
      .g(16, 0).g(26, 0).g(36, 1).pt(...target, 17).g(42, 50).g(43, 0).g(44, 0).g(45, viewHeight)
      .g(50, 0).g(51, twist).g(72, 1000).g(90, flags).g(1, '').g(281, 0).g(71, 1).g(74, 0)
      .pt(0, 0, 110).pt(1, 0, 111).pt(0, 1, 112).g(79, 0).g(146, 0);
  };
  viewport(HANDLE.SHEET, '0', 1, [width * 1.1, height * 1.1], [0, 0], height * 1.1, 0, 0x8020);
  viewport(HANDLE.WINDOW, VIEWPORT_LAYER, 2, [width, height], sheetCentre(page), height * u, (-angle * 180) / Math.PI, 0xC020);
}

const PLOTTER = 'DWG To PDF.pc3', PAPER_SIZE = 'ISO_full_bleed_A3_(420.00_x_297.00_MM)';
const PLOT = 32 + 128 + 512, CENTRED = 4, STANDARD_SCALE = 16, MODEL_TYPE = 1024;

function writeLayouts(w, drawing, page) {
  const { width, height, corner, u } = page;
  const layout = ({ name, handle, block, order, flags, type, plotView, area, units, standard, limits, extents, view }) => {
    w.g(0, 'LAYOUT').g(5, handle).g(330, HANDLE.LAYOUTS)
      .g(100, 'AcDbPlotSettings').g(1, '').g(2, PLOTTER).g(4, PAPER_SIZE).g(6, plotView)
      .g(40, 0).g(41, 0).g(42, 0).g(43, 0).g(44, width).g(45, height).g(46, 0).g(47, 0)
      .g(48, area[0]).g(49, area[1]).g(140, area[2]).g(141, area[3])
      .g(142, 1).g(143, units).g(70, flags).g(72, 1).g(73, 0).g(74, type).g(7, '').g(75, standard).g(147, 1 / units)
      .g(148, 0).g(149, 0)
      .g(100, 'AcDbLayout').g(1, name).g(70, 0).g(71, order)
      .g(10, limits[0]).g(20, limits[1]).g(11, limits[2]).g(21, limits[3]).pt(0, 0, 12)
      .pt(extents[0], extents[1], 14).pt(extents[2], extents[3], 15).g(146, 0)
      .pt(0, 0, 13).pt(1, 0, 16).pt(0, 1, 17).g(76, 0).g(330, block).g(331, view);
  };
  const target = viewTarget(drawing), [x, y] = turn([corner[0] - target[0], corner[1] - target[1]], -drawing.angle);
  layout({
    name: 'Model', handle: HANDLE.MODEL_LAYOUT, block: HANDLE.MODEL, view: HANDLE.VIEW, order: 0,
    flags: PLOT + CENTRED + MODEL_TYPE, type: 3, plotView: SHEET_NAME, area: [x, y, x + width * u, y + height * u], units: u, standard: 0,
    limits: drawing.box, extents: drawing.box,
  });
  const paper = [0, 0, width, height];
  layout({
    name: SHEET_NAME, handle: HANDLE.PAPER_LAYOUT, block: HANDLE.PAPER, view: HANDLE.SHEET, order: 1,
    flags: PLOT + STANDARD_SCALE, type: 5, plotView: '', area: [0, 0, 0, 0], units: 1, standard: 16, limits: paper, extents: paper,
  });
}

function writeObjects(w, handles, groups, drawing, page) {
  const dictionary = (handle, owner, entries) => {
    w.g(0, 'DICTIONARY').g(5, handle).g(330, owner).g(100, 'AcDbDictionary').g(281, 1);
    for (const [name, to] of entries) w.g(3, name).g(350, to);
  };
  const named = groups.map((group) => ({ ...group, handle: handles.next() }));
  w.g(0, 'SECTION').g(2, 'OBJECTS');
  dictionary(HANDLE.DICTIONARY, '0', [
    ['ACAD_GROUP', HANDLE.GROUPS], ...(page ? [['ACAD_LAYOUT', HANDLE.LAYOUTS]] : []), ['ACAD_PLOTSTYLENAME', HANDLE.PLOT_STYLES],
  ]);
  dictionary(HANDLE.GROUPS, HANDLE.DICTIONARY, named.map(({ name, handle }) => [name, handle]));
  w.g(0, 'ACDBDICTIONARYWDFLT').g(5, HANDLE.PLOT_STYLES).g(330, HANDLE.DICTIONARY).g(100, 'AcDbDictionary').g(281, 1)
    .g(3, 'Normal').g(350, HANDLE.PLOT_STYLE).g(100, 'AcDbDictionaryWithDefault').g(340, HANDLE.PLOT_STYLE);
  w.g(0, 'ACDBPLACEHOLDER').g(5, HANDLE.PLOT_STYLE).g(330, HANDLE.PLOT_STYLES);
  for (const { handle, members } of named) {
    w.g(0, 'GROUP').g(5, handle).g(330, HANDLE.GROUPS).g(100, 'AcDbGroup').g(300, '').g(70, 0).g(71, 1);
    for (const member of members) w.g(340, member);
  }
  if (page) {
    dictionary(HANDLE.LAYOUTS, HANDLE.DICTIONARY, [[SHEET_NAME, HANDLE.PAPER_LAYOUT], ['Model', HANDLE.MODEL_LAYOUT]]);
    writeLayouts(w, drawing, page);
  }
  w.g(0, 'ENDSEC');
}

export function dxfDocument(drawing, layers, groups, u, page) {
  const { handles } = drawing, frame = new Writer(), tail = new Writer();
  const byName = ([a], [b]) => a.localeCompare(b, 'en', { numeric: true });
  writeTables(frame, handles, drawing, [...layers].sort(byName), u, page);
  writeBlocks(frame, handles, drawing.blocks);
  frame.g(0, 'SECTION').g(2, 'ENTITIES');
  if (page) writeViewports(tail, page);
  tail.g(0, 'ENDSEC');
  writeObjects(tail, handles, groups, drawing, page);
  tail.g(0, 'EOF');
  const head = new Writer();
  writeHeader(head, drawing.box, 2.5 * u, handles.next(), page);
  return head.toString() + frame.toString() + drawing.w.toString() + tail.toString();
}
