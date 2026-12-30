import { wgsToEgsa } from './geo.js?v=__BUILD__';
import { joinSegments, nearestAci, simplifyPath } from './dxf-geometry.js?v=__BUILD__';
import { DASHDOT, DASHED, dxfDocument, entity, Handles, STYLE, STYLE_BOLD, Writer } from './dxf-document.js?v=__BUILD__';
import { drawnRoads, roadPolygons } from './dxf-roads.js?v=__BUILD__';
import { placeEquipment } from './dxf-annotation.js?v=__BUILD__';
import { numberFormat } from '../../i18n.js?v=__BUILD__';
import { encodeText } from '../sld/dxf.js?v=__BUILD__';
import { substationGeometry } from './substation.js?v=__BUILD__';
import { conductorShape } from './cable-clearance.js?v=__BUILD__';
import { isObject, objectOutline, objectPlace, objectPlan, objectSolids } from './site-objects.js?v=__BUILD__';
import { grounded, solidMesh, standing } from './object-solids.js?v=__BUILD__';
import { deviceMarks, drawPlan, LEGEND_LAYER, legendRows, planPoints, textWidth } from './dxf-legend.js?v=__BUILD__';
import { drawSheet, PLAN_ROOM } from './dxf-sheet.js?v=__BUILD__';
import { BUSY, besideSpot, boxOf, takenCells } from './label-spots.js?v=__BUILD__';

export const DXF_LAYERS = {
  BOUNDARY: 'PV-BOUNDARY', ROADS: 'PV-ROADS', ROADS_FILL: 'PV-ROADS-FILL', MODULES: 'PV-MODULES',
  FRAME: 'PV-FRAME', FRAME_EDGE: 'PV-FRAME-EDGE', TITLE: 'PV-TITLE', TITLE_GRID: 'PV-TITLE-GRID', NORTH: 'PV-NORTH', SCALE: 'PV-SCALE',
};
export const DXF_ELECTRICAL_LAYERS = {
  INVERTERS: 'PV-INVERTERS', OUTLET: 'PV-AC-PANEL', TRENCHES: 'PV-TRENCHES', AC: 'PV-AC',
  LEADERS: 'PV-EQUIPMENT-LEADERS', SUBSTATION: 'PV-SUBSTATION', STORAGE: 'PV-STORAGE',
  DC: 'PV-DC', DC_POS: 'PV-DC-POS', DC_NEG: 'PV-DC-NEG', DC_STRING: 'PV-DC-STRING', DC_BRIDGE: 'PV-DC-BRIDGE', TERMINALS: 'PV-DC-TERMINALS',
  DC_ROUTES: 'PV-DC-ROUTES', AC_ROUTES: 'PV-AC-ROUTES', STRINGS: 'PV-STRINGS',
  DC_JUMPER: 'PV-DC-JUMPER', DC_RISERS: 'PV-DC-RISERS',
};
export const DXF_OBJECT_LAYERS = {
  camera: ['PV-CAMERA-MAST', 6], weather: ['PV-WEATHER-STATION', 122], control: ['PV-CONTROL-HOUSE', 7], gate: ['PV-GATE', 3],
  light: ['PV-LIGHTING-MAST', 52], rod: ['PV-LIGHTNING-ROD', 191], fire: ['PV-FIRE-POINT', 1], tank: ['PV-WATER-TANK', 4],
};
const WEIGHTS = { 'PV-BOUNDARY': 35, 'PV-INVERTERS': 20, 'PV-SUBSTATION': 20, 'PV-MODULES': 9, 'PV-TITLE-GRID': 9, 'PV-LEGEND': 13, 'PV-EQUIPMENT-LEADERS': 9 };
const weightOf = (name) => WEIGHTS[name.replace(/-INV-\d+$/, '')] ?? 15;
const perInverter = (base, inverter) => (Number.isInteger(inverter) && inverter >= 0 ? `${base}-INV-${inverter + 1}` : base);

const ACI = {
  boundary: nearestAci('#c8f03c'), glass: 150, road: 253, roadFill: 252, trench: 252,
  dc: nearestAci('#f3d16f'), dcPos: 10, dcNeg: 172, dcString: 9, ac: nearestAci('#ceadf3'),
  dcRoute: 2, acRoute: 200, equipment: 7, text: 7, grid: 8, storage: 132,
};
const RATIOS = [100, 200, 250, 500, 750, 1000, 1250, 1500, 2000, 2500, 5000, 7500, 10000, 15000, 20000, 25000, 50000];

const emptyBox = () => [Infinity, Infinity, -Infinity, -Infinity];
const growBox = (b, [x, y]) => {
  b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y);
  b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y);
};

