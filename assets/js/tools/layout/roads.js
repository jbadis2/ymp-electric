import { roadLoop, shiftLine } from './road-loop.js?v=__BUILD__';

const EPS = 1e-8;
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
export const add = (a, b, d) => [a[0] + b[0] * d, a[1] + b[1] * d];
export const normal = ([x, y]) => [-y, x];
export const unit = ([x, y]) => {
  const len = Math.hypot(x, y);
  return len > EPS ? [x / len, y / len] : null;
};
export const EDGE_TOLERANCE = 0.025;
const ALONG = 0.25;
const ringSide = (ring) => Math.sign(ring.reduce((area, a, i) => area + dot(normal(a), ring[(i + 1) % ring.length]), 0));

export const MAX_SHIFT = 1000;

export function parseRoad(value) {
  const { points, width, offset = 0, shift = 0, closed, truck } = value || {};
  if (!Number.isFinite(width) || !(width > 0) || !Number.isFinite(offset) || offset < 0
    || !Number.isFinite(shift) || Math.abs(shift) > MAX_SHIFT || !Array.isArray(points)) return null;
  const radius = width / 2 + offset;
  if (!Number.isFinite(radius) || !(radius > 0)) return null;

  const line = [];
  for (const point of points) {
    if (!Array.isArray(point) || point.length !== 2) return null;
    const [lon, lat] = point;
    if (!Number.isFinite(lon) || Math.abs(lon) > 180 || !Number.isFinite(lat) || Math.abs(lat) > 90) return null;
    const prev = line.at(-1);
    if (!prev || prev[0] !== lon || prev[1] !== lat) line.push([lon, lat]);
  }
  const loop = closed === true;
  if (loop) {
    while (line.length > 1 && line[0][0] === line.at(-1)[0] && line[0][1] === line.at(-1)[1]) line.pop();
    if (!isLoop(line)) return null;
  } else if (line.length < 2) return null;
  return { points: line, width, offset, ...(shift && { shift }), ...(loop && { closed: true }), ...(truck === true && { truck }) };
}

function isLoop(points) {
  if (points.length < 3) return false;
  const far = (a) => points.reduce((best, p) => (Math.hypot(...sub(p, a)) > Math.hypot(...sub(best, a)) ? p : best), a);
  const a = far(points[0]), n = normal(sub(far(a), a));
  return points.some((p) => Math.abs(dot(n, sub(p, a))) > 1e-14);
}

function withoutStrayEnds(points, width, boundaries = []) {
  const line = points.filter((p, i) => !i || unit(sub(p, points[i - 1])));
  const stray = (p, q, o) => {
    if (nearestRoadEdge(p, boundaries, EDGE_TOLERANCE)) return false;
    const dir = unit(sub(o, q)), back = sub(p, q), along = dot(back, dir);
    return along > 0 && along < Math.hypot(...sub(o, q)) && Math.hypot(...back) <= width && Math.abs(dot(back, normal(dir))) <= width / 2;
  };
  let from = 0, to = line.length - 1;
  while (to - from > 1 && stray(line[to], line[to - 1], line[to - 2])) to--;
  while (to - from > 1 && stray(line[from], line[from + 1], line[from + 2])) from++;
  return to - from < line.length - 1 ? line.slice(from, to + 1) : points;
}

export function roadCentreline({ points, width = 0, shift = 0, closed = false }) {
  if (closed) {
    const loop = roadLoop({ points, width, shift });
    return { points: loop?.line || [], closed: true, ...(loop?.partial && { partial: true }) };
  }
  points = withoutStrayEnds(points, width);
  return { points: shift ? shiftLine(points, shift) : points, closed: false };
}

export function nearestRoadEdge(point, rings, tolerance, fits = () => true) {
  let best = null, distance = tolerance;
  for (const ring of rings) for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], ab = sub(b, a);
    const lengthSq = dot(ab, ab);
    if (!lengthSq || !fits(a, b)) continue;
    const t = Math.max(0, Math.min(1, dot(sub(point, a), ab) / lengthSq));
    const target = add(a, ab, t);
    const d = Math.hypot(...sub(point, target));
    if (d <= distance) { distance = d; best = { point: target, edge: ab, ring, index: i }; }
  }
  return best;
}

