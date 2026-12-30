import { planFrame } from './geo.js?v=__BUILD__';
import { triangulate, unionOutline } from './dxf-geometry.js?v=__BUILD__';
import { ringArea, simpleParts } from './road-loop.js?v=__BUILD__';
import {
  EDGE_TOLERANCE, add, axisSegments, dot, footprintParts, nearestRoadEdge, normal, prepareRoad,
  TRUCK_RADIUS, smoothCentreline, sub, unit,
} from './roads.js?v=__BUILD__';
import { ringHolds } from './ring.js?v=__BUILD__';
import { roadExclusions as exclusionsBefore } from './road-junctions-before.js?v=__BUILD__';

const EDGE_LINE = 0.04;
const SPECK = 1;
const MIN_RADIUS = 0.2;
const STRAIGHT = Math.cos(35 * Math.PI / 180);
const CORNER = 0.21, JOINED_CORNER = 0.35;
const ARC_STEP = Math.PI / 24;
const TAU = 2 * Math.PI;
const LONG_LEG = 2.2, SHORTEST = 0.1, PARALLEL = 0.05;

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const mean = (a, b) => (a + b) / 2;
const asphalt = (shape) => shape.width / 2;
const pavement = (shape) => shape.width * (0.5 - EDGE_LINE);
const clearance = (shape) => shape.width / 2 + shape.offset;

function nearestOn(pieces, p) {
  let best = null;
  for (const { a, b, from } of pieces) {
    const ab = sub(b, a), len = Math.hypot(...ab);
    if (!len) continue;
    const t = clamp(dot(sub(p, a), ab) / (len * len), 0, 1);
    const point = add(a, ab, t), distance = dist(p, point);
    if (!best || distance < best.distance) best = { point, station: from + t * len, distance, dir: [ab[0] / len, ab[1] / len] };
  }
  return best;
}

const endPoint = (shape, key) => (key === 'start' ? shape.axis[0] : shape.axis.at(-1));
const inwards = ({ axis }, key) => unit(key === 'start' ? sub(axis[1], axis[0]) : sub(axis.at(-2), axis.at(-1)));
const setAxis = (shape, axis) => Object.assign(shape, { axis }, axisSegments(axis));
const reach = ({ shape, fixed }, target) => target.width / 2 + (fixed && !target.closed ? 0 : Math.min(1.5, shape.width / 3));
const cutAt = (end, inward, into) => {
  const toward = dot(into, inward);
  return { end, inward, extension: Math.min(10, Math.abs(cross(into, inward) / toward)) };
};

const endsOn = (a, b) => ['start', 'finish'].some((key) => a[key].onto === b);
const cornerOwner = (a, b) => (endsOn(a, b) ? a : endsOn(b, a) ? b : a.index > b.index ? a : b);

function targetPieces(shape, key, target) {
  if (target !== shape) return target.segments;
  const [p, q, o] = key === 'start' ? shape.line : [...shape.line].reverse();
  const back = ({ from, to }) => (key === 'start' ? from : shape.length - to);
  const corner = o && nearestOn(shape.segments.filter((piece) => back(piece) <= dist(p, q) + dist(q, o)), o).station;
  const far = Math.max(2 * shape.width, o ? (key === 'start' ? corner : shape.length - corner) : 0);
  return shape.segments.filter((piece) => back(piece) >= far - 1e-9);
}

function findMeetings(shapes, boundaries) {
  const ends = shapes.filter(({ closed }) => !closed).flatMap((shape) => ['start', 'finish'].map((key) => {
    const point = endPoint(shape, key);
    return { shape, key, point, links: [], fixed: nearestRoadEdge(point, boundaries, EDGE_TOLERANCE) !== null };
  }));
  for (const end of ends) {
    let best = null;
    for (const target of shapes) {
      const hit = nearestOn(targetPieces(end.shape, end.key, target), end.point);
      if (!hit || hit.distance > reach(end, target)) continue;
      const side = hit.station < target.length / 2 ? 'start' : 'finish', tip = ends.find(({ shape, key }) => shape === target && key === side);
      const zone = Math.max(0.35 * Math.min(end.shape.width, target.width), tip?.fixed ? 0 : Math.min(0.6 * end.shape.width, target.width));
      if (tip && (side === 'start' ? hit.station : target.length - hit.station) < zone) end.links.push(tip);
      else if (!best || hit.distance < best.distance) best = { ...hit, target };
    }
    const touching = best && best.distance > best.target.width / 2 + 0.01
      && end.links.some((other) => dist(end.point, other.point) < 0.1 * Math.min(end.shape.width, other.shape.width));
    end.onto = (!touching && best?.target) || null;
    end.away = best?.distance;
  }
  ends.forEach((a, i) => ends.slice(i + 1).forEach((b) => {
    if (a.shape === b.shape || a.onto !== b.shape || b.onto !== a.shape) return;
    if (cornerPoint(a, b)) {
      a.onto = b.onto = null;
      a.links.push(b);
    } else (a.away <= b.away ? b : a).onto = null;
  }));
  const nodeOf = new Map(ends.map((end) => [end, [end]]));
  const links = ends.flatMap((end) => end.links.map((other) => ({ end, other, gap: dist(end.point, other.point) }))).sort((a, b) => a.gap - b.gap);
  for (const { end, other } of links) {
    const node = nodeOf.get(end), more = nodeOf.get(other);
    if (node === more || end.onto || other.onto) continue;
    if (node.some((a) => more.some((b) => a.shape === b.shape && (a.shape.line.length < 4 || a.shape.length < 3 * a.shape.width)))) continue;
    node.push(...more);
    for (const one of more) nodeOf.set(one, node);
  }
  const nodes = [...new Set(nodeOf.values())].filter((node) => node.length > 1);
  for (const node of nodes) node.sort((a, b) => ends.indexOf(a) - ends.indexOf(b));
  return { ends, nodes };
}

function cornerPoint(p, q) {
  const u = inwards(p.shape, p.key), v = inwards(q.shape, q.key), den = cross(u, v);
  const t = den && cross(sub(q.point, p.point), v) / den, x = add(p.point, u, t);
  if (Math.abs(den) >= 0.3 && [p, q].every(({ point, shape }) => dist(point, x) <= shape.width)) return x;
  return dot(u, v) < -STRAIGHT ? throughPoint(p, q, x, t) : null;
}

function throughPoint(p, q, crossing, t) {
  const gap = dist(p.point, q.point);
  if (gap > 1.5 * (p.shape.width + q.shape.width)) return null;
  const x = t >= 0 && [p, q].every(({ point }) => dist(point, crossing) <= gap) ? crossing : [0, 1].map((k) => mean(p.point[k], q.point[k]));
  const room = ({ shape, key, point }) => dist(point, key === 'start' ? shape.line[1] : shape.line.at(-2)) > dist(point, x) + shape.width;
  return room(p) && room(q) ? x : null;
}

function meetingPoint(ends) {
  const at = [0, 1].map((k) => ends.reduce((sum, { point }) => sum + point[k], 0) / ends.length);
  if (ends.length > 2 || dist(ends[0].point, ends[1].point) < 0.01) return at;
  return cornerPoint(...ends) || at;
}