class Drawing {
  constructor(angle, pivot) {
    this.w = new Writer();
    this.handles = new Handles();
    this.blocks = [];
    this.box = emptyBox();
    this.levelBox = emptyBox();
    this.angle = angle;
    this.level = false;
    const cos = Math.cos(angle), sin = Math.sin(angle), [px, py] = pivot;
    this.toLevel = ([x, y]) => [px + (x - px) * cos + (y - py) * sin, py + (y - py) * cos - (x - px) * sin];
    this.toDrawing = ([x, y]) => [px + (x - px) * cos - (y - py) * sin, py + (x - px) * sin + (y - py) * cos];
  }
  at(p) { return this.level ? this.toDrawing(p) : p; }
  grow(px, py) {
    const [x, y] = this.place ? this.place([px, py]) : [px, py];
    growBox(this.box, [x, y]);
    growBox(this.levelBox, this.toLevel([x, y]));
  }
  add(type, layer, subclass, color) {
    const handle = entity(this.w, this.handles, type, layer, subclass, color ?? this.look?.color, this.owner, this.look?.ltype);
    this.members?.push(handle);
    return handle;
  }
  poly(layer, points, closed = true, flags = 0, { width = 0, eps } = {}) {
    const pts = simplifyPath(points.map((p) => this.at(p)), closed, eps);
    if (pts.length < 2) return null;
    const handle = this.add('LWPOLYLINE', layer, 'AcDbPolyline');
    this.w.g(90, pts.length).g(70, (closed ? 1 : 0) | flags).g(43, width);
    for (const [x, y] of pts) { this.w.g(10, x).g(20, y); this.grow(x, y); }
    return handle;
  }
  circle(layer, centre, r) {
    const [x, y] = this.at(centre);
    this.add('CIRCLE', layer, 'AcDbCircle');
    this.w.pt(x, y).g(40, r);
    this.grow(x - r, y - r); this.grow(x + r, y + r);
  }
  arc(layer, centre, r, from, to) {
    const turn = this.level ? this.angle : 0, [x, y] = this.at(centre), degrees = (a) => (((a + turn) * 180) / Math.PI + 720) % 360;
    this.add('ARC', layer, 'AcDbCircle');
    this.w.pt(x, y).g(40, r).g(100, 'AcDbArc').g(50, degrees(from)).g(51, degrees(to));
    for (let k = 0; k <= 8; k++) { const a = turn + from + ((to - from) * k) / 8; this.grow(x + r * Math.cos(a), y + r * Math.sin(a)); }
  }
  line(layer, from, to) {
    const a = this.at(from), b = this.at(to);
    this.add('LINE', layer, 'AcDbLine');
    this.w.pt(a[0], a[1], 10).pt(b[0], b[1], 11);
    this.grow(...a); this.grow(...b);
  }
  solid(layer, ring) {
    const [a, b, c, d = c] = ring.map((p) => this.at(p));
    this.add('SOLID', layer, 'AcDbTrace');
    this.w.pt(a[0], a[1], 10).pt(b[0], b[1], 11).pt(d[0], d[1], 12).pt(c[0], c[1], 13);
    for (const p of [a, b, c, d]) this.grow(...p);
  }
  fill(layer, rings, name) {
    const paths = rings.map((ring) => simplifyPath(ring.map((p) => this.at(p)), true)).filter((ring) => ring.length > 2);
    if (!paths.length) return null;
    for (const ring of paths) for (const [x, y] of ring) this.grow(x, y);
    const [[base]] = paths, across = 1.5;
    const block = (blockName, angle, under) => {
      const body = new Writer(), handle = this.handles.next(), cos = Math.cos(angle), sin = Math.sin(angle);
      if (under) this.insert(layer, under, [0, 0], across, body, handle);
      entity(body, this.handles, 'HATCH', layer, 'AcDbHatch', null, handle);
      body.pt(0, 0).g(210, 0).g(220, 0).g(230, 1).g(2, 'SOLID').g(70, 1).g(71, 0).g(91, paths.length);
      for (const ring of paths) {
        body.g(92, 3).g(72, 0).g(73, 1).g(93, ring.length);
        for (const [px, py] of ring) {
          const x = px - base[0], y = py - base[1];
          body.g(10, x * cos + y * sin).g(20, y * cos - x * sin);
        }
        body.g(97, 0);
      }
      body.g(75, 0).g(76, 1).g(98, 0);
      this.blocks.push({ name: blockName, handle, body });
      return blockName;
    };
    return this.insert(layer, block(name, this.angle, block(`${name}-UNDER`, this.angle + across)), base, this.angle);
  }
  block(layer, name, at, angle, draw) {
    const body = new Writer(), handle = this.handles.next(), { w } = this;
    Object.assign(this, { w: body, owner: handle, place: framed(at, angle) });
    draw();
    Object.assign(this, { w, owner: undefined, place: null });
    this.blocks.push({ name, handle, body });
    return this.insert(layer, name, at, angle);
  }
  insert(layer, name, [x, y], angle, w = this.w, owner = undefined) {
    const handle = entity(w, this.handles, 'INSERT', layer, 'AcDbBlockReference', null, owner);
    w.g(2, name).pt(x, y).g(50, ((angle * 180) / Math.PI + 360) % 360);
    return handle;
  }
  text(layer, s, point, h, { align = 0, middle = false, bold = false, color = null, turn = null } = {}) {
    const [x, y] = this.at(point);
    this.add('TEXT', layer, 'AcDbText', color);
    this.w.pt(x, y).g(40, h).g(1, encodeText(s)).g(50, ((turn ?? this.angle) * 180) / Math.PI).g(7, bold ? STYLE_BOLD : STYLE);
    if (align || middle) this.w.g(72, align).pt(x, y, 11);
    this.w.g(100, 'AcDbText');
    if (align || middle) this.w.g(73, middle ? 2 : 0);
    if (turn != null) { this.grow(x, y); return; }
    const [lx, ly] = this.toLevel([x, y]);
    const width = textWidth(s, h, bold), left = lx - (width * align) / 2, base = middle ? ly - h / 2 : ly;
    for (const [a, b] of [[0, -0.3], [width, -0.3], [width, 1.1], [0, 1.1]]) this.grow(...this.toDrawing([left + a, base + h * b]));
  }
}

function extentOf(groups) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const pts of groups) for (const [x, y] of pts) {
    b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y);
    b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y);
  }
  return Number.isFinite(b[0]) ? b : [0, 0, 10, 10];
}

function moduleSets(d, E) {
  if (d.moduleGroups?.length) {
    const groups = [...d.moduleGroups].sort((a, b) => a.inverter - b.inverter);
    return {
      layers: groups.map(({ inverter, color }) => ({ name: perInverter(DXF_LAYERS.MODULES, inverter), color: nearestAci(color, ACI.glass) })),
      modules: groups.flatMap(({ modules }, group) => modules.map((m) => ({ corners: E(m), group }))),
    };
  }
  return {
    layers: [{ name: DXF_LAYERS.MODULES, color: ACI.glass }],
    modules: (d.modules || []).map((m) => ({ corners: E(m), group: 0 })),
  };
}

const DC_KINDS = {
  positive: [DXF_ELECTRICAL_LAYERS.DC_POS, ACI.dcPos], negative: [DXF_ELECTRICAL_LAYERS.DC_NEG, ACI.dcNeg],
  links: [DXF_ELECTRICAL_LAYERS.DC_STRING, ACI.dcString], return: [DXF_ELECTRICAL_LAYERS.DC_STRING, ACI.dcString],
  bridge: [DXF_ELECTRICAL_LAYERS.DC_BRIDGE, ACI.dcRoute],
};
const hasHomeRuns = (dc = []) => dc.some(({ kind }) => !['links', 'return', 'bridge'].includes(kind));

