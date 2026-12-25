/**
 * PV Layout — the frame of the DXF file, AutoCAD 2000 (AC1015): header, tables, blocks and the
 * object dictionary. The entities themselves come from export.js.
 *
 * Every object has a handle and names its owner, as AutoCAD 2000 asks. A group makes several
 * entities one object to click: they are selected, moved and erased together.
 */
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

/** Fixed handles of the frame; the entities and everything else count on from FIRST. */
const HANDLE = { MODEL: '1F', PAPER: '1B', DICTIONARY: 'C', GROUPS: 'D', PLOT_STYLES: 'E', PLOT_STYLE: 'F' };
const FIRST = 0x100;
export class Handles {
  constructor() { this.last = FIRST - 1; }
  next() { this.last++; return this.last.toString(16).toUpperCase(); }
}

/** The start of an entity of model space, or of the block with this handle, up to its own data. */
export function entity(w, handles, type, layer, subclass, color = null, owner = HANDLE.MODEL) {
  const handle = handles.next();
  w.g(0, type).g(5, handle).g(330, owner).g(100, 'AcDbEntity').g(8, layer);
  if (color != null) w.g(62, color);
  w.g(100, subclass);
  return handle;
}

/**
 * Header: AutoCAD opens the file in MODEL space zoomed on the plan ($TILEMODE 1,
 * extents and limits around the drawing; the view itself is the VPORT *ACTIVE).
 */
function writeHeader(w, [x0, y0, x1, y1], textHeight, seed) {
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
  w.g(9, '$INSUNITS').g(70, 6);              // metres
  w.g(9, '$TEXTSTYLE').g(7, STYLE);
  w.g(9, '$TEXTSIZE').g(40, textHeight);
  w.g(9, '$CLAYER').g(8, '0');
  w.g(9, '$LTSCALE').g(40, 1);
  w.g(9, '$PLINEGEN').g(70, 1);
  w.g(9, '$HANDSEED').g(5, seed);
  w.g(0, 'ENDSEC');
}

const VIEW_ASPECT = 1.6;

/** Linetypes are defined in drawing metres for the plot scale, so $LTSCALE stays 1. */
function writeTables(w, handles, { levelBox: [x0, y0, x1, y1], angle, toDrawing, blocks }, layers, u) {
  let owner = '';
  const table = (name, count, subclass) => {
    owner = handles.next();
    w.g(0, 'TABLE').g(2, name).g(5, owner).g(330, '0').g(100, 'AcDbSymbolTable').g(70, count);
    if (subclass) w.g(100, subclass);
  };
  const record = (type, subclass, name, handle = handles.next()) => w.g(0, type).g(type === 'DIMSTYLE' ? 105 : 5, handle).g(330, owner)
    .g(100, 'AcDbSymbolTableRecord').g(100, subclass).g(2, name);
  const end = () => w.g(0, 'ENDTAB');

  w.g(0, 'SECTION').g(2, 'TABLES');
  const height = Math.max(y1 - y0, (x1 - x0) / VIEW_ASPECT, 1) * 1.08;
  table('VPORT', 1);
  // The view centre is measured from the target, which sits in the middle of the drawing.
  const [tx, ty] = toDrawing([(x0 + x1) / 2, (y0 + y1) / 2]), degrees = (angle * 180) / Math.PI;
  record('VPORT', 'AcDbViewportTableRecord', '*ACTIVE').g(70, 0)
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
  table('LAYER', names.length);
  for (const [name, { color, ltype, off }] of names) record('LAYER', 'AcDbLayerTableRecord', name).g(70, 0).g(62, off ? -color : color).g(6, ltype).g(390, HANDLE.PLOT_STYLE);
  end();
  const fonts = [['STANDARD', 'txt'], [STYLE, 'arial.ttf'], [STYLE_BOLD, 'arialbd.ttf']];
  table('STYLE', fonts.length);
  for (const [name, font] of fonts) {
    record('STYLE', 'AcDbTextStyleTableRecord', name).g(70, 0).g(40, 0).g(41, 1).g(50, 0).g(71, 0).g(42, 2.5).g(3, font).g(4, '');
  }
  end();
  for (const name of ['VIEW', 'UCS']) { table(name, 0); end(); }
  table('APPID', 1);
  record('APPID', 'AcDbRegAppTableRecord', 'ACAD').g(70, 0);
  end();
  table('DIMSTYLE', 1, 'AcDbDimStyleTable');
  record('DIMSTYLE', 'AcDbDimStyleTableRecord', 'STANDARD').g(70, 0);
  end();
  table('BLOCK_RECORD', 2 + blocks.length);
  record('BLOCK_RECORD', 'AcDbBlockTableRecord', '*Model_Space', HANDLE.MODEL);
  record('BLOCK_RECORD', 'AcDbBlockTableRecord', '*Paper_Space', HANDLE.PAPER);
  for (const { name, handle } of blocks) record('BLOCK_RECORD', 'AcDbBlockTableRecord', name, handle);
  end();
  w.g(0, 'ENDSEC');
}