const otherEnd = (key) => (key === 'start' ? 'finish' : 'start');

function runFrom(end, pairs, run) {
  const points = [], joints = [], members = [];
  for (let at = end; ;) {
    const { shape, key } = at, line = key === 'start' ? shape.line : [...shape.line].reverse();
    members.push(at);
    for (let i = 1; i < line.length; i++) {
      points.push(line[i]);
      if (run.ring || dist(line[i - 1], line[i]) >= Math.max(LONG_LEG * run.width, run.truck ? 2.5 * TRUCK_RADIUS : 0)) return { points, joints, members, cut: [0, 1].map((k) => mean(line[i - 1][k], line[i][k])) };
    }
    const pair = pairs.find(({ ends, done }) => !done && ends.some((other) => other.shape === shape && other.key !== key));
    const next = pair?.ends.find((other) => !run.used.has(other.shape));
    if (!next) return { points, joints, members };
    pair.done = true;
    run.used.add(next.shape);
    run.width = Math.max(run.width, next.shape.width);
    run.truck ||= next.shape.truck;
    joints.push(points.length - 1);
    at = next;
  }
}

function bendThrough(pair, pairs) {
  if (pair.done) return;
  pair.done = true;
  const [a, b] = pair.ends, run = { width: Math.max(a.shape.width, b.shape.width), truck: a.shape.truck || b.shape.truck, used: new Set([a.shape, b.shape]), ring: a.shape === b.shape };
  const before = runFrom(a, pairs, run), after = runFrom(b, pairs, run), at = before.points.length;
  const members = [...before.members.reverse().map(({ shape, key }) => ({ shape, to: key })), ...after.members.map(({ shape, key }) => ({ shape, to: otherEnd(key) }))];
  const joints = [...before.joints.reverse().map((i) => at - 1 - i), at, ...after.joints.map((i) => at + 1 + i)];
  const line = [...before.points.reverse(), pair.at, ...after.points], curve = axisSegments(smoothCentreline(line, run.width, run.truck));
  const stationOf = (p) => nearestOn(curve.segments, p).station, pathOf = (shape, lo, hi) => {
    const parts = between(shape, lo, hi);
    return parts.length ? [parts[0].a, ...parts.map((part) => part.b)] : [];
  };
  const stations = [before.cut ? stationOf(before.cut) : 0, ...joints.map((i) => stationOf(line[i])), after.cut ? stationOf(after.cut) : curve.length];
  for (let i = 1; i < stations.length; i++) stations[i] = Math.max(stations[i], Math.min(stations[i - 1] + SHORTEST, curve.length));
  for (let i = stations.length - 2; i >= 0; i--) stations[i] = Math.min(stations[i], Math.max(0, stations[i + 1] - SHORTEST));
  members.forEach(({ shape, to }, i) => {
    const path = pathOf(curve, stations[i], stations[i + 1]);
    if (to === 'start') path.reverse();
    const cut = !i ? before.cut : i === members.length - 1 ? after.cut : null, joint = i ? otherEnd(to) : to;
    const kept = cut && nearestOn(shape.segments, cut).station;
    const axis = !cut ? path : joint === 'finish' ? [...pathOf(shape, 0, kept), ...path] : [...path, ...pathOf(shape, kept, shape.length)];
    setAxis(shape, axis.filter((p, k) => !k || dist(p, axis[k - 1]) > 1e-6));
  });
  const places = joints.reduce((list, _, i) => [...list, i ? list[i - 1] + members[i].shape.length : 0], []);
  joints.forEach((_, i) => {
    const s = stations[i + 1], [mid, back, on] = [s, Math.max(0, s - 0.05), Math.min(curve.length, s + 0.05)].map((v) => along({ pieces: curve.segments }, v));
    const tangent = unit(sub(on, back)), [one, two] = [members[i], members[i + 1]];
    for (const [{ shape }, key, inward, other, into] of [[one, one.to, [-tangent[0], -tangent[1]], two, -1], [two, otherEnd(two.to), tangent, one, 1]]) {
      shape[key] = { ...cutAt(mid, inward, inwards(shape, key)), joined: other.shape, tangent: inward, chain: { members, places, joint: i, into } };
    }
  });
}

function meetRoad({ shape, key, fixed }, targets, lines) {
  let line = key === 'start' ? [...shape.axis].reverse() : shape.axis.slice();
  const end = line.at(-1), dir = unit(sub(end, line.at(-2)));
  const onAsphalt = (target, p) => {
    const { segments, length } = lines.get(target), { distance, station } = nearestOn(segments, p);
    if (distance > target.width / 2 + 0.01) return false;
    const cap = target[station < 1e-6 ? 'start' : station > length - 1e-6 ? 'finish' : ''];
    return !cap?.end || !!cap.joined || dot(sub(p, cap.end), cap.inward) > -0.01;
  };
  const onThrough = (target, p) => [target, target.start.joined, target.finish.joined].some((road) => road && onAsphalt(road, p));
  let best = null, nearest = null;
  for (const target of targets) {
    const pieces = target === shape ? targetPieces(shape, key, target) : lines.get(target).segments;
    const hit = nearestOn(pieces, end);
    if (hit && (!nearest || hit.distance < nearest.distance)) nearest = { ...hit, target };
    const limit = 5 * target.width + 1;
    const consider = (p, along, max, base, index) => {
      for (const piece of pieces) {
        const den = cross(along, piece.dir);
        if (Math.abs(den) < 0.1) continue;
        const ap = sub(piece.a, p), u = cross(ap, piece.dir) / den, t = cross(ap, along) / den;
        if (t < -1e-9 || t > piece.to - piece.from + 1e-9 || u < -1e-9 || u > max) continue;
        const step = base + u;
        if (step <= limit && (!best || step < best.step)) best = { step, index, point: add(p, along, u), dir: piece.dir, target };
      }
    };
    consider(end, dir, limit, 0, line.length - 1);
    for (let i = line.length - 1, back = 0; i > 0 && back < limit; i--) {
      const len = dist(line[i], line[i - 1]);
      consider(line[i], unit(sub(line[i - 1], line[i])), len - 1e-6, back, i);
      back += len;
    }
  }
  const alongAxis = ({ point, dir: axis }, back) => {
    const slope = Math.abs(dot(axis, normal(back)));
    const tip = Math.sign(dot(axis, back)) * shape.width / 2 / slope;
    return [0.5, 1].every((k) => onThrough(best.target, add(point, axis, k * tip)));
  };
  if (!best && fixed && nearest) {
    shape[key].onto = nearest.target;
    return;
  }
  const drawn = shape.length;
  best ??= nearest;
  if (!best) return;
  if (best.index !== undefined) line = line.slice(0, best.index);
  if (dist(line.at(-1), best.point) > 1e-6) line.push(best.point);
  if (line.length < 2) return;
  setAxis(shape, key === 'start' ? [...line].reverse() : line);
  const { target } = best, into = inwards(shape, key), n = normal(best.dir), side = dot(into, n);
  const inward = Math.abs(side) >= 0.08 && (best === nearest || alongAxis(best, into))
    ? [n[0] * Math.sign(side), n[1] * Math.sign(side)] : into;
  const cut = cutAt(best.point, inward, into), full = cut.extension;
  const covered = (k) => [1, -1].every((sign) => {
    const corner = add(add(best.point, into, -shape.width / 2 * k), normal(into), sign * shape.width / 2);
    return dot(sub(corner, best.point), inward) < -1e-6 || onThrough(target, corner);
  });
  for (let i = 12; i >= 0; i--) {
    cut.extension = full * i / 12;
    if (covered(cut.extension)) break;
  }
  shape[key] = { ...cut, onto: target };
  if (best === nearest && shape.length > drawn) shape[key].piece = shape.length - drawn;
}

