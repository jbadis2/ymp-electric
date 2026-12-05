// DXF writer (AutoCAD R12 / AC1009 ASCII). R12 is the most widely accepted DXF
// flavour: AutoCAD, BricsCAD, ZWCAD, LibreCAD and DraftSight open it directly,
// and AutoCAD saves it to DWG with SAVEAS.
//
// - Units: millimetres, 1:1, sheet origin at the lower-left corner.
// - Every symbol type becomes a BLOCK (geometry on layer 0, so it takes the
//   layer of its INSERT); tag and description lines are ATTRIBUTES.
// - Greek text is written as \U+XXXX escapes, which AutoCAD decodes in any
//   code page, with $DWGCODEPAGE = ANSI_1253 (Greek).
import { SYMBOLS, symGeom } from './symbols.js?v=__BUILD__';
import { sheetLayout } from './sheet.js?v=__BUILD__';
import { labelLayout, wireGeom, wireLabelLayout, wireTicks, LABEL, rotPt, junctionDots } from './geom.js?v=__BUILD__';

export const LAYERS = {
  SYMBOL: 'SLD-SYMBOL',
  DC: 'SLD-DC',
  AC: 'SLD-AC',
  PE: 'SLD-PE',
  SIG: 'SLD-SIGNAL',
  TEXT: 'SLD-TEXT',
  FRAME: 'SLD-FRAME',
  PANEL: 'SLD-PANEL',
};
const WIRE_LAYER = { dc: LAYERS.DC, ac: LAYERS.AC, pe: LAYERS.PE, sig: LAYERS.SIG };
const STYLE = 'SLD';

const num = (v) => {
  const r = Math.round(v * 10000) / 10000;
  return Object.is(r, -0) ? '0.0' : (Number.isInteger(r) ? r.toFixed(1) : String(r));
};

export function encodeText(s) {
  let out = '';
  for (const ch of String(s).replace(/[\r\n]+/g, ' ')) {
    const c = ch.codePointAt(0);
    if (c >= 32 && c < 127) out += ch;
    else if (c <= 0xffff) out += '\\U+' + c.toString(16).toUpperCase().padStart(4, '0');
    else out += '?';
  }
  return out;
}

// Group codes whose values must be written as integers.
const isIntCode = (c) => (c >= 60 && c <= 99) || (c >= 170 && c <= 179) || (c >= 270 && c <= 289) || (c >= 370 && c <= 389) || (c >= 1060 && c <= 1071);

class Writer {
  constructor() { this.o = []; }
  g(code, val) {
    let v;
    if (typeof val !== 'number') v = String(val);
    else v = isIntCode(code) ? String(Math.round(val)) : num(val);
    this.o.push(String(code), v);
    return this;
  }
  pt(x, y, base = 10) { return this.g(base, x).g(base + 10, y).g(base + 20, 0); }
  toString() { return this.o.join('\r\n') + '\r\n'; }
}

const HJ = { left: 0, center: 1, right: 2 };
const VJ = { baseline: 0, bottom: 1, middle: 2, top: 3 };

function writeText(w, layer, t, tf) {
  const [x, y] = tf(t.x, t.y);
  const hj = HJ[t.align || 'left'] || 0;
  const vj = VJ[t.valign || 'baseline'] || 0;
  w.g(0, 'TEXT').g(8, layer).pt(x, y).g(40, t.h).g(1, encodeText(t.s)).g(50, t.rot || 0).g(7, STYLE);
  if (hj || vj) w.g(72, hj).pt(x, y, 11).g(73, vj);
}

function writePolyline(w, layer, pts, closed, extra = {}) {
  w.g(0, 'POLYLINE').g(8, layer);
  if (extra.ltype) w.g(6, extra.ltype);
  w.g(66, 1).pt(0, 0).g(70, closed ? 1 : 0);
  if (extra.width) w.g(40, extra.width).g(41, extra.width);
  for (const p of pts) {
    w.g(0, 'VERTEX').g(8, layer).pt(p[0], p[1]);
    if (p[2]) w.g(42, p[2]);
  }
  w.g(0, 'SEQEND').g(8, layer);
}