function cableSets(electrical, E, overview) {
  const { trenches = [], dc = [], ac = [], bundles = [], acBundles } = electrical || {};
  const EL = DXF_ELECTRICAL_LAYERS;
  const ok = (points) => points?.length >= 2;
  const dcRoutes = overview ? bundles.filter(({ points }) => ok(points)) : [];
  const acRoutes = ac.filter(({ points }) => ok(points));
  const routed = dcRoutes.length > 0 && hasHomeRuns(dc);
  const acOverview = overview && (acBundles?.length ?? acRoutes.length) > 0;
  const sets = new Map(), seen = new Set();
  const add = (layer, color, ltype, points, { under = false, off = false, shared = false } = {}) => {
    const key = (pts) => pts.map(([x, y]) => `${x.toFixed(3)},${y.toFixed(3)}`).join(';');
    const forward = key(points), backward = key([...points].reverse());
    if (seen.has(`${layer}|${forward}`) || seen.has(`${layer}|${backward}`)) return;
    seen.add(`${layer}|${forward}`);
    if (!sets.has(layer)) sets.set(layer, { layer, color, ltype, under, off, shared, paths: [] });
    sets.get(layer).paths.push(points);
  };
  for (const points of trenches.filter(ok)) add(EL.TRENCHES, ACI.trench, DASHED, E(points));
  for (const { points } of dcRoutes) add(EL.DC_ROUTES, ACI.dcRoute, 'CONTINUOUS', E(points), { shared: true });
  if (acOverview && acBundles) for (const { points } of acBundles) {
    if (ok(points)) add(EL.AC_ROUTES, ACI.acRoute, 'CONTINUOUS', E(points), { shared: true });
  }
  const byInverter = (a, b) => (a.inverter ?? -1) - (b.inverter ?? -1);
  for (const { inverter, kind, points, ...route } of dc.filter(({ points }) => ok(points)).sort(byInverter)) {
    const [base, color] = DC_KINDS[kind] || [EL.DC, ACI.dc];
    const drawn = route.lane ? conductorShape(E(points), route) : E(points);
    add(perInverter(base, inverter), color, 'CONTINUOUS', drawn, { under: base === EL.DC_STRING, off: kind === 'bridge' ? dcRoutes.length > 0 : routed });
  }
  for (const { inverter, points } of acRoutes.sort(byInverter)) {
    const projected = E(points);
    add(perInverter(EL.AC, inverter), ACI.ac, 'CONTINUOUS', projected, { off: acOverview });
    if (acOverview && !acBundles) for (let i = 1; i < projected.length; i++) {
      add(EL.AC_ROUTES, ACI.acRoute, 'CONTINUOUS', projected.slice(i - 1, i + 1), { shared: true });
    }
  }
  return [...sets.values()];
}

function cableMarks(dw, layer, d, project) {
  const EL = DXF_ELECTRICAL_LAYERS, el = d.electrical || {};
  for (const { inverter, points } of el.jumpers || []) dw.line(layer(perInverter(EL.DC_JUMPER, inverter), ACI.dcString), project(points[0]), project(points[1]));
  for (const { point } of el.risers || []) dw.circle(layer(EL.DC_RISERS, ACI.dc), project(point), 0.15);
}

const framed = ([cx, cy], angle) => {
  const cos = Math.cos(angle), sin = Math.sin(angle);
  return ([u, v]) => [cx + u * cos - v * sin, cy + u * sin + v * cos];
};

function conductorEnds(dc, inverter, point, E) {
  const ends = [];
  for (const item of dc) {
    if (item.inverter !== inverter || !['positive', 'negative', 'pair'].includes(item.kind) || item.points?.length < 2) continue;
    const pts = E(item.points.slice(-2)), [a, b] = pts, len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-9 || Math.hypot(b[0] - point[0], b[1] - point[1]) > 6) continue;
    ends.push({ at: b, dir: [(b[0] - a[0]) / len, (b[1] - a[1]) / len] });
  }
  return ends;
}

function inverterHalfWidth(point, ends, maxWidth) {
  if (!ends.length) return maxWidth;
  const reach = Math.min(...ends.map(({ at, dir }) => Math.abs((at[0] - point[0]) * dir[0] + (at[1] - point[1]) * dir[1])));
  return Math.min(maxWidth, Math.max(reach, 0.05) / Math.hypot(1, 0.75));
}

function drawEquipment(dw, layer, item, angle) {
  const { w, h, center, shape, outlet, text, labelPoint, textH } = item;
  dw.poly(layer, shape);
  deviceMarks(dw, layer, shape, outlet, framed(center, angle), w, h);
  dw.text(layer, text, labelPoint, textH, { align: 1, bold: true });
}

function cableClipper(shapes, angle) {
  const sorted = [...shapes].sort((a, b) => a.point[0] - b.point[0]);
  const reach = sorted.reduce((max, { w, h }) => Math.max(max, Math.hypot(w, h)), 0);
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const local = ([x, y], [cx, cy]) => [(x - cx) * cos + (y - cy) * sin, (y - cy) * cos - (x - cx) * sin];
  return (a, b) => {
    const minX = Math.min(a[0], b[0]) - reach, maxX = Math.max(a[0], b[0]) + reach;
    const minY = Math.min(a[1], b[1]) - reach, maxY = Math.max(a[1], b[1]) + reach;
    let first = 0, last = sorted.length;
    while (first < last) {
      const mid = Math.floor((first + last) / 2);
      if (sorted[mid].point[0] < minX) first = mid + 1; else last = mid;
    }
    let visible = [[0, 1]];
    for (let i = first; i < sorted.length && sorted[i].point[0] <= maxX && visible.length; i++) {
      const { point, w, h } = sorted[i];
      if (point[1] < minY || point[1] > maxY) continue;
      const start = local(a, point), end = local(b, point);
      let enter = 0, exit = 1;
      [w, h].forEach((size, k) => {
        const step = end[k] - start[k];
        if (Math.abs(step) < 1e-9) {
          if (Math.abs(start[k]) >= size) exit = 0;
        } else {
          const t1 = (-size - start[k]) / step, t2 = (size - start[k]) / step;
          enter = Math.max(enter, Math.min(t1, t2));
          exit = Math.min(exit, Math.max(t1, t2));
        }
      });
      if (enter >= exit) continue;
      visible = visible.flatMap(([lo, hi]) => {
        if (exit <= lo || enter >= hi) return [[lo, hi]];
        const pieces = [];
        if (lo < enter) pieces.push([lo, enter]);
        if (exit < hi) pieces.push([exit, hi]);
        return pieces;
      });
    }
    const at = (t) => a.map((v, k) => v + (b[k] - v) * t);
    return visible.map(([lo, hi]) => [at(lo), at(hi)]);
  };
}

