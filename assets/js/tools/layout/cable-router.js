/**
 * DC home runs of the manual design. A conductor first runs on the structure,
 * under the modules along its own line, to the end of its table (across gaps
 * of up to 1 m on to the next table of the row), drops there into the ground
 * and goes on along the drawn trenches, the row ends and the aisles, through
 * table gaps and across shared road crossings. It leaves by a long edge only
 * where the inverter or a drawn trench lies right in front of it. Paths that
 * meet share the rest of their route to the inverter. Equal-length paths
 * prefer to run beside the tables. Pure geometry in the local metric frame.
 */

import { cableRoadCuts, cableRoadShapes, restrictCableRoads, roadBridgeOptions, roadNearTable } from './cable-road-crossings.js?v=__BUILD__';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const EPS = 1e-7;
const EDGE_OFFSET = 0.15;  // metres: draw the guide lanes beside the tables
const VERGE_OFFSET = 0.04; // an extra lane for a tight gap between tables and the road
const MARGIN = 0.6;        // metres beyond the row ends / outer rows
const MIN_GAP = 0.3;       // narrowest gap between tables a cable passes through
const STRUCTURE_GAP = 1.0; // metres: a gap the cable crosses on the structure, to the next table
const AISLE_COST = 1;      // a run along an aisle costs as much as any other on the ground (dearer aisles made the routes zigzag)
const TURN_COST = 2;       // metres a corner costs: routes run straight with right angles, as cables are laid
const TRENCH_COST = 0.8;   // a run in a drawn trench costs less
const TRENCH_BAND = 0.5;   // metres from a trench centreline that still lie in it

function axesOf(corners) {
  const e = [corners[1][0] - corners[0][0], corners[1][1] - corners[0][1]];
  const len = Math.hypot(...e) || 1;
  const d = [e[0] / len, e[1] / len];
  return { d, n: [-d[1], d[0]] };
}

/** Sorted values with near-duplicates merged. */
function unique(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  const out = [];
  for (const v of sorted) if (!out.length || v - out.at(-1) > EPS) out.push(v);
  return out;
}

