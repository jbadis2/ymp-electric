export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const NS_MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const NS_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS_DRAWING = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const NS_SHEET_DRAWING = 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing';
const NS_PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const CT = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const encoder = new TextEncoder();

const INVALID_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g;

export function xmlEscape(value) {
  return String(value ?? '').replace(INVALID_XML, '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

const attrs = (map) => Object.entries(map)
  .filter(([, v]) => v !== undefined && v !== null && v !== false)
  .map(([k, v]) => ` ${k}="${xmlEscape(v === true ? 1 : v)}"`).join('');

export function colName(index) {
  let name = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}

export const cellRef = (row, col) => `${colName(col)}${row + 1}`;

export const sheetRef = (name) => `'${String(name).replaceAll("'", "''")}'`;

export const footerText = (text) => String(text ?? '').replaceAll('&', '&&');

function sheetName(name, index, used) {
  let clean = String(name ?? '').replace(/[[\]:*?/\\]/g, ' ').replace(/^'+|'+$/g, '').trim().slice(0, 31) || `Sheet${index + 1}`;
  for (let n = 2; used.has(clean.toLowerCase()); n++) clean = `${clean.slice(0, 28)} ${n}`;
  used.add(clean.toLowerCase());
  return clean;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function dosDateTime(date) {
  const year = Math.min(Math.max(date.getFullYear(), 1980), 2107);
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

export function zipStore(files, when = new Date()) {
  const { time, date } = dosDateTime(when);
  const entries = files.map(({ name, data }) => {
    const bytes = typeof data === 'string' ? encoder.encode(data) : data;
    return { name: encoder.encode(name), bytes, crc: crc32(bytes) };
  });
  const localSize = entries.reduce((sum, e) => sum + 30 + e.name.length + e.bytes.length, 0);
  const centralSize = entries.reduce((sum, e) => sum + 46 + e.name.length, 0);
  const out = new Uint8Array(localSize + centralSize + 22);
  const view = new DataView(out.buffer);
  let at = 0;
  const u16 = (v) => { view.setUint16(at, v, true); at += 2; };
  const u32 = (v) => { view.setUint32(at, v, true); at += 4; };
  const put = (bytes) => { out.set(bytes, at); at += bytes.length; };
  const common = (e) => { u16(20); u16(0x0800); u16(0); u16(time); u16(date); u32(e.crc); u32(e.bytes.length); u32(e.bytes.length); u16(e.name.length); u16(0); };
  for (const e of entries) {
    e.offset = at;
    u32(0x04034B50); common(e); put(e.name); put(e.bytes);
  }
  const centralStart = at;
  for (const e of entries) {
    u32(0x02014B50); u16(20); common(e); u16(0); u16(0); u16(0); u32(0); u32(e.offset); put(e.name);
  }
  const centralLength = at - centralStart;
  u32(0x06054B50); u16(0); u16(0); u16(entries.length); u16(entries.length);
  u32(centralLength); u32(centralStart); u16(0);
  return out;
}

const BUILTIN_FORMATS = { General: 0, '0': 1, '0.00': 2, '#,##0': 3, '#,##0.00': 4, '0%': 9, '0.00%': 10 };
const argb = (hex) => `FF${String(hex).replace('#', '').toUpperCase()}`;

function createStyles(baseFont) {
  const fonts = new Map(), fills = new Map(), borders = new Map(), formats = new Map(), xfs = new Map();
  const index = (map, key, xml) => {
    if (!map.has(key)) map.set(key, { id: map.size, xml });
    return map.get(key).id;
  };

  const fontXml = ({ bold, italic, size = baseFont.size, color, name = baseFont.name }) =>
    `<font>${bold ? '<b/>' : ''}${italic ? '<i/>' : ''}<sz val="${size}"/>${color ? `<color rgb="${argb(color)}"/>` : ''}<name val="${xmlEscape(name)}"/><family val="2"/></font>`;
  const fillXml = (fill) => `<fill><patternFill patternType="solid"><fgColor rgb="${argb(fill)}"/><bgColor indexed="64"/></patternFill></fill>`;
  const borderXml = (sides, color) => `<border>${['left', 'right', 'top', 'bottom'].map((side) => (sides[side]
    ? `<${side} style="${sides[side]}"><color rgb="${argb(color)}"/></${side}>` : `<${side}/>`)).join('')}<diagonal/></border>`;

  index(fonts, '{}', fontXml({}));
  index(fills, 'none', '<fill><patternFill patternType="none"/></fill>');
  index(fills, 'gray125', '<fill><patternFill patternType="gray125"/></fill>');
  index(borders, 'none', '<border><left/><right/><top/><bottom/><diagonal/></border>');
  index(xfs, '{}', '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>');

  function formatId(code) {
    if (code in BUILTIN_FORMATS) return BUILTIN_FORMATS[code];
    if (!formats.has(code)) formats.set(code, 164 + formats.size);
    return formats.get(code);
  }

  function add(style) {
    if (!style) return 0;
    const key = JSON.stringify(style);
    if (xfs.has(key)) return xfs.get(key).id;
    const { bold, italic, size, color, fill, border, borderColor = 'BFBFBF', numFmt, h, v, wrap, indent } = style;
    const font = { bold, italic, size, color };
    const fontId = index(fonts, JSON.stringify(font), fontXml(font));
    const fillId = fill ? index(fills, fill, fillXml(fill)) : 0;
    const sides = typeof border === 'string' ? { left: border, right: border, top: border, bottom: border } : border || {};
    const borderId = border ? index(borders, JSON.stringify([sides, borderColor]), borderXml(sides, borderColor)) : 0;
    const numFmtId = numFmt ? formatId(numFmt) : 0;
    const align = attrs({ horizontal: h, vertical: v, wrapText: wrap, indent });
    const xml = `<xf${attrs({
      numFmtId, fontId, fillId, borderId, xfId: 0,
      applyNumberFormat: numFmtId > 0, applyFont: fontId > 0, applyFill: fillId > 0, applyBorder: borderId > 0, applyAlignment: !!align,
    })}${align ? `><alignment${align}/></xf>` : '/>'}`;
    return index(xfs, key, xml);
  }

  const list = (tag, map) => `<${tag} count="${map.size}">${[...map.values()].map((e) => e.xml).join('')}</${tag}>`;
  const xml = () => XML_HEAD + `<styleSheet xmlns="${NS_MAIN}">`
    + (formats.size ? `<numFmts count="${formats.size}">${[...formats].map(([code, id]) => `<numFmt numFmtId="${id}" formatCode="${xmlEscape(code)}"/>`).join('')}</numFmts>` : '')
    + list('fonts', fonts) + list('fills', fills) + list('borders', borders)
    + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
    + list('cellXfs', xfs)
    + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
    + '<dxfs count="0"/><tableStyles count="0" defaultTableStyle="TableStyleMedium2" defaultPivotStyle="PivotStyleLight16"/>'
    + '</styleSheet>';
  return { add, xml };
}

function createSharedStrings() {
  const ids = new Map();
  let count = 0;
  return {
    id(text) {
      count++;
      if (!ids.has(text)) ids.set(text, ids.size);
      return ids.get(text);
    },
    xml: () => XML_HEAD + `<sst xmlns="${NS_MAIN}" count="${count}" uniqueCount="${ids.size}">`
      + [...ids.keys()].map((text) => `<si><t xml:space="preserve">${xmlEscape(text)}</t></si>`).join('') + '</sst>',
  };
}

const EXCEL_EPOCH = Date.UTC(1899, 11, 30);
export const excelDate = (d) =>
  (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()) - EXCEL_EPOCH) / 86400000;

const isCellObject = (cell) => cell !== null && typeof cell === 'object' && !(cell instanceof Date);

function cellXml(ref, cell, styles, strings) {
  const { v, f, s } = isCellObject(cell) ? cell : { v: cell };
  const style = styles.add(s);
  const sAttr = style ? ` s="${style}"` : '';
  const value = v instanceof Date ? excelDate(v) : v;
  const empty = value === null || value === undefined || value === '' || (typeof value === 'number' && !Number.isFinite(value));
  if (f) {
    const type = typeof value === 'string' && value !== '' ? ' t="str"' : typeof value === 'boolean' ? ' t="b"' : '';
    const cached = empty ? '' : `<v>${typeof value === 'boolean' ? +value : xmlEscape(value)}</v>`;
    return `<c r="${ref}"${sAttr}${type}><f>${xmlEscape(f)}</f>${cached}</c>`;
  }
  if (empty) return style ? `<c r="${ref}"${sAttr}/>` : '';
  if (typeof value === 'number') return `<c r="${ref}"${sAttr}><v>${value}</v></c>`;
  if (typeof value === 'boolean') return `<c r="${ref}"${sAttr} t="b"><v>${+value}</v></c>`;
  return `<c r="${ref}"${sAttr} t="s"><v>${strings.id(String(value))}</v></c>`;
}

function paneXml({ rows = 0, cols = 0 } = {}) {
  if (!rows && !cols) return '';
  const pane = rows && cols ? 'bottomRight' : rows ? 'bottomLeft' : 'topRight';
  const topLeft = cellRef(rows, cols);
  return `<pane${attrs({ xSplit: cols || undefined, ySplit: rows || undefined, topLeftCell: topLeft, activePane: pane, state: 'frozen' })}/>`
    + `<selection pane="${pane}" activeCell="${topLeft}" sqref="${topLeft}"/>`;
}

function worksheetXml(sheet, selected, styles, strings, drawingId) {
  const rows = (sheet.rows || []).map((row) => (Array.isArray(row) ? { cells: row } : row));
  let maxCol = 0;
  const body = rows.map(({ cells = [], height }, r) => {
    const xml = cells.map((cell, c) => cellXml(cellRef(r, c), cell, styles, strings)).join('');
    if (xml) maxCol = Math.max(maxCol, cells.length - 1);
    if (!xml && !height) return '';
    return `<row r="${r + 1}"${height ? ` ht="${height}" customHeight="1"` : ''}>${xml}</row>`;
  }).join('');
  const columns = (sheet.columns || []).map((col, i) => (col?.width
    ? `<col min="${i + 1}" max="${i + 1}" width="${col.width}" customWidth="1"/>` : '')).join('');
  const merges = sheet.merges || [];
  const fit = sheet.fitWidth !== false;
  const footer = sheet.footer ? `<headerFooter><oddFooter>${xmlEscape(sheet.footer)}</oddFooter></headerFooter>` : '';
  return XML_HEAD + `<worksheet xmlns="${NS_MAIN}" xmlns:r="${NS_REL}">`
    + `<sheetPr>${fit ? '<pageSetUpPr fitToPage="1"/>' : ''}</sheetPr>`
    + `<dimension ref="A1:${cellRef(Math.max(rows.length - 1, 0), maxCol)}"/>`
    + `<sheetViews><sheetView${attrs({ showGridLines: sheet.gridLines === false ? 0 : undefined, tabSelected: selected, workbookViewId: 0 })}>${paneXml(sheet.freeze)}</sheetView></sheetViews>`
    + '<sheetFormatPr defaultRowHeight="15"/>'
    + (columns ? `<cols>${columns}</cols>` : '')
    + `<sheetData>${body}</sheetData>`
    + (sheet.autoFilter ? `<autoFilter ref="${sheet.autoFilter}"/>` : '')
    + (merges.length ? `<mergeCells count="${merges.length}">${merges.map((ref) => `<mergeCell ref="${ref}"/>`).join('')}</mergeCells>` : '')
    + '<printOptions horizontalCentered="1"/>'
    + '<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.6" header="0.3" footer="0.3"/>'
    + `<pageSetup${attrs({ paperSize: 9, orientation: sheet.landscape ? 'landscape' : 'portrait', fitToWidth: fit ? 1 : undefined, fitToHeight: fit ? 0 : undefined })}/>`
    + footer
    + (drawingId ? `<drawing r:id="${drawingId}"/>` : '')
    + '</worksheet>';
}

const absolute = (range) => range.replace(/([A-Z]+)(\d+)/g, '$$$1$$$2');

function definedNames(sheets) {
  const names = [];
  sheets.forEach((sheet, i) => {
    if (sheet.autoFilter) names.push(`<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${xmlEscape(`${sheetRef(sheet.name)}!${absolute(sheet.autoFilter)}`)}</definedName>`);
    if (sheet.printTitles) {
      const [first, last = first] = sheet.printTitles;
      names.push(`<definedName name="_xlnm.Print_Titles" localSheetId="${i}">${xmlEscape(`${sheetRef(sheet.name)}!$${first + 1}:$${last + 1}`)}</definedName>`);
    }
  });
  return names.length ? `<definedNames>${names.join('')}</definedNames>` : '';
}

const isoSeconds = (d) => d.toISOString().replace(/\.\d{3}Z$/, 'Z');

function rels(list) {
  return XML_HEAD + `<Relationships xmlns="${NS_PKG_REL}">`
    + list.map(([id, type, target]) => `<Relationship Id="${id}" Type="${type}" Target="${target}"/>`).join('')
    + '</Relationships>';
}

const EMU_PER_PIXEL = 9525;
const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const wholeNumber = (value, min) => Number.isInteger(value) && value >= min;

function checkImage({ data, col, row, width, height }) {
  if (!(data instanceof Uint8Array) || PNG_SIGNATURE.some((byte, i) => data[i] !== byte)) throw new Error('buildXlsx: an image must be PNG bytes');
  if (!wholeNumber(col, 0) || !wholeNumber(row, 0)) throw new Error('buildXlsx: an image needs a col and a row');
  if (!(width > 0 && height > 0 && Number.isFinite(width) && Number.isFinite(height))) throw new Error('buildXlsx: an image needs a width and a height');
}

const sameBytes = (a, b) => a === b || (a.length === b.length && a.every((byte, i) => byte === b[i]));

function drawingXml(images, relIds) {
  const anchors = images.map(({ col, row, width, height, name }, i) => {
    const size = `cx="${Math.round(width * EMU_PER_PIXEL)}" cy="${Math.round(height * EMU_PER_PIXEL)}"`;
    const label = name || `Picture ${i + 1}`;
    return `<xdr:oneCellAnchor><xdr:from><xdr:col>${col}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:ext ${size}/>`
      + `<xdr:pic><xdr:nvPicPr><xdr:cNvPr${attrs({ id: i + 2, name: label, descr: label })}/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>`
      + `<xdr:blipFill><a:blip r:embed="${relIds[i]}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>`
      + `<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ${size}/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic>`
      + '<xdr:clientData/></xdr:oneCellAnchor>';
  }).join('');
  return XML_HEAD + `<xdr:wsDr xmlns:xdr="${NS_SHEET_DRAWING}" xmlns:a="${NS_DRAWING}" xmlns:r="${NS_REL}">${anchors}</xdr:wsDr>`;
}

function createDrawings(sheets) {
  const media = [];
  const mediaIndex = (data) => {
    const found = media.findIndex((stored) => sameBytes(stored, data));
    return found < 0 ? media.push(data) - 1 : found;
  };
  const drawings = [];
  sheets.forEach((sheet, sheetIndex) => {
    const images = sheet.images || [];
    if (!images.length) return;
    images.forEach(checkImage);
    const own = [];
    const relIds = images.map(({ data }) => {
      const index = mediaIndex(data);
      if (!own.includes(index)) own.push(index);
      return `rId${own.indexOf(index) + 1}`;
    });
    const n = drawings.length + 1;
    drawings.push({
      sheetIndex,
      part: `xl/drawings/drawing${n}.xml`,
      files: [
        { name: `xl/worksheets/_rels/sheet${sheetIndex + 1}.xml.rels`, data: rels([['rId1', `${NS_REL}/drawing`, `../drawings/drawing${n}.xml`]]) },
        { name: `xl/drawings/drawing${n}.xml`, data: drawingXml(images, relIds) },
        { name: `xl/drawings/_rels/drawing${n}.xml.rels`, data: rels(own.map((index, i) => [`rId${i + 1}`, `${NS_REL}/image`, `../media/image${index + 1}.png`])) },
      ],
    });
  });
  return {
    has: (sheetIndex) => drawings.some((drawing) => drawing.sheetIndex === sheetIndex),
    parts: drawings.map(({ part }) => part),
    files: [...drawings.flatMap(({ files }) => files), ...media.map((data, i) => ({ name: `xl/media/image${i + 1}.png`, data }))],
  };
}

export function buildXlsx({ sheets, title = '', creator = '', date = new Date(), font = { name: 'Calibri', size: 11 } }) {
  if (!sheets?.length) throw new Error('buildXlsx: at least one sheet is required');
  const used = new Set();
  const named = sheets.map((sheet, i) => ({ ...sheet, name: sheetName(sheet.name, i, used) }));
  const styles = createStyles(font);
  const strings = createSharedStrings();
  const drawings = createDrawings(named);
  const sheetFiles = named.map((sheet, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: worksheetXml(sheet, i === 0, styles, strings, drawings.has(i) ? 'rId1' : '') }));
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

  const contentTypes = XML_HEAD + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    + '<Default Extension="xml" ContentType="application/xml"/>'
    + (drawings.parts.length ? '<Default Extension="png" ContentType="image/png"/>' : '')
    + `<Override PartName="/xl/workbook.xml" ContentType="${CT}.sheet.main+xml"/>`
    + named.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${CT}.worksheet+xml"/>`).join('')
    + drawings.parts.map((part) => `<Override PartName="/${part}" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`).join('')
    + `<Override PartName="/xl/styles.xml" ContentType="${CT}.styles+xml"/>`
    + `<Override PartName="/xl/sharedStrings.xml" ContentType="${CT}.sharedStrings+xml"/>`
    + '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'
    + '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>'
    + '</Types>';

  const workbook = XML_HEAD + `<workbook xmlns="${NS_MAIN}" xmlns:r="${NS_REL}">`
    + '<workbookPr/><bookViews><workbookView activeTab="0"/></bookViews>'
    + `<sheets>${named.map((sheet, i) => `<sheet name="${xmlEscape(sheet.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>`
    + definedNames(named)
    + '<calcPr calcId="191029"/></workbook>';

  const workbookRels = rels([
    ...named.map((_, i) => [`rId${i + 1}`, `${R}/worksheet`, `worksheets/sheet${i + 1}.xml`]),
    [`rId${named.length + 1}`, `${R}/styles`, 'styles.xml'],
    [`rId${named.length + 2}`, `${R}/sharedStrings`, 'sharedStrings.xml'],
  ]);

  const core = XML_HEAD + '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties"'
    + ' xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/"'
    + ' xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
    + `<dc:title>${xmlEscape(title)}</dc:title><dc:creator>${xmlEscape(creator)}</dc:creator>`
    + `<dcterms:created xsi:type="dcterms:W3CDTF">${isoSeconds(date)}</dcterms:created>`
    + `<dcterms:modified xsi:type="dcterms:W3CDTF">${isoSeconds(date)}</dcterms:modified>`
    + '</cp:coreProperties>';

  const app = XML_HEAD + '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"'
    + ' xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">'
    + `<Application>${xmlEscape(creator || 'PlotVolt')}</Application>`
    + '<HeadingPairs><vt:vector size="2" baseType="variant"><vt:variant><vt:lpstr>Worksheets</vt:lpstr></vt:variant>'
    + `<vt:variant><vt:i4>${named.length}</vt:i4></vt:variant></vt:vector></HeadingPairs>`
    + `<TitlesOfParts><vt:vector size="${named.length}" baseType="lpstr">${named.map((s) => `<vt:lpstr>${xmlEscape(s.name)}</vt:lpstr>`).join('')}</vt:vector></TitlesOfParts>`
    + '</Properties>';

  return zipStore([
    { name: '[Content_Types].xml', data: contentTypes },
    { name: '_rels/.rels', data: rels([
      ['rId1', `${R}/officeDocument`, 'xl/workbook.xml'],
      ['rId2', 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties', 'docProps/core.xml'],
      ['rId3', `${R}/extended-properties`, 'docProps/app.xml'],
    ]) },
    { name: 'docProps/core.xml', data: core },
    { name: 'docProps/app.xml', data: app },
    { name: 'xl/workbook.xml', data: workbook },
    { name: 'xl/_rels/workbook.xml.rels', data: workbookRels },
    ...sheetFiles,
    ...drawings.files,
    { name: 'xl/styles.xml', data: styles.xml() },
    { name: 'xl/sharedStrings.xml', data: strings.xml() },
  ], date);
}
