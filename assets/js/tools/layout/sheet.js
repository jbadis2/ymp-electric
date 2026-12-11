/**
 * PV Layout — a vector project sheet in millimetres with the layout at a
 * standard scale, a north arrow, a scale bar, geometry sources and project data.
 */
import { lonLatToMerc, mercToLonLat } from './geo.js?v=__BUILD__';
import { geographicRoads } from './roads.js?v=__BUILD__';
import { acCableShape, trenchCableLanes } from './cable-graphics.js?v=__BUILD__';

export const PAPER = { A4: [297, 210], A3: [420, 297] };
const RATIOS = [100, 200, 250, 500, 750, 1000, 1250, 1500, 2000, 2500, 3000, 4000, 5000, 7500, 10000, 15000, 20000, 25000, 50000, 100000];
const INK = '#151815', GREY = '#5d655d', LINE = '#9aa39a', LIME = '#c8f03c', GREEN = '#4d7c0f';
const PV = '#21427b', PV_FRAME = '#d0d8e4', PV_CELL = '#96b8ec';   // the map's glass, frame and cell colours
const ROAD = '#536069', ROAD_EDGE = '#cbd4ce', ROAD_DASH = '#edf2ea', ROAD_MARGIN = '#e1e9c2';
const CABLE = {
  trenches: { colour: '#993f16', width: 0.75, dash: '1.8 0.95' },
  dc: { colour: '#865b15', width: 0.33 },
  ac: { colour: '#7545aa', width: 0.38 },
};
const SANS = 'Commissioner, Arial, sans-serif', MONO = "'JetBrains Mono', Consolas, monospace";

const esc = (s) => String(s ?? '').replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
const r2 = (v) => String(Math.round(v * 100) / 100);
const text = (x, y, s, o = {}) => `<text x="${r2(x)}" y="${r2(y)}" font-family="${o.mono ? MONO : SANS}" font-size="${r2(o.fs)}"`
  + `${o.bold ? ' font-weight="700"' : ''}${o.anchor ? ` text-anchor="${o.anchor}"` : ''} fill="${o.fill || INK}"`
  + `${o.halo ? ' stroke="#fff" stroke-width="0.7" paint-order="stroke" stroke-linejoin="round"' : ''}>${esc(s)}</text>`;
const cableStroke = (path, { colour, width, dash }) =>
  `<path d="${path}" fill="none" stroke="${colour}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`;
const inverterMark = (x, y, colour) =>
  `<rect x="${r2(x - 1.25)}" y="${r2(y - 0.9)}" width="2.5" height="1.8" rx="0.22" fill="#fff" stroke="${esc(colour)}" stroke-width="0.42"/>`;
const outletMark = (x, y) => `<rect x="${r2(x - 1.65)}" y="${r2(y - 1.5)}" width="3.3" height="3" rx="0.25" fill="#fff" stroke="${CABLE.ac.colour}" stroke-width="0.42"/>`;

/** Shorten a string to fit about `mm` millimetres at font size fs. */
const fit = (s, mm, fs, mono) => {
  const per = fs * (mono ? 0.6 : 0.52);
  const n = Math.max(3, Math.floor(mm / per));
  s = String(s ?? '');
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
};

function wrap(s, width, size) {
  const limit = width / size;
  const lines = [];
  let rest = s.trim().replace(/\s+/g, ' ');
  while (rest) {
    let used = 0, end = 0, space = 0;
    for (; end < rest.length; end++) {
      const ch = rest[end];
      // Use conservative widths for Greek and Latin text, with extra room for wide glyphs.
      used += ch === ' ' ? 0.35 : /[MWΩΘ@%&]|[^\u0020-\u03ff\u1f00-\u1fff]/.test(ch) ? 1.08 : 0.76;
      if (used > limit) break;
      if (ch === ' ') space = end;
    }
    const split = end < rest.length && space ? space : Math.max(1, end);
    lines.push(rest.slice(0, split).trimEnd());
    rest = rest.slice(split).trimStart();
  }
  return lines;
}

function niceLen(m) {
  const p = 10 ** Math.floor(Math.log10(m));
  return [5, 2, 1].map((k) => k * p).find((v) => v <= m) || p;
}