export const TRUCK_RADIUS = 7.5;
const leastRadius = (truck) => (truck ? TRUCK_RADIUS : 0);
const TIGHT = 0.6, GENTLE = 6, MERGED = 2.5;
const FLAT_TURN = 0.0447, SHARED_TURN = 150 * Math.PI / 180, ARC_TURN = Math.PI / 20;
const END_KEEP = 0.45;
const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const between = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const turnFrom = (u, v) => Math.atan2(cross(u, v), dot(u, v));
const halfTan = (turn) => Math.tan(Math.abs(turn) / 2);
const usualTrim = (turn, width) => width * (1 + Math.cos(turn / 2)) / 2;

function drawnLine(points, width) {
  const line = [];
  for (const point of points) if (!line.length || unit(sub(point, line.at(-1)))) line.push(point);
  if (!(width > 0)) return line;
  const out = [line[0]];
  for (let i = 1; i < line.length; i++) {
    const p = line[i], next = line[i + 1];
    if (next) {
      const u = sub(p, out.at(-1)), v = sub(next, p);
      if (Math.abs(turnFrom(u, v)) < 0.002 && Math.abs(cross(u, v)) < 0.01 * width * gap(next, out.at(-1))) continue;
    }
    out.push(p);
  }
  return out;
}

function sizeBend(list, i, width, least) {
  const bend = list[i], before = sub(bend.p, list[i - 1].p), after = sub(list[i + 1].p, bend.p);
  const turn = turnFrom(before, after), size = Math.abs(turn), tan = halfTan(turn);
  Object.assign(bend, { turn, tan, need: 0, want: 0 });
  if (size < FLAT_TURN || size > Math.PI - FLAT_TURN) return;
  const leg = Math.min(Math.hypot(...before) - bend.past[0], Math.hypot(...after) - bend.past[1]);
  const near = between((Math.PI - FLAT_TURN - size) * 9 / Math.PI, 0, 1);
  const limit = Math.max(0, near * Math.max(between(leg - 3.5 * width, 1.1 * width, MERGED * width), MERGED * least) + Math.max(...bend.past));
  bend.need = Math.min(Math.max(TIGHT * width, least) * tan, limit);
  bend.want = Math.max(bend.need, Math.min(bend.goal ? bend.goal * tan : Math.min(usualTrim(turn, width), GENTLE * width * tan), limit));
}

