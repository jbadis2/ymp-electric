// SVG rendering of the drawing. One code path for the editor ("pretty" view),
// the CAD preview and the standalone SVG export.
// No inline style attributes anywhere (Content-Security-Policy friendly):
// colours come from CSS classes such as .cat-pv, .k-dc, .thick.
import { SYMBOLS, symGeom } from './symbols.js?v=__BUILD__';
import { sheetLayout, sheetDims } from './sheet.js?v=__BUILD__';
import { labelLayout, wireGeom, wireLabelLayout, wireTicks, bboxWorld, junctionDots } from './geom.js?v=__BUILD__';

// AutoCAD text height = capital-letter height. Arial capitals are ~0.716 em,
// so this keeps on-screen text the same size as in the DXF.
const EM = 1 / 0.716;

export const esc = (s) => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const n = (v) => +(+v).toFixed(3);
const ptsAttr = (pts) => pts.map((p) => n(p[0]) + ',' + n(p[1])).join(' ');

const ANCHOR = { left: 'start', center: 'middle', right: 'end' };
const BASE = { baseline: 'alphabetic', middle: 'central', top: 'text-before-edge' };

export function textSVG(t, cls = 'fill', extra = '') {
  return `<text class="${cls}" x="${n(t.x)}" y="${n(t.y)}" font-size="${n(t.h * EM)}" text-anchor="${ANCHOR[t.align || 'left']}" dominant-baseline="${BASE[t.valign || 'baseline']}"${extra}>${esc(t.s)}</text>`;
}

// rot: symbol rotation, used to keep text upright.
export function primSVG(p, rot = 0) {
  if (p.upright && rot) return `<g transform="rotate(${-rot} ${n(p.x)} ${n(p.y)})">${primSVG(p, 0)}</g>`;
  const cls = [p.dashed ? 'dash' : '', p.width ? 'thick' : ''].filter(Boolean).join(' ');
  const c = cls ? ` class="${cls}"` : '';
  switch (p.t) {
    case 'line': return `<line x1="${n(p.x1)}" y1="${n(p.y1)}" x2="${n(p.x2)}" y2="${n(p.y2)}"${c}/>`;
    case 'pline': return `<${p.closed ? 'polygon' : 'polyline'} points="${ptsAttr(p.pts)}"${c}/>`;
    case 'circle': return `<circle cx="${n(p.cx)}" cy="${n(p.cy)}" r="${n(p.r)}"/>`;
    case 'dot': return `<circle class="fill" cx="${n(p.cx)}" cy="${n(p.cy)}" r="${n(p.r)}"/>`;
    case 'solid': return `<polygon class="fill" points="${ptsAttr(p.pts)}"/>`;
    case 'text': return textSVG(p);
    default: return '';
  }
}

export function symbolInnerSVG(type, params, rot = 0) {
  const g = symGeom(type, params);
  return g ? g.prims.map((p) => primSVG(p, rot)).join('') : '';
}