// Write one symbol primitive. tf maps symbol/sheet coordinates to DXF (y up).
function writePrim(w, p, layer, tf) {
  const lt = p.dashed ? { ltype: 'DASHED' } : {};
  switch (p.t) {
    case 'line': {
      const [x1, y1] = tf(p.x1, p.y1), [x2, y2] = tf(p.x2, p.y2);
      w.g(0, 'LINE').g(8, layer);
      if (lt.ltype) w.g(6, lt.ltype);
      w.pt(x1, y1).pt(x2, y2, 11);
      break;
    }
    case 'pline':
      writePolyline(w, layer, p.pts.map(([x, y]) => tf(x, y)), p.closed, { ...lt, width: p.width });
      break;
    case 'circle': {
      const [x, y] = tf(p.cx, p.cy);
      w.g(0, 'CIRCLE').g(8, layer).pt(x, y).g(40, p.r);
      break;
    }
    case 'solid': {
      // Filled triangle/quad: DXF SOLID (4th corner = 3rd for a triangle).
      const q = p.pts.map(([x, y]) => tf(x, y));
      const c = [q[0], q[1], q[q.length - 1], q[2] || q[1]];
      w.g(0, 'SOLID').g(8, layer).pt(c[0][0], c[0][1]).pt(c[1][0], c[1][1], 11).pt(c[2][0], c[2][1], 12).pt(c[3][0], c[3][1], 13);
      break;
    }
    case 'dot': {
      // Filled dot = closed polyline of two half-circle arcs (bulge 1) with width r.
      const [x, y] = tf(p.cx, p.cy);
      const r = p.r / 2;
      writePolyline(w, layer, [[x - r, y, 1], [x + r, y, 1]], true, { width: p.r });
      break;
    }
    case 'text':
      writeText(w, layer, p, tf);
      break;
  }
}

const blockName = (type) => 'SLD_' + type.toUpperCase();
const ATTR_TAGS = ['TAG', 'D1', 'D2', 'D3', 'D4'];

function writeHeader(w, W, H) {
  w.g(0, 'SECTION').g(2, 'HEADER');
  w.g(9, '$ACADVER').g(1, 'AC1009');
  w.g(9, '$DWGCODEPAGE').g(3, 'ANSI_1253');
  w.g(9, '$INSBASE').pt(0, 0);
  w.g(9, '$EXTMIN').pt(0, 0);
  w.g(9, '$EXTMAX').pt(W, H);
  w.g(9, '$LIMMIN').g(10, 0).g(20, 0);
  w.g(9, '$LIMMAX').g(10, W).g(20, H);
  w.g(9, '$TEXTSTYLE').g(7, STYLE);
  w.g(9, '$LTSCALE').g(40, 1);
  w.g(9, '$ATTMODE').g(70, 1);
  w.g(0, 'ENDSEC');
}

function writeTables(w) {
  w.g(0, 'SECTION').g(2, 'TABLES');
  // Line types
  w.g(0, 'TABLE').g(2, 'LTYPE').g(70, 3);
  w.g(0, 'LTYPE').g(2, 'CONTINUOUS').g(70, 0).g(3, 'Solid line').g(72, 65).g(73, 0).g(40, 0);
  w.g(0, 'LTYPE').g(2, 'DASHED').g(70, 0).g(3, 'Dashed __ __ __').g(72, 65).g(73, 2).g(40, 3).g(49, 2).g(49, -1);
  // Chain line (long dash, dot) for boundaries, IEC 60617 S00064 / ISO 128-20 type 04.
  w.g(0, 'LTYPE').g(2, 'DASHDOT').g(70, 0).g(3, 'Dash dot __ . __ .').g(72, 65).g(73, 4).g(40, 6).g(49, 4).g(49, -1).g(49, 0).g(49, -1);
  w.g(0, 'ENDTAB');
  // Layers
  const names = ['0', ...Object.values(LAYERS)];
  w.g(0, 'TABLE').g(2, 'LAYER').g(70, names.length);
  for (const name of names) {
    const lt = name === LAYERS.PANEL ? 'DASHDOT' : name === LAYERS.SIG ? 'DASHED' : 'CONTINUOUS';
    w.g(0, 'LAYER').g(2, name).g(70, 0).g(62, 7).g(6, lt);
  }
  w.g(0, 'ENDTAB');
  // Text styles: STANDARD + SLD (Arial TrueType, renders Greek)
  w.g(0, 'TABLE').g(2, 'STYLE').g(70, 2);
  w.g(0, 'STYLE').g(2, 'STANDARD').g(70, 0).g(40, 0).g(41, 1).g(50, 0).g(71, 0).g(42, 2.5).g(3, 'txt').g(4, '');
  w.g(0, 'STYLE').g(2, STYLE).g(70, 0).g(40, 0).g(41, 1).g(50, 0).g(71, 0).g(42, 2.5).g(3, 'arial.ttf').g(4, '');
  w.g(0, 'ENDTAB');
  w.g(0, 'TABLE').g(2, 'APPID').g(70, 1);
  w.g(0, 'APPID').g(2, 'ACAD').g(70, 0);
  w.g(0, 'ENDTAB');
  w.g(0, 'ENDSEC');
}