function levelAngle([lon, lat], project, rowAngle) {
  if (rowAngle == null) return 0;
  const [x0, y0] = project([lon, lat]), [x1, y1] = project([lon + 1e-4, lat]);
  const off = rowAngle - Math.atan2(y1 - y0, x1 - x0), turn = Math.round(off / (Math.PI / 2)) * (Math.PI / 2);
  return Math.abs(off - turn) < 1e-3 && Math.abs(rowAngle - turn) > 1e-6 ? rowAngle - turn : 0;
}

function stringLabels(dw, name, labels, modules, project) {
  const centres = modules.filter(({ corners }) => corners.length === 4).map(({ corners: [a, b, c] }) => ({
    point: [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2],
    side: Math.min(Math.hypot(b[0] - a[0], b[1] - a[1]), Math.hypot(c[0] - b[0], c[1] - b[1])),
  }));
  if (!centres.length) return;
  for (const { string, point } of labels) {
    const [x, y] = project(point), far = ({ point: [cx, cy] }) => (cx - x) ** 2 + (cy - y) ** 2;
    const module = centres.reduce((best, item) => (far(item) < far(best) ? item : best));
    const text = `STR ${string + 1}`;
    dw.text(name, text, module.point, Math.min(0.5, (0.9 * module.side) / textWidth(text, 1, true)), { align: 1, middle: true, bold: true });
  }
}

function storageOutline(dw, name, corners, text, textH) {
  dw.poly(name, corners);
  const [a, b, c] = corners, along = [b[0] - a[0], b[1] - a[1]], across = [c[0] - b[0], c[1] - b[1]];
  const [long, short] = Math.hypot(...along) >= Math.hypot(...across) ? [along, across] : [across, along];
  let turn = Math.atan2(long[1], long[0]) - dw.angle;
  while (turn > (100 * Math.PI) / 180) turn -= Math.PI;
  while (turn <= (-80 * Math.PI) / 180) turn += Math.PI;
  const h = Math.min(textH, 0.5 * Math.hypot(...short), (0.9 * Math.hypot(...long)) / textWidth(text, 1, true));
  dw.text(name, text, [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2], h, { align: 1, middle: true, bold: true, turn: dw.angle + turn });
}

function insideSpot({ type, length: L, width: W }, circles, lines, h, level) {
  const wide = Math.max(...lines.map(({ s, bold }) => textWidth(s, 1, bold))), tall = 1.6 * lines.length - 0.6;
  if (type === 'control') {
    const size = Math.min(h, (0.8 * (Math.max(L, W) - 0.24)) / wide, (0.7 * (Math.min(L, W) - 0.24)) / tall);
    let turn = (W > L ? Math.PI / 2 : 0) + level;
    while (turn > (100 * Math.PI) / 180) turn -= Math.PI;
    while (turn <= (-80 * Math.PI) / 180) turn += Math.PI;
    return size >= 0.6 * h ? { size, turn: turn - level, at: [0, 0] } : null;
  }
  if (type !== 'tank' || Math.hypot(wide, tall) * h > 1.7 * (L / 2)) return null;
  const { at: [u, v], r } = circles.at(-1), x = Math.abs(u * Math.cos(level) - v * Math.sin(level)), y = Math.abs(u * Math.sin(level) + v * Math.cos(level));
  return x - r > (wide * h) / 2 + 0.3 * h || y - r > (tall * h) / 2 + 0.3 * h ? { size: h, turn: -level, at: [0, 0] } : null;
}

function drawObjects(dw, layer, objects, project, taken, h) {
  const plans = objects.map((item) => {
    const { angle, centre, place } = standing(item, (...p) => project(p)), plan = objectPlan(item);
    return { item, angle, centre, plan, box: boxOf(planPoints(plan).map((p) => dw.toLevel(place(p)))) };
  });
  for (const { box } of plans) taken.take(box);
  const count = new Map();
  for (const { item, angle, centre, plan, box } of plans) {
    const [name, color] = DXF_OBJECT_LAYERS[item.type], own = layer(name, color), n = (count.get(item.type) || 0) + 1, level = angle - dw.angle;
    count.set(item.type, n);
    const lines = item.named ? [{ s: item.name, bold: true }] : [];
    let spot = lines.length ? insideSpot(item, plan.circles, lines, h, level) : null;
    if (lines.length && !spot) {
      const w = Math.max(...lines.map(({ s, bold }) => textWidth(s, h, bold))), tall = (1.6 * lines.length - 0.6) * h;
      const { box: at } = besideSpot(taken, box, w, tall, 0.7 * h, true), middle = dw.toDrawing([(at[0] + at[2]) / 2, (at[1] + at[3]) / 2]);
      taken.take([at[0], at[1] - 0.3 * h, at[2], at[3] + 0.3 * h]);
      for (const [x, y] of [[at[0], at[1]], [at[2], at[1]], [at[2], at[3]], [at[0], at[3]]]) dw.grow(...dw.toDrawing([x, y]));
      const [dx, dy] = [middle[0] - centre[0], middle[1] - centre[1]], c = Math.cos(angle), s = Math.sin(angle);
      spot = { size: h, turn: -level, at: [dx * c + dy * s, dy * c - dx * s] };
    }
    dw.block(own, `${name}-${n}`, centre, angle, () => {
      drawPlan(dw, own, plan);
      if (!spot) return;
      const { size, turn, at: [u, v] } = spot;
      lines.forEach(({ s, bold }, i) => {
        const up = 1.6 * size * ((lines.length - 1) / 2 - i);
        dw.text(own, s, [u - up * Math.sin(turn), v + up * Math.cos(turn)], size, { align: 1, middle: true, bold, turn });
      });
    });
  }
}

function infoOf(d) {
  if (d.info) return d.info;
  const lines = (d.lines || []).filter((s) => s != null && String(s).trim() !== '').map(String);
  if (!lines.length) return {};
  return { title: lines[0], rows: lines.slice(1).map((s) => {
    const i = s.indexOf(': ');
    return i > 0 ? [s.slice(0, i), s.slice(i + 2)] : ['', s];
  }) };
}

