/**
 * PV Layout — the printable project sheet: an SVG in millimetres with the map
 * at a standard scale (1:500, 1:1000 …), the layout drawn over it, a north
 * arrow, a scale bar, the legend, the project data and a title block.
 * The basemap tiles are <image> elements, so the cadastre (no CORS) prints too.
 */
import { lonLatToMerc, mercToLonLat, MERC_MAX } from './geo.js?v=__BUILD__';
import { BASEMAPS, nativeMax } from './map.js?v=__BUILD__';

export const PAPER = { A4: [297, 210], A3: [420, 297] };
const RATIOS = [100, 200, 250, 500, 750, 1000, 1250, 1500, 2000, 2500, 3000, 4000, 5000, 7500, 10000, 15000, 20000, 25000, 50000, 100000];
const WORLD = 2 * MERC_MAX;
const INK = '#151815', GREY = '#5d655d', LINE = '#9aa39a', LIME = '#c8f03c', GREEN = '#4d7c0f';
const SANS = 'Commissioner, Arial, sans-serif', MONO = "'JetBrains Mono', Consolas, monospace";

const esc = (s) => String(s ?? '').replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
const r2 = (v) => String(Math.round(v * 100) / 100);
const text = (x, y, s, o = {}) => `<text x="${r2(x)}" y="${r2(y)}" font-family="${o.mono ? MONO : SANS}" font-size="${r2(o.fs)}"`
  + `${o.bold ? ' font-weight="700"' : ''}${o.anchor ? ` text-anchor="${o.anchor}"` : ''} fill="${o.fill || INK}"`
  + `${o.halo ? ' stroke="#fff" stroke-width="0.7" paint-order="stroke" stroke-linejoin="round"' : ''}`
  + `${o.rot ? ` transform="rotate(${r2(o.rot)} ${r2(x)} ${r2(y)})"` : ''}>${esc(s)}</text>`;

