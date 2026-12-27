import { inverterColor } from '../inverter-plan.js?v=__BUILD__';
import { acCableShape, laneShape, trenchCableLanes } from './cable-graphics.js?v=__BUILD__';
import { conductorShape } from './cable-clearance.js?v=__BUILD__';
import { besideStrings } from './string-lines.js?v=__BUILD__';
import { sharedManualSegments } from './manual-route-overview.js?v=__BUILD__';

const DC = '#f4f8f6', AC = '#ceadf3', AC_ON = '#8b3ff0', AC_CORE = '#7a34d6', LIME = '#c8f03c';
const PLUS = '#f5324a', MINUS = '#16181b', EDGE = '#ffffff';
const JACKET = '#0c100d', AC_JACKET = '#2a1740';
const ALERT = '#ff4d4d';
const TRENCH = '#8f9c92', DITCH = '#1c221e';
const INK = '#171d19', REST = 0.3;
const laneCache = new WeakMap();
const boxCache = new WeakMap();

function bounds(points) {
  let box = boxCache.get(points);
  if (!box) {
    box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [lon, lat] of points) {
      box[0] = Math.min(box[0], lon); box[1] = Math.min(box[1], lat);
      box[2] = Math.max(box[2], lon); box[3] = Math.max(box[3], lat);
    }
    boxCache.set(points, box);
  }
  return box;
}

function laneOffsets(lanes, metresPerPixel) {
  return lanes.map(({ offset, count, width, gap = 0 }) => (count > 1
    ? offset * Math.min(Math.max(gap / metresPerPixel, 1.5), Math.max((0.7 * width) / metresPerPixel, 10) / (count - 1)) : 0));
}

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

function widthsAt(mpp) {
  const slim = clamp(0.3 / mpp, 0.55, 1);
  const base = clamp(1.6 + 0.05 / mpp, 1.7, 3.6);
  return {
    dc: (level) => (base + 0.5 * level) * slim,
    ac: (level) => (base + 2.6 + 0.3 * level) * slim,
    acCore: clamp(0.42 * base * slim, 1, 1.8),
    casing: 2.4 * slim,
    core: clamp(1.9 + 0.035 / mpp, 1.9, 3.2),
  };
}
const levelOf = (count = 1) => Math.min(4, Math.ceil(Math.log2(count)));

const runsCache = new WeakMap();
function sharedRuns(all, use, key, routes) {
  if (!runsCache.has(all)) runsCache.set(all, {});
  const kept = runsCache.get(all);
  if (kept[use]?.key !== key) kept[use] = { key, runs: sharedManualSegments(routes().filter(({ points }) => points.length > 1)) };
  return kept[use].runs;
}

function crossesBox(a, b, [x0, y0, x1, y1]) {
  let from = 0, to = 1;
  for (const [p, d, low, high] of [[a[0], b[0] - a[0], x0, x1], [a[1], b[1] - a[1], y0, y1]]) {
    if (Math.abs(d) < 1e-9) { if (p < low || p > high) return false; continue; }
    const s = (low - p) / d, t = (high - p) / d;
    from = Math.max(from, Math.min(s, t)); to = Math.min(to, Math.max(s, t));
  }
  return from <= to;
}

function moduleOrder(pieces, start) {
  const same = (a, b) => Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9;
  const left = [...pieces], order = [start];
  for (let found = true; found;) {
    found = false;
    for (let i = 0; i < left.length && !found; i++) {
      const { kind, points } = left[i], at = order.at(-1);
      const line = same(points[0], at) ? points : same(points.at(-1), at) ? [...points].reverse() : null;
      if (!line) continue;
      order.push(...(kind === 'bridge' ? [line.at(-1)] : line.slice(1)));
      left.splice(i, 1);
      found = true;
    }
  }
  return order;
}