function elementSVG(el, opt) {
  const sel = opt.selected ? ' sel' : '';
  if (el.type === 'box') {
    const r = `x="${n(el.x)}" y="${n(el.y)}" width="${n(el.w)}" height="${n(el.h)}"`;
    let s = `<g class="el box${sel}" data-el="${el.id}">`;
    if (!opt.cad) s += `<rect class="boxfill" ${r}/>`;
    s += `<rect class="boxline" ${r}/>`;
    if (opt.ui) s += `<rect class="boxhit" ${r}/>`;
    if (el.text) s += textSVG({ x: el.x + 2, y: el.y + 4.5, h: 2.5, s: el.text });
    if (opt.ui && opt.selected) s += `<rect class="resize" data-resize="${el.id}" x="${n(el.x + el.w - 1.5)}" y="${n(el.y + el.h - 1.5)}" width="3" height="3"/>`;
    return s + '</g>';
  }
  if (el.type === 'text') {
    const lines = (el.text || '').split('\n');
    let s = `<g class="el txt${sel}" data-el="${el.id}">`;
    if (opt.ui) {
      const b = bboxWorld(el);
      s += `<rect class="hit" x="${n(b[0])}" y="${n(b[1])}" width="${n(b[2] - b[0])}" height="${n(b[3] - b[1])}"/>`;
    }
    lines.forEach((ln, i) => { s += textSVG({ x: el.x, y: el.y + el.h + i * el.h * 1.6, h: el.h, s: ln }); });
    return s + '</g>';
  }
  const sym = SYMBOLS[el.type];
  const g = symGeom(el.type, el.params);
  if (!sym || !g) return '';
  const [x0, y0, x1, y1] = g.bbox;
  const rot = el.rot || 0;
  let s = `<g class="el sym cat-${sym.cat}${sel}" data-el="${el.id}" transform="translate(${n(el.x)} ${n(el.y)}) rotate(${rot})">`;
  if (opt.ui && opt.selected) {
    s += `<rect class="selbox" x="${n(x0 - 1.5)}" y="${n(y0 - 1.5)}" width="${n(x1 - x0 + 3)}" height="${n(y1 - y0 + 3)}" rx="1"/>`;
  }
  if (opt.ui) s += `<rect class="hit" x="${n(x0 - 1)}" y="${n(y0 - 1)}" width="${n(x1 - x0 + 2)}" height="${n(y1 - y0 + 2)}"/>`;
  s += '<g class="geo">' + g.prims.map((p) => primSVG(p, rot)).join('') + '</g>';
  if (opt.ui) {
    for (const p of g.ports) {
      const busy = opt.busyPorts && opt.busyPorts.has(el.id + ':' + p.id) ? ' busy' : '';
      s += `<circle class="port${busy}" data-port="${el.id}:${p.id}" cx="${n(p.x)}" cy="${n(p.y)}" r="1.3"/>`;
    }
  }
  return s + '</g>';
}

function labelSVG(el, opt) {
  const lay = labelLayout(el);
  if (!lay.length) return '';
  const cls = opt.selected ? 'slbl sel' : 'slbl';
  return `<g class="${cls}" data-label="el:${el.id}">` + lay.map((t) => textSVG(t, t.attr === 'TAG' ? 'fill tag' : 'fill')).join('') + '</g>';
}

function wireSVG(doc, w, opt) {
  const g = wireGeom(doc, w);
  if (!g) return { line: '', extra: '' };
  const pts = ptsAttr(g.pts);
  const sel = opt.selected ? ' sel' : '';
  let line = `<g class="wire k-${w.kind}${sel}" data-wire="${w.id}">`;
  if (opt.ui) line += `<polyline class="whit" points="${pts}"/>`;
  line += `<polyline class="wl" points="${pts}"/>`;
  const ticks = wireTicks(g.pts, w);
  if (ticks) {
    line += ticks.lines.map((l) => `<line class="tick" x1="${n(l[0])}" y1="${n(l[1])}" x2="${n(l[2])}" y2="${n(l[3])}"/>`).join('');
  }
  line += '</g>';
  let extra = '';
  if (ticks && ticks.text) extra += `<g class="slbl wlbl${sel}">${textSVG(ticks.text)}</g>`;
  const lbl = wireLabelLayout(g.pts, w);
  if (lbl) extra += `<g class="slbl wlbl${sel}" data-label="wire:${w.id}">${textSVG(lbl)}</g>`;
  return { line, extra };
}