function connect(shapes, boundaries) {
  const { ends, nodes } = findMeetings(shapes, boundaries);
  const hubs = [];
  const later = ends.filter(({ onto }) => onto).map((end) => ({ end, targets: [end.onto] }));
  const inner = nodes.filter((node) => {
    if (node.some(({ fixed }) => fixed)) return false;
    node.at = meetingPoint(node);
    const [p, q] = node;
    if (node.length === 2 && dist(p.point, q.point) > mean(p.shape.width, q.shape.width) / 3
      && dot(inwards(p.shape, p.key), inwards(q.shape, q.key)) > 0.94) return false;
    if (node.some(({ shape, key }) => dist(node.at, key === 'start' ? shape.line[1] : shape.line.at(-2)) < 0.5
      || (shape.line.length < 4 && node.some((other) => other.shape === shape && other.key !== key)))) return false;
    for (const { shape, key } of node) shape.line[key === 'start' ? 0 : shape.line.length - 1] = node.at;
    return true;
  });
  for (const shape of new Set(inner.flat().map((end) => end.shape))) setAxis(shape, smoothCentreline(shape.line, shape.width, shape.truck));
  const pairs = [];
  for (const node of inner) {
    let pair = null, turn = node.length === 2 ? 0.94 : -STRAIGHT;
    node.forEach((a, i) => node.slice(i + 1).forEach((b) => {
      const k = dot(inwards(a.shape, a.key), inwards(b.shape, b.key));
      if (k < turn) { turn = k; pair = [a, b]; }
    }));
    if (pair) {
      pairs.push({ ends: pair, at: node.at });
      const targets = [...new Set(pair.map(({ shape }) => shape))];
      for (const end of node) if (!pair.includes(end)) later.push({ end, targets });
    } else {
      for (const { shape, key } of node) shape[key] = { end: node.at, inward: inwards(shape, key), extension: 0, star: true };
      hubs.push({ at: node.at, ends: node });
    }
  }
  for (const pair of pairs) bendThrough(pair, pairs);
  const lines = new Map(shapes.map((shape) => [shape, { segments: shape.segments, length: shape.length }]));
  for (const { end, targets } of later) meetRoad(end, targets, lines);
  return hubs;
}