const touches = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
function labelSpots(items, taken, sides) {
  const boxes = [...taken], spots = [];
  for (const { text, box: [x0, y0, x1, y1], half, hover } of [...items].sort((a, b) => Number(b.hover) - Number(a.hover))) {
    if (!hover && Math.min(x1 - x0, y1 - y0) < 8) continue;
    const mid = (x0 + x1) / 2, inside = x1 - x0 > 2 * half + 4 && y1 - y0 > 18, shift = half + 2 - (x1 - x0) / 2;
    const places = inside ? [[mid, (y0 + y1) / 2]] : [y0 - 10, y1 + 10].flatMap((y) => sides.map((side) => [mid + side * shift, y]));
    const around = ([x, y]) => [x - half - 2, y - 8, x + half + 2, y + 8];
    const place = places.find((at) => !boxes.some((box) => touches(around(at), box))) ?? (hover ? places[0] : null);
    if (!place) continue;
    boxes.push(around(place));
    spots.push({ text, x: place[0], y: place[1], half, hover });
  }
  return spots;
}
export function endLabelSpots(items, taken = []) {
  return [[0], [-1, 1], [1, -1]].map((sides) => labelSpots(items, taken, sides)).reduce((best, next) => (next.length > best.length ? next : best));
}

export function drawElectricalOverlay(ctx, map, { data, focus, axis, draft, trenches = [], detail = false, terminals: allTerminals = false }) {
  const project = (point) => map.lonLatToScreen(...point);
  const trace = (points, newPath = true) => {
    if (points.length < 2) return;
    if (newPath) ctx.beginPath();
    ctx.moveTo(...points[0]);
    for (let i = 1; i < points.length; i++) ctx.lineTo(...points[i]);
  };
  const path = (points) => { if (points.length >= 2) { trace(points.map(project)); ctx.stroke(); } };
  const stroke = (color, width, dash = []) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.setLineDash(dash);
  };
  const strokeAll = (shapes, layers) => {
    const drawn = shapes.filter((points) => points.length >= 2);
    if (!drawn.length) return;
    ctx.beginPath();
    for (const points of drawn) trace(points, false);
    for (const layer of layers) { stroke(...layer); ctx.stroke(); }
  };
  const cables = (routes, width, casing, color, jacket) => {
    const levels = [];
    for (const { points, count } of routes) if (onScreen(points)) (levels[levelOf(count)] ||= []).push(points.map(project));
    levels.forEach((shapes, level) => strokeAll(shapes, [[jacket, width(level) + casing]]));
    for (let level = levels.length; level--;) if (levels[level]) {
      strokeAll(levels[level], [[color, width(level)]]);
    }
  };
  const pill = (text, x, y, half, { fill = 'rgba(12, 16, 13, 0.86)', ink = '#ffffff', edge = null, height = 14 } = {}) => {
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(x - half, y - height / 2, half * 2, height, height / 2) : ctx.rect(x - half, y - height / 2, half * 2, height);
    ctx.fillStyle = fill;
    ctx.fill();
    if (edge) { stroke(edge, 1.4); ctx.stroke(); }
    ctx.fillStyle = ink;
    ctx.fillText(text, x, y + 0.5);
  };
  ctx.save();
  ctx.lineJoin = ctx.lineCap = 'round';
  if (axis) {
    stroke('#d8e6e1', 1, [4, 5]);
    path(axis);
    ctx.setLineDash([]);
    ctx.fillStyle = INK;
    for (const point of axis) {
      const [x, y] = project(point);
      ctx.fillRect(x - 3, y - 3, 6, 6);
      ctx.strokeRect(x - 3, y - 3, 6, 6);
    }
  }
  const mpp = map.metresPerPixel();
  const widths = widthsAt(mpp);
  const [west, north] = map.screenToLonLat ? map.screenToLonLat(-40, -40) : [-Infinity, Infinity];
  const [east, south] = map.screenToLonLat ? map.screenToLonLat(map.width + 40, map.height + 40) : [Infinity, -Infinity];
  const onScreen = (points) => {
    const [x0, y0, x1, y1] = bounds(points);
    return x1 >= west && x0 <= east && y1 >= south && y0 <= north;
  };
  const near = ([x, y], margin = 10) => x >= -margin && y >= -margin && x <= map.width + margin && y <= map.height + margin;
  const hasSelection = Boolean(focus?.size || focus?.inverter >= 0);
  const selected = (inverter, string = -1) => hasSelection && (focus.has
    ? focus.has(inverter, string)
    : inverter === focus.inverter && (string < 0 || focus.string < 0 || string === focus.string));
  const acActive = ({ inverter }) => !focus?.strings && selected(inverter);

  const slim = clamp(0.3 / mpp, 0.55, 1);
  ctx.globalAlpha = hasSelection ? 0.55 : 1;
  strokeAll(trenches.filter(onScreen).map((line) => line.map(project)), [[JACKET, 9 * slim], [TRENCH, 7.4 * slim], [DITCH, 5.4 * slim]]);
  ctx.globalAlpha = 1;

  const beside = besideStrings(data.dc);
  const chainOf = ({ routes, positive, negative }) => {
    const pieces = routes.filter((route) => !isRun(route) && route.points.length > 1);
    if (!pieces.length || !pieces.some(({ points }) => onScreen(points))) return null;
    const centres = moduleOrder(pieces, positive || pieces[0].points[0]);
    const raw = centres.map(project), away = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    let module = Infinity, along = [1, 0];
    raw.slice(1).forEach((b, i) => {
      const step = away(b, raw[i]);
      if (step > 0 && step < module) { module = step; along = [(b[0] - raw[i][0]) / step, (b[1] - raw[i][1]) / step]; }
    });
    const lines = pieces.filter(({ kind }) => kind === 'bridge').map(({ points }) => points);
    const bridged = centres.slice(1).map((b, i) => lines.some((line) => [line[0], line.at(-1)].includes(b) && [line[0], line.at(-1)].includes(centres[i])));
    const ends = {};
    if (positive) ends.positive = project(positive);
    if (negative) ends.negative = project(negative);
    if (few && positive && negative) {
      const { positive: a, negative: b } = ends, gap = away(a, b), short = (18 - gap) / 2;
      if (short > 0 && gap > 0.1) {
        const ux = (b[0] - a[0]) / gap * short, uy = (b[1] - a[1]) / gap * short;
        ends.positive = [a[0] - ux, a[1] - uy];
        ends.negative = [b[0] + ux, b[1] + uy];
      }
    }
    const drawn = pieces.map(({ points }) => points.map(project));
    return { lines: drawn, points: raw, module, along, bridged, bridges: lines.map((line) => line.map(project)), ends };
  };
  const keyOf = ({ inverter, string }) => `${inverter}:${string}`;
  const isRun = ({ kind }) => kind === 'positive' || kind === 'negative';
  const needsReview = ({ issue }) => ['outside-site', 'crosses-block', 'crosses-table'].includes(issue);
  if (!detail) {
    ctx.globalAlpha = hasSelection ? REST : 1;
    const acRuns = data.acBundles || data.ac.filter((route) => !acActive(route));
    cables(acRuns, widths.ac, widths.casing, AC, AC_JACKET);
    const bundles = beside.any ? sharedRuns(data.dc, 'beside', 0, () => data.dc.filter((route) => isRun(route) || route.kind === 'bridge').map(beside.of)) : data.bundles;
    cables(bundles || [], widths.dc, widths.casing, DC, JACKET);
    strokeAll(acRuns.filter(({ points }) => onScreen(points)).map(({ points }) => points.map(project)), [[AC_CORE, widths.acCore]]);
    ctx.globalAlpha = 1;
    const width = widths.dc(1) + 0.8;
    const alerts = [data.ac, data.dc].flatMap((all) => sharedRuns(all, 'alerts', 0, () => all.filter(needsReview).map(beside.of)));
    strokeAll(alerts.filter(({ points }) => onScreen(points)).map(({ points }) => points.map(project)), [[JACKET, width + 2.4], [EDGE, width], [ALERT, width, [6, 6]]]);
  }

  const wires = new Map();
  const wire = clamp(0.065 / mpp, 0.9, 2.4);
  if (data.manual || detail) {
    const fade = detail ? 1 : clamp((0.42 - mpp) / 0.25, 0, 1);
    if (fade > 0) {
      ctx.globalAlpha = (hasSelection ? 0.4 : 0.9) * fade;
      const dash = [3 * wire, 2.2 * wire];
      strokeAll(data.dc.filter((route) => route.kind !== 'bridge' && !isRun(route) && !selected(route.inverter, route.string) && onScreen(route.points)).map((route) => {
        const points = route.points.map(project);
        wires.set(keyOf(route), [...(wires.get(keyOf(route)) || []), points]);
        return points;
      }),
        [['rgba(12, 16, 13, 0.5)', wire + 1.4], [data.manual ? LIME : DC, wire, dash]]);
      ctx.globalAlpha = 1;
    }
  }
  if (data.risers?.length && mpp <= 0.07) {
    const radius = clamp(0.1 / mpp, 1.8, 5);
    ctx.globalAlpha = hasSelection ? 0.4 : 1;
    ctx.fillStyle = JACKET;
    stroke(DC, 1.2);
    ctx.beginPath();
    for (const point of beside.rings(data.risers)) {
      const [x, y] = project(point);
      if (!near([x, y])) continue;
      ctx.moveTo(x + radius, y);
      ctx.arc(x, y, radius, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  const active = detail ? data.dc : hasSelection ? data.dc.filter(({ inverter, string }) => selected(inverter, string)) : [];
  const strings = new Map();
  for (const route of active) {
    const key = keyOf(route);
    if (!strings.has(key)) strings.set(key, { routes: [] });
    strings.get(key).routes.push(route);
  }
  const terminals = (data.terminals || []).filter(({ inverter, string }) => detail || allTerminals || selected(inverter, string));
  if (!detail) for (const { polarity, point, ...entry } of terminals) {
    if (!strings.has(keyOf(entry))) strings.set(keyOf(entry), { routes: [] });
    strings.get(keyOf(entry))[polarity] = point;
  }
  const few = !detail && hasSelection && strings.size <= 3;
  if (!detail && hasSelection) for (const item of strings.values()) item.chain = chainOf(item);
  const runs = active.filter(isRun), avoid = [];
  const pitch = widths.core + 1.8;
  const apart = detail || !data.manual || strings.size === 1 || 2 * strings.size * pitch * mpp <= 2.4;

  if (detail || hasSelection) {
    const chosen = detail ? data.ac : data.ac.filter(acActive), id = chosen.map(({ inverter }) => inverter).join();
    const width = (level) => widths.ac(level) + 1.6;
    let lanes = laneCache.get(data.ac);
    if (lanes?.id !== id) laneCache.set(data.ac, lanes = { id, routes: trenchCableLanes(chosen) });
    const own = lanes.routes.filter((route) => onScreen(route.points))
      .map((route) => acCableShape(route.points.map(project), route.lanes, detail ? 3.8 : width(0) + 2.6, detail ? 15 : 24));
    if (detail) strokeAll(own, [[AC_JACKET, 3.4], [AC, 2]]);
    else if (chosen.length > 3) {
      const shared = sharedRuns(data.ac, 'selected', id, () => chosen);
      cables(shared, (level) => width(level) + 2.6, 2, EDGE, JACKET);
      cables(shared, width, 0, AC_ON, EDGE);
    } else {
      strokeAll(own, [[JACKET, width(0) + 4.6], [EDGE, width(0) + 2.6], [AC_ON, width(0)]]);
      avoid.push(...own);
    }

    if (!apart) {
      const bundle = sharedRuns(data.dc, 'selected', [...strings.keys()].join(), () => active.filter((route) => isRun(route) || route.kind === 'bridge').map(beside.of));
      cables(bundle, (level) => widths.dc(Math.min(level, 2)), widths.casing, LIME, JACKET);
    } else {
      const shown = runs.map(beside.of).filter(({ points }) => onScreen(points));
      const conductors = shown.map((route) => {
        const raw = (route.centre || route.points).map(project);
        return [route.lanes ? laneShape(raw, laneOffsets(route.lanes, mpp), 3) : raw, route];
      });
      if (data.manual) {
        const ranks = [...new Set(runs.map(({ lane }) => lane))].filter((lane) => lane != null).sort((a, b) => a - b);
        const half = (ranks.length - 1) / 2, step = 0.1;
        for (const entry of conductors) {
          const { lane, spread } = entry[1], room = beside.room(entry[1], detail);
          if (lane == null || entry[0].length < 2) continue;
          entry[0] = detail
            ? conductorShape(entry[0], { lane, spread, room }, 1 / mpp, { wide: Math.max(1, (1.5 / step) * mpp), down: true })
            : conductorShape(entry[0], { lane: (ranks.indexOf(lane) - half) * step, spread: half * step, room }, 1 / mpp, { wide: (pitch * mpp) / step, down: true });
        }
      }
      if (!detail) for (const entry of conductors) {
        const from = strings.get(keyOf(entry[1])).chain?.ends[entry[1].kind];
        if (from) entry[0] = [from, ...entry[0]];
        avoid.push(entry[0]);
      }
      const shapes = (kind) => conductors.filter(([, route]) => !kind || route.kind === kind).map(([shape]) => shape);
      if (detail) {
        const width = clamp(0.05 / mpp, 1, 2.2);
        for (const [shape, { inverter }] of conductors) strokeAll([shape], [[inverterColor(inverter), width + 1.4]]);
        strokeAll(shapes('positive'), [[PLUS, width]]);
        strokeAll(shapes('negative'), [[MINUS, width]]);
      } else {
        const band = sharedRuns(data.dc, 'warned', [...strings.keys()].join(), () => runs.filter(needsReview).map(beside.of)).filter(({ points }) => onScreen(points));
        const wide = 2 * strings.size * pitch + 7;
        strokeAll(band.map(({ points }) => points.map(project)), [[JACKET, wide + 2.4], [EDGE, wide], [ALERT, wide, [8, 8]]]);
        strokeAll(shapes(), [[JACKET, widths.core + 5], [EDGE, widths.core + 3]]);
        strokeAll(shapes('positive'), [[PLUS, widths.core]]);
        strokeAll(shapes('negative'), [[MINUS, widths.core]]);
      }
      if (detail) cables(active.filter(({ kind }) => kind === 'bridge'), () => 1.65, 1.35, DC, JACKET);
    }
  }

  const badge = (x, y, positive, radius) => {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    stroke(JACKET, 4);
    ctx.stroke();
    ctx.fillStyle = positive ? PLUS : MINUS;
    ctx.fill();
    stroke(EDGE, 1.6);
    ctx.stroke();
    ctx.font = `700 ${(radius * 1.8).toFixed(1)}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = EDGE;
    ctx.fillText(positive ? '+' : '−', x, y + 0.5);
  };

  if (!detail) for (const { chain } of strings.values()) if (chain) {
    const { points, module, bridges, bridged, along } = chain, fine = module >= (few ? 6 : 16);
    ctx.beginPath();
    for (const line of bridges) trace(line, false);
    points.slice(1).forEach((b, i) => {
      if (bridged[i]) return;
      const a = points[i], dx = b[0] - a[0], dy = b[1] - a[1], step = Math.hypot(dx, dy);
      ctx.moveTo(...a);
      if (!fine || step < 1.5 * module || Math.abs(dx * along[0] + dy * along[1]) < 0.9 * step) ctx.lineTo(...b);
      else ctx.quadraticCurveTo(a[0] + dx / 2 + dy * 0.7 * module / step, a[1] + dy / 2 - dx * 0.7 * module / step, ...b);
    });
    stroke(JACKET, wire + 2.4);
    ctx.stroke();
    stroke(EDGE, Math.max(1.2, wire * 0.8));
    ctx.stroke();
    if (!fine || module < 9) continue;
    const numbered = module >= 24 && few, radius = numbered ? 7 : clamp(module * 0.13, 1.6, 3);
    ctx.beginPath();
    for (const [x, y] of points) { ctx.moveTo(x + radius, y); ctx.arc(x, y, radius, 0, Math.PI * 2); }
    ctx.fillStyle = JACKET;
    ctx.fill();
    stroke(EDGE, 1);
    ctx.stroke();
    if (!numbered) continue;
    ctx.font = '600 8.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = EDGE;
    points.forEach(([x, y], i) => { if (near([x, y])) ctx.fillText(String(i + 1), x, y + 0.5); });
  }

  const taken = [];
  const place = (x, y, halfWidth, halfHeight, always = false) => {
    const box = [x - halfWidth, y - halfHeight, x + halfWidth, y + halfHeight];
    if (!always && (taken.some((other) => box[0] < other[2] && box[2] > other[0] && box[1] < other[3] && box[3] > other[1])
      || avoid.some((line) => line.some((b, i) => i && crossesBox(line[i - 1], b, box))))) return false;
    taken.push(box);
    return true;
  };

  if (few || mpp <= (detail ? 0.2 : 0.13)) {
    const radius = few ? 7.5 : 6;
    for (const entry of terminals) {
      const [x, y] = strings.get(keyOf(entry))?.chain?.ends[entry.polarity] || project(entry.point);
      if (!near([x, y])) continue;
      badge(x, y, entry.polarity === 'positive', radius);
      place(x, y, radius + 1, radius + 1, true);
    }
  }

  const LOOSE = [-15, 15];
  for (const { inverter, points } of data.acMissing || []) {
    const own = acActive({ inverter }), [x, y] = project(points[0]);
    if (!near([x, y], 30)) continue;
    ctx.globalAlpha = hasSelection && !own ? 0.45 : 1;
    const tip = [x + LOOSE[0], y + LOOSE[1]], r = own ? 5 : 4;
    strokeAll([[[x - 5, y + 5], [x + LOOSE[0] + r * 0.7, y + LOOSE[1] - r * 0.7]]], [[AC_JACKET, 5], [AC, 2.6]]);
    ctx.beginPath();
    ctx.arc(...tip, r, 0, Math.PI * 2);
    ctx.fillStyle = JACKET;
    stroke(AC_JACKET, 4.6);
    ctx.stroke();
    ctx.fill();
    stroke(ALERT, 2.2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  for (const { corners } of data.substations || []) {
    const screen = corners.map(project), top = Math.min(...screen.map(([, y]) => y));
    place(screen.reduce((sum, [x]) => sum + x, 0) / screen.length, top - 10, 72, 9, true);
  }
  const [boxW, boxH] = mpp > 0.5 ? [5, 3.5] : mpp < 0.04 ? [9, 6.5] : [7, 5];
  const inverters = [];
  for (const entry of data.inverters) {
    const [x, y] = project(entry.point);
    if (!near([x, y], 40)) continue;
    const on = selected(entry.inverter) || focus?.inverter === entry.inverter;
    inverters.push({ ...entry, x, y, on, tint: entry.color || inverterColor(entry.inverter) });
    place(x, y, boxW + 1, boxH + 1, true);
  }
  inverters.sort((a, b) => Number(b.on) - Number(a.on));
  for (const { x, y, on, tint } of inverters) {
    ctx.globalAlpha = hasSelection && !on ? 0.55 : 1;
    ctx.beginPath();
    ctx.rect(x - boxW, y - boxH, 2 * boxW, 2 * boxH);
    stroke(JACKET, on ? 6 : 4);
    ctx.stroke();
    ctx.fillStyle = tint;
    ctx.fill();
    stroke(on ? LIME : EDGE, on ? 2.6 : 1.4);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  const quiet = hasSelection ? { ink: 'rgba(255, 255, 255, 0.55)' } : {};
  ctx.font = '700 11px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const { inverter, name, x, y, on, tint } of inverters) {
    const text = name ? (name.length > 22 ? `${name.slice(0, 21)}…` : name) : `INV-${inverter + 1}`;
    const half = text.length * 3.4 + 7, side = boxW + 5 + half;
    const spot = [[x + side, y], [x - side, y], [x, y - boxH - 12], [x, y + boxH + 12]].find(([px, py]) => place(px, py, half, 8.5));
    if (!spot && !on) continue;
    pill(text, ...(spot || [x + side, y]), half, on ? { fill: LIME, ink: INK, height: 17 } : { edge: hasSelection ? null : tint, height: 17, ...quiet });
  }
  ctx.font = '700 10px "JetBrains Mono", monospace';
  if (data.stringLabels?.length && (mpp <= 0.15 || few)) {
    const names = [];
    for (const { inverter, string, point } of data.stringLabels) {
      const on = selected(inverter, string), at = on || mpp <= 0.15 ? project(point) : null;
      if (at && near(at, 30)) names.push({ inverter, string, at, on });
    }
    if (hasSelection) names.sort((a, b) => Number(b.on) - Number(a.on));
    for (const { inverter, string, at: [x, y], on } of names) {
      const text = `STR ${string + 1}`, half = text.length * 3.2 + 4;
      const upper = Math.min(0.7 / mpp, 40), lines = wires.get(keyOf({ inverter, string })) || strings.get(keyOf({ inverter, string }))?.chain?.lines || [];
      const own = upper > 7 && lines.some((line) => line.some((b, i) => i && crossesBox(line[i - 1], b, [x - 2, y - 7, x + 2, y + 7])));
      const spots = [own ? [x, y - upper] : [x, y]];
      if (on && few) spots.push([x, y + 19], [x, y - 19], [x, y + 34], [x, y - 34]);
      const spot = spots.find(([px, py]) => place(px, py, half, 7)) || (on && few && spots[0]);
      if (spot) pill(text, ...spot, half, on ? { fill: LIME, ink: INK } : quiet);
    }
  }
  ctx.globalAlpha = 1;
  if (data.outlet) {
    const [x, y] = project(data.outlet);
    ctx.beginPath();
    ctx.rect(x - 9, y - 9, 18, 18);
    stroke(JACKET, 4);
    ctx.stroke();
    ctx.fillStyle = AC;
    ctx.fill();
    stroke(EDGE, 1.4);
    ctx.stroke();
    ctx.font = '700 11px "JetBrains Mono", monospace';
    pill('AC', x, y - 19, 14, { edge: AC, height: 17 });
  }
  if (draft) {
    const paint = draft.action === 'trench' ? '#c3cec6' : '#fff';
    stroke(paint, 1.5, [5, 4]);
    path(draft.point ? [...draft.points, draft.point] : draft.points);
    ctx.setLineDash([]);
    ctx.fillStyle = paint;
    for (const point of draft.point ? [...draft.points, draft.point] : draft.points) {
      ctx.beginPath();
      ctx.arc(...project(point), 3, 0, Math.PI * 2);
      ctx.fill();
    }
    if (draft.endpoints) {
      stroke(LIME, 2);
      for (const point of draft.endpoints) {
        ctx.beginPath();
        ctx.arc(...project(point), 7, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    if (draft.plus) {
      const [px, py] = project(draft.plus);
      ctx.font = '600 10px "JetBrains Mono", monospace';
      const items = draft.ends.map(({ module: { m: q }, text, hover }) => {
        const corners = [0, 2, 4, 6].map((i) => map.mercToScreen(q[i], q[i + 1])), xs = corners.map(([x]) => x), ys = corners.map(([, y]) => y);
        return { text, hover, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], half: ctx.measureText(text).width / 2 + 6 };
      });
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const { text, x, y, half, hover } of endLabelSpots(items, [[px - 9, py - 9, px + 9, py + 9]])) pill(text, x, y, half, hover ? { fill: LIME, ink: INK } : {});
      badge(px, py, true, 7.5);
    }
  }
  ctx.restore();
}