function siteCentre(ring) {
  if (!ring?.length) return '';
  const [w, s, e, n] = boxOf(ring);
  return `${((s + n) / 2).toFixed(6)}, ${((w + e) / 2).toFixed(6)} (WGS84)`;
}

export function buildLayoutDXF(d) {
  const parts = projected(d), { points, angle } = parts;
  const { toLevel } = new Drawing(angle, points[0] || [0, 0]), [x0, y0, x1, y1] = extentOf([points.map(toLevel)]);
  const need = Math.max((x1 - x0) / PLAN_ROOM[0], (y1 - y0) / PLAN_ROOM[1]) * 1000;
  const ratios = RATIOS.filter((r) => r >= need), giant = Math.max(1, Math.ceil(need / 10000), RATIOS.at(-1) / 10000 + 1);
  for (let k = 0; k < 20; k++) ratios.push((giant + k) * 10000);
  for (const ratio of ratios) {
    const sheet = drawLayout(d, parts, ratio);
    const [w, s, e, n] = sheet.dw.levelBox;
    if (ratio === ratios.at(-1) || (e - w <= PLAN_ROOM[0] * sheet.u && n - s <= PLAN_ROOM[1] * sheet.u)) return finished(d, sheet, ratio);
  }
}

function projected(d) {
  const project = ([lon, lat]) => wgsToEgsa(lon, lat);
  const E = (ring) => ring.map(project);
  const sites = (d.sites || []).map(E);
  const roads = drawnRoads(d.roads, d.sites, d.origin, project);
  const pv = moduleSets(d, E);
  const { inverters = [], outlet } = d.electrical || {};
  const equipment = inverters.filter(({ point }) => point).map(({ inverter, name, point }) => ({ inverter, name, point: project(point) }));
  const panel = outlet ? project(outlet) : null;
  const stations = (d.electrical?.substations || []).map((station) => ({
    ...station, ring: E(station.corners), walls: station.walls.map(E), lv: project(station.panel),
  }));

  const objects = (d.storage || []).filter(isObject);
  const storage = (d.storage || []).filter((item) => !isObject(item)).map(({ name, corners }) => ({ name, ring: E(corners) }));

  const points = [...sites, ...roads.flatMap(({ fills }) => fills.flat()), ...pv.modules.map((m) => m.corners),
    equipment.map(({ point }) => point), panel ? [panel] : [], ...stations.map(({ ring }) => ring), ...storage.map((item) => item.ring), ...objects.map(({ corners }) => E(corners))].flat();
  const cables = cableSets(d.electrical, E, d.cableOverview === true);
  const [fa, fb] = pv.modules[0]?.corners || [[0, 0], [1, 0]];
  const rowAngle = Math.atan2(fb[1] - fa[1], fb[0] - fa[0]), reference = d.origin || d.sites?.[0]?.[0];
  const angle = reference ? levelAngle(reference, project, pv.modules.length ? rowAngle : null) : 0;
  return { project, E, sites, roads, pv, equipment, panel, stations, objects, storage, points, cables, rowAngle, angle };
}