// The drawing itself (no sheet): boxes, wires, symbols, labels.
// opt: { cad, ui, selection:{kind,id} }
export function renderDrawing(doc, opt) {
  const sel = opt.selection;
  const isSel = (kind, id) => !!sel && (sel.kind === 'multi'
    ? (kind === 'el' ? sel.els : sel.wires).includes(id)
    : sel.kind === kind && sel.id === id);
  const busy = new Set();
  doc.wires.forEach((w) => { busy.add(w.a.el + ':' + w.a.port); busy.add(w.b.el + ':' + w.b.port); });

  let s = '';
  const boxes = doc.elements.filter((e) => e.type === 'box');
  const others = doc.elements.filter((e) => e.type !== 'box');
  s += boxes.map((e) => elementSVG(e, { ...opt, selected: isSel('el', e.id) })).join('');
  let extras = '';
  for (const w of doc.wires) {
    const r = wireSVG(doc, w, { ...opt, selected: isSel('wire', w.id) });
    s += r.line;
    extras += r.extra;
  }
  s += junctionDots(doc).map(([x, y]) => `<circle class="jdot" cx="${n(x)}" cy="${n(y)}" r="0.9"/>`).join('');
  s += others.map((e) => elementSVG(e, { ...opt, selected: isSel('el', e.id), busyPorts: busy })).join('');
  s += others.map((e) => labelSVG(e, { selected: isSel('el', e.id) })).join('');
  s += extras;
  return { svg: s };
}

// Pen classes for the frame: 0.5 and 0.7 mm (thin lines need none).
const pen = (w) => (w >= 0.6 ? ' class="w7"' : w >= 0.4 ? ' class="w5"' : '');
const lineSVG = (l) => `<line${pen(l[4])} x1="${n(l[0])}" y1="${n(l[1])}" x2="${n(l[2])}" y2="${n(l[3])}"/>`;
const rectSVG = (r) => `<rect${pen(r[4])} x="${n(r[0])}" y="${n(r[1])}" width="${n(r[2] - r[0])}" height="${n(r[3] - r[1])}"/>`;

// The printable sheet: paper, frame, title block and the drawing
// fitted inside. Same content as the DXF.
export function renderSheet(doc) {
  const lay = sheetLayout(doc);
  const { frame } = lay;
  let s = `<rect class="paper" x="0" y="0" width="${frame.W}" height="${frame.H}"/>`;
  s += '<g class="frame">' + frame.rects.map(rectSVG).join('') + frame.lines.map(lineSVG).join('');
  s += frame.texts.filter((t) => t.s).map((t) => textSVG(t)).join('') + '</g>';
  const body = renderDrawing(doc, { cad: true, ui: false }).svg;
  s += `<g class="drawing" transform="translate(${n(lay.tx)} ${n(lay.ty)}) scale(${+lay.k.toFixed(5)})">${body}</g>`;
  return { svg: s, W: frame.W, H: frame.H, k: lay.k };
}

// Editor background grid, covering the visible world rectangle.
export function gridSVG(x0, y0, x1, y1) {
  const g = 5;
  const a = Math.floor(x0 / g) * g - g, b = Math.floor(y0 / g) * g - g;
  return `<rect class="gridfill" x="${n(a)}" y="${n(b)}" width="${n(x1 - a + 2 * g)}" height="${n(y1 - b + 2 * g)}"/>`;
}

export function ghostSVG(type, params, x, y, rot) {
  if (!SYMBOLS[type]) return '';
  return `<g class="ghost" transform="translate(${n(x)} ${n(y)}) rotate(${rot || 0})"><g class="geo">${symbolInnerSVG(type, params, rot || 0)}</g></g>`;
}

export function exportSVG(doc) {
  const { svg, W, H } = renderSheet(doc);
  const css = '.paper{fill:#fff}.frame rect{fill:none;stroke:#000;stroke-width:.25;stroke-linejoin:miter}.frame .w5{stroke-width:.5}.frame .w7{stroke-width:.7}.frame line,.geo *,.boxline,.wl,.tick{fill:none;stroke:#000;stroke-width:.25;stroke-linecap:round;stroke-linejoin:round}'
    + '.fill,.geo .fill,.geo text{fill:#000;stroke:none}text{font-family:Arial,Helvetica,sans-serif}.dash,.boxline{stroke-dasharray:2 1}'
    + '.geo .thick{stroke-width:.7}.boxfill{display:none}.boxline{stroke-dasharray:4 1 .5 1}.k-sig .wl{stroke-dasharray:2 1}.jdot{fill:#000}';
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${W}mm" height="${H}mm" viewBox="0 0 ${W} ${H}"><style>${css}</style>${svg}</svg>\n`;
}

export { sheetDims };
