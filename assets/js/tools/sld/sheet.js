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

const TB_W = 180, ROW = 8;
// Rows of [fieldKey, width].
const TB_ROWS = [
  [['project', 180]],
  [['location', 180]],
  [['title', 180]],
  [['author', 90], ['date', 90]],
  [['drawingNo', 60], ['rev', 30], ['scale', 45], ['sheetNo', 45]],
];

// Returns { lines: [[x1,y1,x2,y2]], texts: [{x,y,h,s,align,field?}] } in sheet mm.
export function framePrims(sheet) {
  const [W, H] = sheetDims(sheet);
  const left = 20, m = 10;
  const fx0 = left, fy0 = m, fx1 = W - m, fy1 = H - m;
  const lines = [
    [fx0, fy0, fx1, fy0], [fx1, fy0, fx1, fy1], [fx1, fy1, fx0, fy1], [fx0, fy1, fx0, fy0],
  ];
  const texts = [];
  const tbH = TB_ROWS.length * ROW;
  const tx0 = fx1 - TB_W, ty0 = fy1 - tbH;
  lines.push([tx0, ty0, fx1, ty0], [tx0, ty0, tx0, fy1]);
  const t = sheet.titleBlock || {};
  TB_ROWS.forEach((row, r) => {
    const y = ty0 + r * ROW;
    if (r > 0) lines.push([tx0, y, fx1, y]);
    let x = tx0;
    row.forEach(([key, w], c) => {
      if (c > 0) lines.push([x, y, x, y + ROW]);
      texts.push({ x: x + 1, y: y + 2.4, h: 1.6, s: tbCaption(key), align: 'left' });
      texts.push({ x: x + 2, y: y + 6.7, h: 3, s: t[key] || '', align: 'left', field: key });
      x += w;
    });
  });
  return { lines, texts, W, H, fx0, fy0, fx1, fy1, tx0, ty0 };
}

// ---- fitting the drawing onto the sheet --------------------------------------
// → { frame, bbox, k, map(x,y) → [sheetX, sheetY] }
export function sheetLayout(doc) {
  const frame = framePrims(doc.sheet);
  const bbox = drawingBBox(doc);
  const M = 5;
  const reservedH = frame.fy1 - frame.ty0;
  const areas = [
    [frame.fx0 + M, frame.fy0 + M, frame.fx1 - M, frame.fy1 - reservedH - M],   // above the title block
    [frame.fx0 + M, frame.fy0 + M, frame.tx0 - M, frame.fy1 - M],             // left of it
  ].filter(([a, b, c, d]) => c - a > 20 && d - b > 20);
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