function lowerBound(values, value) {
  let lo = 0, hi = values.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (values[mid] < value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function nearestIndex(values, value) {
  const i = lowerBound(values, value);
  if (i === values.length || (i > 0 && value - values[i - 1] < values[i] - value)) return i - 1;
  return i;
}

/** The tables of the row the cable runs on from `own`, across gaps of up to 1 m, toward one end (side −1 or +1). */
function structureChain(own, v, side, boxes) {
  const chain = [own];
  for (let current = own; ;) {
    const next = boxes.find((box) => !chain.includes(box) && v > box.v0 + EPS && v < box.v1 - EPS
      && (side > 0 ? box.u0 - current.u1 : current.u0 - box.u1) > -EPS
      && (side > 0 ? box.u0 - current.u1 : current.u0 - box.u1) <= STRUCTURE_GAP + EPS);
    if (!next) return chain;
    chain.push(next);
    current = next;
  }
}

/**
 * Leave the terminal's own table: along its module line under the modules to a
 * short end of the table (or across small gaps to the end of the row), or by a
 * long edge only where the inverter or a drawn trench lies right in front of it.
 * The cost of an exit is the run on the structure (3D) plus the drop into the trench.
 */
function exits({ uv: [u, v], tableId }, own, U, V, { valid, onU, onV, roadBlocksExit }, context) {
  if (!own) return [];
  const { boxes, facing, lift } = context;
  const i = nearestIndex(U, u), j = nearestIndex(V, v);
  const along = (x, skip) => ({ x, y: j, skip, z: lift.at(own, v) });
  const stations = [along(lowerBound(U, own.u0 - EPS) - 1, [own]), along(lowerBound(U, own.u1 + EPS), [own])];
  for (const side of [-1, 1]) {
    const chain = structureChain(own, v, side, boxes);
    if (chain.length < 2) continue;
    const end = chain.at(-1);
    stations.push(along(side < 0 ? lowerBound(U, end.u0 - EPS) - 1 : lowerBound(U, end.u1 + EPS), chain));
  }
  if (facing(own, -1)) stations.push({ x: i, y: lowerBound(V, own.v0 - EPS) - 1, skip: [own], z: lift.at(own, own.v0) });
  if (facing(own, 1)) stations.push({ x: i, y: lowerBound(V, own.v1 + EPS), skip: [own], z: lift.at(own, own.v1) });
  const seen = new Set();
  return stations.flatMap(({ x, y, skip, z }) => {
    if (x < 0 || x >= U.length || y < 0 || y >= V.length) return [];
    const id = y * U.length + x;
    if (!valid[id] || seen.has(id)) return [];
    const a = U[x], b = V[y];
    if (y === j ? roadBlocksExit?.(0, j, u, a) : roadBlocksExit?.(1, i, v, b)) return [];
    const ids = new Set(skip.map((box) => box.id).concat(tableId));
    const blocked = y === j
      ? onV[j].some((box) => !ids.has(box.id) && box.u0 + EPS < Math.max(u, a) && box.u1 - EPS > Math.min(u, a))
      : onU[i].some((box) => !ids.has(box.id) && box.v0 + EPS < Math.max(v, b) && box.v1 - EPS > Math.min(v, b));
    if (blocked) return [];
    seen.add(id);
    const onStructure = y === j ? Math.abs(a - u) : Math.abs(b - v) / lift.cos;
    return [{ id, lead: onStructure + z + lift.trench, stride: y === j ? 1 : U.length }];
  });
}

function insideRing(ring, [x, y]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** A small binary heap of [cost, state]. */
function heap(compare) {
  const items = [];
  return {
    get size() { return items.length; },
    push(cost, state) {
      items.push([cost, state]);
      let i = items.length - 1;
      while (i) {
        const p = (i - 1) >> 1;
        if (compare(items[p][0], items[i][0]) <= 0) break;
        [items[p], items[i]] = [items[i], items[p]];
        i = p;
      }
    },
    pop() {
      const top = items[0], last = items.pop();
      if (items.length) {
        items[0] = last;
        let i = 0;
        for (;;) {
          const l = 2 * i + 1, r = l + 1;
          let m = i;
          if (l < items.length && compare(items[l][0], items[m][0]) < 0) m = l;
          if (r < items.length && compare(items[r][0], items[m][0]) < 0) m = r;
          if (m === i) break;
          [items[m], items[i]] = [items[i], items[m]];
          i = m;
        }
      }
      return top;
    },
  };
}

/**
 * The routing grid: lines along the aisles and across the gaps, nodes where
 * they cross, edges where a cable may run (not over a table, inside the site).
 */
function buildGrid({ boxes, rings, us, vs, forced }) {
  const nu = us.length, nv = vs.length;
  const inSite = (p) => !rings || rings.some((ring) => insideRing(ring, p));
  // the tables each line passes through
  const onV = vs.map((v) => boxes.filter((b) => v > b.v0 + EPS && v < b.v1 - EPS));
  const onU = us.map((u) => boxes.filter((b) => u > b.u0 + EPS && u < b.u1 - EPS));
  const beside = (v, lo, hi) => Math.abs(v - lo) <= EDGE_OFFSET + EPS || Math.abs(v - hi) <= EDGE_OFFSET + EPS;
  const nearV = vs.map((v) => boxes.filter((b) => beside(v, b.v0, b.v1)));
  const nearU = us.map((u) => boxes.filter((b) => beside(u, b.u0, b.u1)));
  const valid = new Uint8Array(nu * nv);
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const id = j * nu + i;
      if (forced.has(id)) { valid[id] = 1; continue; }
      const u = us[i], v = vs[j];
      const covered = onV[j].some((b) => u > b.u0 + EPS && u < b.u1 - EPS);
      valid[id] = covered || !inSite([u, v]) ? 0 : 1;
    }
  }
  const hOK = new Uint8Array(nu * nv), vOK = new Uint8Array(nu * nv);
  const crosses = (lo, hi, a, b, min, max) => {
    if (min + EPS >= hi || max - EPS <= lo) return false;
    const inside = (value) => value > min + EPS && value < max - EPS;
    return !(forced.has(a) && inside(lo)) && !(forced.has(b) && inside(hi));
  };
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i + 1 < nu; i++) {
      const a = j * nu + i, b = a + 1;
      if (!valid[a] || !valid[b]) continue;
      const free = !onV[j].some((box) => crosses(us[i], us[i + 1], a, b, box.u0, box.u1));
      const mid = (us[i] + us[i + 1]) / 2;
      if (free && inSite([mid, vs[j]])) hOK[a] = nearV[j].some((b) => mid >= b.u0 && mid <= b.u1) ? 2 : 1;
    }
  }
  for (let j = 0; j + 1 < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const a = j * nu + i, b = a + nu;
      if (!valid[a] || !valid[b]) continue;
      const free = !onU[i].some((box) => crosses(vs[j], vs[j + 1], a, b, box.v0, box.v1));
      const mid = (vs[j] + vs[j + 1]) / 2;
      if (free && inSite([us[i], mid])) vOK[a] = nearU[i].some((b) => mid >= b.v0 && mid <= b.v1) ? 2 : 1;
    }
  }
  return { nu, nv, hOK, vOK, valid, onU, onV };
}