function hull(points) {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list) => {
    const out = [];
    for (const p of list) {
      while (out.length > 1 && cross(sub(out.at(-1), out.at(-2)), sub(p, out.at(-1))) <= 1e-12) out.pop();
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

function hubRing({ at, ends }, level) {
  const radius = ends.map(({ shape }) => level(shape)).sort((a, b) => b - a)[1];
  const points = Array.from({ length: 48 }, (_, i) => add(at, [Math.cos(TAU * i / 48), Math.sin(TAU * i / 48)], radius));
  for (const { shape, key } of ends) {
    const n = normal(shape[key].inward);
    points.push(add(at, n, level(shape)), add(at, n, -level(shape)));
  }
  return hull(points);
}

function between({ segments }, from, to) {
  const out = [];
  for (const s of segments) {
    const lo = Math.max(from, s.from), hi = Math.min(to, s.to);
    if (hi - lo > 1e-9) out.push({ dir: s.dir, a: add(s.a, s.dir, lo - s.from), b: add(s.a, s.dir, hi - s.from), from: lo - from, to: hi - from });
  }
  return out;
}

function widening(shape, key, level) {
  const { members, places, joint, into } = shape[key].chain, levels = members.map((member) => level(member.shape));
  const low = Math.min(...levels), thin = Math.min(...members.map((member) => asphalt(member.shape)));
  const ends = [places[0] - 0.4 * members[0].shape.length, places.at(-1) + 0.4 * members.at(-1).shape.length];
  const wide = levels.map((half, i) => {
    const from = i ? places[i - 1] : -Infinity, to = places[i] ?? Infinity;
    const run = 8 * Math.max(half - low, asphalt(members[i].shape) - thin);
    return { half, from, to, before: Math.min(run, from - ends[0]), after: Math.min(run, ends[1] - to) };
  }).filter(({ half }) => half > low + 1e-3);
  const at = places[joint], own = level(shape);
  const half = (d) => {
    const s = at + into * d;
    return wide.reduce((most, one) => {
      const off = Math.max(0, one.from - s, s - one.to), k = off && clamp(off / (s < one.from ? one.before : one.after), 0, 1);
      return Math.max(most, low + (one.half - low) * (1 - k * k * (3 - 2 * k)));
    }, own);
  };
  const reaches = wide.filter((one) => one.half > own + 1e-3).map((one) => (into > 0 ? one.to + one.after - at : at - one.from + one.before));
  const length = Math.min(0.4 * shape.length, Math.max(0, ...reaches.filter(Number.isFinite)));
  return { length: half(0) > own + 1e-3 ? length : 0, half };
}

function stripParts(shape, lo, hi, half) {
  const path = between(shape, lo, hi), out = [], step = Math.max(0.05, Math.min(0.5, (hi - lo) / 10));
  const widths = path.map(({ from }) => half(lo + from)), turns = path.map(({ dir }, i) => (i ? Math.atan2(cross(path[i - 1].dir, dir), dot(path[i - 1].dir, dir)) : 0));
  const trims = [...turns.map((turn, i) => widths[i] * Math.tan(Math.min(Math.abs(turn), 3) / 2)), 0];
  const mitred = turns.map((_, i) => i > 0 && [i - 1, i].every((k) => trims[k] + trims[k + 1] < 0.98 * (path[k].to - path[k].from)));
  const across = (point, dir, r, { tangent, corner }, ahead) => {
    if (tangent) {
      const n = normal(dot(tangent, dir) < 0 ? [-tangent[0], -tangent[1]] : tangent), long = r / Math.max(0.5, Math.abs(dot(tangent, dir)));
      return [add(point, n, -long), add(point, n, long)];
    }
    const n = normal(dir), pull = (side) => (corner && mitred[corner] && Math.sign(turns[corner]) === side ? trims[corner] * ahead : 0);
    return [-1, 1].map((side) => add(add(point, n, side * r), dir, pull(side)));
  };
  path.forEach(({ a, dir, from, to }, i) => {
    const count = Math.max(1, Math.min(Math.ceil((to - from) / step), Math.floor((to - from) / (2.1 * Math.max(trims[i], trims[i + 1]) || 1e-3))));
    for (let j = 0; j < count; j++) {
      const s0 = from + (to - from) * j / count, s1 = from + (to - from) * (j + 1) / count;
      const [r0, l0] = across(add(a, dir, s0 - from), dir, half(lo + s0), { tangent: lo + s0 < 1e-9 && shape.start.tangent, corner: !j && i }, 1);
      const [r1, l1] = across(add(a, dir, s1 - from), dir, half(lo + s1), {
        tangent: lo + s1 > shape.length - 1e-9 && shape.finish.tangent, corner: j === count - 1 && i + 1 < path.length && i + 1,
      }, -1);
      out.push({ ring: [r0, r1, l1, l0], from: s0, to: s1 });
    }
    const next = path[i + 1], turn = turns[i + 1];
    if (!next || Math.abs(turn) < 1e-8) return;
    const start = Math.atan2(dir[0], -dir[1]) + (turn > 0 ? Math.PI : 0), steps = Math.ceil(Math.abs(turn) / (Math.PI / 36)), r = widths[i + 1];
    const inner = mitred[i + 1] ? add(add(next.a, normal(dir), Math.sign(turn) * r), dir, -trims[i + 1]) : next.a;
    const ring = [inner, ...Array.from({ length: steps + 1 }, (_, j) => add(next.a, [Math.cos(start + turn * j / steps), Math.sin(start + turn * j / steps)], r))];
    out.push({ ring: turn < 0 ? ring.reverse() : ring, from: to, to });
  });
  return out;
}

function piecesOf(shape, level) {
  const radius = level(shape), out = [];
  if (!(radius > 0)) return out;
  const capOf = (key) => {
    const cap = shape[key];
    return cap.onto && radius > asphalt(shape) ? { ...cap, extension: cap.extension * asphalt(shape) / radius } : cap;
  };
  const tag = (parts, shift) => parts.map(({ ring, from, to }) => ({ ring, from: from + shift, to: to + shift, shape }));
  const inner = shape.start.chain?.members && shape.start.chain.members === shape.finish.chain?.members && shape.start.joined !== shape;
  const [first, last] = ['start', 'finish'].map((key) => (shape[key].chain ? widening(shape, key, level) : { length: 0 }));
  if (inner && (first.length || last.length)) return tag(stripParts(shape, 0, shape.length, (s) => first.half(s)), 0);
  if (first.length) out.push(...tag(stripParts(shape, 0, first.length, first.half), 0));
  if (last.length) out.push(...tag(stripParts(shape, shape.length - last.length, shape.length, (s) => last.half(shape.length - s)), shape.length - last.length));
  if (!first.length && !last.length) return tag(footprintParts(shape.closed ? shape : { ...shape, start: capOf('start'), finish: capOf('finish') }, radius), 0);
  const segments = between(shape, first.length, shape.length - last.length);
  if (!segments.length) return out;
  const flat = (end, inward) => ({ end, inward, extension: 0 });
  const back = segments.at(-1);
  return out.concat(tag(footprintParts({
    segments, length: back.to, width: shape.width,
    start: first.length ? flat(segments[0].a, segments[0].dir) : capOf('start'),
    finish: last.length ? flat(back.b, [-back.dir[0], -back.dir[1]]) : capOf('finish'),
  }, radius), first.length));
}

const boxOf = (ring) => ring.reduce(([x0, y0, x1, y1], [x, y]) => [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)],
  [Infinity, Infinity, -Infinity, -Infinity]);
const boxesMeet = (a, b, pad) => a[0] <= b[2] + pad && b[0] <= a[2] + pad && a[1] <= b[3] + pad && b[1] <= a[3] + pad;
function uselessHole(ring, width) {
  const area = ringArea(ring);
  if (area >= 0 || area < -width * width) return false;
  if (area > -SPECK) return true;
  const edges = axisSegments([...ring, ring[0]]).segments, [x0, y0, x1, y1] = boxOf(ring), room = Math.max(1, 0.2 * width), step = room / 8;
  for (let x = x0 + step; x < x1; x += step) for (let y = y0 + step; y < y1; y += step) {
    if (insideRing([x, y], ring) && nearestOn(edges, [x, y]).distance > room) return false;
  }
  return true;
}
function piecesMeet(p, q) {
  for (const ring of [p, q]) for (let i = 0; i < ring.length; i++) {
    const edge = unit(sub(ring[(i + 1) % ring.length], ring[i]));
    if (!edge) continue;
    const n = normal(edge);
    const span = (r) => { const d = r.map((v) => dot(v, n)); return [Math.min(...d), Math.max(...d)]; };
    const [a0, a1] = span(p), [b0, b1] = span(q);
    if (a0 > b1 + 0.01 || b0 > a1 + 0.01) return false;
  }
  return true;
}
function folds({ closed, segments, width }) {
  return !closed && segments.some((first, i) => {
    for (let j = i + 1, turn = 0; j < segments.length; j++) {
      const length = segments[j].from - first.to;
      if (length > 0.5 * width * Math.PI) return false;
      turn += Math.atan2(cross(segments[j - 1].dir, segments[j].dir), dot(segments[j - 1].dir, segments[j].dir));
      if (Math.abs(turn) > 1 && length < 0.42 * width * Math.abs(turn)) return true;
    }
    return false;
  });
}
const apart = (a, b) => Math.max(a.from, b.from) - Math.min(a.to, b.to);
const foreign = (a, b) => a.shape !== b.shape || (!a.shape.closed && apart(a, b) > 2 * a.shape.width);

function groupRoads(shapes) {
  const group = new Map(shapes.map((shape) => [shape, [shape]]));
  const own = new Set();
  const join = (a, b) => {
    const from = group.get(b), to = group.get(a);
    if (from === to) return;
    to.push(...from);
    for (const shape of from) group.set(shape, to);
  };
  shapes.forEach((a, i) => shapes.slice(i).forEach((b) => {
    if (a === b && a.closed) return;
    if (a !== b && (group.get(a) === group.get(b) || !boxesMeet(a.box, b.box, 0.01))) return;
    const meet = a.pieces.some((p) => b.pieces.some((q) => (a !== b || (p.from < q.from && foreign(p, q)))
      && boxesMeet(p.box, q.box, 0.01) && piecesMeet(p.ring, q.ring)));
    if (a === b && (meet || folds(a))) own.add(a);
    else if (meet) join(a, b);
  }));
  return [...new Set(group.values())].map((list) => ({
    shapes: list.sort((a, b) => a.index - b.index), joins: list.length > 1 || own.has(list[0]),
  }));
}

const insideRing = ([x, y], ring) => ringHolds(ring, x, y);

function onRing([x, y], ring) {
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[j], [bx, by] = ring[i];
    if ((x < ax - 1e-4 && x < bx - 1e-4) || (x > ax + 1e-4 && x > bx + 1e-4)
      || (y < ay - 1e-4 && y < by - 1e-4) || (y > ay + 1e-4 && y > by + 1e-4)) continue;
    const ex = bx - ax, ey = by - ay, t = clamp(((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1), 0, 1);
    if (Math.hypot(ax + ex * t - x, ay + ey * t - y) <= 1e-4) return true;
  }
  return false;
}

function traceOutline(points, pieces, known = null) {
  let length = 0;
  const edges = points.map((a, i) => {
    const b = points[(i + 1) % points.length], len = dist(a, b), dir = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    const m = [mean(a[0], b[0]), mean(a[1], b[1])];
    let piece = known;
    if (!known) for (const candidate of pieces) {
      const { box, ring } = candidate;
      if (m[0] < box[0] - 1e-3 || m[0] > box[2] + 1e-3 || m[1] < box[1] - 1e-3 || m[1] > box[3] + 1e-3) continue;
      if (candidate.shape?.closed ? onRing(m, ring) : nearestRoadEdge(m, [ring], 1e-4)) { piece = candidate; if (piece.shape) break; }
    }
    const edge = { a, b, dir, len, from: length, piece, dead: !piece?.shape || onDeadEnd(m, dir, piece) };
    length += len;
    return edge;
  });
  return { edges, length };
}
function onDeadEnd(m, dir, { shape, from, to }) {
  if (shape.closed) return false;
  for (const key of ['start', 'finish']) {
    if (shape[key].joined || (key === 'start' ? from > shape.width : shape.length - to > shape.width)) continue;
    for (let cap = shape[key]; cap; cap = cap.edge) {
      if (Math.abs(dot(sub(m, cap.end), cap.inward)) < 1e-4 && Math.abs(dot(dir, cap.inward)) < 1e-3) return true;
    }
  }
  return false;
}

function walk({ edges }, corner, back, max, stops) {
  const out = [];
  let total = 0;
  for (let k = 0; k < edges.length && total < max; k++) {
    const i = back ? (corner - 1 - k + 2 * edges.length) % edges.length : (corner + k) % edges.length;
    const e = edges[i];
    if (e.dead) break;
    out.push({
      a: back ? e.b : e.a, b: back ? e.a : e.b, from: total, to: total + e.len,
      dir: back ? [-e.dir[0], -e.dir[1]] : e.dir, n: [e.dir[1], -e.dir[0]],
    });
    total += e.len;
    if (stops.has(back ? i : (i + 1) % edges.length)) break;
  }
  return { pieces: out, length: Math.min(total, max) };
}
const along = ({ pieces }, s) => {
  const piece = pieces.find(({ to }) => s <= to) || pieces.at(-1);
  return add(piece.a, piece.dir, s - piece.from);
};

const within = (edges, p, d) => edges.some((edge) => {
  const { a, b } = edge;
  if ((a[0] > p[0] + d && b[0] > p[0] + d) || (a[0] < p[0] - d && b[0] < p[0] - d)
    || (a[1] > p[1] + d && b[1] > p[1] + d) || (a[1] < p[1] - d && b[1] < p[1] - d)) return false;
  const hit = nearestOn([edge], p);
  return hit !== null && hit.distance < d;
});

function tangentCircle(one, two, r, rings) {
  const probe = (s, p, n) => {
    const c = add(p, n, r), foot = nearestOn(two.pieces, c);
    return { s, p, n, c, foot, gap: foot.distance - r };
  };
  const blend = (a, b, k) => probe(a.s + (b.s - a.s) * k, add(a.p, sub(b.p, a.p), k), unit(add(a.n, sub(b.n, a.n), k)) || a.n);
  let before = null, found = null;
  scan: for (const [i, piece] of one.pieces.entries()) {
    const len = Math.min(piece.to, one.length) - piece.from, steps = Math.max(1, Math.ceil(len / Math.max(r / 3, 0.05)));
    if (len <= 0) break;
    const samples = [];
    const last = one.pieces[i - 1];
    const sweep = last ? Math.ceil(Math.acos(clamp(dot(last.n, piece.n), -1, 1)) / 0.1) : 0;
    for (let j = 1; j < sweep; j++) samples.push([piece.from, piece.a, unit(add(last.n, sub(piece.n, last.n), j / sweep)) || piece.n]);
    for (let j = 0; j <= steps; j++) samples.push([piece.from + len * j / steps, add(piece.a, piece.dir, len * j / steps), piece.n]);
    for (const sample of samples) {
      const now = probe(...sample);
      if (now.gap >= 0 && before) {
        let lo = before, hi = now;
        for (let j = 0; j < 40; j++) {
          const m = blend(lo, hi, 0.5);
          if (m.gap >= 0) hi = m; else lo = m;
        }
        found = hi;
        break scan;
      }
      before = now;
    }
  }
  if (!found || found.foot.station > two.length - 1e-6 || found.s > one.length + 1e-9) return null;
  const slack = 0.002 + 0.01 * r;
  if (rings.some(({ edges }) => within(edges, found.c, r - slack))) return null;
  return { c: found.c, r, from: found.p, to: found.foot.point, back: found.s, ahead: found.foot.station };
}

function arcBetween(c, from, to, shrink = [0, 0]) {
  const a = sub(from, c), b = sub(to, c), ra = Math.max(0, Math.hypot(...a) - shrink[0]), rb = Math.max(0, Math.hypot(...b) - shrink[1]);
  const start = Math.atan2(a[1], a[0]);
  const sweep = ((start - Math.atan2(b[1], b[0])) % TAU + TAU) % TAU;
  const steps = Math.max(2, Math.ceil(sweep / ARC_STEP));
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = start - sweep * i / steps, r = ra + (rb - ra) * i / steps;
    return [c[0] + r * Math.cos(t), c[1] + r * Math.sin(t)];
  });
}

