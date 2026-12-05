// Sheet sizes, drawing frame, title block, and the automatic fitting of
// the drawing onto the sheet. The same primitives are drawn on screen (sheet
// preview / PDF) and written to DXF.
//
// The user draws on an unlimited canvas. On the sheet the drawing is centred in
// the free area of the frame and scaled down if needed (never enlarged), so it
// is always inside the borders.
import { drawingBBox } from './geom.js?v=__BUILD__';
import { t } from '../../i18n.js?v=__BUILD__';

export const SIZES = { A3: [420, 297], A4: [297, 210] };

export function sheetDims(sheet) {
  const [w, h] = SIZES[sheet.size] || SIZES.A3;
  return sheet.orient === 'portrait' ? [h, w] : [w, h];
}

// Title block fields; captions come from the dictionary (sld.tb.<key>).
export const TITLE_FIELDS = ['project', 'location', 'title', 'author', 'date', 'drawingNo', 'rev', 'scale', 'sheetNo'];
export const tbCaption = (key) => t('sld.tb.' + key);

// Frame styles. All use the ISO 5457 margins (20 mm binding edge on the left,
// 10 mm elsewhere) and ISO 128 line widths; they differ only in border and
// title block layout.
export const FRAME_STYLES = ['classic', 'iso', 'double', 'strip', 'column', 'minimal', 'stamp'];
export const frameStyle = (sheet) => (FRAME_STYLES.includes(sheet.frame) ? sheet.frame : 'classic');

const THIN = 0.25, MED = 0.5, THICK = 0.7;
const TB_W = 180, ROW = 8;
// Standard title block: rows of [fieldKey, width] for a 180 mm wide block.
const TB_ROWS = [
  [['project', 180]],
  [['location', 180]],
  [['title', 180]],
  [['author', 90], ['date', 90]],
  [['drawingNo', 60], ['rev', 30], ['scale', 45], ['sheetNo', 45]],
];
// Full-width strip: rows of [fieldKey, share of the width].
const STRIP_ROWS = [
  [['project', 0.35], ['location', 0.25], ['title', 0.40]],
  [['author', 0.22], ['date', 0.14], ['drawingNo', 0.24], ['rev', 0.08], ['scale', 0.14], ['sheetNo', 0.18]],
];
// Side column: rows of [fieldKey, share] with their heights, at the foot of the column.
const COL_W = 55, COL_ROW_H = [14, 10, 14, 10, 10, 10];
const COL_ROWS = [
  [['project', 1]], [['location', 1]], [['title', 1]],
  [['author', 0.5], ['date', 0.5]], [['drawingNo', 0.68], ['rev', 0.32]], [['scale', 0.5], ['sheetNo', 0.5]],
];