/** Compare installed length first, then open runs and corners on ties. */
function compareCost(a, b) {
  const distance = a[0] - b[0];
  if (Math.abs(distance) > EPS) return distance;
  const open = a[1] - b[1];
  return Math.abs(open) > EPS ? open : a[2] - b[2];
}

const strideOf = (a, b, nu) => Math.floor(a / nu) === Math.floor(b / nu) ? 1 : nu;

/** One path tree per inverter, so cables that join keep the same route. */
function shortestFrom(grid, us, vs, source, targets, bridges, weights) {
  const { nu, nv, hOK, vOK } = grid;
  const costs = new Array(nu * nv), prev = new Int32Array(nu * nv).fill(-1);
  const queue = heap(compareCost);
  costs[source] = [0, 0, 0];
  queue.push(costs[source], source);
  while (queue.size) {
    const [cost, id] = queue.pop();
    if (cost !== costs[id]) continue;
    targets.delete(id);
    if (!targets.size) break;
    const i = id % nu, j = (id - i) / nu;
    const incoming = prev[id] >= 0 ? strideOf(id, prev[id], nu) : 0;
    const step = (to, edge, length, stride) => {
      if (!edge) return;
      const turn = incoming && incoming !== stride ? 1 : 0;
      // the corner beside the inverter is free: there the cable only turns into it
      const next = [cost[0] + length + (prev[id] === source ? 0 : turn * TURN_COST), cost[1] + (edge === 1 ? length : 0), cost[2] + turn];
      if (!costs[to] || compareCost(next, costs[to]) < 0) {
        costs[to] = next;
        prev[to] = id;
        queue.push(next, to);
      }
    };
    const { h, v } = weights;
    if (i + 1 < nu) step(id + 1, hOK[id], (us[i + 1] - us[i]) * h[id], 1);
    if (i > 0) step(id - 1, hOK[id - 1], (us[i] - us[i - 1]) * h[id - 1], 1);
    if (j + 1 < nv) step(id + nu, vOK[id], (vs[j + 1] - vs[j]) * v[id], nu);
    if (j > 0) step(id - nu, vOK[id - nu], (vs[j] - vs[j - 1]) * v[id - nu], nu);
    const links = bridges?.get(id);
    if (links) for (const { to, length } of links) step(to, 1, length, strideOf(id, to, nu));
  }
  return { costs, prev };
}

const kinds = ['positive', 'negative'];

/** Choose one set of road crossings for the whole inverter, using solved cable lengths. */
function chooseInverterPaths({ requests, grid, U, V, boxById, source, inverter, context }) {
  const group = requests.flatMap((string) => {
    const entries = string.sides.map((kind) => exits(string[kind], boxById.get(string[kind].tableId), U, V, grid, context));
    return entries.every((side) => side.length) ? [{ string, entries }] : [];
  });
  if (!group.length) return { paths: new Map(), prev: [] };
  const targets = group.flatMap(({ entries }) => entries.flatMap((side) => side.map(({ id }) => id)));
  // a lower bound of the cost: the corner distance (cheaper in a trench) and the least drop
  const lowerLength = group.reduce((sum, { string }) => sum + string.sides.reduce((total, kind) => {
    const [u, v] = string[kind].uv;
    return total + (Math.abs(u - inverter[0]) + Math.abs(v - inverter[1])) * context.cheapest + context.lift.least;
  }, 0), 0);
  let winner;
  for (const bridges of roadBridgeOptions(grid, source, inverter)) {
    const { costs, prev } = shortestFrom(grid, U, V, source, new Set(targets), bridges, context.weights);
    const paths = new Map(), total = [0, 0, 0];
    for (const { string, entries } of group) {
      const best = entries.map((side) => {
        let bestPort = null;
        for (const { id, lead, stride } of side) {
          if (!costs[id]) continue;
          const [length, open, turns] = costs[id];
          const turn = prev[id] >= 0 && lead > EPS && strideOf(id, prev[id], U.length) !== stride ? 1 : 0;
          const cost = [length + lead, open, turns + turn];
          if (!bestPort || compareCost(cost, bestPort.cost) < 0) bestPort = { id, cost };
        }
        return bestPort;
      });
      if (best.some((port) => !port)) continue;
      paths.set(string.key, best.map(({ id }) => id));
      for (const { cost } of best) cost.forEach((value, i) => { total[i] += value; });
    }
    if (!winner || paths.size > winner.paths.size || (paths.size === winner.paths.size && compareCost(total, winner.total) < 0)) {
      winner = { paths, prev, total };
    }
    if (paths.size === group.length && total[0] <= lowerLength + EPS) break;
  }
  return winner;
}

