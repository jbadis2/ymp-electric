/**
 * PV Layout — a vector project sheet in millimetres with the layout at a
 * standard scale in the ΕΓΣΑ87 plane (as the DXF and the areas), a north arrow, a scale bar, geometry sources and project data.
 */
import { lonLatToMerc, mercToLonLat, planFrame } from './geo.js?v=__BUILD__';
import { geographicRoads } from './road-junctions.js?v=__BUILD__';
import { acCableShape, trenchCableLanes } from './cable-graphics.js?v=__BUILD__';
import { conductorShape } from './cable-clearance.js?v=__BUILD__';
import { COMPARTMENTS, substationRing } from './substation.js?v=__BUILD__';
import { inverterColor } from '../inverter-plan.js?v=__BUILD__';
import { isObject, objectPlace, objectPlan } from './site-objects.js?v=__BUILD__';
import { BUSY, besideSpot, boxOf, takenCells } from './label-spots.js?v=__BUILD__';

export const PAPER = { A4: [297, 210], A3: [420, 297] };
const RATIOS = [100, 200, 250, 500, 750, 1000, 1250, 1500, 2000, 2500, 3000, 4000, 5000, 7500, 10000, 15000, 20000, 25000, 50000, 100000];
const INK = '#151815', GREY = '#5d655d', LINE = '#9aa39a', LIME = '#c8f03c', GREEN = '#4d7c0f';
const PV = '#21427b', PV_FRAME = '#d0d8e4', PV_CELL = '#96b8ec';   // the map's glass, frame and cell colours
const ROAD = '#536069', ROAD_EDGE = '#cbd4ce', ROAD_DASH = '#edf2ea', ROAD_MARGIN = '#e1e9c2';
const CABLE = {
  trenches: { colour: '#993f16', width: 0.75, dash: '1.8 0.95' },
  dc: { colour: '#865b15', width: 0.33 },
  ac: { colour: '#7545aa', width: 0.38 },
  extension: { colour: '#865b15', width: 0.3 },
  dcPos: { colour: '#c8102e', width: 0.16 },
  dcNeg: { colour: '#16181b', width: 0.16 },
};
// The substation as on the map: a concrete kiosk, the transformer compartment darker, the LV (AC) panel, the keep-out dashed.
const SS = { concrete: '#d9dbd4', transformer: '#a9aea6', panel: '#ceadf3', keepout: '#e5483b', warn: '#b91c1c' };
// Battery containers, cabinets and PCS
const ST = { container: '#8fd3c8', cabinet: '#e3eae8', pcs: '#b5bdf5' };
// The site equipment: what its plan is filled with
const OB = { camera: '#f3a6d3', weather: '#3fb3a8', control: '#f3ecd8', gate: '#0f8a5f', light: '#ffdc4a', rod: '#c3adf5', fire: '#e03a3a', tank: '#6cb8ee' };
const OB_MIN = { camera: 5, weather: 3.4, light: 4, rod: 3.2, fire: 3, tank: 2.4, control: 2.4, gate: 3.2 };   // mm on paper, or it cannot be read
// + and − of a string 0.10 m apart and strings 0.25 m apart, as on the map and in the DXF; never under this on paper
const PAIR_MIN_MM = 0.26;
const SANS = 'Commissioner, Arial, sans-serif', MONO = "'JetBrains Mono', Consolas, monospace";