function tightBends(outline, taken) {
  const { edges } = outline, n = edges.length;
  if (!edges.some(({ piece }) => piece?.shape?.closed)) return [];
  const turns = edges.map((e, i) => {
    const before = edges[(i + n - 1) % n], shape = e.piece?.shape;
    return !taken.has(i) && shape?.closed && before.piece?.shape === shape ? Math.atan2(cross(before.dir, e.dir), dot(before.dir, e.dir)) : 0;
  });
  const bends = (i) => turns[i % n] < -1e-3, first = turns.findIndex((_, i) => !bends(i)), out = [];
  if (first < 0) return [];
  for (let i = first; i < first + n; i++) {
    if (!bends(i)) continue;
    const from = i, { shape } = edges[i % n].piece;
    let sum = turns[i % n], length = 0;
    for (; bends(i + 1); i++) { sum += turns[(i + 1) % n]; length += edges[i % n].len; }
    const at = Math.round(mean(from, i)) % n;
    if (sum < -JOINED_CORNER && length < 0.8 * shape.width && !shape.loop.onDrawn(edges[at].a)) out.push({ at, shapes: [shape, shape], outline });
  }
  return out;
}

function roundCorners(outlines) {
  const all = [];
  for (const outline of outlines) {
    const { edges, length } = outline, corners = [];
    edges.forEach((e, i) => {
      const before = edges[(i + edges.length - 1) % edges.length];
      const turn = Math.atan2(cross(before.dir, e.dir), dot(before.dir, e.dir));
      if (turn > -CORNER || before.dead || e.dead) return;
      if (!foreign(before.piece, e.piece) && (turn > -JOINED_CORNER || (e.piece.shape.closed && e.piece.shape.loop.onDrawn(e.a)))) return;
      const shapes = [before.piece.shape, e.piece.shape];
      const joined = ['start', 'finish'].some((key) => shapes[0][key].joined === shapes[1]);
      if (joined && turn > -JOINED_CORNER) return;
      corners.push({ at: i, shapes, outline });
    });
    corners.push(...tightBends(outline, new Set(corners.map(({ at }) => at))));
    corners.sort((a, b) => a.at - b.at);
    const stops = new Set(corners.map(({ at }) => at));
    const gapAfter = (corner, next) => (edges[next.at].from - edges[corner.at].from + length) % length;
    const solve = (corner) => {
      const [w1, w2] = corner.shapes.map(({ width }) => width), width = mean(w1, w2);
      const far = Math.min(4 * width, length / 2);
      corner.sides = [walk(outline, corner.at, true, far, stops), walk(outline, corner.at, false, far, corner.stops || stops)];
      const v = edges[corner.at].a;
      const [p, q] = corner.sides.map((side) => unit(sub(along(side, Math.min(side.length, 0.6 * width)), v)));
      corner.arc = null;
      if (!p || !q) return;
      const angle = Math.acos(clamp(dot(p, q), -1, 1));
      corner.angle = Math.max(angle, 0.02);
      corner.radius = width * clamp(Math.sqrt(Math.tan(Math.min(angle, 3.1) / 2)), 0.25, 2.5);
      if (corner.shapes.some(({ truck }) => truck) && (corner.shapes[0] !== corner.shapes[1] || corner.shapes[0].closed)) corner.radius = Math.max(corner.radius, TRUCK_RADIUS);
      corner.solve = () => {
        const at = (r) => tangentCircle(...corner.sides, r, outlines);
        let best = at(corner.radius);
        if (!best) for (let lo = 0, hi = corner.radius, i = 0; i < 12; i++) {
          const mid = mean(lo, hi), fit = at(mid);
          if (fit) { best = fit; lo = mid; } else hi = mid;
        }
        corner.arc = best && best.r >= MIN_RADIUS ? best : null;
      };
      corner.solve();
    };
    for (let i = 0; i < corners.length && corners.length > 1; i++) {
      const corner = corners[i], next = corners[(i + 1) % corners.length], gap = gapAfter(corner, next);
      if (gap > 0.5 * corner.shapes[0].width || next.shapes[1] === corner.shapes[0]) continue;
      const one = { ...corner, shapes: [corner.shapes[0], next.shapes[1]], stops: new Set([...stops].filter((at) => at !== next.at)) };
      solve(one);
      if (!one.arc || one.arc.ahead <= gap) continue;
      corners[i] = one;
      corners.splice(corners.indexOf(next), 1);
    }
    for (const corner of corners) if (!corner.arc) solve(corner);
    corners.forEach((corner, i) => {
      const next = corners[(i + 1) % corners.length];
      if (!corner.arc || !next.arc) return;
      const stretch = corner === next ? length : gapAfter(corner, next);
      const need = corner.arc.ahead + next.arc.back;
      if (need <= stretch * 0.999) return;
      const share = 0.998 * stretch * corner.arc.ahead / need;
      corner.sides[1].length = Math.min(corner.sides[1].length, share);
      next.sides[0].length = Math.min(next.sides[0].length, 0.998 * stretch - share);
      corner.solve();
      if (corner !== next) next.solve();
    });
    all.push(...corners.filter(({ arc }) => arc));
  }
  return all;
}