function mergeBends(list, k, width, keep, least) {
  const [a, b, c, d] = list.slice(k - 1, k + 3), short = gap(b.p, c.p), tight = Math.max(TIGHT * width, least);
  const u = unit(sub(b.p, a.p)), v = unit(sub(d.p, c.p)), turn = b.turn + c.turn;
  const easy = between(usualTrim(turn, width) / Math.max(1e-9, halfTan(turn)), tight, MERGED * Math.max(width, least));
  const goal = tight + (easy - tight) * between(1 - short / (b.need + c.need), 0, 1);
  const first = k === 1, last = k + 3 === list.length, middle = add(b.p, sub(c.p, b.p), first ? 0 : last ? 1 : 0.5);
  if (short < 0.1 * width && !(first && last)) {
    list.splice(k, 2, { p: middle, past: [0, 0], goal });
    return;
  }
  if (b.turn * c.turn > 0 && Math.abs(turn) <= SHARED_TURN) {
    const den = cross(u, v), w = sub(c.p, b.p), ahead = cross(w, v) / den, behind = cross(w, u) / den;
    if (ahead >= 0 && behind <= 0) {
      list.splice(k, 2, { p: add(b.p, u, ahead), past: [b.past[0] + ahead, c.past[1] - behind], goal });
      return;
    }
  }
  const roomB = Math.max(0, gap(a.p, b.p) - (first ? keep[0] : a.need));
  const roomC = Math.max(0, gap(c.p, d.p) - (last ? keep[1] : d.need));
  const slide = (s) => {
    const back = Math.min(s, roomB), on = Math.min(s, roomC), p = add(b.p, u, -back), q = add(c.p, v, on), w = sub(q, p);
    const one = halfTan(turnFrom(u, w)), two = halfTan(turnFrom(w, v));
    return { s, p, q, back, on, radius: Math.min(Math.hypot(...w) / (one + two + EPS), (roomB - back) / (one + EPS), (roomC - on) / (two + EPS)) };
  };
  const far = Math.min(MERGED * Math.max(width, least), Math.max(roomB, roomC));
  let best = slide(0);
  for (let i = 1, before = best; i <= 24; i++) {
    const now = slide(far * i / 24);
    if (now.radius >= goal) {
      let lo = before.s;
      best = now;
      for (let j = 0; j < 24; j++) {
        const mid = slide((lo + best.s) / 2);
        if (mid.radius >= goal) best = mid; else lo = mid.s;
      }
      break;
    }
    if (now.radius > best.radius + 0.01 * width) best = now;
    before = now;
  }
  if (best.radius < 0.98 * tight && b.turn * c.turn < 0 && !(first && last)) {
    const p = middle, one = sub(p, a.p), two = sub(d.p, p);
    const room = Math.min(Math.hypot(...one) - (gap(a.p, b.p) - roomB), Math.hypot(...two) - (gap(c.p, d.p) - roomC));
    if (room / (halfTan(turnFrom(one, two)) + EPS) > best.radius) {
      list.splice(k, 2, { p, past: [0, 0], goal });
      return;
    }
  }
  list.splice(k, 2, { p: best.p, past: [b.past[0] - best.back, 0], held: true }, { p: best.q, past: [0, c.past[1] - best.on], held: c.held });
}

function separateBends(line, width, least) {
  const list = line.map((p) => ({ p, past: [0, 0] }));
  for (let i = 1; i + 1 < list.length; i++) sizeBend(list, i, width, least);
  const keep = [[0, 1], [-1, -2]].map(([end, next]) => {
    const leg = gap(line.at(end), line.at(next));
    return Math.max(0.15 * leg, Math.min(END_KEEP * leg, leg - list.at(next).need));
  });
  for (let rounds = 3 * line.length; rounds > 0; rounds--) {
    let worst = 0, at = 0;
    for (let k = 1; k + 2 < list.length; k++) {
      if (list[k].held) continue;
      const need = list[k].need + list[k + 1].need;
      const over = need && need / Math.max(EPS, gap(list[k].p, list[k + 1].p));
      if (over > 1 + 1e-6 && over > 1.05 * worst) { worst = over; at = k; }
    }
    if (!at) break;
    mergeBends(list, at, width, keep, least);
    for (let i = Math.max(1, at - 1); i <= at + 2 && i + 1 < list.length; i++) sizeBend(list, i, width, least);
  }
  return { list, keep };
}

function shareLegs(list, keep) {
  const last = list.length - 1, legs = list.slice(1).map(({ p }, i) => gap(p, list[i].p));
  legs[0] = Math.max(0, legs[0] - keep[0]);
  legs[last - 1] = Math.max(0, legs[last - 1] - keep[1]);
  const trims = list.map(({ want = 0 }) => want);
  legs.forEach((leg, i) => {
    const pair = [list[i], list[i + 1]].map(({ need = 0, want = 0 }) => ({ need, want }));
    const need = pair[0].need + pair[1].need, want = pair[0].want + pair[1].want;
    if (want <= leg) return;
    const share = need >= leg ? leg / need : (leg - need) / (want - need);
    pair.forEach((bend, j) => {
      trims[i + j] = Math.min(trims[i + j], need >= leg ? bend.need * share : bend.need + (bend.want - bend.need) * share);
    });
  });
  for (let round = 0; round < 3; round++) {
    const slack = legs.map((leg, i) => Math.max(0, leg - trims[i] - trims[i + 1]) / (i && i + 1 < last ? 2 : 1));
    for (let i = 1; i < last; i++) trims[i] += Math.max(0, Math.min(slack[i - 1], slack[i], list[i].want - trims[i]));
  }
  return trims;
}