const esc = (s) => String(s ?? '').replace(/[^\u0009\u000a\u000d\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '').replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
const r2 = (v) => String(Math.round(v * 100) / 100);
const at = (x, y) => `${Math.round(x * 1000) / 1000} ${Math.round(y * 1000) / 1000}`;      // a point of the drawing: 1 mm of ground at 1:1000
const text = (x, y, s, o = {}) => `<text x="${r2(x)}" y="${r2(y)}" font-family="${o.mono ? MONO : SANS}" font-size="${r2(o.fs)}"`
  + `${o.bold ? ' font-weight="700"' : ''}${o.anchor ? ` text-anchor="${o.anchor}"` : ''} fill="${o.fill || INK}"`
  + `${o.halo ? ' stroke="#fff" stroke-width="0.7" paint-order="stroke" stroke-linejoin="round"' : ''}>${esc(s)}</text>`;
const cableStroke = (path, { colour, width, dash }) =>
  `<path d="${path}" fill="none" stroke="${colour}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`;
const inverterMark = (x, y, colour) =>
  `<rect x="${r2(x - 1.25)}" y="${r2(y - 0.9)}" width="2.5" height="1.8" rx="0.22" fill="#fff" stroke="${esc(colour)}" stroke-width="0.42"/>`;
const stationMark = (w, h) => `<rect width="${r2(w)}" height="${r2(h)}" fill="${SS.concrete}" stroke="${INK}" stroke-width="0.25"/>`
  + `<rect x="${r2(w * COMPARTMENTS[0])}" width="${r2(w * COMPARTMENTS[1])}" height="${r2(h)}" fill="${SS.transformer}" stroke="${INK}" stroke-width="0.12"/>`;
/** The brand symbol, one line (the same path as the header and icon.svg), as a round mark of the given diameter. */
const brandMark = (cx, cy, diameter) => `<g transform="translate(${r2(cx)} ${r2(cy)}) scale(${(diameter / 59).toFixed(4)})">`
  + '<path transform="rotate(-20)" fill="none" stroke="url(#lySheetString)" stroke-width="7" stroke-linejoin="round" stroke-linecap="round" d="M-12.5 -22.8H12.5A26 26 0 0 1 23.37 -11.4H-23.37A26 26 0 0 0 -26 0H26A26 26 0 0 1 23.37 11.4H-23.37A26 26 0 0 0 -12.5 22.8H12.5"/></g>';
/** An inverter without an AC route: a loose end with an open ring beside it, never a line to the panel. */
const looseEnd = (x, y) => cableStroke(`M${r2(x)} ${r2(y)}L${r2(x - 2)} ${r2(y + 1.7)}`, CABLE.ac)
  + `<circle cx="${r2(x - 2.4)}" cy="${r2(y + 2.05)}" r="0.55" fill="#fff" stroke="${SS.warn}" stroke-width="0.3"/>`;
/** Everything the plan of an object covers, in its own axes: [u0, v0, u1, v1]. */
const planBox = (item) => {
  const { rings, circles, lines } = objectPlan(item);
  return boxOf([...rings.flat(), ...lines.flat(), ...circles.flatMap(({ at: [u, v], r }) => [[u - r, v - r], [u + r, v + r]])]);
};
/**
 * An object as its plan (objectPlan), `k` paper mm per metre; `place` turns a point of it, in those mm
 * along and across the object, into one of the paper. Poles, posts and leaves have a least width.
 */
function objectSymbol(item, k, place) {
  const { rings, circles, lines } = objectPlan(item), { type } = item, fill = OB[type], out = [];
  const on = ([u, v]) => at(...place([u * k, v * k]));
  const path = (points, closed) => points.map((p, i) => `${i ? 'L' : 'M'}${on(p)}`).join('') + (closed ? 'Z' : '');
  const area = (points, colour, width = 0.18) => out.push(`<path d="${path(points, true)}" fill="${colour}" stroke="${INK}" stroke-width="${width}" stroke-linejoin="round"/>`);
  const stroke = (points, colour = INK, width = 0.2) => out.push(`<path d="${path(points)}" fill="none" stroke="${colour}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`);
  const disc = ({ at: p, r }, colour, least = 0, width = 0.18) => {
    const [x, y] = place(p.map((c) => c * k));
    out.push(`<circle cx="${r2(x)}" cy="${r2(y)}" r="${r2(Math.max(least, r * k))}" fill="${colour}"${width ? ` stroke="${INK}" stroke-width="${width}"` : ''}/>`);
  };
  switch (type) {
    case 'camera': case 'light':
      for (const line of lines) stroke(line, INK, 0.3);
      for (const ring of rings) area(ring, fill);
      disc(circles[0], INK, 0.5, 0);
      break;
    case 'rod':
      disc(circles[1], fill);
      for (const line of lines) stroke(line, INK, 0.15);
      disc(circles[0], INK, 0.45, 0);
      break;
    case 'weather':
      for (const line of lines) stroke(line, INK, 0.28);
      disc(circles[1], fill, 0.55);
      disc(circles[0], INK, 0.45, 0);
      break;
    case 'control':
      area(rings[0], fill, 0.25);
      if (0.12 * k >= 0.22) stroke([...rings[1], rings[1][0]], INK, 0.1);
      for (const line of lines) stroke(line, INK, 0.12);
      break;
    case 'fire':
      area(rings[0], fill);
      for (const line of lines) stroke(line, '#fff', 0.15);
      for (const circle of circles) disc(circle, '#fff', 0, 0.1);
      break;
    case 'tank':
      disc(circles[0], fill, 0, 0.25);
      if (0.12 * k >= 0.22) disc(circles[1], 'none', 0, 0.1);
      if (circles[2].r * k >= 0.3) disc(circles[2], '#fff', 0, 0.12);
      break;
    case 'gate': {
      const half = item.length / 2, [left, right, ...leaves] = rings;
      for (const line of lines) stroke(line, fill, 0.18);
      for (const leaf of leaves) { const [[u0, v0], [u1], [, v1]] = leaf; stroke([[u0, (v0 + v1) / 2], [u1, (v0 + v1) / 2]], fill, r2(Math.max(0.55, 0.08 * k))); }
      for (const post of [left, right]) {
        const side = Math.sign(post[0][0]), size = Math.max(0.35, 0.1 * k) / k;
        area([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [side * (half + size) + a * size, b * size]), INK, 0.05);
      }
      break;
    }
    default:
  }
  return out.join('');
}
/** The symbol of an object in a box of the legend, w × h mm, lying along it. */
function objectSample(item, w, h) {
  const [u0, v0, u1, v1] = planBox(item), upright = v1 - v0 > u1 - u0, [long, short] = upright ? [v1 - v0, u1 - u0] : [u1 - u0, v1 - v0];
  const k = Math.min(w / long, h / short), middle = [((u0 + u1) / 2) * k, ((v0 + v1) / 2) * k];
  return objectSymbol(item, k, ([x, y]) => (upright ? [w / 2 + y - middle[1], h / 2 + x - middle[0]] : [w / 2 + x - middle[0], h / 2 - y + middle[1]]));
}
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
 * From Web Mercator to metres of the plane of the layout about (cx, cy), turned so that true north is
 * straight up there. Mercator is not a map at scale: on the ellipsoid its two axes differ by 0.4%.
 * A second-order expansion, exact to a millimetre over 5 km, for drawings with very many points.
 */
function planeAbout(cx, cy, origin) {
  const frame = planFrame(...(origin || mercToLonLat(cx, cy))), h = 1000;
  const spot = (dx, dy) => frame.toLocal(...mercToLonLat(cx + dx, cy + dy));
  const o = spot(0, 0), e = spot(h, 0), w = spot(-h, 0), n = spot(0, h), s = spot(0, -h);
  const ne = spot(h, h), nw = spot(-h, h), se = spot(h, -h), sw = spot(-h, -h);
  const terms = [0, 1].map((k) => [
    (e[k] - w[k]) / (2 * h), (n[k] - s[k]) / (2 * h),
    (e[k] + w[k] - 2 * o[k]) / (2 * h * h), (ne[k] - nw[k] - se[k] + sw[k]) / (4 * h * h), (n[k] + s[k] - 2 * o[k]) / (2 * h * h),
  ]);
  const [[ax, bx], [ay, by]] = terms, east = Math.hypot(ax, ay), north = Math.hypot(bx, by), up = [bx / north, by / north];
  return {
    east, north,                                       // metres per Mercator metre along each axis, at (cx, cy)
    toPlane(mx, my) {
      const u = mx - cx, v = my - cy;
      const [x, y] = terms.map(([a, b, c, d, f]) => a * u + b * v + c * u * u + d * u * v + f * v * v);
      return [x * up[1] - y * up[0], x * up[0] + y * up[1]];
    },
  };
}

const DC_ITEMS = ['dcPos', 'dcNeg', 'extension', 'jumper'];
/**
 * The purchase list of the cable schedule for the sheet: the same lines and numbers as the
 * Excel summary, installed metres (one decimal) / metres to order with the reserve (whole metres),
 * the DC total when there is more than one DC line, and the trenches.
 * fmt: { m1(v), int(v), label(key) } → [[label, value]].
 */
export function sheetCableRows(schedule, { m1, int, label }) {
  if (!schedule?.purchase) return [];
  const lines = schedule.purchase.filter(({ installed }) => installed > 1e-9);
  const both = ({ installed, order }) => `${m1(installed)} / ${int(order)} m`;
  const dc = lines.filter(({ item }) => DC_ITEMS.includes(item));
  const out = dc.map((line) => [label(`ly.el.xlsx.item.${line.item}`), both(line)]);
  if (dc.length > 1) {
    out.push([label('ly.el.xlsx.sumDc'), both({ installed: dc.reduce((n, l) => n + l.installed, 0), order: dc.reduce((n, l) => n + l.order, 0) })]);
  }
  for (const line of lines.filter(({ item }) => item === 'ac')) out.push([label('ly.el.xlsx.item.ac'), both(line)]);
  for (const line of lines.filter(({ item }) => item === 'trench')) out.push([label('ly.el.xlsx.item.trench'), `${m1(line.installed)} m`]);
  return out;
}

/** The substation rows of the reports ({ name, kva, inverters: [names], ac, estimated, over }) as table cells. */
export function sheetStationRows(rows = [], { m1, int }) {
  return rows.map((row) => ({
    over: row.over,
    cells: [row.name, int(row.kva), row.inverters.join(', ') || '—', `${row.estimated ? '≈ ' : ''}${m1(row.ac)}${row.over ? ' !' : ''}`],
  }));
}

/**
 * @param {object} d
 *   size 'A4'|'A3', orient 'landscape'|'portrait'
 *   viewport and workArea (optional Mercator bounds: west, south, east, north)
 *   sites, zones [[[lon, lat]]]; roads [{ points: [[lon, lat]], width, offset, shift?, closed? }]
 *   pv [Float64Array(8) Mercator module quads]
 *   pvGroups [{ color, modules: [Mercator module quads] }] (optional inverter colors)
 *   electrical visible inverters, AC outlet, trench centrelines, and DC/AC cable paths in WGS84; in the manual
 *     design (manual: true) dc holds the extensions ('bridge') and the + / − home runs with their lanes (m),
 *     acMissing the inverters without an AC route, substations the stations with { reach, label, over }
 *   storage the batteries, cabinets, PCS and site equipment (storageObjects), with tx.storage (storageLines) for the legend
 *   underlay [{ xy: Mercator [x, y, …], box, closed }] (optional DXF drawing, thin grey lines)
 *   tx { sub, legend, legendHead, dataHead, rows, sourcesHead, sources, sourceNote, block, scaleLbl, stamp,
 *        cablesHead, cables (sheetCableRows), stationsHead, stationCols, stations (sheetStationRows), stationNote, … }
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
  // the plot, and the substations with their keep-out (buildings, always on the plan, often outside the fence);
  // cables never change the scale. A road around a plot may lie outside it, so it counts too.
  const { roads, surfaces } = geographicRoads(d.roads, d.sites, d.origin);
  const extent = [
    ...d.sites,
    ...roads.filter(({ body }, i) => (d.roads[i].shift || d.roads[i].closed) && body.length).map(({ body }) => body.flat()),
    ...(d.electrical?.substations || []).filter(({ point }) => point).map((station) => substationRing(station, station.reach ?? station.clearance ?? 0)),
    ...(d.storage || []).map(({ corners }) => corners),
  ];
  const [minX, minY, maxX, maxY] = projectBounds(extent, d.viewport, d.workArea);
  const centreX = (minX + maxX) / 2, centreY = (minY + maxY) / 2;
  const { east, north, toPlane } = planeAbout(centreX, centreY, d.origin);
  const need = Math.max(((maxX - minX) * east) / (map.w * 0.84), ((maxY - minY) * north) / (map.h * 0.84), 0.05) * 1000;
  const ratio = RATIOS.find((r) => r >= need) || Math.ceil(need / 10000) * 10000;
  const P = (mx, my) => {
    const [x, y] = toPlane(mx, my);
    return [map.x + map.w / 2 + (x * 1000) / ratio, map.y + map.h / 2 - (y * 1000) / ratio];
  };
  const halfX = (map.w / 2) * (ratio / 1000 / east), halfY = (map.h / 2) * (ratio / 1000 / north);     // of the page, in Mercator metres
  const pageBounds = [centreX - halfX, centreY - halfY, centreX + halfX, centreY + halfY];
  const [clipWest, clipSouth, clipEast, clipNorth] = d.workArea ? intersectBounds(pageBounds, d.workArea) : pageBounds;
  // true north is up, so a Mercator box is a box on paper; inside the frame of the map
  const clipX = Math.max(map.x, P(clipWest, centreY)[0]), clipY = Math.max(map.y, P(centreX, clipNorth)[1]);
  const clipRight = Math.min(map.x + map.w, P(clipEast, centreY)[0]), clipBottom = Math.min(map.y + map.h, P(centreX, clipSouth)[1]);

  o.push(`<defs><clipPath id="lyMapClip"><rect x="${r2(clipX)}" y="${r2(clipY)}" width="${r2(clipRight - clipX)}" height="${r2(clipBottom - clipY)}"/></clipPath>`
    + '<linearGradient id="lySheetString" gradientUnits="userSpaceOnUse" x1="0" y1="-26" x2="0" y2="26"><stop offset=".25" stop-color="#a3d614"/><stop offset=".62" stop-color="#22b08c"/><stop offset="1" stop-color="#2a63d4"/></linearGradient></defs>');
  o.push(`<rect width="${W}" height="${H}" fill="#fff"/>`);

  /* ── layout drawing ────────────────────────────────────────────────── */
  o.push('<g clip-path="url(#lyMapClip)">');
  const project = ([lon, lat]) => P(...lonLatToMerc(lon, lat));
  const paperPath = (points) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${at(x, y)}`).join('');
  const linePath = (points) => paperPath(points.map(project));
  const { inverters = [], outlet, trenches = [], dc = [], ac = [], manual, acMissing = [], substations = [] } = d.electrical || {};
  const ok = (points) => points?.length >= 2;
  const equipment = inverters.filter(({ point }) => point);
  // The manual design as on the map and in the DXF: extensions between tables, + and − home runs on
  // their lanes, AC per inverter, and a loose end at an inverter without an AC route (not counted).
  const homeRuns = manual ? dc.filter(({ kind, points }) => (kind === 'positive' || kind === 'negative') && ok(points)) : [];
  const ofKind = (kind) => homeRuns.filter((route) => route.kind === kind).map(({ points }) => points);
  const cableLayers = (manual ? [
    ['trenches', 'trench', trenches],
    ['extension', 'extension', dc.filter(({ kind }) => kind === 'bridge').map(({ points }) => points)],
    ['dcPos', 'dcPos', ofKind('positive')],
    ['dcNeg', 'dcNeg', ofKind('negative')],
    ['ac', 'ac', ac.map(({ points }) => points)],
    ['acMissing', 'acMissing', acMissing.map(({ points }) => points)],
  ] : [
    ['trenches', 'trench', trenches],
    ['dc', 'dc', dc.map(({ points }) => points)],
    ['ac', 'ac', ac.map(({ points }) => points)],
  ]).filter(([, , paths]) => paths.some(ok));
  const ringPath = (ring) => linePath(ring) + 'Z';
  /** A substation: keep-out ring dashed, footprint with its MV | transformer | LV compartments, the AC panel and its label. */
  const substationShape = (station) => {
    const { corners, walls = [], panel, reach = station.clearance || 0, label, over } = station;
    const out = [`<g data-layer="substation" data-substation="${esc(station.id)}">`];
    if (reach > 0 && station.point) {
      out.push(`<path data-keepout="${r2(reach)}" d="${ringPath(substationRing(station, reach))}" fill="none" stroke="${SS.keepout}" stroke-width="0.25" stroke-dasharray="1.2 0.8"/>`);
    }
    out.push(`<path d="${ringPath(corners)}" fill="${SS.concrete}"/>`);
    if (walls.length === 2) out.push(`<path d="${ringPath([walls[0][0], walls[1][0], walls[1][1], walls[0][1]])}" fill="${SS.transformer}"/>`);
    if (walls.length) out.push(`<path d="${walls.map(linePath).join('')}" fill="none" stroke="${INK}" stroke-width="0.12"/>`);
    out.push(`<path d="${ringPath(corners)}" fill="none" stroke="${over ? SS.warn : INK}" stroke-width="${over ? 0.4 : 0.3}" stroke-linejoin="round"/>`);
    const paper = corners.map(project), [a, b, , dd] = paper;
    const along = edge(a, b), across = edge(a, dd);
    if (panel) {
      const [x, y] = project(panel), half = Math.max(0.3, Math.min(across * 0.3, 0.45 * 1000 / ratio));
      out.push(`<rect x="${r2(x - half)}" y="${r2(y - half)}" width="${r2(2 * half)}" height="${r2(2 * half)}" fill="${SS.panel}" stroke="${INK}" stroke-width="0.1"/>`);
    }
    // MV | TR | LV in the compartments, once the kiosk is large enough on paper to read them
    const small = Math.min(fs * 0.62, across * 0.32);
    if (d.tx.compartments && along >= 9 && small >= 0.9) {
      let from = 0;
      COMPARTMENTS.forEach((share, i) => {
        const k = from + share / 2, x = a[0] + (b[0] - a[0]) * k + (dd[0] - a[0]) * 0.5, y = a[1] + (b[1] - a[1]) * k + (dd[1] - a[1]) * 0.5;
        from += share;
        out.push(text(x, y + small * 0.35, d.tx.compartments[i], { fs: small, mono: true, anchor: 'middle', fill: GREY }));
      });
    }
    out.push('</g>');
    return out.join('');
  };
  /** «ΥΣ-1 · 1.600 kVA» above the keep-out, over the cables like the inverter names. */
  const substationLabel = ({ corners, reach = 0, label, over }) => {
    if (!label) return '';
    const paper = corners.map(project);
    const top = Math.min(...paper.map(([, y]) => y)), cx = paper.reduce((sum, [x]) => sum + x, 0) / paper.length;
    return text(cx, top - (reach > 0 ? reach * 1000 / ratio : 0) - 0.9, label, { fs: fs * 0.78, mono: true, bold: true, anchor: 'middle', halo: true, fill: over ? SS.warn : INK });
  };
  /** A battery, cabinet or PCS: its footprint, and its name inside along the longer side once it can be read. */
  const storageShape = ({ id, type, name, corners }) => {
    const [a, b, c] = corners.map(project), across = [c[0] - b[0], c[1] - b[1]], along = [b[0] - a[0], b[1] - a[1]];
    const [long, short] = Math.hypot(...along) >= Math.hypot(...across) ? [along, across] : [across, along];
    const out = [`<g data-layer="storage" data-storage="${esc(id)}"><path d="${ringPath(corners)}" fill="${ST[type]}" stroke="${INK}" stroke-width="0.2" stroke-linejoin="round"/>`];
    const size = Math.min(fs * 0.78, Math.hypot(...short) * 0.5, (Math.hypot(...long) * 0.92) / (0.62 * String(name).length));
    if (size >= 0.9) {
      let turn = (Math.atan2(long[1], long[0]) * 180) / Math.PI;
      while (turn >= 80) turn -= 180;
      while (turn < -100) turn += 180;
      const x = (a[0] + c[0]) / 2, y = (a[1] + c[1]) / 2;
      out.push(`<g transform="rotate(${r2(turn)} ${r2(x)} ${r2(y)})">${text(x, y + size * 0.35, name, { fs: size, bold: true, anchor: 'middle' })}</g>`);
    }
    out.push('</g>');
    return out.join('');
  };
  /* the site equipment: its plan at true size, larger only where it could not be read; then the names */
  const batteries = (d.storage || []).filter((item) => !isObject(item));
  const objects = (d.storage || []).filter(isObject).map((item) => {
    const place = objectPlace(item), centre = project(item.point), box = planBox(item);
    const axis = (p) => { const [x, y] = project(place(p)), l = Math.hypot(x - centre[0], y - centre[1]); return [(x - centre[0]) / l, (y - centre[1]) / l]; };
    const U = axis([1, 0]), V = axis([0, 1]), k = Math.max(1000 / ratio, OB_MIN[item.type] / Math.max(box[2] - box[0], box[3] - box[1]));
    const on = ([x, y]) => [centre[0] + U[0] * x + V[0] * y, centre[1] + U[1] * x + V[1] * y];
    const paper = boxOf([[0, 1], [2, 1], [2, 3], [0, 3]].map(([i, j]) => on([box[i] * k, box[j] * k])));
    return { item, k, on, U, centre, paper };
  }).filter(({ paper: [x0, y0, x1, y1] }) => x1 > clipX && x0 < clipRight && y1 > clipY && y0 < clipBottom);
  const objectShape = ({ item, k, on }) => {
    // the gate opens the fence: the boundary stops at its posts
    const half = item.length / 2 * k, gap = item.type === 'gate' ? `<path d="M${at(...on([-half, 0]))}L${at(...on([half, 0]))}" stroke="#fff" stroke-width="0.9"/>` : '';
    return `<g data-layer="object" data-object="${esc(item.id)}" data-type="${item.type}">${gap}${objectSymbol(item, k, on)}</g>`;
  };
  /** Each name inside its house or tank, else beside the object where it covers nothing that has to be read; left out without room. */
  const objectLabels = () => {
    if (!objects.length) return;
    const taken = takenCells(0.5), size = fs * 0.72, high = size * 0.8, wide = (name) => 0.6 * size * String(name).length;
    for (const { modules } of d.pvGroups || [{ modules: d.pv || [] }]) for (const q of modules) {
      if (visible(q)) taken.take(boxOf([0, 2, 4, 6].map((i) => P(q[i], q[i + 1]))), 1);
    }
    for (const site of d.sites) taken.line([...site, site[0]].map(project), 3);
    for (const { paper } of objects) taken.take(paper);
    for (const { corners } of [...batteries, ...substations]) taken.take(boxOf(corners.map(project)));
    for (const { corners, reach = 0, label } of substations) if (label) {
      const [x0, y0, x1] = boxOf(corners.map(project)), half = 0.3 * fs * String(label).length, y = y0 - (reach * 1000) / ratio - 0.9;
      taken.take([(x0 + x1) / 2 - half, y - fs * 0.6, (x0 + x1) / 2 + half, y]);
    }
    for (const { inverter, point: p, name } of equipment) { const [x, y] = project(p); taken.take([x - 1.3, y - 0.9, x + 1.9 + 0.48 * fs * String(name || `INV-${inverter + 1}`).length, y + 0.9]); }
    if (outlet) { const [x, y] = project(outlet); taken.take([x - 1.7, y - 1.5, x + 1.9 + fs, y + 1.5]); }
    taken.take([map.x + map.w - 16, map.y, map.x + map.w, map.y + 22]);                                   // the north arrow
    taken.take([map.x, map.y + map.h - 5 - fs * 3.6, map.x + map.w * 0.3 + 14, map.y + map.h]);            // the scale bar
    for (const { item: { type, name, length, width }, k, U, centre: [x, y], paper } of objects) {
      const room = type === 'control' ? [Math.max(length, width), Math.min(length, width)] : type === 'tank' ? [length * 0.85, length * 0.5] : [0, 0];
      if (room[0] * k * 0.9 > wide(name) && room[1] * k * 0.8 > high) {
        let turn = type === 'tank' ? 0 : (Math.atan2(U[1], U[0]) * 180) / Math.PI + (width > length ? 90 : 0);
        while (turn >= 80) turn -= 180;
        while (turn < -100) turn += 180;
        o.push(`<g transform="rotate(${r2(turn)} ${r2(x)} ${r2(y)})">${text(x, y + size * 0.35, name, { fs: size, bold: true, anchor: 'middle', halo: type === 'tank' })}</g>`);
        continue;
      }
      const { box, cost } = besideSpot(taken, paper, wide(name), high, 0.7);
      if (cost >= BUSY || box[0] < clipX || box[1] < clipY || box[2] > clipRight || box[3] > clipBottom) continue;
      taken.take(box);
      o.push(text(box[0], box[3], name, { fs: size, bold: true, halo: true }));
    }
  };
  const visible = (q) => Math.min(q[0], q[2], q[4], q[6]) < clipEast && Math.max(q[0], q[2], q[4], q[6]) > clipWest
    && Math.min(q[1], q[3], q[5], q[7]) < clipNorth && Math.max(q[1], q[3], q[5], q[7]) > clipSouth;
  const coord = ([x, y]) => at(x, y);
  const mid = (a, b) => coord([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
  const edge = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  // DXF underlay (topographic drawing): thin grey lines under everything, only what is on the page
  const under = [];
  for (const { xy, box, closed } of d.underlay || []) {
    if (box[0] > clipEast || box[2] < clipWest || box[1] > clipNorth || box[3] < clipSouth) continue;
    let s = '';
    for (let i = 0; i < xy.length; i += 2) s += `${i ? 'L' : 'M'}${at(...P(xy[i], xy[i + 1]))}`;
    under.push(closed ? `${s}Z` : s);
  }
  if (under.length) o.push(`<path data-layer="underlay" d="${under.join('')}" fill="none" stroke="#a7aea7" stroke-width="0.12" stroke-linejoin="round"/>`);
  for (const s of d.sites) o.push(`<path d="${ringPath(s)}" fill="rgba(200,240,60,0.10)" stroke="none"/>`);
  for (const { margin } of surfaces) {
    if (margin.length) o.push(`<path d="${margin.map(ringPath).join('')}" fill="${ROAD_MARGIN}"/>`);
  }
  surfaces.forEach(({ width, body, pavement, lines }, i) => {
    if (!body.length) return;
    const path = body.map(ringPath).join(''), mm = width * 1000 / ratio;
    o.push(`<path d="${path}" fill="${mm >= 1.6 ? ROAD_EDGE : ROAD}"/>`);
    if (mm < 1.6) return;
    const id = `lyRoadPrint${i}`;
    o.push(`<path d="${pavement.map(ringPath).join('')}" fill="${ROAD}"/>`,
      `<defs><clipPath id="${id}"><path d="${path}"/></clipPath></defs>`,
      `<path d="${lines.map(({ points }) => linePath(points)).join('')}" clip-path="url(#${id})" fill="none" stroke="${ROAD_DASH}" stroke-width="${r2(Math.min(0.35, Math.max(0.16, mm * 0.045)))}" stroke-dasharray="${r2(Math.max(0.75, 2500 / ratio))} ${r2(Math.max(0.55, 1800 / ratio))}" stroke-linejoin="round"/>`);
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
  // the substations under the cables and the equipment
  for (const station of substations) o.push(substationShape(station));
  for (const item of batteries) o.push(storageShape(item));
  for (const object of objects) o.push(objectShape(object));
  const halo = (path, width) => cableStroke(path, { colour: '#fff', width });
  const laneMm = Math.max(1000 / ratio, PAIR_MIN_MM / 0.10);     // paper mm per metre of lane offset
  for (const [key, , paths] of cableLayers) {
    if (key === 'dcNeg') continue;                  // drawn with the + conductors
    const path = paths.filter(ok).map(linePath).join('');
    if (key === 'dcPos') {
      // each conductor on its lane (paper y runs down: left is a negative offset), edged in its inverter's colour
      const shapes = homeRuns.map((route) => [route, paperPath(route.lane ? conductorShape(route.points.map(project), route, 1000 / ratio, { wide: (laneMm * ratio) / 1000, down: true }) : route.points.map(project))]);
      o.push('<g data-layer="electrical-dc">');
      for (const [{ inverter }, shape] of shapes) o.push(cableStroke(shape, { colour: inverterColor(inverter ?? 0), width: CABLE.dcPos.width + 0.12 }));
      for (const [{ kind, inverter, string }, shape] of shapes) {
        o.push(`<path data-cable="${kind === 'positive' ? '+' : '-'}" data-inverter="${esc(inverter)}" data-string="${esc(string)}" d="${shape}" fill="none"`
          + ` stroke="${kind === 'positive' ? CABLE.dcPos.colour : CABLE.dcNeg.colour}" stroke-width="${CABLE.dcPos.width}" stroke-linecap="round" stroke-linejoin="round"/>`);
      }
      o.push('</g>');
      continue;
    }
    o.push(`<g data-layer="electrical-${key}">`);
    if (key === 'dc' || key === 'extension') {
      o.push(halo(path, 0.55), cableStroke(path, CABLE[key]));
    } else if (key === 'ac') {
      for (const { inverter, points, lanes } of trenchCableLanes(ac.filter(({ points }) => ok(points)))) {
        const segment = paperPath(acCableShape(points.map(project), lanes, 0.65, 2.5));
        o.push(`<g data-inverter="INV-${inverter + 1}">`, halo(segment, 0.55), cableStroke(segment, CABLE.ac), '</g>');
      }
    } else if (key === 'acMissing') {
      for (const [point] of paths) o.push(looseEnd(...project(point)));
    } else o.push(cableStroke(path, CABLE[key]));
    o.push('</g>');
  }
  for (const { inverter, point, color, name } of equipment) {
    const [x, y] = P(...lonLatToMerc(...point));
    o.push(inverterMark(x, y, color || INK),
      text(x + 1.9, y + 0.58, name || `INV-${inverter + 1}`, { fs: fs * 0.78, mono: true, bold: true, halo: true }));
  }
  for (const station of substations) o.push(substationLabel(station));
  if (outlet) {
    const [x, y] = P(...lonLatToMerc(...outlet));
    o.push(outletMark(x, y), text(x + 1.9, y + 0.58, 'AC', { fs: fs * 0.78, mono: true, bold: true, halo: true }));
  }
  objectLabels();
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
    const mark = fs * 3.2;   // as tall as the two lines of lettering, centred on them
    o.push(brandMark(c.x + pad + mark / 2, y + fs * 2.4, mark));
    const tx = c.x + pad + mark + fs * 1.1;
    o.push(`<text x="${r2(tx)}" y="${r2(y + s * 0.52)}" font-family="${SANS}" font-size="${r2(fs * 1.75)}" fill="${INK}"><tspan font-weight="800">YMP</tspan><tspan font-weight="400">electric</tspan></text>`);
    o.push(text(tx, y + s * 0.92, d.tx.sub, { fs: fs * 0.9, fill: GREY }));
    const y2 = y + s + 3;
    o.push(`<rect x="${r2(c.x + pad)}" y="${r2(y2)}" width="${r2(c.w - 2 * pad)}" height="0.9" fill="${LIME}"/>`);
    return y2 + 3;
  };
  const head = (c, y, s) => { o.push(text(c.x + pad, y + fs, s.toUpperCase(), { fs: fs * 0.8, bold: true, fill: GREEN })); return y + fs * 1.9; };
  const rows = (c, y, list) => {
    const w = c.w - 2 * pad;
    for (const [lbl, val, warn] of list) {
      o.push(text(c.x + pad, y + fs, fit(lbl, w * 0.46, fs * 0.85), { fs: fs * 0.85, fill: GREY }));
      o.push(text(c.x + c.w - pad, y + fs, fit(val, w * 0.56, fs * 0.9, true), { fs: fs * 0.9, mono: true, bold: true, anchor: 'end', fill: warn ? SS.warn : INK }));
      y += lh;
    }
    return y;
  };
  /** The cable purchase list of the schedule: a heading and its rows, as in the Excel. */
  const cables = (c, y) => (d.tx.cables?.length ? rows(c, head(c, y, d.tx.cablesHead), d.tx.cables) + 2 : y);
  /** The substations: name, kVA, inverters, AC kW; red where the inverters exceed the rating. */
  const stationTable = (c, y) => {
    const list = d.tx.stations || [];
    if (!list.length) return y;
    y = head(c, y, d.tx.stationsHead);
    const w = c.w - 2 * pad, share = [0.24, 0.17, 0.37, 0.22];
    const xs = share.map((_, i) => c.x + pad + share.slice(0, i).reduce((a, b) => a + b, 0) * w);
    const cell = (i, s, o2) => {
      const right = i === 1 || i === 3, gap = i === 2 ? 1.8 : 0;
      o.push(text(right ? xs[i] + share[i] * w - 0.4 : xs[i] + gap, y + fs, fit(s, share[i] * w - 1.2 - gap, o2.fs, o2.mono), { ...o2, anchor: right ? 'end' : undefined }));
    };
    (d.tx.stationCols || []).forEach((s, i) => cell(i, s, { fs: fs * 0.72, fill: GREY }));
    y += lh * 0.85;
    o.push(`<rect x="${r2(c.x + pad)}" y="${r2(y - lh * 0.12)}" width="${r2(w)}" height="0.15" fill="${LINE}"/>`);
    // the rows that fit the panel; the over-rated stations first among those left out
    const max = big ? 10 : 6;
    const shown = list.length <= max ? list : [...list.filter(({ over }) => over), ...list.filter(({ over }) => !over)].slice(0, max - 1);
    for (const { cells, over } of shown) {
      cells.forEach((s, i) => cell(i, s, { fs: fs * 0.85, mono: i !== 2, bold: i === 0 || (over && i === 3), fill: over ? SS.warn : INK }));
      y += lh;
    }
    if (shown.length < list.length) { cell(0, `+ ${list.length - shown.length}`, { fs: fs * 0.85, mono: true, fill: GREY }); y += lh; }
    if (d.tx.stationNote) { o.push(text(c.x + pad, y + fs * 0.8, d.tx.stationNote, { fs: fs * 0.78, fill: SS.warn, bold: true })); y += lh; }
    return y + 2;
  };
  const objectRows = (d.tx.storage || []).filter(isObject);
  /** The site equipment: the symbol of each type, how many and what size; in one or two columns, `k` of the usual lettering. */
  const objectLegend = (c, y, k = 1, cols = 1) => {
    const size = fs * 0.9 * k, sw = fs * 2.4 * (cols > 1 ? k : 1), h = fs * 1.2 * k, w = (c.w - 2 * pad - (cols - 1) * 1.5) / cols, tall = Math.ceil(objectRows.length / cols);
    objectRows.forEach(({ sample, label, value }, i) => {
      const x = c.x + pad + Math.floor(i / tall) * (w + 1.5), top = y + (i % tall) * lh * k;
      o.push(`<g transform="translate(${r2(x)} ${r2(top + fs * 0.1 * k)})">${objectSample(sample, sw, h)}</g>`);
      o.push(text(x + sw + (cols > 1 ? 1.5 : 2), top + fs * k, fit(`${label}: ${value}`, w - sw - 2, size), { fs: size }));
    });
    return y + tall * lh * k;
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
    if (substations.length && d.tx.substation) items.push([stationMark(sw, h), d.tx.substation]);
    if (substations.some(({ reach, clearance }) => (reach ?? clearance) > 0) && d.tx.keepout) {
      items.push([`<rect width="${r2(sw)}" height="${r2(h)}" fill="none" stroke="${SS.keepout}" stroke-width="0.25" stroke-dasharray="1.2 0.8"/>`, d.tx.keepout]);
    }
    if (d.storage?.length) for (const { type, label, value } of (d.tx.storage || []).filter((row) => !isObject(row))) {
      items.push([`<rect width="${r2(sw)}" height="${r2(h)}" fill="${ST[type]}" stroke="${INK}" stroke-width="0.2"/>`,
        fit(`${label}: ${value}`, c.w - 2 * pad - sw - 2, fs * 0.9)]);
    }
    for (const [key, label] of cableLayers) {
      if (!d.tx[label]) continue;
      const sample = key === 'acMissing' ? looseEnd(sw / 2 + 1.2, h / 2 - 1) : cableStroke(`M0 ${r2(h / 2)}L${r2(sw)} ${r2(h / 2)}`, CABLE[key]);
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
    y = stationTable(c, cables(c, y));
    y = head(c, y, d.tx.legendHead);
    y = legend(c, y);
    if (objectRows.length) {
      // in the usual lettering when the rest leaves the room, else smaller or in two columns; the signature goes last
      const measure = (draw) => { const kept = o.length, end = draw(); o.length = kept; return end; };
      const limit = measure(() => block(c, panel.y + panel.h - pad)) - 1.5;
      const looks = [[1, 1], [0.88, 1], [0.88, 2], [0.78, 2]], ends = looks.map((look) => measure(() => sources(c, objectLegend(c, y, ...look) + 3)));
      const best = [limit - 19, limit].map((room) => looks.find((_, i) => ends[i] < room)).find(Boolean);
      y = objectLegend(c, y, ...(best || [0.78, 2]));
    }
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
    stationTable(cols[1], cables(cols[1], rows(cols[1], y, d.tx.rows) + 2));
    const c = cols[2], yb = block(c, panel.y + panel.h - pad);
    let signature = top;
    if (objectRows.length) {                         // beside the other lists, over the signature
      const heading = head(c, top, objectRows[0].section || ''), k = Math.min(1, (yb - heading - 1) / (objectRows.length * lh));
      signature = objectLegend(c, heading, k) + 2;
    }
    const sh = yb - signature - 2;
    if (sh > 12) {
      o.push(`<rect x="${r2(c.x + pad)}" y="${r2(signature)}" width="${r2(c.w - 2 * pad)}" height="${r2(sh)}" fill="none" stroke="${INK}" stroke-width="0.2"/>`);
      o.push(text(c.x + pad + 1.2, signature + fs * 0.85, d.tx.stamp, { fs: fs * 0.62, fill: GREY }));
    }
  }
  return { svg: o.join(''), W, H, ratio };
}