function splice({ edges, length }, cuts) {
  if (!cuts.length) return edges.map(({ a }) => a);
  const base = cuts[0].from, rel = (s) => ((s - base) % length + length) % length;
  const list = cuts.map(({ from, to, arc }) => ({ from: rel(from), to: rel(from) + rel(to - from + base), arc })).sort((p, q) => p.from - q.from);
  const points = edges.map(({ a, from }) => ({ a, s: rel(from) })).sort((p, q) => p.s - q.s);
  return list.flatMap(({ to, arc }, i) => {
    const next = list[i + 1]?.from ?? length;
    return [...arc, ...points.filter(({ s }) => s > to + 1e-6 && s < next - 1e-6).map(({ a }) => a)];
  });
}

function slitFills(group) {
  const out = [];
  group.forEach((a, i) => group.slice(i).forEach((b) => {
    const narrow = 0.25 * Math.min(a.width, b.width) + 0.01, edge = asphalt(a) + asphalt(b);
    if ((a === b && a.closed) || !boxesMeet(a.box, b.box, narrow)) return;
    for (const one of a.segments) for (const two of b.segments) {
      if (a === b && (two.from <= one.to || !foreign({ ...one, shape: a }, { ...two, shape: a }))) continue;
      const side = cross(one.dir, sub(two.a, one.a)), slope = cross(one.dir, two.dir), facing = dot(one.dir, two.dir), n = normal(one.dir);
      if (Math.abs(slope) > PARALLEL || Math.abs(side) > edge + narrow + Math.abs(slope) * (two.to - two.from)) continue;
      const start = dot(sub(two.a, one.a), one.dir), across = (t) => side + slope * (t - start) / facing;
      const ends = [start, start + facing * (two.to - two.from)].sort((p, q) => p - q);
      let lo = Math.max(0, ends[0]), hi = Math.min(one.to - one.from, ends[1]);
      const sign = Math.sign(across((lo + hi) / 2)), gap = (t) => sign * across(t) - edge;
      for (const [limit, way] of [[narrow, 1], [-0.1 * Math.min(a.width, b.width), -1]]) {
        const [p, q] = [way * (gap(lo) - limit), way * (gap(hi) - limit)];
        if (p > 0 && q > 0) hi = lo;
        else if (p > 0) lo += (hi - lo) * p / (p - q);
        else if (q > 0) hi -= (hi - lo) * q / (q - p);
      }
      if (hi - lo < 0.05) continue;
      const [p, q] = [lo, hi].map((t) => add(one.a, one.dir, t)), ring = [p, q, add(q, n, across(hi)), add(p, n, across(lo))];
      out.push({ ring: sign > 0 ? ring : ring.reverse(), from: one.from + lo, to: one.from + hi, shape: a, owner: cornerOwner(a, b) });
    }
  }));
  return out;
}

function outlinesOf(group, level, hubs) {
  if (group.length === 1 && group[0].closed) {
    const [shape] = group, piece = { ring: [], box: shape.box, from: 0, to: shape.length, shape };
    return shape.loop.edges(level(shape)).map((ring) => traceOutline(ring, [piece], piece));
  }
  const loopPieces = (shape) => simpleParts(shape.loop.edges(level(shape))).map((ring) => ({ ring, from: 0, to: shape.length, shape }));
  return unionOf(withBoxes([...group.flatMap((shape) => (shape.closed ? loopPieces(shape) : piecesOf(shape, level))), ...hubs]));
}
const unionOf = (pieces) => {
  const rings = unionOutline(pieces.map(({ ring }) => ring)).filter(({ points }) => {
    const [x0, y0, x1, y1] = boxOf(points);
    return Math.max(x1 - x0, y1 - y0) > 0.05;
  });
  return rings.length && rings.every(({ closed }) => closed) ? rings.map(({ points }) => traceOutline(points, pieces)) : null;
};
const withBoxes = (pieces) => pieces.map((piece) => ({ ...piece, box: boxOf(piece.ring) }));