function writeBlocks(w, types) {
  w.g(0, 'SECTION').g(2, 'BLOCKS');
  const local = (x, y) => [x, -y];
  for (const { type, params } of types) {
    const sym = SYMBOLS[type];
    const geo = symGeom(type, params);
    const name = blockName(geo.key);
    const uprights = geo.prims.filter((p) => p.upright);
    const hasAttr = !sym.noLabel || uprights.length > 0;
    w.g(0, 'BLOCK').g(8, '0').g(2, name).g(70, hasAttr ? 2 : 0).pt(0, 0).g(3, name);
    for (const p of geo.prims) if (!p.upright) writePrim(w, p, '0', local);
    for (const p of uprights) {
      const [ax, ay] = local(p.x, p.y);
      w.g(0, 'ATTDEF').g(8, '0').pt(ax, ay).g(40, p.h).g(1, encodeText(p.s)).g(3, 'Symbol text')
        .g(2, p.tag).g(70, 0).g(7, STYLE).g(72, HJ[p.align] || 0).pt(ax, ay, 11).g(74, VJ[p.valign] || 0);
    }
    if (!sym.noLabel) {
      const x = geo.bbox[2] + 2;
      ATTR_TAGS.forEach((tag, i) => {
        const h = i === 0 ? LABEL.tagH : LABEL.descH;
        const [ax, ay] = local(x, geo.bbox[1] + 1 + LABEL.tagH + LABEL.pitch * i);
        w.g(0, 'ATTDEF').g(8, '0').pt(ax, ay).g(40, h).g(1, '').g(3, tag === 'TAG' ? 'Code' : 'Description ' + i)
          .g(2, tag).g(70, 0).g(7, STYLE);
      });
    }
    w.g(0, 'ENDBLK').g(8, '0');
  }
  w.g(0, 'ENDSEC');
}

// Writes an INSERT of a symbol block plus its upright-text attributes.
// place(x, y) maps symbol-local points to DXF; k = scale; rot = screen rotation.
function writeInsert(w, el, geo, sym, ox, oy, k, rot, place, withLabels) {
  const uprights = geo.prims.filter((p) => p.upright);
  const hasAttr = (withLabels && !sym.noLabel) || uprights.length > 0;
  w.g(0, 'INSERT').g(8, LAYERS.SYMBOL);
  if (hasAttr) w.g(66, 1);
  w.g(2, blockName(geo.key)).pt(ox, oy);
  if (k !== 1) w.g(41, k).g(42, k).g(43, k);
  w.g(50, (360 - (rot || 0)) % 360);
  for (const p of uprights) {
    // Symbol text stays upright: attribute at the rotated point, rotation 0.
    const [ax, ay] = place(p.x, p.y);
    w.g(0, 'ATTRIB').g(8, LAYERS.SYMBOL).pt(ax, ay).g(40, p.h * k).g(1, encodeText(p.s)).g(2, p.tag).g(70, 0).g(7, STYLE)
      .g(72, HJ[p.align] || 0).pt(ax, ay, 11).g(74, VJ[p.valign] || 0);
  }
  return hasAttr;
}