/** Shorten a string to fit about `mm` millimetres at font size fs. */
const fit = (s, mm, fs, mono) => {
  const per = fs * (mono ? 0.6 : 0.52);
  const n = Math.max(3, Math.floor(mm / per));
  s = String(s ?? '');
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
};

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
 *   size 'A4'|'A3', orient 'landscape'|'portrait', basemap
 *   viewport and workArea (optional Mercator bounds: west, south, east, north)
 *   sites, zones [[[lon, lat]]]; pv [Float64Array(8) Mercator quads]; pvEdges (bool)
 *   lens [[edge length text]] per site
 *   tx { title, sub, legend: [site, zone, pv], dataHead, rows [[label, value]], block [[label, value]], scaleLbl, attribution }
 * @returns {{ svg: string, W: number, H: number, urls: string[], ratio: number }}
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
    const B = big ? 122 : 92;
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
  const [tileWest, tileSouth, tileEast, tileNorth] = d.workArea ? intersectBounds(pageBounds, d.workArea) : pageBounds;
  const [clipX, clipY] = P(tileWest, tileNorth), [clipRight, clipBottom] = P(tileEast, tileSouth);

  o.push(`<defs><clipPath id="lyMapClip"><rect x="${r2(clipX)}" y="${r2(clipY)}" width="${r2(clipRight - clipX)}" height="${r2(clipBottom - clipY)}"/></clipPath>`
    + '<linearGradient id="lyPV" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2a4a8c"/><stop offset=".5" stop-color="#1a3268"/><stop offset="1" stop-color="#122652"/></linearGradient>'
    + '<linearGradient id="lySheetSun" x1=".2" y1="0" x2=".5" y2="1"><stop offset=".42" stop-color="#c8f03c"/><stop offset="1" stop-color="#2a63d4"/></linearGradient>'
    + '<mask id="lySheetMask"><rect width="32" height="32" fill="#fff"/><g transform="rotate(-20 16 16)" fill="#000"><rect x="-6" y="16.4" width="44" height="1.5"/><rect x="-6" y="20" width="44" height="2"/><rect x="-6" y="24.1" width="44" height="2.6"/></g></mask></defs>');
  o.push(`<rect width="${W}" height="${H}" fill="#fff"/>`);

  /* ── basemap tiles ──────────────────────────────────────────────────── */
  const bm = BASEMAPS[d.basemap] || BASEMAPS.esri;
  const px = bm.tileSize || 256, lz = Math.log2(px / 256);
  let z = Math.max(lz + 1, Math.min(nativeMax(d.basemap, centreX, centreY), Math.round(Math.log2((WORLD * 7) / (256 * M)))));
  let tz, ts, tx0, tx1, ty0, ty1;
  for (;;) {
    tz = z - lz; ts = WORLD / 2 ** tz;
    tx0 = Math.floor((tileWest + MERC_MAX) / ts); tx1 = Math.ceil((tileEast + MERC_MAX) / ts) - 1;
    ty0 = Math.floor((MERC_MAX - tileNorth) / ts); ty1 = Math.ceil((MERC_MAX - tileSouth) / ts) - 1;
    if ((tx1 - tx0 + 1) * (ty1 - ty0 + 1) <= 260 || z <= lz + 1) break;
    z--;
  }
  const urls = [];
  o.push(`<rect x="${r2(map.x)}" y="${r2(map.y)}" width="${r2(map.w)}" height="${r2(map.h)}" fill="#dfe3dc"/><g clip-path="url(#lyMapClip)">`);
  const n = 2 ** tz, size = ts / M;
  for (let ty = Math.max(0, ty0); ty <= Math.min(n - 1, ty1); ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      const url = bm.url(tz, ((tx % n) + n) % n, ty, px);
      urls.push(url);
      const [x, y] = P(-MERC_MAX + tx * ts, MERC_MAX - ty * ts);
      o.push(`<image href="${esc(url)}" x="${r2(x)}" y="${r2(y)}" width="${r2(size + 0.04)}" height="${r2(size + 0.04)}" preserveAspectRatio="none"/>`);
    }
  }

  /* ── layout over the map ────────────────────────────────────────────── */
  const ringPath = (ring) => ring.map(([lon, lat], i) => { const [x, y] = P(...lonLatToMerc(lon, lat)); return `${i ? 'L' : 'M'}${r2(x)} ${r2(y)}`; }).join('') + 'Z';
  const quad = (q) => { let s = ''; for (let i = 0; i < 4; i++) { const [x, y] = P(q[i * 2], q[i * 2 + 1]); s += `${i ? 'L' : 'M'}${r2(x)} ${r2(y)}`; } return `${s}Z`; };
  for (const s of d.sites) o.push(`<path d="${ringPath(s)}" fill="rgba(200,240,60,0.10)" stroke="none"/>`);
  if (d.pv.length) o.push(`<path d="${d.pv.map(quad).join('')}" fill="url(#lyPV)" stroke="#cdd5df" stroke-width="${d.pvEdges ? 0.05 : 0.08}" stroke-linejoin="round"/>`);
  for (const z0 of d.zones) o.push(`<path d="${ringPath(z0)}" fill="rgba(255,90,75,0.25)" stroke="#e5483b" stroke-width="0.35" stroke-dasharray="1.6 1"/>`);
  for (const s of d.sites) o.push(`<path d="${ringPath(s)}" fill="none" stroke="#0a0b0a" stroke-width="0.9" stroke-linejoin="round" opacity="0.55"/><path d="${ringPath(s)}" fill="none" stroke="${LIME}" stroke-width="0.5" stroke-linejoin="round"/>`);
  // edge lengths, outside the site, along the edge
  d.sites.forEach((s, si) => {
    const sp = s.map(([lon, lat]) => P(...lonLatToMerc(lon, lat)));
    let a2 = 0;
    sp.forEach(([x1, y1], i) => { const [x2, y2] = sp[(i + 1) % sp.length]; a2 += x1 * y2 - x2 * y1; });
    const side = a2 > 0 ? -1 : 1;
    sp.forEach(([x1, y1], i) => {
      const [x2, y2] = sp[(i + 1) % sp.length];
      const L = Math.hypot(x2 - x1, y2 - y1);
      if (L < 16 || !d.lens[si]) return;
      const nx = (-(y2 - y1) / L) * side, ny = ((x2 - x1) / L) * side;
      let rot = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
      if (rot > 90) rot -= 180; else if (rot <= -90) rot += 180;
      o.push(text((x1 + x2) / 2 + nx * 2.4, (y1 + y2) / 2 + ny * 2.4 + fs * 0.3, d.lens[si][i], { fs: fs * 0.85, mono: true, bold: true, anchor: 'middle', halo: true, rot }));
    });
  });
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
  o.push(text(map.x + map.w - 1.5, map.y + map.h - 1.5, d.tx.attribution, { fs: fs * 0.6, anchor: 'end', halo: true }));

  /* ── panel: logo, data, legend, title block ─────────────────────────── */
  o.push(`<rect x="${r2(panel.x)}" y="${r2(panel.y)}" width="${r2(panel.w)}" height="${r2(panel.h)}" fill="none" stroke="${INK}" stroke-width="0.35"/>`);
  const pad = 3.5;
  const cols = land
    ? [{ x: panel.x, w: panel.w }]
    : [{ x: panel.x, w: panel.w * 0.3 }, { x: panel.x + panel.w * 0.3, w: panel.w * 0.36 }, { x: panel.x + panel.w * 0.66, w: panel.w * 0.34 }];
  cols.slice(1).forEach((c) => o.push(`<line x1="${r2(c.x)}" y1="${r2(panel.y)}" x2="${r2(c.x)}" y2="${r2(panel.y + panel.h)}" stroke="${INK}" stroke-width="0.25"/>`));

  const header = (c, y) => {
    const s = fs * 4.2;
    o.push(`<g transform="translate(${r2(c.x + pad)} ${r2(y)}) scale(${r2(s / 32)})"><rect width="32" height="32" rx="8" fill="#0d0f0d"/><circle cx="16" cy="16" r="11.5" fill="url(#lySheetSun)" mask="url(#lySheetMask)"/></g>`);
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
      [`<rect x="0" y="0" width="${r2(sw)}" height="${r2(h)}" fill="url(#lyPV)" stroke="#cdd5df" stroke-width="0.15"/>`, d.tx.legend[2]],
    ];
    for (const [sym, lbl] of items) {
      o.push(`<g transform="translate(${r2(c.x + pad)} ${r2(y + fs * 0.1)})">${sym}</g>`);
      o.push(text(c.x + pad + sw + 2, y + fs, lbl, { fs: fs * 0.9 }));
      y += lh;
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
    const yl = legend(c, y);
    const yb = block(c, panel.y + panel.h - pad);
    const sh = Math.min(big ? 42 : 30, yb - yl - 6);
    if (sh > 14) {                                   // signature / stamp box above the title block
      o.push(`<rect x="${r2(c.x + pad)}" y="${r2(yb - sh - 2)}" width="${r2(c.w - 2 * pad)}" height="${r2(sh)}" fill="none" stroke="${INK}" stroke-width="0.2"/>`);
      o.push(text(c.x + pad + 1.2, yb - sh - 2 + fs * 0.85, d.tx.stamp, { fs: fs * 0.62, fill: GREY }));
    }
  } else {
    let y = header(cols[0], top);
    y = head(cols[0], y, d.tx.legendHead);
    legend(cols[0], y);
    y = head(cols[1], top, d.tx.dataHead);
    rows(cols[1], y, d.tx.rows);
    const c = cols[2], yb = block(c, panel.y + panel.h - pad);
    const sh = yb - top - 2;
    if (sh > 12) {
      o.push(`<rect x="${r2(c.x + pad)}" y="${r2(top)}" width="${r2(c.w - 2 * pad)}" height="${r2(sh)}" fill="none" stroke="${INK}" stroke-width="0.2"/>`);
      o.push(text(c.x + pad + 1.2, top + fs * 0.85, d.tx.stamp, { fs: fs * 0.62, fill: GREY }));
    }
  }
  return { svg: o.join(''), W, H, urls, ratio };
}
