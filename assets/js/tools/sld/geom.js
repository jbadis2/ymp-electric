// Geometry shared by the screen renderer and the DXF writer, so both always
// agree on where every port, wire and label sits.
import { SYMBOLS, symGeom } from './symbols.js?v=__BUILD__';
import { routeWithTraffic, addTraffic } from './router.js?v=__BUILD__';

export const GRID = 5;
export const snap = (v, g = GRID) => Math.round(v / g) * g;

export function rotPt(x, y, rot) {
  switch (((rot % 360) + 360) % 360) {
    case 90: return [-y, x];
    case 180: return [-x, -y];
    case 270: return [y, -x];
    default: return [x, y];
  }
}

const DIRV = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
export function rotDir(d, rot) {
  if (!d) return null;
  const [x, y] = rotPt(DIRV[d][0], DIRV[d][1], rot);
  if (Math.round(x) === 1) return 'right';
  if (Math.round(x) === -1) return 'left';
  return Math.round(y) === 1 ? 'down' : 'up';
}

export function portWorld(el, portId) {
  const g = symGeom(el.type, el.params);
  if (!g) return null;
  const p = g.ports.find((q) => q.id === portId);
  if (!p) return null;
  const [x, y] = rotPt(p.x, p.y, el.rot || 0);
  return { x: el.x + x, y: el.y + y, d: rotDir(p.d, el.rot || 0) };
}

export function bboxWorld(el) {
  if (el.type === 'box') return [el.x, el.y, el.x + el.w, el.y + el.h];
  if (el.type === 'text') {
    const lines = (el.text || '').split('\n');
    const w = Math.max(4, ...lines.map((l) => l.length * el.h * 0.62));
    return [el.x, el.y, el.x + w, el.y + lines.length * el.h * 1.6];
  }
  const [a, b, c, d] = symGeom(el.type, el.params).bbox;
  const p1 = rotPt(a, b, el.rot || 0);
  const p2 = rotPt(c, d, el.rot || 0);
  return [
    el.x + Math.min(p1[0], p2[0]), el.y + Math.min(p1[1], p2[1]),
    el.x + Math.max(p1[0], p2[0]), el.y + Math.max(p1[1], p2[1]),
  ];
}

// ---- Element labels (tag + up to 4 description lines) ---------------------
export const LABEL = { tagH: 3.5, descH: 2.5, pitch: 4, maxDesc: 4 };

export function labelLines(el) {
  const desc = (el.desc || '').split('\n').slice(0, LABEL.maxDesc);
  const out = [];
  if (el.tag) out.push({ s: el.tag, h: LABEL.tagH, attr: 'TAG' });
  desc.forEach((s, i) => { if (s.trim() !== '' || i < desc.length - 1) out.push({ s, h: LABEL.descH, attr: 'D' + (i + 1) }); });
  return out;
}

function defaultLabelAnchor(el, n) {
  const [x0, y0, x1] = bboxWorld(el);
  const rot = ((el.rot || 0) % 360 + 360) % 360;
  if (rot === 90 || rot === 270) {
    return { x: x0, y: y0 - 2 - (LABEL.tagH + LABEL.pitch * Math.max(0, n - 1)) };
  }
  return { x: x1 + 2, y: y0 + 1 };
}

// Returns [{x, y(baseline), h, s, attr}] in sheet coordinates.
export function labelLayout(el) {
  const sym = SYMBOLS[el.type];
  if (!sym || sym.noLabel) return [];
  const lines = labelLines(el);
  const a = defaultLabelAnchor(el, lines.length);
  const ox = el.labelOffset ? el.labelOffset.dx : 0;
  const oy = el.labelOffset ? el.labelOffset.dy : 0;
  return lines.map((ln, i) => ({ ...ln, x: a.x + ox, y: a.y + LABEL.tagH + LABEL.pitch * i + oy }));
}