export function smoothCentreline(points, width, truck = false) {
  const line = drawnLine(points, width);
  if (line.length < 3 || !(width > 0)) return line;
  const [dx, dy] = sub(line.at(-1), line[0]);
  return dx + 0.37 * dy < 0 ? roundBends(line.reverse(), width, leastRadius(truck)).reverse() : roundBends(line, width, leastRadius(truck));
}

function roundBends(line, width, least) {
  const { list, keep } = separateBends(line, width, least), trims = shareLegs(list, keep), result = [line[0]];
  const put = (p) => { if (gap(p, result.at(-1)) > 1e-6) result.push(p); };
  for (let i = 1; i + 1 < list.length; i++) {
    const { p, turn, tan } = list[i], trim = trims[i];
    if (trim < 1e-6) { put(p); continue; }
    const along = unit(sub(p, list[i - 1].p)), side = normal(along), radius = trim / tan, start = add(p, along, -trim);
    const steps = 2 * Math.ceil(Math.abs(turn) / 2 / Math.min(ARC_TURN, 2 * Math.acos(Math.max(0, 1 - 0.02 / radius))));
    for (let j = 0; j <= steps; j++) {
      const angle = Math.abs(turn) * j / steps;
      put(add(add(start, along, radius * Math.sin(angle)), side, Math.sign(turn) * radius * (1 - Math.cos(angle))));
    }
  }
  if (result.length > 1 && gap(result.at(-1), line.at(-1)) <= 1e-6) result.pop();
  result.push(line.at(-1));
  return result;
}

function edgeAtEnd(end, dir, boundaries) {
  const beside = (a, b) => Math.abs(dot(normal(dir), sub(b, a))) < ALONG * Math.hypot(...sub(b, a))
    && Math.max(dot(sub(a, end), dir), dot(sub(b, end), dir)) > 2 * EDGE_TOLERANCE;
  return nearestRoadEdge(end, boundaries, EDGE_TOLERANCE, beside) || nearestRoadEdge(end, boundaries, EDGE_TOLERANCE);
}

function adjoiningCut({ point, ring, index, edge }, n, dir, reach = EDGE_TOLERANCE, second = false) {
  const first = ring[index], last = ring[(index + 1) % ring.length];
  const atFirst = !second && Math.hypot(...sub(point, first)) <= reach;
  const atLast = Math.hypot(...sub(point, last)) <= reach;
  if (!atFirst && !atLast) return null;
  const other = atFirst ? sub(first, ring[(index + ring.length - 1) % ring.length])
    : sub(ring[(index + 2) % ring.length], last);
  const otherDir = unit(other);
  if (!otherDir) return null;
  const side = ringSide(ring);
  const turn = atFirst ? dot(normal(other), edge) : dot(n, other);
  const inward = normal([otherDir[0] * side, otherDir[1] * side]);
  return turn * side > 0 && dot(dir, inward) > 0 ? { end: atFirst ? first : last, inward } : null;
}

function sameSide(p, q, a, ab) {
  const n = unit(normal(ab)), from = dot(n, sub(p, a));
  return Math.abs(from) > EDGE_TOLERANCE && from * dot(n, sub(q, a)) > 0;
}