export function buildDXF(doc) {
  const lay = sheetLayout(doc);
  const { frame, k } = lay;
  const { W, H } = frame;
  const tfs = (x, y) => [x, H - y];                                   // sheet mm → DXF
  const tfw = (x, y) => { const [sx, sy] = lay.map(x, y); return [sx, H - sy]; };   // drawing → DXF
  const w = new Writer();

  // One block per distinct symbol geometry.
  const types = [];
  const seen = new Set();
  const want = (type, params) => {
    const key = symGeom(type, params).key;
    if (!seen.has(key)) { seen.add(key); types.push({ type, params }); }
  };
  for (const e of doc.elements) if (SYMBOLS[e.type]) want(e.type, e.params);

  writeHeader(w, W, H);
  writeTables(w);
  writeBlocks(w, types);
  w.g(0, 'SECTION').g(2, 'ENTITIES');

  // Frame and title block (sheet coordinates, unscaled)
  const line = (layer, l, tf) => {
    const [x1, y1] = tf(l[0], l[1]), [x2, y2] = tf(l[2], l[3]);
    w.g(0, 'LINE').g(8, layer).pt(x1, y1).pt(x2, y2, 11);
  };
  // R12 has no lineweights: 0.5 / 0.7 mm pens become polyline widths.
  const penW = (v) => (v >= 0.4 ? v : 0);
  for (const r of frame.rects) {
    const pts = [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]];
    writePolyline(w, LAYERS.FRAME, pts.map(([x, y]) => tfs(x, y)), true, { width: penW(r[4]) });
  }
  for (const l of frame.lines) {
    if (penW(l[4])) writePolyline(w, LAYERS.FRAME, [tfs(l[0], l[1]), tfs(l[2], l[3])], false, { width: l[4] });
    else line(LAYERS.FRAME, l, tfs);
  }
  for (const t of frame.texts) if (t.s) writeText(w, LAYERS.FRAME, t, tfs);
  // Wires
  for (const wire of doc.wires) {
    const g = wireGeom(doc, wire);
    if (!g) continue;
    const layer = WIRE_LAYER[wire.kind] || LAYERS.AC;
    writePolyline(w, layer, g.pts.map(([x, y]) => tfw(x, y)), false);
    const ticks = wireTicks(g.pts, wire);
    if (ticks) {
      for (const l of ticks.lines) line(layer, l, tfw);
      if (ticks.text) writeText(w, LAYERS.TEXT, { ...ticks.text, h: ticks.text.h * k }, tfw);
    }
    const lbl = wireLabelLayout(g.pts, wire);
    if (lbl) writeText(w, LAYERS.TEXT, { ...lbl, h: lbl.h * k }, tfw);
  }

  // Junction dots (filled, as closed polyline with width)
  for (const [jx, jy] of junctionDots(doc)) {
    const [x, y] = tfw(jx, jy);
    const r = 0.45 * k;
    writePolyline(w, LAYERS.SYMBOL, [[x - r, y, 1], [x + r, y, 1]], true, { width: 0.9 * k });
  }

  // Elements
  for (const el of doc.elements) {
    if (el.type === 'box') {
      const pts = [[el.x, el.y], [el.x + el.w, el.y], [el.x + el.w, el.y + el.h], [el.x, el.y + el.h]];
      writePolyline(w, LAYERS.PANEL, pts.map(([x, y]) => tfw(x, y)), true);
      if (el.text) writeText(w, LAYERS.TEXT, { x: el.x + 2, y: el.y + 4.5, h: 2.5 * k, s: el.text }, tfw);
      continue;
    }
    if (el.type === 'text') {
      (el.text || '').split('\n').forEach((ln, i) => {
        if (ln) writeText(w, LAYERS.TEXT, { x: el.x, y: el.y + el.h + i * el.h * 1.6, h: el.h * k, s: ln }, tfw);
      });
      continue;
    }
    const sym = SYMBOLS[el.type];
    if (!sym) continue;
    const geo = symGeom(el.type, el.params);
    const [x, y] = tfw(el.x, el.y);
    const place = (px, py) => { const [rx, ry] = rotPt(px, py, el.rot || 0); return tfw(el.x + rx, el.y + ry); };
    const hasAttr = writeInsert(w, el, geo, sym, x, y, k, el.rot || 0, place, true);
    if (!sym.noLabel) {
      const lab = labelLayout(el);
      const byAttr = Object.fromEntries(lab.map((l) => [l.attr, l]));
      const desc = (el.desc || '').split('\n');
      // Unused attributes are stacked below the last visible line, with empty values.
      let nextY = lab.length ? lab[lab.length - 1].y + LABEL.pitch : el.y;
      const baseX = lab.length ? lab[0].x : el.x;
      ATTR_TAGS.forEach((tag, i) => {
        const value = tag === 'TAG' ? (el.tag || '') : (desc[i - 1] || '');
        let pos = byAttr[tag];
        if (!pos) { pos = { x: baseX, y: nextY }; nextY += LABEL.pitch; }
        const [ax, ay] = tfw(pos.x, pos.y);
        w.g(0, 'ATTRIB').g(8, LAYERS.TEXT).pt(ax, ay).g(40, (i === 0 ? LABEL.tagH : LABEL.descH) * k)
          .g(1, encodeText(value)).g(2, tag).g(70, 0).g(7, STYLE);
      });
    }
    if (hasAttr) w.g(0, 'SEQEND').g(8, LAYERS.SYMBOL);
  }

  w.g(0, 'ENDSEC');
  w.g(0, 'EOF');
  return w.toString();
}