/** Model and paper space are blocks too. */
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

function writeObjects(w, handles, groups) {
  const dictionary = (handle, owner, entries) => {
    w.g(0, 'DICTIONARY').g(5, handle).g(330, owner).g(100, 'AcDbDictionary').g(281, 1);
    for (const [name, to] of entries) w.g(3, name).g(350, to);
  };
  const named = groups.map((group) => ({ ...group, handle: handles.next() }));
  w.g(0, 'SECTION').g(2, 'OBJECTS');
  dictionary(HANDLE.DICTIONARY, '0', [['ACAD_GROUP', HANDLE.GROUPS], ['ACAD_PLOTSTYLENAME', HANDLE.PLOT_STYLES]]);
  dictionary(HANDLE.GROUPS, HANDLE.DICTIONARY, named.map(({ name, handle }) => [name, handle]));
  // every layer names a plot style: the one there is
  w.g(0, 'ACDBDICTIONARYWDFLT').g(5, HANDLE.PLOT_STYLES).g(330, HANDLE.DICTIONARY).g(100, 'AcDbDictionary').g(281, 1)
    .g(3, 'Normal').g(350, HANDLE.PLOT_STYLE).g(100, 'AcDbDictionaryWithDefault').g(340, HANDLE.PLOT_STYLE);
  w.g(0, 'ACDBPLACEHOLDER').g(5, HANDLE.PLOT_STYLE).g(330, HANDLE.PLOT_STYLES);
  for (const { handle, members } of named) {
    w.g(0, 'GROUP').g(5, handle).g(330, HANDLE.GROUPS).g(100, 'AcDbGroup').g(300, '').g(70, 0).g(71, 1);
    for (const member of members) w.g(340, member);
  }
  w.g(0, 'ENDSEC');
}

/**
 * The whole file around the entities already written.
 * @param {object} drawing  { w, handles, box, levelBox, angle, toDrawing, blocks: [{ name, handle, body: Writer }] }
 * @param {Map<string, {color, ltype, off}>} layers
 * @param {{ name: string, members: string[] }[]} groups  handles of the entities of each group
 * @param {number} u  drawing metres per paper millimetre
 */
export function dxfDocument(drawing, layers, groups, u) {
  const { handles } = drawing, frame = new Writer(), tail = new Writer();
  const byName = ([a], [b]) => a.localeCompare(b, 'en', { numeric: true });
  writeTables(frame, handles, drawing, [...layers].sort(byName), u);
  writeBlocks(frame, handles, drawing.blocks);
  frame.g(0, 'SECTION').g(2, 'ENTITIES');
  tail.g(0, 'ENDSEC');
  writeObjects(tail, handles, groups);
  tail.g(0, 'EOF');
  const head = new Writer();
  writeHeader(head, drawing.box, 2.5 * u, handles.next());
  return head.toString() + frame.toString() + drawing.w.toString() + tail.toString();
}