function shiftToEdges(points, shift, boundaries) {
  const line = shiftLine(points, shift);
  if (line.length < 2) return line;
  const carry = (drawn, i, j) => {
    const end = line[i], back = sub(line.at(j), end), dir = unit(back), limit = 13 * Math.abs(shift);
    const snap = edgeAtEnd(drawn, dir, boundaries);
    if (!snap) return;
    const shallow = (ab) => Math.abs(dot(normal(dir), ab)) < ALONG * Math.hypot(...ab), along = shallow(snap.edge);
    let best = null;
    snap.ring.forEach((a, k) => {
      const ab = sub(snap.ring[(k + 1) % snap.ring.length], a), den = dot(normal(dir), ab);
      if (Math.abs(den) < 0.08 * Math.hypot(...ab)) return;
      const ea = sub(a, end), t = dot(normal(ea), ab) / den, u = dot(normal(ea), dir) / den;
      if (u < -1e-9 || u > 1 + 1e-9 || t > Math.hypot(...back) - 0.01 || Math.abs(t) > limit) return;
      if (t < 0 ? along || shallow(ab) : along && sameSide(drawn, end, a, ab)) return;
      const step = k === snap.index ? 0 : Math.abs(t) + 1;
      if (!best || step < best.step) best = { step, t };
    });
    if (best) line[i] = add(end, dir, best.t);
  };
  carry(points[0], 0, 1);
  const last = line.length - 1;
  carry(points.at(-1), last, last - 1);
  return line;
}

export function prepareRoad(points, width, boundaries = [], { shift = 0, closed = false, truck = false } = {}) {
  if (closed) return prepareLoop(points, width, shift);
  points = withoutStrayEnds(points, width, boundaries);
  const drawn = points;
  if (shift) points = shiftToEdges(points, shift, boundaries);
  const axis = smoothCentreline(points, width, truck);
  if (axis.length < 2) return { axis, segments: [], line: points };
  const besideCorner = (end, stop, dir) => {
    const snap = edgeAtEnd(stop, dir, boundaries), n = snap && normal(unit(snap.edge));
    if (!snap || Math.abs(dot(dir, n)) >= ALONG || dot(sub(end, stop), n) * ringSide(snap.ring) <= 0) return null;
    const reach = 2 * (width + Math.abs(shift));
    return adjoiningCut(snap, n, dir, reach) || adjoiningCut(snap, n, dir, reach, true);
  };
  const cap = (end, next, stop) => {
    const dir = unit(sub(next, end));
    const snap = edgeAtEnd(end, dir, boundaries);
    if (!snap) {
      const corner = shift ? besideCorner(end, stop, dir) : null;
      return { end, inward: dir, extension: 0, ...(corner && { edge: corner }) };
    }
    const n = normal(unit(snap.edge));
    const toward = dot(dir, n);
    let adjoining = adjoiningCut(snap, n, dir);
    if ((shift || toward * ringSide(snap.ring) > 0) && Math.abs(toward) > 0.08) {
      const reach = width / 2 / Math.abs(toward) + EDGE_TOLERANCE, one = adjoiningCut(snap, n, dir, reach);
      const two = adjoiningCut(snap, n, dir, reach, true);
      adjoining = one && two && one.end !== two.end ? { ...one, edge: two } : one || two;
    }
    if (Math.abs(toward) < (shift ? 0.08 : ALONG)) {
      const inside = ringSide(snap.ring) >= 0 ? n : [-n[0], -n[1]], outside = dot(sub(next, end), inside) < -EDGE_TOLERANCE;
      return { end, inward: dir, extension: 0,
        edge: { end: snap.point, inward: outside ? [-inside[0], -inside[1]] : inside, edge: outside ? null : adjoining } };
    }
    return {
      end: snap.point, inward: toward > 0 ? n : [-n[0], -n[1]],
      extension: Math.abs(dot(normal(dir), n) / toward), edge: adjoining,
    };
  };
  const start = cap(axis[0], axis[1], drawn[0]), finish = cap(axis.at(-1), axis.at(-2), drawn.at(-1));
  return { axis, ...axisSegments(axis), start, finish, line: points, width };
}

function prepareLoop(points, width, shift) {
  const loop = roadLoop({ points, width, shift }), axis = loop ? [...loop.line, loop.line[0]] : [];
  return { axis, ...axisSegments(axis), closed: true, loop, start: {}, finish: {}, line: axis };
}

export function axisSegments(axis) {
  const segments = [];
  let length = 0;
  for (let i = 1; i < axis.length; i++) {
    const a = axis[i - 1], b = axis[i];
    const dir = unit(sub(b, a));
    if (!dir) continue;
    const from = length;
    length += Math.hypot(...sub(b, a));
    segments.push({ a, b, dir, from, to: length });
  }
  return { segments, length };
}