/** Drop the points in the middle of straight runs. */
function straighten(points) {
  const out = [];
  for (const p of points) {
    if (out.length && Math.hypot(p[0] - out.at(-1)[0], p[1] - out.at(-1)[1]) < 1e-6) continue;
    if (out.length >= 2) {
      const a = out.at(-2), b = out.at(-1);
      const cross = (b[0] - a[0]) * (p[1] - b[1]) - (b[1] - a[1]) * (p[0] - b[0]);
      if (Math.abs(cross) < 1e-9) out.pop();
    }
    out.push(p);
  }
  return out;
}

/** Squared distance from p to the segment a → b. */
function segmentDistance(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

/**
 * What the routing costs depend on: edge weights (aisles dearer, drawn
 * trenches cheaper), the height of the tables where a cable drops, and which
 * long edges face the inverter or a trench.
 */
function routingContext({ boxes, bands, U, V, trenchLines, inverterUV, tilt, mountHeight, trench }) {
  const nu = U.length, nv = V.length;
  const onTrench = (a, b) => trenchLines.some((line) => line.some((p, k) => k > 0
    && segmentDistance(a, line[k - 1], p) <= TRENCH_BAND + EPS && segmentDistance(b, line[k - 1], p) <= TRENCH_BAND + EPS));
  const u0 = Math.min(...boxes.map((b) => b.u0)), u1 = Math.max(...boxes.map((b) => b.u1));
  const inBand = (v) => bands.some((band) => v > band.v0 + EPS && v < band.v1 - EPS);
  const between = (v) => v > bands[0].v1 && v < bands.at(-1).v0;
  // along an aisle between two rows of the field
  const aisleAt = (v, mid) => !inBand(v) && between(v) && mid > u0 && mid < u1;
  const h = new Float32Array(nu * nv).fill(1), v = new Float32Array(nu * nv).fill(1);
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const id = j * nu + i;
      if (i + 1 < nu) {
        const mid = (U[i] + U[i + 1]) / 2;
        if (trenchLines.length && onTrench([U[i], V[j]], [U[i + 1], V[j]])) h[id] = TRENCH_COST;
        else if (aisleAt(V[j], mid)) h[id] = AISLE_COST;
      }
      if (j + 1 < nv && trenchLines.length && onTrench([U[i], V[j]], [U[i], V[j + 1]])) v[id] = TRENCH_COST;
    }
  }
  const tan = Math.tan(tilt * Math.PI / 180), cos = Math.cos(tilt * Math.PI / 180) || 1;
  const lift = { at: (box, at) => mountHeight + (Math.min(box.v1, Math.max(box.v0, at)) - box.v0) * tan, trench, cos, least: mountHeight + trench };
  /** The long edge on `side` (−1 front, +1 back) faces the inverter or a trench, with no table in between. */
  const facing = (own, side) => {
    const candidates = [];
    for (const [u, w] of inverterUV.values()) if (u > own.u0 + EPS && u < own.u1 - EPS) candidates.push(w);
    for (const line of trenchLines) {
      for (let k = 1; k < line.length; k++) {
        const [a, b] = [line[k - 1], line[k]];
        const lo = Math.max(own.u0, Math.min(a[0], b[0])), hi = Math.min(own.u1, Math.max(a[0], b[0]));
        if (hi < lo - EPS) continue;
        const at = (u) => (Math.abs(b[0] - a[0]) < 1e-9 ? [a[1], b[1]] : [a[1] + (b[1] - a[1]) * (u - a[0]) / (b[0] - a[0])]);
        candidates.push(...at(lo), ...at(hi));
      }
    }
    const ahead = candidates.filter((w) => (side < 0 ? w < own.v0 - EPS : w > own.v1 + EPS));
    if (!ahead.length) return false;
    const nearest = side < 0 ? Math.max(...ahead) : Math.min(...ahead);
    return !boxes.some((box) => box !== own && box.u1 > own.u0 + EPS && box.u0 < own.u1 - EPS
      && (side < 0 ? box.v1 <= own.v0 + EPS && box.v1 > nearest + EPS : box.v0 >= own.v1 - EPS && box.v0 < nearest - EPS));
  };
  return { weights: { h, v }, lift, facing, boxes, cheapest: trenchLines.length ? TRENCH_COST : 1 };
}