function cornerRing(arc, sides, shrink, deep = 0) {
  const inner = (piece, p) => add(p, piece.n, -deep);
  const corner = [...sides[1].pieces].reverse().filter(({ from }) => from < arc.ahead - 1e-6).map((piece) => inner(piece, piece.a))
    .concat(sides[0].pieces.filter(({ to }) => to < arc.back - 1e-6).map((piece) => inner(piece, piece.b)));
  return [...arcBetween(arc.c, arc.from, arc.to, shrink), ...(shrink?.[0] > 0 || shrink?.[1] > 0 ? [arc.to] : []), ...corner,
    ...(shrink?.[0] > 0 || shrink?.[1] > 0 ? [arc.from] : [])];
}

function paintedSurface(outlines, corners) {
  if (!outlines) return null;
  const cuts = new Map(outlines.map((outline) => [outline, []]));
  const find = (p) => {
    let best = null;
    for (const outline of outlines) {
      const hit = nearestOn(outline.edges, p);
      if (!best || hit.distance < best.distance) best = { ...hit, outline };
    }
    return best;
  };
  const patches = [];
  for (const { arc, shapes, sides, angle } of corners) {
    const from = find(arc.from), to = find(arc.to), line = 1.5 * EDGE_LINE * Math.max(...shapes.map(({ width }) => width));
    const { length } = from.outline;
    const past = (a, b) => ((b - a) % length + length) % length, span = past(from.station, to.station);
    const taken = cuts.get(from.outline).some((cut) => past(cut.from, from.station) < past(cut.from, cut.to) - 1e-6
      || past(from.station, cut.from) < span - 1e-6);
    if (taken || from.outline !== to.outline || from.distance > 4 * line || to.distance > 4 * line
      || span > arc.back + arc.ahead + 4 * line / Math.max(0.04, 0.6 * Math.tan(angle / 2)) + 1) {
      const ring = cornerRing(arc, sides, [-line / 1.5, -line / 1.5], 2 * line);
      if (ring.reduce((sum, p, i) => sum + cross(p, ring[(i + 1) % ring.length]), 0) < 0) ring.reverse();
      patches.push(ring);
      continue;
    }
    cuts.get(from.outline).push({ from: from.station, to: to.station, arc: arcBetween(arc.c, from.point, to.point) });
  }
  return outlines.map((outline) => splice(outline, cuts.get(outline))).concat(patches);
}

function insidePiece({ a, dir, from, to }, ring) {
  let lo = 0, hi = to - from;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i], n = normal(sub(ring[(i + 1) % ring.length], p));
    const d = dot(sub(a, p), n), k = dot(dir, n);
    if (Math.abs(k) < 1e-12) { if (d < 0) return null; continue; }
    if (k > 0) lo = Math.max(lo, -d / k); else hi = Math.min(hi, -d / k);
  }
  return hi - lo > 1e-6 ? [from + lo, from + hi] : null;
}

function loopPaint(shape, shapes) {
  const ring = shape.axis.slice(0, -1), others = shapes.filter((other) => other !== shape).flatMap(({ segments }) => segments);
  let seam = null;
  for (const { a, b, from, to } of shape.segments) {
    const m = [mean(a[0], b[0]), mean(a[1], b[1])], room = others.length ? Math.min(to - from, nearestOn(others, m).distance) : to - from;
    if (!seam || room > seam.room) seam = { room, m, from };
  }
  const start = shape.segments.findIndex(({ from }) => from === seam.from), at = ring.indexOf(shape.segments[start].b);
  return axisSegments(smoothCentreline([seam.m, ...ring.slice(at), ...ring.slice(0, at), seam.m], shape.width / 2));
}

function centreLines(shape, shapes, corners) {
  const { segments: axis, length: total } = shape.closed ? loopPaint(shape, shapes) : shape;
  const gaps = [];
  const widen = (lo, hi, others) => {
    const mid = mean(lo, hi), ahead = [], behind = [];
    for (const { arc, shapes: pair } of corners) {
      for (const [i, p] of [arc.from, arc.to].entries()) {
        if (pair[i] !== shape || !others.includes(pair[1 - i])) continue;
        const { station, distance } = nearestOn(axis, p);
        if (distance > shape.width || station < lo - 4 * shape.width || station > hi + 4 * shape.width) continue;
        (station > mid ? ahead : behind).push(station);
      }
    }
    gaps.push([behind.length ? Math.min(lo, Math.max(...behind)) : lo, ahead.length ? Math.max(hi, Math.min(...ahead)) : hi]);
  };
  if (shape.start.star) widen(-1e-6, 0, shapes);
  if (shape.finish.star) widen(total, total + 1e-6, shapes);
  const segments = axis.map((segment) => ({ ...segment, shape, box: boxOf([segment.a, segment.b]) }));
  for (const other of shapes) {
    if (other === shape && shape.closed) continue;
    const spans = [];
    for (const segment of segments) for (const piece of boxesMeet(segment.box, other.box, 0) ? other.pieces : []) {
      if (!boxesMeet(segment.box, piece.box, 0) || (other === shape && !foreign(segment, piece))) continue;
      const span = insidePiece(segment, piece.ring);
      if (span) spans.push(span);
    }
    spans.sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const [lo, hi] of spans) {
      const last = merged.at(-1);
      if (last && lo <= last[1] + 0.05) last[1] = Math.max(last[1], hi); else merged.push([lo, hi]);
    }
    for (const [lo, hi] of merged) {
      const touches = (key) => (key === 'start' ? lo < 0.1 : hi > total - 0.1);
      if (['start', 'finish'].some((key) => shape[key].joined === other && touches(key))) continue;
      if (runsThrough(shape, other, lo, hi, shapes, axis)) continue;
      widen(lo, hi, [other]);
    }
  }
  gaps.sort((a, b) => a[0] - b[0]);
  const lines = [];
  let at = 0;
  for (const [lo, hi] of [...gaps, [total, total]]) {
    if (lo - at > 0.5) {
      const pieces = between({ segments: axis }, at, lo);
      lines.push([pieces[0].a, ...pieces.map(({ b }) => b)]);
    }
    at = Math.max(at, hi);
  }
  if (shape.closed && lines.length > 1 && dist(lines[0][0], lines.at(-1).at(-1)) < 1e-6) lines[0] = [...lines.pop(), ...lines[0].slice(1)];
  return lines;
}

function runsThrough(shape, other, lo, hi, shapes, axis = shape.segments) {
  const arrivals = shapes.flatMap((road) => ['start', 'finish'].filter((key) => road[key].onto === shape).map((key) => {
    const { station, dir } = nearestOn(axis, road[key].end);
    return { road, station, side: Math.sign(cross(dir, road[key].inward)) };
  }));
  const here = arrivals.filter(({ road, station }) => road === other && station > lo - other.width && station < hi + other.width);
  return here.some((a) => !arrivals.some((b) => a.side * b.side < 0
    && Math.abs(a.station - b.station) < mean(a.road.width, b.road.width) / 2));
}