function mergeBounds(boxes) {
  if (!boxes.length) return null;
  const bounds = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [w, s, e, n] of boxes) {
    bounds[0] = Math.min(bounds[0], w); bounds[1] = Math.min(bounds[1], s);
    bounds[2] = Math.max(bounds[2], e); bounds[3] = Math.max(bounds[3], n);
  }
  return bounds;
}

function intersectBounds(a, b) {
  const w = Math.max(a[0], b[0]), s = Math.max(a[1], b[1]);
  const e = Math.min(a[2], b[2]), n = Math.min(a[3], b[3]);
  return w < e && s < n ? [w, s, e, n] : null;
}

function projectBounds(sites, viewport, workArea) {
  const boxes = sites.map((ring) => mergeBounds(ring.map(([lon, lat]) => {
    const [x, y] = lonLatToMerc(lon, lat);
    return [x, y, x, y];
  })));
  const sitesIn = (box) => box && mergeBounds(boxes.map((site) => intersectBounds(site, box)).filter(Boolean));
  const visible = viewport && workArea ? intersectBounds(viewport, workArea) : viewport;
  return sitesIn(visible) || sitesIn(workArea) || workArea || mergeBounds(boxes);
}

/**
 * @param {object} d
 *   size 'A4'|'A3', orient 'landscape'|'portrait'
 *   viewport and workArea (optional Mercator bounds: west, south, east, north)
 *   sites, zones [[[lon, lat]]]; roads [{ points: [[lon, lat]], width, offset }]
 *   pv [Float64Array(8) Mercator module quads]
 *   pvGroups [{ color, modules: [Mercator module quads] }] (optional inverter colors)
 *   electrical visible inverters, AC outlet, trench centrelines, and DC/AC cable paths in WGS84
 *   underlay [{ xy: Mercator [x, y, …], box, closed }] (optional DXF drawing, thin grey lines)
 *   tx { sub, legend, legendHead, dataHead, rows, sourcesHead, sources, sourceNote, block, scaleLbl, stamp }
 * @returns {{ svg: string, W: number, H: number, ratio: number }}
 */