function drawLayout(d, { project, E, sites, roads, pv, equipment, panel, stations, objects, storage, points, cables, rowAngle, angle }, ratio) {
  const u = ratio / 1000, plan = extentOf([points]);
  const L = DXF_LAYERS, EL = DXF_ELECTRICAL_LAYERS;
  const hasSharedDC = cables.some(({ layer }) => layer === EL.DC_ROUTES) && hasHomeRuns(d.electrical?.dc);

  const symbol = Math.min(1.35 * u, 0.55);
  const textH = 2 * u;
  const items = equipment.map(({ inverter, name, point }) => {
    const ends = d.cableOverview ? [] : conductorEnds(d.electrical?.dc || [], inverter, point, E);
    const w = inverterHalfWidth(point, ends, symbol);
    return { point, w, h: 0.75 * w, text: name || `INV-${inverter + 1}` };
  });
  if (panel) items.push({ point: panel, w: 1.2 * symbol, h: 0.8 * symbol, text: d.labels?.outlet || 'AC', outlet: true });
  const annotated = placeEquipment(items.map((item) => ({
    ...item, textH, textW: textWidth(item.text, textH, true),
  })), pv.modules, rowAngle, plan, u, d.cableOverview ? cables.filter(({ shared }) => shared).flatMap(({ paths }) => paths) : []);
  const shapes = annotated.map(({ center, w, h }) => ({ point: center, w, h }));
  const clip = d.cableOverview ? cableClipper(shapes, rowAngle) : null;

  const layers = new Map();
  const layer = (name, color, ltype = 'CONTINUOUS', off = false) => {
    if (!layers.has(name)) layers.set(name, { color, ltype, off, weight: weightOf(name) });
    return name;
  };
  const dw = new Drawing(angle, [plan[0], plan[1]]);
  const cableWidth = Math.min(0.24, Math.max(0.06, 0.3 * u));

  const fills = roads.map((road, i) => road.fills.map((paths, k) => dw.fill(layer(L.ROADS_FILL, ACI.roadFill), paths,
    `PV-ROAD-${i + 1}${k ? `-${k + 1}` : ''}`)));
  const groups = roads.map(({ outline }, i) => ({
    name: `PV-ROAD-${i + 1}`,
    members: [...fills[i], ...outline.map(({ points, closed }) => dw.poly(layer(L.ROADS, ACI.road), points, closed))].filter(Boolean),
  })).filter(({ members }) => members.length);
  for (const ring of sites) dw.poly(layer(L.BOUNDARY, ACI.boundary, DASHDOT), ring, true, 128);
  const drawCables = (under) => {
    for (const { layer: name, color, ltype, under: below, off, shared, paths } of cables) {
      if (below !== under) continue;
      const cableLayer = layer(name, color, ltype, off);
      if (shared) {
        const visible = paths.flatMap((pts) => pts.slice(1).flatMap((p, i) => clip(pts[i], p)));
        for (const path of joinSegments(visible)) dw.poly(cableLayer, path, false, 0, { width: cableWidth, eps: 0.002 });
      } else for (const pts of paths) dw.poly(cableLayer, pts, false, ltype === 'CONTINUOUS' ? 0 : 128);
    }
  };
  drawCables(true);

  for (const { corners, group } of pv.modules) {
    if (corners.length !== 4) continue;
    const { name, color } = pv.layers[group];
    dw.poly(layer(name, color), corners);
  }

  const written = [];
  for (const { ring, walls, lv, name, kva, id } of stations) {
    const outline = layer(EL.SUBSTATION, ACI.equipment);
    dw.poly(outline, ring);
    for (const [a, b] of walls) dw.line(outline, a, b);
    const s = 0.3;
    dw.poly(outline, [[lv[0] - s, lv[1] - s], [lv[0] + s, lv[1] - s], [lv[0] + s, lv[1] + s], [lv[0] - s, lv[1] + s]]);
    const text = d.labels?.substation?.({ id, name, kva }) || name || `SS-${id + 1}`;
    const centre = [ring.reduce((sum, [x]) => sum + x, 0) / 4, ring.reduce((sum, [, y]) => sum + y, 0) / 4];
    const side = Math.min(Math.hypot(ring[1][0] - ring[0][0], ring[1][1] - ring[0][1]), Math.hypot(ring[3][0] - ring[0][0], ring[3][1] - ring[0][1]));
    const top = Math.max(...ring.map(dw.toLevel).map(([, y]) => y));
    const [lx] = dw.toLevel(centre);
    dw.level = true;
    dw.text(outline, text, [lx, top + 0.6 * textH], Math.max(0.4, Math.min(textH, side)), { align: 1, bold: true });
    dw.level = false;
    const high = Math.max(0.4, Math.min(textH, side)), half = textWidth(text, high, true) / 2;
    written.push([lx - half, top + 0.6 * textH, lx + half, top + 0.6 * textH + high]);
  }
  for (const { ring, name } of storage) storageOutline(dw, layer(EL.STORAGE, ACI.storage), ring, name, textH);
  drawCables(false);
  cableMarks(dw, layer, d, project);
  if (d.electrical?.stringLabels?.length) stringLabels(dw, layer(EL.STRINGS, ACI.text), d.electrical.stringLabels, pv.modules, project);
  for (const item of annotated) {
    if (item.leader) dw.line(layer(EL.LEADERS, ACI.grid), ...item.leader);
    drawEquipment(dw, layer(item.outlet ? EL.OUTLET : EL.INVERTERS, ACI.equipment), item, rowAngle);
  }
  for (const { polarity, point } of d.electrical?.terminals || []) {
    const name = layer(EL.TERMINALS, ACI.dc, 'CONTINUOUS', hasSharedDC);
    const positive = polarity === 'positive';
    dw.text(name, positive ? '+' : '−', project(point), 1.2 * u, { align: 1, middle: true, color: positive ? ACI.dcPos : ACI.dcNeg });
  }
  if (objects.length) {
    const h = 1.6 * u, taken = takenCells(0.6 * h), level = (ring) => ring.map(dw.toLevel);
    for (const { fills: areas } of roads) for (const paths of areas) taken.area(paths.map(level), 3);
    for (const { paths, off } of cables) if (!off) for (const path of paths) taken.line(level(path), 4);
    for (const { corners } of pv.modules) taken.take(boxOf(level(corners)), 1);
    for (const ring of sites) taken.line(level([...ring, ring[0]]), 3);
    for (const { ring } of [...stations, ...storage]) taken.take(boxOf(level(ring)));
    for (const box of written) taken.take(box);
    for (const { center, w, h: high, labelPoint, textW, textH: tall } of annotated) {
      const [x, y] = dw.toLevel(center), [lx, ly] = dw.toLevel(labelPoint);
      taken.take([x - w, y - high, x + w, y + high], BUSY);
      taken.take([lx - textW / 2, ly, lx + textW / 2, ly + tall], BUSY);
    }
    drawObjects(dw, layer, objects, project, taken, h);
  }
  return { dw, layers, layer, groups, u, cableWidth, stations, inverters: equipment.length };
}

function finished(d, { dw, layers, layer, groups, u, cableWidth, stations, inverters }, ratio) {
  const L = DXF_LAYERS, info = infoOf(d);
  if (!dw.levelBox.every(Number.isFinite)) dw.grow(0, 0);
  dw.level = true;
  const rows = d.legend ? legendRows(layers, {
    u, cableWidth, names: { ...L, ...DXF_ELECTRICAL_LAYERS, OBJECTS: DXF_OBJECT_LAYERS }, colors: ACI, storage: d.storage, inverters,
    stations: stations.map(({ ring, walls, lv }) => ({ ring: ring.map(dw.toLevel), walls: walls.map((wall) => wall.map(dw.toLevel)), lv: dw.toLevel(lv) })),
  }) : [];
  if (rows.length) layer(LEGEND_LAYER, ACI.text);
  for (const name of [L.FRAME, L.TITLE, L.NORTH, L.SCALE]) layer(name, ACI.text);
  layer(L.TITLE_GRID, ACI.grid);
  layers.set(L.FRAME_EDGE, { color: ACI.grid, ltype: 'CONTINUOUS', off: false, unplotted: true });
  const sheet = drawSheet(dw, L, {
    info: { crs: 'GGRS87 (EPSG:2100)', ...info, location: info.location || siteCentre(d.sites?.[0]) },
    legend: rows.length ? { ...d.legend, rows } : null, ratio, u, gridColor: ACI.grid,
  });
  return dxfDocument(dw, layers, [...groups, ...sheet.groups], u, sheet.page);
}