function clipAtCap(ring, { end, inward, edge }) {
  const out = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const da = dot(sub(a, end), inward), db = dot(sub(b, end), inward);
    if (da >= 0) out.push(a);
    if ((da >= 0) !== (db >= 0)) out.push(add(a, sub(b, a), da / (da - db)));
  }
  return edge && out.length >= 3 ? clipAtCap(out, edge) : out;
}

function cutCorners(ring, cap) {
  const out = [];
  for (let edge = cap; edge; edge = edge.edge) {
    const past = clipAtCap(ring, { end: edge.end, inward: [-edge.inward[0], -edge.inward[1]] });
    if (past.some((p) => dot(sub(p, edge.end), edge.inward) < -1e-6)) out.push(...past);
  }
  return out;
}

function trimsMore(cap, pieces, paved, radius, half) {
  const near = (r) => r * (1 + cap.extension) + half / 2;
  const local = (ring, r) => cutCorners(ring, cap).every((p) => Math.hypot(...sub(p, cap.end)) <= near(r));
  return pieces.every(({ ring, distance }, i) => distance === 0 || distance > Math.max(radius, half)
    || (local(ring, radius) && (distance > half ? !cutCorners(paved[i].ring, cap).length : local(paved[i].ring, half))));
}

export const roadFootprints = (geometry, radius) => footprintParts(geometry, radius).map(({ ring }) => ring);

export function footprintParts(geometry, radius) {
  const { segments, start, finish, length, loop, width } = geometry;
  if (!segments.length || !Number.isFinite(radius) || !(radius > 0)) return [];
  if (loop) return loop.pieces(radius).map((ring) => ({ ring, from: 0, to: length }));
  const pieces = strokePieces(geometry, radius), half = width / 2;
  const paved = Math.abs(radius - half) < 1e-9 ? pieces : strokePieces(geometry, half);
  const cutOf = (cap, distanceOf) => {
    const list = pieces.map((piece) => ({ ring: piece.ring, distance: distanceOf(piece) }));
    if (cap.piece) return list.map(({ distance }) => distance < cap.piece - 1e-6);
    const more = trimsMore(cap, list, paved, radius, half);
    return list.map(({ distance }) => distance === 0 || (more && distance <= radius));
  };
  const first = cutOf(start, ({ from }) => from), last = cutOf(finish, ({ to }) => length - to);
  return pieces.map(({ ring, from, to }, i) => {
    if (first[i]) ring = clipAtCap(ring, start);
    if (last[i]) ring = clipAtCap(ring, finish);
    return { ring, from, to };
  }).filter(({ ring }) => ring.length >= 3);
}

function strokePieces({ segments, start, finish }, radius) {
  const out = [];
  for (let i = 0; i < segments.length; i++) {
    const { a, b, dir, from, to } = segments[i];
    const n = normal(dir);
    const left = i === 0 ? add(a, dir, -radius * start.extension) : a;
    const right = i === segments.length - 1 ? add(b, dir, radius * finish.extension) : b;
    out.push({ ring: [add(left, n, -radius), add(right, n, -radius), add(right, n, radius), add(left, n, radius)], from, to });
    if (i === segments.length - 1) continue;
    const next = segments[i + 1].dir;
    const turn = Math.atan2(dot(n, next), dot(dir, next));
    if (Math.abs(turn) < EPS) continue;
    const angle = Math.atan2(n[1], n[0]) + (turn > 0 ? Math.PI : 0);
    const steps = Math.ceil(Math.abs(turn) / (Math.PI / 36));
    const joint = [b];
    for (let j = 0; j <= steps; j++) {
      const t = angle + turn * j / steps;
      joint.push(add(b, [Math.cos(t), Math.sin(t)], radius));
    }
    out.push({ ring: turn < 0 ? joint.reverse() : joint, from: to, to });
  }
  return out;
}