export function renderSheet(d) {
  const [pa, pb] = PAPER[d.size] || PAPER.A3;
  const land = d.orient !== 'portrait';
  const W = land ? pa : pb, H = land ? pb : pa;
  const big = d.size === 'A3';
  const m = big ? 10 : 7;
  const fs = big ? 2.8 : 2.2, lh = fs * 1.55;
  let map, panel;
  if (land) {
    const S = big ? 100 : 82;
    map = { x: m, y: m, w: W - 2 * m - S, h: H - 2 * m };
    panel = { x: W - m - S, y: m, w: S, h: H - 2 * m };
  } else {
    const B = big ? 122 : 100;
    map = { x: m, y: m, w: W - 2 * m, h: H - 2 * m - B };
    panel = { x: m, y: H - m - B, w: W - 2 * m, h: B };
  }
  const o = [];

  /* ── scale and the map window ───────────────────────────────────────── */
  const [minX, minY, maxX, maxY] = projectBounds(d.sites, d.viewport, d.workArea);
  const centreX = (minX + maxX) / 2, centreY = (minY + maxY) / 2;
  const [, lat] = mercToLonLat(centreX, centreY);
  const k = Math.cos((lat * Math.PI) / 180);
  const need = Math.max(((maxX - minX) * k) / (map.w * 0.84), ((maxY - minY) * k) / (map.h * 0.84), 0.05) * 1000;
  const ratio = RATIOS.find((r) => r >= need) || Math.ceil(need / 10000) * 10000;
  const M = ratio / 1000 / k;                          // Mercator metres per paper millimetre
  const X0 = centreX - (map.w / 2) * M, Y0 = centreY + (map.h / 2) * M;
  const P = (mx, my) => [map.x + (mx - X0) / M, map.y + (Y0 - my) / M];
  const pageBounds = [X0, Y0 - map.h * M, X0 + map.w * M, Y0];
  const [clipWest, clipSouth, clipEast, clipNorth] = d.workArea ? intersectBounds(pageBounds, d.workArea) : pageBounds;
  const [clipX, clipY] = P(clipWest, clipNorth), [clipRight, clipBottom] = P(clipEast, clipSouth);

  o.push(`<defs><clipPath id="lyMapClip"><rect x="${r2(clipX)}" y="${r2(clipY)}" width="${r2(clipRight - clipX)}" height="${r2(clipBottom - clipY)}"/></clipPath>`
    + '<linearGradient id="lySheetSun" x1=".2" y1="0" x2=".5" y2="1"><stop offset=".42" stop-color="#c8f03c"/><stop offset="1" stop-color="#2a63d4"/></linearGradient>'
    + '<mask id="lySheetMask"><rect width="32" height="32" fill="#fff"/><g transform="rotate(-20 16 16)" fill="#000"><rect x="-6" y="16.4" width="44" height="1.5"/><rect x="-6" y="20" width="44" height="2"/><rect x="-6" y="24.1" width="44" height="2.6"/></g></mask></defs>');
  o.push(`<rect width="${W}" height="${H}" fill="#fff"/>`);

  /* ── layout drawing ────────────────────────────────────────────────── */
  o.push('<g clip-path="url(#lyMapClip)">');
  const project = ([lon, lat]) => P(...lonLatToMerc(lon, lat));
  const paperPath = (points) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${r2(x)} ${r2(y)}`).join('');
  const linePath = (points) => paperPath(points.map(project));
  const { inverters = [], outlet, trenches = [], dc = [], ac = [], manual, bundles = [], acBundles = [] } = d.electrical || {};
  const dcPaths = manual ? bundles : dc;
  const acPaths = manual ? acBundles : ac;
  const equipment = inverters.filter(({ point }) => point);
  const cableLayers = [
    ['trenches', 'trench', trenches],
    ['dc', 'dc', dcPaths.map(({ points }) => points)],
    ['ac', 'ac', acPaths.map(({ points }) => points)],
  ].filter(([, , paths]) => paths.some((points) => points?.length >= 2));
  const ringPath = (ring) => linePath(ring) + 'Z';
  const visible = (q) => Math.min(q[0], q[2], q[4], q[6]) < clipEast && Math.max(q[0], q[2], q[4], q[6]) > clipWest
    && Math.min(q[1], q[3], q[5], q[7]) < clipNorth && Math.max(q[1], q[3], q[5], q[7]) > clipSouth;
  const coord = ([x, y]) => `${r2(x)} ${r2(y)}`;
  const mid = (a, b) => coord([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
  const edge = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  // DXF underlay (topographic drawing): thin grey lines under everything, only what is on the page
  const under = [];
  for (const { xy, box, closed } of d.underlay || []) {
    if (box[0] > clipEast || box[2] < clipWest || box[1] > clipNorth || box[3] < clipSouth) continue;
    let s = '';
    for (let i = 0; i < xy.length; i += 2) { const [x, y] = P(xy[i], xy[i + 1]); s += `${i ? 'L' : 'M'}${r2(x)} ${r2(y)}`; }
    under.push(closed ? `${s}Z` : s);
  }
  if (under.length) o.push(`<path data-layer="underlay" d="${under.join('')}" fill="none" stroke="#a7aea7" stroke-width="0.12" stroke-linejoin="round"/>`);
  for (const s of d.sites) o.push(`<path d="${ringPath(s)}" fill="rgba(200,240,60,0.10)" stroke="none"/>`);
  const roads = geographicRoads(d.roads, d.sites, d.origin);
  for (const { margin } of roads) {
    if (margin.length) o.push(`<path d="${margin.map(ringPath).join('')}" fill="${ROAD_MARGIN}"/>`);
  }
  roads.forEach(({ axis, width, body, pavement }, i) => {
    if (!body.length) return;
    const path = body.map(ringPath).join(''), mm = width * 1000 / ratio;
    o.push(`<path d="${path}" fill="${mm >= 1.6 ? ROAD_EDGE : ROAD}"/>`);
    if (mm < 1.6) return;
    const id = `lyRoadPrint${i}`;
    o.push(`<path d="${pavement.map(ringPath).join('')}" fill="${ROAD}"/>`,
      `<defs><clipPath id="${id}"><path d="${path}"/></clipPath></defs>`,
      `<path d="${linePath(axis)}" clip-path="url(#${id})" fill="none" stroke="${ROAD_DASH}" stroke-width="${r2(Math.min(0.35, Math.max(0.16, mm * 0.045)))}" stroke-dasharray="${r2(Math.max(0.75, 2500 / ratio))} ${r2(Math.max(0.55, 1800 / ratio))}" stroke-linejoin="round"/>`);
  });
  // modules as on the map: glass, aluminium frame, cell columns and the half-cut line
  const lerp = (p, q, k) => [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k];
  for (const { color = PV, modules } of d.pvGroups || [{ color: PV, modules: d.pv }]) {
    const bodies = [], seams = [], cells = [];
    let short = 0;
    for (const q of modules) {
      if (!visible(q)) continue;
      const a = P(q[0], q[1]), b = P(q[2], q[3]), c = P(q[4], q[5]), d = P(q[6], q[7]);
      bodies.push(`M${coord(a)}L${coord(b)}L${coord(c)}L${coord(d)}Z`);
      const along = edge(a, b), across = edge(b, c);
      short = Math.min(along, across);
      if (short >= 2.4 && Math.max(along, across) >= 4) {
        seams.push(along >= across ? `M${mid(a, b)}L${mid(c, d)}` : `M${mid(a, d)}L${mid(b, c)}`);
      }
      if (short >= 6) {
        for (let i = 1; i < 6; i++) {
          const [s, e] = along >= across ? [lerp(a, d, i / 6), lerp(b, c, i / 6)] : [lerp(a, b, i / 6), lerp(d, c, i / 6)];
          cells.push(`M${coord(s)}L${coord(e)}`);
        }
      }
    }
    // tiny modules: a hairline in the glass colour closes the antialiasing seams instead of a light grid
    const frame = short >= 1.2;
    if (bodies.length) o.push(`<path d="${bodies.join('')}" fill="${esc(color)}" stroke="${frame ? PV_FRAME : esc(color)}" stroke-width="${frame ? 0.1 : 0.05}" stroke-linejoin="round"/>`);
    if (cells.length) o.push(`<path d="${cells.join('')}" fill="none" stroke="${PV_CELL}" stroke-opacity="0.35" stroke-width="0.05"/>`);
    if (seams.length) o.push(`<path d="${seams.join('')}" fill="none" stroke="${PV_FRAME}" stroke-opacity="0.6" stroke-width="0.08"/>`);
  }
  for (const z0 of d.zones) o.push(`<path d="${ringPath(z0)}" fill="rgba(255,90,75,0.25)" stroke="#e5483b" stroke-width="0.35" stroke-dasharray="1.6 1"/>`);
  for (const s of d.sites) o.push(`<path d="${ringPath(s)}" fill="none" stroke="${GREEN}" stroke-width="0.5" stroke-linejoin="round"/>`);
  for (const [key, , paths] of cableLayers) {
    const path = paths.filter((points) => points?.length >= 2).map(linePath).join('');
    o.push(`<g data-layer="electrical-${key}">`);
    if (manual && (key === 'dc' || key === 'ac')) {
      o.push(cableStroke(path, { colour: '#fff', width: 0.55 }), cableStroke(path, CABLE[key]));
    } else if (key === 'dc') {
      o.push(cableStroke(path, { colour: '#fff', width: 0.55 }), cableStroke(path, CABLE.dc));
    } else if (key === 'ac') {
      for (const { inverter, points, lanes } of trenchCableLanes(ac.filter(({ points }) => points?.length >= 2))) {
        const segment = paperPath(acCableShape(points.map(project), lanes, 0.65, 2.5));
        o.push(`<g data-inverter="INV-${inverter + 1}">`, cableStroke(segment, { colour: '#fff', width: 0.55 }),
          cableStroke(segment, CABLE.ac), '</g>');
      }
    } else o.push(cableStroke(path, CABLE[key]));
    o.push('</g>');
  }
  for (const { inverter, point, color, name } of equipment) {
    const [x, y] = P(...lonLatToMerc(...point));
    o.push(inverterMark(x, y, color || INK),
      text(x + 1.9, y + 0.58, name || `INV-${inverter + 1}`, { fs: fs * 0.78, mono: true, bold: true, halo: true }));
  }
  if (outlet) {
    const [x, y] = P(...lonLatToMerc(...outlet));
    o.push(outletMark(x, y), text(x + 1.9, y + 0.58, 'AC', { fs: fs * 0.78, mono: true, bold: true, halo: true }));
  }
  o.push('</g>');
  o.push(`<rect x="${r2(map.x)}" y="${r2(map.y)}" width="${r2(map.w)}" height="${r2(map.h)}" fill="none" stroke="${INK}" stroke-width="0.35"/>`);

  // north arrow
  const na = { x: map.x + map.w - 9, y: map.y + 6 };
  o.push(`<circle cx="${r2(na.x)}" cy="${r2(na.y + 5)}" r="6.2" fill="#fff" fill-opacity="0.9" stroke="${INK}" stroke-width="0.25"/>`
    + `<path d="M${r2(na.x)} ${r2(na.y + 0.6)}L${r2(na.x + 2.6)} ${r2(na.y + 8.4)}L${r2(na.x)} ${r2(na.y + 6.6)}Z" fill="${INK}"/>`
    + `<path d="M${r2(na.x)} ${r2(na.y + 0.6)}L${r2(na.x - 2.6)} ${r2(na.y + 8.4)}L${r2(na.x)} ${r2(na.y + 6.6)}Z" fill="#fff" stroke="${INK}" stroke-width="0.25"/>`);
  o.push(text(na.x, na.y + 13.6, 'N', { fs: fs * 1.05, bold: true, anchor: 'middle', halo: true }));

  // scale bar with the ratio
  const Lm = niceLen((map.w * 0.24 * ratio) / 1000);
  const Lmm = Lm / (ratio / 1000);
  const sb = { x: map.x + 5, y: map.y + map.h - 5 };
  const lenTxt = (v) => (v >= 1000 ? `${r2(v / 1000)} km` : `${r2(v)} m`);
  o.push(`<rect x="${r2(sb.x - 2.5)}" y="${r2(sb.y - fs * 3.4)}" width="${r2(Lmm + 5 + fs * 2)}" height="${r2(fs * 3.4 + 2.5)}" rx="1" fill="#fff" fill-opacity="0.92" stroke="${LINE}" stroke-width="0.2"/>`);
  for (let i = 0; i < 4; i++) o.push(`<rect x="${r2(sb.x + (i * Lmm) / 4)}" y="${r2(sb.y - 1.6)}" width="${r2(Lmm / 4)}" height="1.2" fill="${i % 2 ? '#fff' : INK}" stroke="${INK}" stroke-width="0.2"/>`);
  o.push(text(sb.x, sb.y - 2.4, '0', { fs: fs * 0.75, mono: true, anchor: 'middle' }));
  o.push(text(sb.x + Lmm / 2, sb.y - 2.4, lenTxt(Lm / 2), { fs: fs * 0.75, mono: true, anchor: 'middle' }));
  o.push(text(sb.x + Lmm, sb.y - 2.4, lenTxt(Lm), { fs: fs * 0.75, mono: true, anchor: 'middle' }));
  const scale = `1:${d.fmtRatio ? d.fmtRatio(ratio) : ratio}`;
  o.push(text(sb.x - 1, sb.y - fs * 2.25, `${d.tx.scaleLbl} ${scale}`, { fs: fs * 0.85, bold: true }));

  /* ── panel: logo, data, legend, title block ─────────────────────────── */
  o.push(`<rect x="${r2(panel.x)}" y="${r2(panel.y)}" width="${r2(panel.w)}" height="${r2(panel.h)}" fill="none" stroke="${INK}" stroke-width="0.35"/>`);
  const pad = 3.5;
  const cols = land
    ? [{ x: panel.x, w: panel.w }]
    : [{ x: panel.x, w: panel.w * 0.3 }, { x: panel.x + panel.w * 0.3, w: panel.w * 0.36 }, { x: panel.x + panel.w * 0.66, w: panel.w * 0.34 }];
  cols.slice(1).forEach((c) => o.push(`<line x1="${r2(c.x)}" y1="${r2(panel.y)}" x2="${r2(c.x)}" y2="${r2(panel.y + panel.h)}" stroke="${INK}" stroke-width="0.25"/>`));

  const header = (c, y) => {
    const s = fs * 4.2;
    o.push(`<g transform="translate(${r2(c.x + pad)} ${r2(y)}) scale(${r2(s / 32)})"><circle cx="16" cy="16" r="11.5" fill="url(#lySheetSun)" mask="url(#lySheetMask)"/></g>`);
    const tx = c.x + pad + s + 2.6;
    o.push(`<text x="${r2(tx)}" y="${r2(y + s * 0.52)}" font-family="${SANS}" font-size="${r2(fs * 1.75)}" fill="${INK}"><tspan font-weight="800">YMP</tspan><tspan font-weight="400">electric</tspan></text>`);
    o.push(text(tx, y + s * 0.92, d.tx.sub, { fs: fs * 0.9, fill: GREY }));
    const y2 = y + s + 3;
    o.push(`<rect x="${r2(c.x + pad)}" y="${r2(y2)}" width="${r2(c.w - 2 * pad)}" height="0.9" fill="${LIME}"/>`);
    return y2 + 3;
  };
  const head = (c, y, s) => { o.push(text(c.x + pad, y + fs, s.toUpperCase(), { fs: fs * 0.8, bold: true, fill: GREEN })); return y + fs * 1.9; };
  const rows = (c, y, list) => {
    const w = c.w - 2 * pad;
    for (const [lbl, val] of list) {
      o.push(text(c.x + pad, y + fs, fit(lbl, w * 0.46, fs * 0.85), { fs: fs * 0.85, fill: GREY }));
      o.push(text(c.x + c.w - pad, y + fs, fit(val, w * 0.56, fs * 0.9, true), { fs: fs * 0.9, mono: true, bold: true, anchor: 'end' }));
      y += lh;
    }
    return y;
  };
  const legend = (c, y) => {
    const sw = fs * 2.4, h = fs * 1.2;
    const items = [
      [`<rect x="0" y="0" width="${r2(sw)}" height="${r2(h)}" fill="rgba(200,240,60,0.15)" stroke="${GREEN}" stroke-width="0.45"/>`, d.tx.legend[0]],
      [`<rect x="0" y="0" width="${r2(sw)}" height="${r2(h)}" fill="rgba(255,90,75,0.25)" stroke="#e5483b" stroke-width="0.35" stroke-dasharray="1.2 0.8"/>`, d.tx.legend[1]],
      [`<rect x="0" y="0" width="${r2(sw)}" height="${r2(h)}" fill="${PV}" stroke="${PV_FRAME}" stroke-width="0.15"/>`, d.tx.legend[2]],
    ];
    if (roads.length) items.push([`<rect width="${r2(sw)}" height="${r2(h)}" fill="${ROAD}"/>`, d.tx.road]);
    if (roads.some(({ margin }) => margin.length)) items.push([`<rect width="${r2(sw)}" height="${r2(h)}" fill="${ROAD_MARGIN}" stroke="${GREEN}" stroke-width="0.15"/>`, d.tx.roadMargin]);
    if (equipment.length && d.tx.inverter) items.push([inverterMark(sw / 2, h / 2, INK), d.tx.inverter]);
    if (outlet && d.tx.outlet) items.push([outletMark(sw / 2, h / 2), d.tx.outlet]);
    for (const [key, label] of cableLayers) {
      if (!d.tx[label]) continue;
      const sample = cableStroke(`M0 ${r2(h / 2)}L${r2(sw)} ${r2(h / 2)}`, CABLE[key]);
      items.push([sample, d.tx[label]]);
    }
    for (const [sym, lbl] of items) {
      o.push(`<g transform="translate(${r2(c.x + pad)} ${r2(y + fs * 0.1)})">${sym}</g>`);
      o.push(text(c.x + pad + sw + 2, y + fs, lbl, { fs: fs * 0.9 }));
      y += lh;
    }
    return y;
  };
  const sources = (c, y) => {
    y = head(c, y, d.tx.sourcesHead);
    const x = c.x + pad, w = c.w - 2 * pad;
    for (const [label, value] of d.tx.sources) {
      o.push(text(x, y + fs * 0.82, label, { fs: fs * 0.82, bold: true, fill: GREY }));
      y += fs * 1.1;
      for (const line of wrap(value, w, fs)) {
        o.push(text(x, y + fs, line, { fs }));
        y += fs * 1.15;
      }
      y += fs * 0.55;
    }
    for (const line of wrap(d.tx.sourceNote, w, fs * 0.84)) {
      o.push(text(x, y + fs * 0.84, line, { fs: fs * 0.84, fill: GREY }));
      y += fs * 1.04;
    }
    return y;
  };
  const block = (c, yBottom) => {
    const list = [...d.tx.block, [d.tx.scaleLbl, `${scale} · ${big ? 'A3' : 'A4'}`]];
    const cw = c.w - 2 * pad, ch = fs * 2.75;
    const first = list[0], rest = list.slice(1);
    const nRows = 1 + Math.ceil(rest.length / 2);
    const y0 = yBottom - nRows * ch;
    const cell = (x, y, w, [lbl, val], strong) => {
      o.push(`<rect x="${r2(x)}" y="${r2(y)}" width="${r2(w)}" height="${r2(ch)}" fill="none" stroke="${INK}" stroke-width="0.2"/>`);
      o.push(text(x + 1.2, y + fs * 0.85, lbl, { fs: fs * 0.62, fill: GREY }));
      o.push(text(x + 1.2, y + ch - fs * 0.55, fit(val, w - 2.4, fs * (strong ? 1.05 : 0.9)), { fs: fs * (strong ? 1.05 : 0.9), bold: true }));
    };
    cell(c.x + pad, y0, cw, first, true);
    rest.forEach((it, i) => cell(c.x + pad + (i % 2) * (cw / 2), y0 + ch * (1 + Math.floor(i / 2)), cw / 2, it));
    return y0;
  };

  const top = panel.y + pad;
  if (land) {
    const c = cols[0];
    let y = header(c, top);
    y = head(c, y, d.tx.dataHead);
    y = rows(c, y, d.tx.rows) + 2;
    y = head(c, y, d.tx.legendHead);
    y = legend(c, y);
    const ys = sources(c, y + 3);
    const yb = block(c, panel.y + panel.h - pad);
    const sh = Math.min(big ? 42 : 30, yb - ys - 6);
    if (sh > 14) {                                   // signature / stamp box above the title block
      o.push(`<rect x="${r2(c.x + pad)}" y="${r2(yb - sh - 2)}" width="${r2(c.w - 2 * pad)}" height="${r2(sh)}" fill="none" stroke="${INK}" stroke-width="0.2"/>`);
      o.push(text(c.x + pad + 1.2, yb - sh - 2 + fs * 0.85, d.tx.stamp, { fs: fs * 0.62, fill: GREY }));
    }
  } else {
    let y = header(cols[0], top);
    y = head(cols[0], y, d.tx.legendHead);
    y = legend(cols[0], y);
    sources(cols[0], y + 3);
    y = head(cols[1], top, d.tx.dataHead);
    rows(cols[1], y, d.tx.rows);
    const c = cols[2], yb = block(c, panel.y + panel.h - pad);
    const sh = yb - top - 2;
    if (sh > 12) {
      o.push(`<rect x="${r2(c.x + pad)}" y="${r2(top)}" width="${r2(c.w - 2 * pad)}" height="${r2(sh)}" fill="none" stroke="${INK}" stroke-width="0.2"/>`);
      o.push(text(c.x + pad + 1.2, top + fs * 0.85, d.tx.stamp, { fs: fs * 0.62, fill: GREY }));
    }
  }
  return { svg: o.join(''), W, H, ratio };
}