// ---- Wires ------------------------------------------------------------------
// Obstacles for the router: every symbol's box; a node is a single point and a
// busbar is its bar line (wires reach them at right angles, never across).
// Memoised on a signature of the element positions.
let obsMemo = { sig: null, obstacles: [] };
export function routingObstacles(doc) {
  const syms = doc.elements.filter((e) => SYMBOLS[e.type]);
  const sig = syms.map((e) => `${e.id}:${e.type}:${e.x}:${e.y}:${e.rot || 0}:${e.params ? JSON.stringify(e.params) : ''}`).join('|');
  if (sig !== obsMemo.sig) {
    obsMemo = {
      sig,
      obstacles: syms.map((e) => {
        if (e.type === 'node') return { x0: e.x, y0: e.y, x1: e.x, y1: e.y };
        if (e.type === 'busbar' || e.type === 'pe_bar') {
          const [l, , r] = symGeom(e.type, e.params).bbox;
          const [ax, ay] = rotPt(l, 0, e.rot || 0), [bx, by] = rotPt(r, 0, e.rot || 0);
          return { x0: e.x + Math.min(ax, bx), y0: e.y + Math.min(ay, by), x1: e.x + Math.max(ax, bx), y1: e.y + Math.max(ay, by) };
        }
        const [x0, y0, x1, y1] = bboxWorld(e);
        return { x0, y0, x1, y1 };
      }),
    };
  }
  return obsMemo;
}

// Route every wire, avoiding symbols and wires of other circuits, and find the
// junction dots where wires of the same circuit split. Memoised per drawing state.
let netMemo = { sig: null, paths: new Map(), dots: [] };
export function routeAll(doc) {
  const { sig: osig, obstacles } = routingObstacles(doc);
  const sig = osig + '#' + doc.wires.map((w) => `${w.id}:${w.a.el}.${w.a.port}:${w.b.el}.${w.b.port}`).join('|');
  if (sig === netMemo.sig) return netMemo;

  // Circuits (nets): wires that share a terminal, a node or a busbar.
  const byId = new Map(doc.elements.map((e) => [e.id, e]));
  const endKey = (end) => {
    const el = byId.get(end.el);
    return el && (el.type === 'node' || el.type === 'busbar' || el.type === 'pe_bar') ? end.el : `${end.el}.${end.port}`;
  };
  const parent = new Map();
  const find = (k) => { while (parent.get(k) !== k) { parent.set(k, parent.get(parent.get(k))); k = parent.get(k); } return k; };
  const add = (k) => { if (!parent.has(k)) parent.set(k, k); };
  for (const w of doc.wires) { const a = endKey(w.a), b = endKey(w.b); add(a); add(b); parent.set(find(a), find(b)); }

  const occ = { edges: new Map(), corners: new Map(), points: new Map() };
  const paths = new Map();
  for (const w of doc.wires) {
    const ea = byId.get(w.a.el), eb = byId.get(w.b.el);
    const pa = ea && portWorld(ea, w.a.port), pb = eb && portWorld(eb, w.b.port);
    if (!pa || !pb) continue;
    const net = find(endKey(w.a));
    const pts = routeWithTraffic(pa, pb, obstacles, occ, net);
    addTraffic(occ, pts, net);
    paths.set(w.id, pts);
  }

  // Junction dots: where two wires leaving the same terminal part ways.
  const dots = new Map();
  const ends = new Map();
  for (const w of doc.wires) {
    const pts = paths.get(w.id);
    if (!pts) continue;
    for (const [end, seq] of [[w.a, pts], [w.b, [...pts].reverse()]]) {
      const el = byId.get(end.el);
      if (!el || el.type === 'node') continue;           // a node already has its dot
      const k = `${end.el}.${end.port}`;
      if (!ends.has(k)) ends.set(k, []);
      ends.get(k).push(seq);
    }
  }
  const cells = (seq) => {                               // densify to grid points
    const out = [];
    for (let i = 0; i < seq.length - 1; i++) {
      const [x1, y1] = seq[i], [x2, y2] = seq[i + 1];
      const n = Math.round(Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1)) / 2.5);
      for (let j = 0; j < n; j++) out.push([x1 + ((x2 - x1) * j) / n, y1 + ((y2 - y1) * j) / n]);
    }
    out.push(seq[seq.length - 1]);
    return out;
  };
  for (const list of ends.values()) {
    if (list.length < 2) continue;
    const dense = list.map(cells);
    for (let i = 0; i < dense.length; i++) {
      for (let j = i + 1; j < dense.length; j++) {
        let m = 0;
        while (m < dense[i].length && m < dense[j].length && Math.abs(dense[i][m][0] - dense[j][m][0]) < 1e-6 && Math.abs(dense[i][m][1] - dense[j][m][1]) < 1e-6) m++;
        const p = dense[i][Math.max(0, m - 1)];
        dots.set(`${p[0]}:${p[1]}`, p);
      }
    }
  }
  netMemo = { sig, paths, dots: [...dots.values()] };
  return netMemo;
}

export function wireGeom(doc, w) {
  const pts = routeAll(doc).paths.get(w.id);
  return pts ? { pts, axis: null } : null;
}