/**
 * @param {object} o
 * @param {Array<{id:string, corners:number[][]}>} o.tables local frame
 * @param {number[][][]} [o.sites] site rings, local frame; cables stay inside them
 * @param {Array<{points:number[][], width:number}>} [o.roads] road axes and widths, local frame
 * @param {Array<{key:string, inverter:number, positive:{tableId:string, point:number[]}, negative:{tableId:string, point:number[]}, sides?:string[]}>} o.strings
 * @param {Map<number, number[]>} o.inverters inverter points, local frame
 * @param {number[][][]} [o.trenches] drawn trench centrelines, local frame: preferred to the aisles
 * @param {number} [o.tilt] table tilt (degrees), [o.mountHeight] lowest table edge and [o.trench] trench depth (m):
 *   the drop from the table into the trench, so that the fewest drops win
 * @returns {Map<string, {positive?:number[][], negative?:number[][]}>} waypoints in the local frame
 *   for the requested sides (both by default), with the terminal and inverter left out
 */
export function routeStringCables({ tables, sites = null, roads = [], strings, inverters, trenches = [], tilt = 0, mountHeight = 0.8, trench = 0.7 }) {
  const result = new Map();
  if (!tables.length || !strings.length) return result;
  const { d, n } = axesOf(tables[0].corners);
  const toUV = (p) => [dot(p, d), dot(p, n)];
  const fromUV = ([u, v]) => [u * d[0] + v * n[0], u * d[1] + v * n[1]];

  const boxes = tables.map((tb) => {
    const uv = tb.corners.map(toUV);
    return { id: tb.id, u0: Math.min(...uv.map(([u]) => u)), u1: Math.max(...uv.map(([u]) => u)), v0: Math.min(...uv.map(([, v]) => v)), v1: Math.max(...uv.map(([, v]) => v)) };
  });
  const boxById = new Map(boxes.map((b) => [b.id, b]));
  const rings = sites?.length ? sites.map((ring) => ring.map(toUV)) : null;
  const roadShapes = cableRoadShapes(roads.map(({ points, width }) => ({ points: points.map(toUV), width })), rings);

  // rows of tables: overlapping across the rows
  const bands = [];
  for (const b of [...boxes].sort((x, y) => x.v0 - y.v0)) {
    const last = bands.at(-1);
    if (last && b.v0 < last.v1 - EPS) { last.v1 = Math.max(last.v1, b.v1); last.boxes.push(b); }
    else bands.push({ v0: b.v0, v1: b.v1, boxes: [b] });
  }
  const gapLines = (values, lo, hi) => {
    values.push((lo + hi) / 2);
    if (hi - lo > 2 * EDGE_OFFSET + EPS) values.push(lo + EDGE_OFFSET, hi - EDGE_OFFSET);
  };
  const vs = [bands[0].v0 - MARGIN, bands.at(-1).v1 + MARGIN];
  for (const box of boxes) vs.push(box.v0 - EDGE_OFFSET, box.v1 + EDGE_OFFSET);
  bands.forEach((band, k) => {
    if (k && band.v0 - bands[k - 1].v1 > EPS) gapLines(vs, bands[k - 1].v1, band.v0);
  });
  const us = [];
  for (const band of bands) {
    const spans = [...band.boxes].sort((x, y) => x.u0 - y.u0);
    us.push(spans[0].u0 - MARGIN, spans[0].u0 - EDGE_OFFSET);
    let end = spans[0].u1;
    for (const b of spans.slice(1)) {
      if (b.u0 - end >= MIN_GAP) gapLines(us, end, b.u0);
      end = Math.max(end, b.u1);
    }
    us.push(end + EDGE_OFFSET, end + MARGIN);
  }
  if (roadShapes.length) for (const box of boxes) {
    if (!roadNearTable(roadShapes, box, 2 * EDGE_OFFSET)) continue;
    us.push(box.u0 - VERGE_OFFSET, box.u1 + VERGE_OFFSET);
    vs.push(box.v0 - VERGE_OFFSET, box.v1 + VERGE_OFFSET);
  }
  const inverterUV = new Map([...inverters].map(([id, p]) => [id, toUV(p)]));
  for (const [u, v] of inverterUV.values()) { us.push(u); vs.push(v); }
  // drawn trenches: their straight runs square to the rows become routing lines
  const trenchLines = (trenches || []).filter((line) => line?.length >= 2).map((line) => line.map(toUV));
  for (const line of trenchLines) {
    for (let k = 1; k < line.length; k++) {
      const [a, b] = [line[k - 1], line[k]];
      if (Math.abs(a[0] - b[0]) < 1e-6) us.push(a[0]);
      if (Math.abs(a[1] - b[1]) < 1e-6) vs.push(a[1]);
      us.push(a[0], b[0]); vs.push(a[1], b[1]);
    }
  }
  const ends = strings.map((s) => ({
    ...s, sides: s.sides ?? kinds,
    positive: { ...s.positive, uv: toUV(s.positive.point) }, negative: { ...s.negative, uv: toUV(s.negative.point) },
  }));
  for (const { positive, negative } of ends) {
    us.push(positive.uv[0], negative.uv[0]);
    vs.push(positive.uv[1], negative.uv[1]);
  }
  const U = unique(us), V = unique(vs);
  const nodeOf = ([u, v]) => nearestIndex(V, v) * U.length + nearestIndex(U, u);
  const forced = new Set([...inverterUV.values()].map(nodeOf));
  const roadCuts = cableRoadCuts(roadShapes, U, V);
  const siteGrid = buildGrid({ boxes, rings, us: U, vs: V, forced });
  const restrict = (grid) => roadCuts ? restrictCableRoads(grid, roadCuts, U, V, forced) : grid;
  const siteRoadGrid = restrict(siteGrid);
  let openGrid, openRoadGrid;
  const outsideSites = (withRoads) => {
    openGrid ||= buildGrid({ boxes, rings: null, us: U, vs: V, forced });
    if (withRoads) return openRoadGrid ||= restrict(openGrid);
    return openGrid;
  };
  const context = routingContext({ boxes, bands, U, V, trenchLines, inverterUV, tilt, mountHeight, trench });
  const groups = new Map();
  for (const string of ends) {
    if (!inverterUV.has(string.inverter)) continue;
    if (!groups.has(string.inverter)) groups.set(string.inverter, []);
    groups.get(string.inverter).push(string);
  }
  for (const [inverterId, group] of groups) {
    const inverter = inverterUV.get(inverterId), source = nodeOf(inverter);
    const solve = (requests, grid) => chooseInverterPaths({ requests, grid, U, V, boxById, source, inverter, context });
    const record = (requests, { paths, prev }) => {
      for (const string of requests) {
        const ports = paths.get(string.key);
        if (!ports) continue;
        const runs = {};
        for (const [k, kind] of string.sides.entries()) {
          const nodes = [];
          for (let id = ports[k]; id >= 0; id = prev[id]) {
            nodes.push([U[id % U.length], V[Math.floor(id / U.length)]]);
          }
          const line = straighten([string[kind].uv, ...nodes, inverter]);
          runs[kind] = line.slice(1, -1).map(fromUV);
        }
        result.set(string.key, runs);
      }
      return requests.filter(({ key }) => !paths.has(key));
    };

    let paths = solve(group, siteRoadGrid);
    if (roadCuts && rings && paths.paths.size < group.length) {
      // Separate plots sometimes meet only at the road. Retry as one inverter group
      // so a route on either plot cannot pick a different crossing on the second pass.
      const acrossSites = solve(group, outsideSites(true));
      if (acrossSites.paths.size > paths.paths.size) paths = acrossSites;
    }
    let missing = record(group, paths);
    if (missing.length && roadCuts) {
      // Geometries with no feasible shared passage still use the ordinary aisle router.
      missing = record(missing, solve(missing, siteGrid));
    }
    if (missing.length && rings) {
      record(missing, solve(missing, outsideSites(false)));
    }
  }
  return result;
}