// Returns, in sheet mm:
//   lines: [[x1,y1,x2,y2,width]], rects: [[x0,y0,x1,y1,width]],
//   texts: [{x,y,h,s,align,valign?,field?}],
//   areas: [[x0,y0,x1,y1]] where the drawing may go.
export function framePrims(sheet) {
  const [W, H] = sheetDims(sheet);
  const style = frameStyle(sheet);
  const fx0 = 20, fy0 = 10, fx1 = W - 10, fy1 = H - 10;
  const lines = [], rects = [], texts = [], areas = [];
  const vals = sheet.titleBlock || {};
  const L = (x1, y1, x2, y2, w = THIN) => lines.push([x1, y1, x2, y2, w]);
  const R = (x0, y0, x1, y1, w = THIN) => rects.push([x0, y0, x1, y1, w]);
  const caption = (x, y, s) => texts.push({ x: x + 1, y: y + 2.4, h: 1.6, s, align: 'left' });
  // Long values shrink to stay inside the cell (Arial capitals ≈ 0.95 × cap height per character).
  // In cells at least 13 mm high a long value wraps to two lines first.
  const fitH = (s, w, vh) => Math.max(1.2, Math.min(vh, (w - 3) / (s.length * 0.95)));
  const cell = (key, x, y, w, h, vh) => {
    caption(x, y, tbCaption(key));
    const s = vals[key] || '';
    const base = { x: x + 2, align: 'left', field: key };
    const one = s ? fitH(s, w, vh) : vh;
    const cut = s.lastIndexOf(' ', Math.ceil(s.length / 2));
    const cut2 = s.indexOf(' ', Math.floor(s.length / 2));
    const at = [cut, cut2].filter((i) => i > 0).sort((a, b) => Math.abs(a - s.length / 2) - Math.abs(b - s.length / 2))[0];
    if (h >= 13 && one < vh * 0.8 && at) {
      const parts = [s.slice(0, at), s.slice(at + 1)];
      const hh = Math.min(...parts.map((p) => fitH(p, w, vh)));
      texts.push({ ...base, y: y + h - 2.6 - hh, h: +hh.toFixed(2), s: parts[0] });
      texts.push({ ...base, y: y + h - 1.3, h: +hh.toFixed(2), s: parts[1] });
      return;
    }
    texts.push({ ...base, y: y + h - 1.3, h: +one.toFixed(2), s });
  };
  // Grid of cells; rows = [[key, width]], drawn with thin inner lines.
  // rowH: one height for all rows, or an array with one per row.
  const table = (x0, y0, w, rows, rowH, vh, outer = true) => {
    let y = y0;
    rows.forEach((row, r) => {
      const h = Array.isArray(rowH) ? rowH[r] : rowH;
      if (r > 0 || !outer) L(x0, y, x0 + w, y);
      let x = x0;
      row.forEach(([key, cw], c) => {
        if (c > 0) L(x, y, x, y + h);
        cell(key, x, y, cw, h, vh);
        x += cw;
      });
      y += h;
    });
  };
  // Standard block in the lower-right corner of (x1, y1); shrinks to fit narrow frames.
  const stdBlock = (x0lim, x1, y1, outlineW, outline = true) => {
    const w = Math.min(TB_W, x1 - x0lim);
    const f = w / TB_W;
    const rows = TB_ROWS.map((row) => row.map(([key, cw]) => [key, cw * f]));
    const tx0 = x1 - w, ty0 = y1 - TB_ROWS.length * ROW;
    if (outline) R(tx0, ty0, x1, y1, outlineW);
    table(tx0, ty0, w, rows, ROW, 3, outline);
    return [tx0, ty0];
  };
  const cornerAreas = (x0, y0, x1, y1, tx0, ty0) => areas.push([x0, y0, x1, ty0], [x0, y0, tx0, y1]);

  if (style === 'classic') {
    R(fx0, fy0, fx1, fy1, MED);
    const [tx0, ty0] = stdBlock(fx0, fx1, fy1, MED);
    cornerAreas(fx0, fy0, fx1, fy1, tx0, ty0);
  } else if (style === 'iso') {
    // ISO 5457: thick frame, 5 mm grid reference field outside it, centring marks.
    const g = 5;
    R(fx0 - g, fy0 - g, fx1 + g, fy1 + g, THIN);
    R(fx0, fy0, fx1, fy1, THICK);
    const fw = fx1 - fx0, fh = fy1 - fy0;
    const nx = Math.max(2, 2 * Math.round(fw / 100)), ny = Math.max(2, 2 * Math.round(fh / 100));
    for (let i = 0; i < nx; i++) {
      const x = fx0 + (fw * i) / nx, xm = x + fw / nx / 2;
      if (i > 0) { L(x, fy0 - g, x, fy0); L(x, fy1, x, fy1 + g); }
      for (const y of [fy0 - g / 2, fy1 + g / 2]) texts.push({ x: xm, y, h: 2.5, s: String(i + 1), align: 'center', valign: 'middle' });
    }
    for (let j = 0; j < ny; j++) {
      const y = fy0 + (fh * j) / ny, ym = y + fh / ny / 2;
      if (j > 0) { L(fx0 - g, y, fx0, y); L(fx1, y, fx1 + g, y); }
      for (const x of [fx0 - g / 2, fx1 + g / 2]) texts.push({ x, y: ym, h: 2.5, s: String.fromCharCode(65 + j), align: 'center', valign: 'middle' });
    }
    const cx = (fx0 + fx1) / 2, cy = (fy0 + fy1) / 2, d = 3;
    L(cx, fy0 - g, cx, fy0 + d, THICK); L(cx, fy1 - d, cx, fy1 + g, THICK);
    L(fx0 - g, cy, fx0 + d, cy, THICK); L(fx1 - d, cy, fx1 + g, cy, THICK);
    const [tx0, ty0] = stdBlock(fx0, fx1, fy1, THICK);
    cornerAreas(fx0, fy0, fx1, fy1, tx0, ty0);
  } else if (style === 'double') {
    const g = 1.5;
    R(fx0, fy0, fx1, fy1, THIN);
    R(fx0 + g, fy0 + g, fx1 - g, fy1 - g, THICK);
    const [tx0, ty0] = stdBlock(fx0 + g, fx1 - g, fy1 - g, MED);
    cornerAreas(fx0 + g, fy0 + g, fx1 - g, fy1 - g, tx0, ty0);
  } else if (style === 'strip') {
    R(fx0, fy0, fx1, fy1, MED);
    const w = fx1 - fx0, ty0 = fy1 - STRIP_ROWS.length * ROW;
    L(fx0, ty0, fx1, ty0, MED);
    table(fx0, ty0, w, STRIP_ROWS.map((row) => row.map(([key, s]) => [key, s * w])), ROW, 3);
    areas.push([fx0, fy0, fx1, ty0]);
  } else if (style === 'column') {
    R(fx0, fy0, fx1, fy1, MED);
    const cx0 = fx1 - COL_W, ty0 = fy1 - COL_ROW_H.reduce((a, b) => a + b, 0);
    L(cx0, fy0, cx0, fy1, MED);
    L(cx0, ty0, fx1, ty0, MED);
    caption(cx0, fy0, t('sld.tb.notes'));
    table(cx0, ty0, COL_W, COL_ROWS.map((row) => row.map(([key, s]) => [key, s * COL_W])), COL_ROW_H, 2.5);
    areas.push([fx0, fy0, cx0, fy1]);
  } else if (style === 'minimal') {
    // Corner marks only; open title block with a heavier top rule.
    const c = 10;
    for (const [x, y, sx, sy] of [[fx0, fy0, 1, 1], [fx1, fy0, -1, 1], [fx1, fy1, -1, -1], [fx0, fy1, 1, -1]]) {
      L(x, y, x + sx * c, y, MED); L(x, y, x, y + sy * c, MED);
    }
    const [tx0, ty0] = stdBlock(fx0, fx1, fy1, MED, false);
    lines.find((l) => l[1] === ty0 && l[3] === ty0)[4] = MED;
    cornerAreas(fx0, fy0, fx1, fy1, tx0, ty0);
  } else if (style === 'stamp') {
    // Thick frame; stamp / signature and approval boxes above the title block.
    R(fx0, fy0, fx1, fy1, THICK);
    const [tx0, ty0] = stdBlock(fx0, fx1, fy1, THICK);
    const sy0 = ty0 - 30, xm = (tx0 + fx1) / 2;
    R(tx0, sy0, fx1, ty0, THICK);
    L(xm, sy0, xm, ty0);
    caption(tx0, sy0, t('sld.tb.stamp'));
    caption(xm, sy0, t('sld.tb.approval'));
    cornerAreas(fx0, fy0, fx1, fy1, tx0, sy0);
  }
  return { lines, rects, texts, areas, W, H, fx0, fy0, fx1, fy1, style };
}

