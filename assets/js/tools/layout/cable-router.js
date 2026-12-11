/**
 * DC home runs of the manual design: the shortest orthogonal way from each
 * string to its inverter, along the aisles between the rows and through the
 * gaps between tables, inside the site. The + and − of a string share one
 * cable route (one trench / tray) once both have reached the aisle, and the
 * routes of one inverter merge into trunks, as the shortest-path tree from
 * the inverter gives them. Pure geometry in the local metric frame.
 */

const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const EPS = 0.02;          // metres: clearance against touching a table edge
const MARGIN = 0.6;        // metres beyond the row ends / outer rows
const MIN_GAP = 0.3;       // narrowest gap between tables a cable passes through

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

function insideRing(ring, [x, y]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** A small binary heap of [cost, state]. */
function heap() {
  const items = [];
  return {
    get size() { return items.length; },
    push(cost, state) {
      items.push([cost, state]);
      let i = items.length - 1;
      while (i) {
        const p = (i - 1) >> 1;
        if (items[p][0] <= items[i][0]) break;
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
          if (l < items.length && items[l][0] < items[m][0]) m = l;
          if (r < items.length && items[r][0] < items[m][0]) m = r;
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
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i + 1 < nu; i++) {
      const a = j * nu + i, b = a + 1;
      if (!valid[a] || !valid[b]) continue;
      const free = forced.has(a) || forced.has(b) || !onV[j].some((box) => box.u0 + EPS < us[i + 1] && box.u1 - EPS > us[i]);
      if (free && inSite([(us[i] + us[i + 1]) / 2, vs[j]])) hOK[a] = 1;
    }
  }
  for (let j = 0; j + 1 < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const a = j * nu + i, b = a + nu;
      if (!valid[a] || !valid[b]) continue;
      const free = forced.has(a) || forced.has(b) || !onU[i].some((box) => box.v0 + EPS < vs[j + 1] && box.v1 - EPS > vs[j]);
      if (free && inSite([us[i], (vs[j] + vs[j + 1]) / 2])) vOK[a] = 1;
    }
  }
  return { nu, nv, hOK, vOK };
}

/** Shortest paths from one node to every node; a bend costs `bend` metres. States: node × arriving axis. */
function shortestFrom(grid, us, vs, source, bend) {
  const { nu, nv, hOK, vOK } = grid;
  const dist = new Float64Array(nu * nv * 2).fill(Infinity), prev = new Int32Array(nu * nv * 2).fill(-1);
  const queue = heap();
  for (const axis of [0, 1]) { dist[source * 2 + axis] = 0; queue.push(0, source * 2 + axis); }
  while (queue.size) {
    const [cost, state] = queue.pop();
    if (cost > dist[state]) continue;
    const id = state >> 1, axis = state & 1, i = id % nu, j = (id - i) / nu;
    const step = (to, toAxis, length) => {
      const next = to * 2 + toAxis, c = cost + length + (toAxis !== axis && id !== source ? bend : 0);
      if (c < dist[next]) { dist[next] = c; prev[next] = state; queue.push(c, next); }
    };
    if (i + 1 < nu && hOK[id]) step(id + 1, 0, us[i + 1] - us[i]);
    if (i > 0 && hOK[id - 1]) step(id - 1, 0, us[i] - us[i - 1]);
    if (j + 1 < nv && vOK[id]) step(id + nu, 1, vs[j + 1] - vs[j]);
    if (j > 0 && vOK[id - nu]) step(id - nu, 1, vs[j] - vs[j - 1]);
  }
  return { dist, prev };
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

/**
 * @param {object} o
 * @param {Array<{id:string, corners:number[][]}>} o.tables local frame
 * @param {number[][][]} [o.sites] site rings, local frame; cables stay inside them
 * @param {Array<{key:string, inverter:number, positive:{tableId:string, point:number[]}, negative:{tableId:string, point:number[]}}>} o.strings
 * @param {Map<number, number[]>} o.inverters inverter points, local frame
 * @param {number} [o.bend] extra metres a bend costs
 * @returns {Map<string, {positive:number[][], negative:number[][]}>} waypoints, local frame,
 *   from the aisle beside the terminal to the last corner before the inverter
 *   (terminal and inverter themselves left out)
 */
export function routeStringCables({ tables, sites = null, strings, inverters, bend = 2 }) {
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

  // rows of tables: overlapping across the rows
  const bands = [];
  for (const b of [...boxes].sort((x, y) => x.v0 - y.v0)) {
    const last = bands.at(-1);
    if (last && b.v0 < last.v1 - EPS) { last.v1 = Math.max(last.v1, b.v1); last.boxes.push(b); }
    else bands.push({ v0: b.v0, v1: b.v1, boxes: [b] });
  }
  const vs = [bands[0].v0 - MARGIN, bands.at(-1).v1 + MARGIN];
  bands.forEach((band, k) => { if (k && band.v0 - bands[k - 1].v1 > EPS) vs.push((bands[k - 1].v1 + band.v0) / 2); });
  const us = [];
  for (const band of bands) {
    const spans = [...band.boxes].sort((x, y) => x.u0 - y.u0);
    us.push(spans[0].u0 - MARGIN);
    let end = spans[0].u1;
    for (const b of spans.slice(1)) {
      if (b.u0 - end >= MIN_GAP) us.push((end + b.u0) / 2);
      end = Math.max(end, b.u1);
    }
    us.push(end + MARGIN);
  }
  const inverterUV = new Map([...inverters].map(([id, p]) => [id, toUV(p)]));
  for (const [u, v] of inverterUV.values()) { us.push(u); vs.push(v); }
  const ends = strings.map((s) => ({
    ...s, positive: { ...s.positive, uv: toUV(s.positive.point) }, negative: { ...s.negative, uv: toUV(s.negative.point) },
  }));
  for (const s of ends) us.push(s.positive.uv[0], s.negative.uv[0]);
  const U = unique(us), V = unique(vs);
  const index = (values, x) => {
    let best = 0;
    for (let k = 1; k < values.length; k++) if (Math.abs(values[k] - x) < Math.abs(values[best] - x)) best = k;
    return best;
  };
  const rings = sites?.length ? sites.map((ring) => ring.map(toUV)) : null;
  const nodeOf = ([u, v]) => index(V, v) * U.length + index(U, u);
  const forced = new Set([...inverterUV.values()].map(nodeOf));

  const solve = (withSite) => {
    const grid = buildGrid({ boxes, rings: withSite ? rings : null, us: U, vs: V, forced });
    const trees = new Map();
    const tree = (inverter) => {
      if (!trees.has(inverter)) trees.set(inverter, shortestFrom(grid, U, V, nodeOf(inverterUV.get(inverter)), bend));
      return trees.get(inverter);
    };
    const missing = [];
    for (const s of ends) {
      if (!inverterUV.has(s.inverter)) continue;
      const { dist, prev } = tree(s.inverter);
      const own = boxById.get(s.positive.tableId) || boxById.get(s.negative.tableId);
      // the aisle lines beside the table of the +: the next line below and above it
      const below = own ? V.filter((v) => v < own.v0 + EPS).at(-1) : null;
      const above = own ? V.find((v) => v > own.v1 - EPS) : null;
      let best = null;
      for (const v of [below, above]) {
        if (v == null) continue;
        let cost = 0;
        const entries = {};
        for (const kind of ['positive', 'negative']) {
          const [u, tv] = s[kind].uv;
          const node = index(V, v) * U.length + index(U, u);
          const states = [0, 1].map((axis) => ({ state: node * 2 + axis, c: dist[node * 2 + axis] + (axis === 0 ? bend : 0) }));
          const pick = states[0].c <= states[1].c ? states[0] : states[1];
          cost += pick.c + Math.abs(tv - v);
          entries[kind] = pick.state;
        }
        if (Number.isFinite(cost) && (!best || cost < best.cost)) best = { cost, entries };
      }
      if (!best) { missing.push(s); continue; }
      const runs = {};
      for (const kind of ['positive', 'negative']) {
        const nodes = [];
        for (let state = best.entries[kind]; state >= 0; state = prev[state]) {
          const id = state >> 1, i = id % U.length;
          nodes.push([U[i], V[(id - i) / U.length]]);
        }
        const terminal = s[kind].uv, inverter = inverterUV.get(s.inverter);
        const line = straighten([terminal, ...nodes, inverter]);
        runs[kind] = line.slice(1, -1).map(fromUV);
      }
      result.set(s.key, runs);
    }
    return missing;
  };
  const missing = solve(true);
  if (missing.length && rings) {
    const keep = new Set(missing.map(({ key }) => key));
    const again = ends.filter(({ key }) => keep.has(key));
    ends.length = 0;
    ends.push(...again);
    solve(false);
  }
  return result;
}