export const junctionDots = (doc) => routeAll(doc).dots;

// Union of everything that will be printed (symbols, labels, wires, texts).
export function drawingBBox(doc) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (ax, ay, bx = ax, by = ay) => {
    x0 = Math.min(x0, ax, bx); y0 = Math.min(y0, ay, by); x1 = Math.max(x1, ax, bx); y1 = Math.max(y1, ay, by);
  };
  const textBox = (t) => {
    const w = String(t.s).length * t.h * 0.62;
    const left = t.align === 'center' ? t.x - w / 2 : t.align === 'right' ? t.x - w : t.x;
    add(left, t.y - t.h, left + w, t.y + t.h * 0.3);
  };
  for (const el of doc.elements) {
    const b = bboxWorld(el);
    add(b[0], b[1], b[2], b[3]);
    if (SYMBOLS[el.type]) labelLayout(el).forEach(textBox);
  }
  for (const w of doc.wires) {
    const g = wireGeom(doc, w);
    if (!g) continue;
    g.pts.forEach(([x, y]) => add(x, y));
    const lbl = wireLabelLayout(g.pts, w);
    if (lbl) textBox(lbl);
    const t = wireTicks(g.pts, w);
    if (t && t.text) textBox(t.text);
  }
  return Number.isFinite(x0) ? [x0, y0, x1, y1] : null;
}

export const WIRE_LABEL_H = 2.5;

const fmtNum = (v) => String(v).trim().replace('.', ',');

// Cable text, e.g. "NYY 5×16 mm² · 24 m · προς Π1".
export function wireText(w) {
  const parts = [];
  const core = [];
  if (w.cable) core.push(w.cable.trim());
  const n = parseInt(w.cores, 10);
  const size = (w.size || '').toString().trim();
  if (size) core.push((n > 0 ? `${n}×` : '') + `${fmtNum(size)} mm²`);
  if (core.length) parts.push(core.join(' '));
  if ((w.length || '').toString().trim()) parts.push(`${fmtNum(w.length)} m`);
  if (w.label && w.label.trim()) parts.push(w.label.trim());
  return parts.join(' · ');
}

// Middle of the longest segment: where ticks and the cable text go.
function anchorSegment(pts) {
  let best = 0, bl = -1;
  for (let i = 0; i < pts.length - 1; i++) {
    const l = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    if (l > bl) { bl = l; best = i; }
  }
  const [p, q] = [pts[best], pts[best + 1]];
  return { mx: (p[0] + q[0]) / 2, my: (p[1] + q[1]) / 2, horiz: Math.abs(q[1] - p[1]) < 1e-6 };
}

// Conductor marks: n short oblique strokes across the line (IEC 60617 style).
// Above 5 conductors: one stroke and the number next to it.
// → { lines: [[x1,y1,x2,y2]], text: {x,y,h,s,align} | null }
export function wireTicks(pts, w) {
  const n = parseInt(w.cores, 10);
  if (!(n > 0) || w.ticks === false || pts.length < 2) return null;
  const { mx, my, horiz } = anchorSegment(pts);
  const count = n > 5 ? 1 : n;
  const gap = 1.2, a = 0.9, b = 1.6;
  const lines = [];
  for (let i = 0; i < count; i++) {
    const o = (i - (count - 1) / 2) * gap;
    lines.push(horiz
      ? [mx + o - a, my + b, mx + o + a, my - b]
      : [mx - b, my + o + a, mx + b, my + o - a]);
  }
  const text = n > 5
    ? (horiz ? { x: mx + 1.6, y: my + 3.6, h: 2, s: String(n), align: 'left' } : { x: mx + 2.2, y: my + 3.2, h: 2, s: String(n), align: 'left' })
    : null;
  return { lines, text };
}

// Cable text: above a horizontal line / right of a vertical one, clear of the ticks.
export function wireLabelLayout(pts, w) {
  const s = wireText(w);
  if (!s || pts.length < 2) return null;
  const { mx, my, horiz } = anchorSegment(pts);
  const ox = w.labelOffset ? w.labelOffset.dx : 0;
  const oy = w.labelOffset ? w.labelOffset.dy : 0;
  return horiz
    ? { x: mx + ox, y: my - 2.6 + oy, h: WIRE_LABEL_H, s, align: 'center' }
    : { x: mx + 2.8 + ox, y: my + 1 + oy, h: WIRE_LABEL_H, s, align: 'left' };
}