// ---- fitting the drawing onto the sheet --------------------------------------
// → { frame, bbox, k, map(x,y) → [sheetX, sheetY] }
export function sheetLayout(doc) {
  const frame = framePrims(doc.sheet);
  const bbox = drawingBBox(doc);
  const M = 5;
  const areas = frame.areas.map(([a, b, c, d]) => [a + M, b + M, c - M, d - M])
    .filter(([a, b, c, d]) => c - a > 20 && d - b > 20);
  let k = 1, area = areas[0];
  if (bbox) {
    const bw = Math.max(1, bbox[2] - bbox[0]), bh = Math.max(1, bbox[3] - bbox[1]);
    let bestK = -1, bestArea = -1;
    for (const a of areas) {
      const kk = Math.min(1, (a[2] - a[0]) / bw, (a[3] - a[1]) / bh);
      const size = (a[2] - a[0]) * (a[3] - a[1]);
      if (kk > bestK + 1e-9 || (Math.abs(kk - bestK) < 1e-9 && size > bestArea)) { bestK = kk; bestArea = size; area = a; }
    }
    k = bestK;
  }
  const bw = bbox ? (bbox[2] - bbox[0]) * k : 0, bh = bbox ? (bbox[3] - bbox[1]) * k : 0;
  const ox = area[0] + ((area[2] - area[0]) - bw) / 2;
  const oy = area[1] + ((area[3] - area[1]) - bh) / 2;
  const bx = bbox ? bbox[0] : 0, by = bbox ? bbox[1] : 0;
  return {
    frame, bbox, k, area,
    tx: ox - bx * k, ty: oy - by * k,                  // sheet = world * k + (tx, ty)
    map: (x, y) => [ox + (x - bx) * k, oy + (y - by) * k],
  };
}