export function roadNetwork(roads, boundaries = []) {
  const shapes = roads.map(({ points, width, offset = 0, shift = 0, closed = false, truck = false }, index) => {
    const shape = { index, width, offset, truck, ...prepareRoad(points, width, boundaries, { shift, closed, truck }) };
    shape.line = smoothCentreline(shape.line, 0);
    return shape;
  });
  const live = shapes.filter(({ width, segments }) => width > 0 && segments.length);
  const hubs = connect(live, boundaries);
  for (const shape of live) {
    shape.pieces = withBoxes(piecesOf(shape, asphalt));
    shape.box = boxOf(shape.pieces.flatMap(({ ring }) => ring));
  }
  const out = shapes.map((shape) => {
    const rings = (level) => (shape.pieces ? piecesOf(shape, level).map(({ ring }) => ring) : []);
    const clear = shape.offset > 0 ? rings(clearance) : null, body = shape.pieces?.map(({ ring }) => ring) || [];
    const near = clearance(shape);
    if (clear) for (const key of ['start', 'finish']) {
      if (!shape[key].onto && !shape[key].joined) continue;
      clear.push(...shape.pieces.filter(({ from, to }) => (key === 'start' ? from : shape.length - to) <= near).map(({ ring }) => ring));
    }
    return { axis: shape.axis, width: shape.width, body, clear: clear || [...body], margin: clear ? [...clear] : [] };
  });
  const surfaces = groupRoads(live).map(({ shapes: group, joins }) => {
    const plain = {
      width: Math.max(...group.map(({ width }) => width)), outlined: false,
      body: group.flatMap(({ index }) => out[index].body),
      pavement: null,
      margin: group.flatMap(({ index }) => out[index].margin),
      lines: group.map(({ axis, width }) => ({ points: axis, width })),
    };
    const simple = () => ({ ...plain, pavement: group.flatMap((shape) => piecesOf(shape, pavement).map(({ ring }) => ring)) });
    if (!joins && !group[0].closed) return simple();

    const stars = hubs.filter(({ ends }) => group.includes(ends[0].shape));
    const hubPieces = (level) => stars.map((hub) => ({ ring: hubRing(hub, level) }));
    for (const hub of stars) {
      const { index } = hub.ends[0].shape, ring = hubRing(hub, clearance);
      out[index].body.push(hubRing(hub, asphalt));
      out[index].clear.push(ring);
      if (hub.ends.some(({ shape }) => shape.offset > 0)) { out[index].margin.push(ring); plain.margin.push(ring); }
    }
    const slits = slitFills(group);
    for (const { ring, owner } of slits) {
      out[owner.index].body.push(ring);
      out[owner.index].clear.push(ring);
    }
    const outlines = outlinesOf(group, asphalt, [...hubPieces(asphalt), ...slits]);
    if (!outlines) return simple();
    const corners = roundCorners(outlines);
    const painted = paintedSurface(outlinesOf(group, pavement, [...hubPieces(pavement), ...slits]), corners);
    for (const { arc, sides, shapes: [a, b] } of corners) {
      const owner = cornerOwner(a, b);
      const body = triangulate(cornerRing(arc, sides));
      const room = a.offset < arc.r || b.offset < arc.r;
      const wide = a.offset > 0 || b.offset > 0, margin = wide && room ? triangulate(cornerRing(arc, sides, [a.offset, b.offset])) : [];
      out[owner.index].body.push(...body);
      out[owner.index].clear.push(...body, ...margin);
      out[owner.index].margin.push(...margin);
      plain.margin.push(...margin);
    }
    const rounded = outlines.map((outline) => splice(outline, corners.filter((corner) => corner.outline === outline).map(({ at, arc }) => {
      const s = outline.edges[at].from;
      return { from: s - arc.back, to: s + arc.ahead, arc: arcBetween(arc.c, arc.from, arc.to) };
    })));
    const specks = rounded.filter((ring) => uselessHole(ring, plain.width)), body = specks.length ? rounded.filter((ring) => !specks.includes(ring)) : rounded;
    for (const ring of specks) {
      const { index } = (outlines[rounded.indexOf(ring)].edges.find(({ piece }) => piece?.shape)?.piece || group[0]).shape || group[0];
      const fill = triangulate([...ring].reverse());
      out[index].body.push(...fill);
      out[index].clear.push(...fill);
    }
    const surface = painted?.filter((ring) => !(ringArea(ring) < 0 && ringArea(ring) > -SPECK) && (ringArea(ring) > 0
      || !specks.some(([p]) => insideRing(p, ring)) || body.some((hole) => ringArea(hole) < 0 && insideRing(hole[0], ring))));
    return {
      ...plain, body, pavement: surface || simple().pavement, outlined: true,
      lines: group.flatMap((shape) => centreLines(shape, group, corners).map((points) => ({ points, width: shape.width }))),
    };
  });
  const sharesHub = (a, b) => hubs.find(({ ends }) => ends.some(({ shape }) => shape === a) && ends.some(({ shape }) => shape === b));
  for (const a of shapes) {
    out[a.index].against = !a.pieces ? [] : live.filter((b) => {
      if (a === b) return false;
      const first = sharesHub(a, b)?.ends[0].shape;
      return (first === a || first === b ? first : cornerOwner(a, b)) === a;
    }).map(({ index }) => index);
  }
  return { roads: out, surfaces };
}

export function roadExclusions(roads, boundaries, junctions = true, rules = 3) {
  if (rules < 3) return exclusionsBefore(roads, boundaries, junctions);
  if (junctions) return roadNetwork(roads, boundaries).roads.flatMap(({ clear }) => clear);
  return roads.flatMap(({ points, width, offset, shift, closed, truck }) => {
    const shape = prepareRoad(points, width, boundaries, { shift, closed, truck });
    return footprintParts(shape, width / 2 + offset).map(({ ring }) => ring);
  });
}

export function geographicRoads(roads = [], sites = [], origin) {
  if (!roads.length) return { roads: [], surfaces: [] };
  const frame = planFrame(...(origin || sites[0]?.[0] || roads[0].points[0]));
  const toLocal = ([lon, lat]) => frame.toLocal(lon, lat);
  const line = (points) => points.map(([x, y]) => frame.toLonLat(x, y));
  const rings = (list) => list.map(line);
  const network = roadNetwork(roads.map((road) => ({ ...road, points: road.points.map(toLocal) })), sites.map((ring) => ring.map(toLocal)));
  return {
    roads: network.roads.map(({ axis, width, body, margin }) => ({ axis: line(axis), width, body: rings(body), margin: rings(margin) })),
    surfaces: network.surfaces.map(({ width, outlined, body, pavement, margin, lines }) => ({
      width, outlined, body: rings(body), pavement: rings(pavement), margin: rings(margin),
      lines: lines.map(({ points, width: w }) => ({ points: line(points), width: w })),
    })),
  };
}