const esc = (s) => String(s).replace(/[^\u0009\u000a\u000d\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '').replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
const html = (s) => esc(esc(s));
const coords = (pts) => pts.map(([lon, lat, height]) =>
  `${lon.toFixed(8)},${lat.toFixed(8)},${height == null ? '0' : height.toFixed(3)}`).join(' ');
const ring = (pts) => coords([...pts, pts[0]]);
const poly = (pts, elevated = false) => `<Polygon>${elevated ? '<altitudeMode>relativeToGround</altitudeMode>' : ''}<outerBoundaryIs><LinearRing><coordinates>${ring(pts)}</coordinates></LinearRing></outerBoundaryIs></Polygon>`;
const holed = ([outer, ...holes]) => `<Polygon>${[outer, ...holes].map((pts, i) => {
  const side = i ? 'innerBoundaryIs' : 'outerBoundaryIs';
  return `<${side}><LinearRing><coordinates>${ring(pts)}</coordinates></LinearRing></${side}>`;
}).join('')}</Polygon>`;
const extruded = (pts, roof) => `<Polygon><extrude>1</extrude><altitudeMode>relativeToGround</altitudeMode><outerBoundaryIs><LinearRing><coordinates>${ring(pts.map(([lon, lat]) => [lon, lat, roof([lon, lat])]))}</coordinates></LinearRing></outerBoundaryIs></Polygon>`;
const point = ([lon, lat], height) => (height
  ? `<Point><altitudeMode>relativeToGround</altitudeMode><coordinates>${coords([[lon, lat, height]])}</coordinates></Point>`
  : `<Point><coordinates>${coords([[lon, lat]])}</coordinates></Point>`);
const kmlColor = (hex, alpha = 1) => {
  const h = hex.replace('#', '');
  return `${Math.round(alpha * 255).toString(16).padStart(2, '0')}${h.slice(4, 6)}${h.slice(2, 4)}${h.slice(0, 2)}`;
};
const KML_COLORS = {
  lime: '#c8f03c', ac: '#ceadf3', concrete: '#ced1c9', roof: '#171d19',
  container: '#579991', cabinet: '#d9e0de', pcs: '#6b78b3',
  camera: '#d7dbde', weather: '#e4e9ec', control: '#ebe8df', gate: '#4d6b57', light: '#bfc6cc', rod: '#a4adb6', fire: '#c82323', tank: '#5b99c7',
};

const centroid = (pts) => [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];

function placemark({ name, style, rows, data, geometry }) {
  const shown = (rows || []).filter(([, v]) => v != null && v !== '');
  const description = shown.length ? `<description>${shown.map(([k, v]) => `${html(k)}: ${html(v)}`).join('&lt;br&gt;')}</description>` : '';
  const extended = data ? `<ExtendedData>${Object.entries(data).filter(([, v]) => v != null && v !== '')
    .map(([k, v]) => `<Data name="${esc(k)}"><value>${esc(v)}</value></Data>`).join('')}</ExtendedData>` : '';
  return `<Placemark><name>${esc(name)}</name>${description}<styleUrl>#${style}</styleUrl>${extended}${geometry}</Placemark>`;
}
const folder = (name, items) => (items.length ? `<Folder><name>${esc(name)}</name>\n${items.join('\n')}\n</Folder>` : '');

const KML_NAMES = {
  folders: { sites: 'Sites', roads: 'Roads', modules: 'Modules', substations: 'Substations', storage: 'Storage', objects: 'Site equipment', inverters: 'Inverters' },
  fields: { kind: 'Kind', station: 'Substation', kva: 'kVA', size: 'L × W × H (m)', inverters: 'Inverters', strings: 'Strings' },
  site: (n) => `Site ${n}`, road: (n) => `Road ${n}`, modules: 'Modules', outlet: 'AC panel',
  storageType: (type) => ({
    container: 'Battery', cabinet: 'Cabinet', pcs: 'PCS', camera: 'Camera mast', weather: 'Weather station', control: 'Control house', gate: 'Gate',
    light: 'Lighting mast', rod: 'Lightning rod', fire: 'Fire point', tank: 'Water tank',
  }[type] || type),
};

function equipmentMarks(solution, N, roofOf) {
  const F = N.fields, metres = numberFormat(2, 2), out = { substations: [], inverters: [] };
  if (!solution) return out;
  const inverterName = (id) => N.inverter?.(id) || solution.inverterById?.get(id)?.name || `INV-${id + 1}`;
  const stationName = (id) => N.station?.(id) || solution.substationById?.get(id)?.name || `SS-${id + 1}`;
  const kva = (value) => (N.kva ? N.kva(value) : String(Math.round(value)));

  for (const station of solution.substations || []) {
    const corners = station.corners || substationGeometry(station).corners;
    const height = Number.isFinite(station.height) && station.height > 0 ? station.height : 0;
    const name = stationName(station.id);
    const roof = roofOf?.(corners, height) ?? (() => height);
    out.substations.push(placemark({
      name: `${name} · ${kva(station.kva)} kVA`, style: 'ss',
      rows: [[F.kva, kva(station.kva)], [F.size, [station.length, station.width, station.height].filter(Number.isFinite).map((v) => metres.format(v)).join(' × ')],
        [F.inverters, (station.inverters || []).map(inverterName).join(', ')]],
      data: { name, kva: station.kva, length_m: station.length, width_m: station.width, height_m: station.height },
      geometry: `<MultiGeometry>${point(centroid(corners), height && roof(centroid(corners)))}${height ? extruded(corners, roof) : poly(corners)}</MultiGeometry>`,
    }));
  }

  const perInverter = new Map((solution.schedule?.inverters || []).map((row) => [row.inverter, row]));
  for (const entry of solution.inverters || []) {
    const id = entry.id ?? entry.inverter;
    if (!Array.isArray(entry.point)) continue;
    const owner = entry.owner ?? solution.owners?.get?.(id) ?? null;
    const station = owner != null ? stationName(owner) : solution.outlet ? N.outlet : null;
    const strings = perInverter.get(id)?.strings ?? null;
    out.inverters.push(placemark({
      name: inverterName(id), style: 'inv', rows: [[F.station, station], [F.strings, strings]],
      data: { name: inverterName(id), station, strings }, geometry: point(entry.point),
    }));
  }
  if (!(solution.substations || []).length && Array.isArray(solution.outlet)) {
    out.inverters.push(placemark({ name: N.outlet, style: 'outlet', geometry: point(solution.outlet) }));
  }
  return out;
}

function storageMarks(storage, N, roofOf) {
  const metres = numberFormat(2, 2);
  return storage.map(({ name, type, corners, length, width, height, roof = roofOf?.(corners, height) ?? (() => height) }) => placemark({
    name, style: `st-${type}`,
    rows: [[N.fields.kind, N.storageType(type)], [N.fields.size, [length, width, height].map((v) => metres.format(v)).join(' × ')]],
    data: { name, type, length_m: length, width_m: width, height_m: height },
    geometry: `<MultiGeometry>${point(centroid(corners), roof(centroid(corners)))}${extruded(corners, roof)}</MultiGeometry>`,
  }));
}

function objectMarks(objects, N, over = () => (_, z) => z) {
  return objects.map((item) => {
    const place = objectPlace(item), height = over(objectOutline(item).map(place));
    const at = ([u, v, z]) => { const p = place([u, v]); return [...p, height(p, z)]; };
    const bodies = objectSolids(item).map((solid) => {
      const { points, faces: [under, top, ...walls] } = solidMesh(solid), face = (f) => f.map((i) => at(points[i]));
      if (grounded(solid) && (solid.size || solid.top === solid.r)) {
        const heights = new Map(face(top).map((p) => [`${p[0]},${p[1]}`, p[2]]));
        return extruded(face(top), ([lon, lat]) => heights.get(`${lon},${lat}`));
      }
      return [...(grounded(solid) ? [] : [under]), top, ...walls].map((f) => poly(face(f), true)).join('');
    });
    const { type, name, length, width, height: high, option } = item;
    return placemark({
      name, style: `ob-${type}`, rows: [[N.fields.kind, N.storageType(type)], ...(item.details || [])],
      data: { name, type, ...(type === 'tank' ? { radius_m: length / 2 } : { length_m: length, width_m: width }), height_m: high, option },
      geometry: `<MultiGeometry>${point(item.point, at([0, 0, high])[2])}${bodies.join('')}</MultiGeometry>`,
    });
  });
}

export function buildLayoutKML(d) {
  const N = { ...KML_NAMES, ...(d.names || {}), folders: { ...KML_NAMES.folders, ...(d.names?.folders || {}) }, fields: { ...KML_NAMES.fields, ...(d.names?.fields || {}) } };
  const parts = [];
  parts.push('<?xml version="1.0" encoding="UTF-8"?>');
  parts.push('<kml xmlns="http://www.opengis.net/kml/2.2"><Document>');
  parts.push(`<name>${esc(d.title)}</name><description>${esc((d.lines || []).join('\n'))}</description>`);
  if (d.view) {
    const { lon, lat, heading, range } = d.view;
    parts.push(`<LookAt><longitude>${lon.toFixed(8)}</longitude><latitude>${lat.toFixed(8)}</latitude><heading>${heading.toFixed(1)}</heading><tilt>53</tilt><range>${range.toFixed(1)}</range><altitudeMode>clampToGround</altitudeMode></LookAt>`);
  }
  parts.push('<Style id="site"><LineStyle><color>ff3cf0c8</color><width>2.5</width></LineStyle><PolyStyle><fill>0</fill></PolyStyle></Style>');
  const roads = roadPolygons(d.roads, d.sites, d.origin);
  if (roads.length) parts.push('<Style id="road"><PolyStyle><color>ff8b8277</color><outline>0</outline></PolyStyle></Style>');
  parts.push('<Style id="pv"><LineStyle><color>ffffc09f</color><width>0.6</width></LineStyle><PolyStyle><color>e66e3a1f</color></PolyStyle></Style>');
  const el = equipmentMarks(d.electrical, N, d.roof);
  if (d.electrical) {
    const C = KML_COLORS;
    parts.push(`<Style id="ss"><IconStyle><scale>0</scale></IconStyle><LabelStyle><color>${kmlColor(C.lime)}</color></LabelStyle><LineStyle><color>${kmlColor(C.roof)}</color><width>1.5</width></LineStyle><PolyStyle><color>${kmlColor(C.concrete, 0.95)}</color></PolyStyle></Style>`);
    parts.push(`<Style id="inv"><IconStyle><color>${kmlColor(C.lime)}</color><scale>0.9</scale></IconStyle><LabelStyle><scale>0.8</scale></LabelStyle></Style>`);
    parts.push(`<Style id="outlet"><IconStyle><color>${kmlColor(C.ac)}</color><scale>0.9</scale></IconStyle><LabelStyle><scale>0.8</scale></LabelStyle></Style>`);
  }

  const storage = (d.storage || []).filter((item) => !isObject(item)), objects = (d.storage || []).filter(isObject);
  for (const type of new Set(storage.map((item) => item.type))) {
    parts.push(`<Style id="st-${type}"><IconStyle><scale>0</scale></IconStyle><LabelStyle><color>${kmlColor(KML_COLORS.lime)}</color><scale>0.8</scale></LabelStyle><LineStyle><color>${kmlColor(KML_COLORS.roof)}</color><width>1.5</width></LineStyle><PolyStyle><color>${kmlColor(KML_COLORS[type], 0.95)}</color></PolyStyle></Style>`);
  }

  for (const type of new Set(objects.map((item) => item.type))) {
    const color = kmlColor(KML_COLORS[type]);
    parts.push(`<Style id="ob-${type}"><IconStyle><scale>0</scale></IconStyle><LabelStyle><color>${kmlColor(KML_COLORS.lime)}</color><scale>0.8</scale></LabelStyle><LineStyle><color>${color}</color><width>1.5</width></LineStyle><PolyStyle><color>${color}</color></PolyStyle></Style>`);
  }

  const siteItems = [];
  (d.sites || []).forEach((b, i) => siteItems.push(`<Placemark><name>${esc(N.site(i + 1))}</name><styleUrl>#site</styleUrl>${poly(b)}</Placemark>`));
  const roadItems = roads.flatMap((polygons, i) => (polygons.length
    ? [`<Placemark><name>${esc(N.road(i + 1))}</name><styleUrl>#road</styleUrl><MultiGeometry>${polygons.map(holed).join('')}</MultiGeometry></Placemark>`] : []));
  const moduleItems = (d.modules || []).length
    ? [`<Placemark><name>${esc(N.modules)}</name><styleUrl>#pv</styleUrl><MultiGeometry>${d.modules.map((m) => poly(m, m[0].length === 3)).join('')}</MultiGeometry></Placemark>`]
    : [];
  parts.push(...[
    folder(N.folders.sites, siteItems), folder(N.folders.roads, roadItems), folder(N.folders.modules, moduleItems),
    folder(N.folders.substations, el.substations), folder(N.folders.storage, storageMarks(storage, N, d.roof)),
    folder(N.folders.objects, objectMarks(objects, N, d.over)), folder(N.folders.inverters, el.inverters),
  ].filter(Boolean));
  parts.push('</Document></kml>');
  return parts.join('\n');
}
