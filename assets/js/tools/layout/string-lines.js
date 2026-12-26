/**
 * How the DC lines of a park are drawn beside one another. The string line runs through the
 * middle of its modules, and a home run that goes straight off the table starts there too. A
 * home run that goes back over modules would lie on that line: it is drawn a little lower,
 * all the way to the end of the row. Only the drawing changes, never the measured route.
 */
const BESIDE = 0.8;                 // m²: over the side of the module along the row, how far below the string line
const CELL = 0.5;                   // metres
const SIDE = [0.3, 6];              // metres a module can measure along the row
const isRun = ({ kind }) => kind === 'positive' || kind === 'negative';
const keyOf = ({ inverter, string }) => `${inverter}:${string}`;
const cellOf = (x, y) => Math.round(x / CELL) * 0x4000000 + Math.round(y / CELL);
const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const NARROW = [0.15, 0.15];         // metres either side: the lanes of the conductors over the modules on an exported picture
const kept = new WeakMap();

/** A flat plane in metres around a point, close enough to compare lines a few hundred metres apart. */
function plane([lon0, lat0]) {
  const ky = 111132, kx = 111320 * Math.cos((lat0 * Math.PI) / 180);
  return { to: ([lon, lat]) => [(lon - lon0) * kx, (lat - lat0) * ky], from: ([x, y]) => [lon0 + x / kx, lat0 + y / ky] };
}

/** Points by place: add(point, value), then near(point, reach) gives every value within reach (≤ CELL). */
function grid() {
  const cells = new Map();
  return {
    add(p, value) {
      const key = cellOf(...p);
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push([p, value]);
    },
    near([x, y], reach) {
      const found = [];
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        for (const [p, value] of cells.get(cellOf(x + i * CELL, y + j * CELL)) || []) if (gap(p, [x, y]) <= reach) found.push(value);
      }
      return found;
    },
  };
}

/** The line moved by `by` as far as it runs straight on from its start, and joined to the rest of it. */
function lowered(line, by, along) {
  let k = 1;
  const straight = (i) => Math.abs((line[i][0] - line[i - 1][0]) * along[1] - (line[i][1] - line[i - 1][1]) * along[0]) < 0.02 * gap(line[i], line[i - 1]);
  while (k + 1 < line.length && straight(k + 1)) k++;
  const move = ([x, y]) => [x + by[0], y + by[1]], moved = line.slice(0, k + 1).map(move);
  const c = line[k], d = line[k + 1];
  if (d) {                                        // on to where the next leg crosses the moved line
    const e = [d[0] - c[0], d[1] - c[1]], size = Math.hypot(...e), turn = e[0] * along[1] - e[1] * along[0];
    const t = (by[0] * along[1] - by[1] * along[0]) / turn;
    if (Math.abs(turn) > 0.3 * size && t < 0.95 && t * size > -3) {
      moved[k] = [c[0] + e[0] * t, c[1] + e[1] * t];
      return { line: [line[0], ...moved, ...line.slice(k + 1)], from: k };
    }
  }
  return { line: [line[0], ...moved, ...line.slice(k)], from: k, back: true };
}

/**
 * The home runs drawn below their string line.
 * @param {Array} dc the DC routes of the plan: string lines, bridges, home runs
 * @returns {{ of(route): object, any: boolean, room(route, narrow): number[][], rings(risers): number[][] }}
 *   `of`: the route as drawn; `room`: the free width beside each of its legs, none on a leg
 *   that goes straight on from the string line; `narrow` keeps the others over the modules close too
 */
export function besideStrings(dc) {
  if (kept.has(dc)) return kept.get(dc);
  const first = dc.find(({ points }) => points.length)?.points[0];
  const drawn = new Map(), over = new Map();      // over: how many legs of a home run are on the structure, 0 for a straight one
  const result = { any: false, of: (route) => drawn.get(route) || route, room: ({ room }) => room, rings: (risers) => risers.map(({ point }) => point) };
  kept.set(dc, result);
  if (!first) return result;
  const { to, from } = plane(first), modules = grid(), strings = new Map();
  for (const route of dc) if (!isRun(route) && route.kind !== 'bridge' && route.points.length > 1) {
    const line = route.points.map(to);
    let side = strings.get(keyOf(route)) ?? Infinity;
    line.forEach((p, i) => { modules.add(p); if (i) side = Math.min(side, gap(p, line[i - 1])); });
    strings.set(keyOf(route), side);
  }
  const heads = [];                               // the first leg of every home run, and how it is drawn
  for (const route of dc) {
    const side = strings.get(keyOf(route));
    if (!isRun(route) || !(side >= SIDE[0] && side <= SIDE[1])) continue;
    const line = route.points.map(to), leg = gap(line[0], line[1] || line[0]);
    if (leg < 0.6 * side) continue;
    const along = [(line[1][0] - line[0][0]) / leg, (line[1][1] - line[0][1]) / leg];
    const head = { line, along, by: [0, 0] };
    heads.push(head);
    if (!modules.near([line[0][0] + along[0] * side, line[0][1] + along[1] * side], 0.25).length) { over.set(route, 0); continue; }
    const down = Math.abs(along[0]) < 1e-3 ? -Math.sign(along[1]) : -Math.sign(along[0]);
    head.by = [-along[1] * down * (BESIDE / side), along[0] * down * (BESIDE / side)];
    const { line: points, from: k, back } = lowered(line, head.by, along);
    const wide = [Infinity, Infinity], room = route.room && [wide, ...route.room.slice(0, k), ...(back ? [wide] : []), ...route.room.slice(k)];
    const moved = { ...route, points: points.map(from), ...(room && { room }) };
    drawn.set(route, moved);
    over.set(moved, k + 1);
  }
  result.any = drawn.size > 0;
  result.room = (route, narrow = false) => {
    const legs = over.get(route);
    if (legs === undefined || (legs && !narrow)) return route.room;
    return route.points.slice(1).map((_, i) => (i < (legs || 1) ? (legs ? NARROW : [0, 0]) : route.room?.[i] || [Infinity, Infinity]));
  };
  /** The places where the cables leave the structure, on the lines as drawn. */
  result.rings = (risers) => {
    if (result.at?.risers === risers) return result.at.points;
    const places = grid(), moves = risers.map(() => new Map());
    risers.forEach(({ point }, i) => places.add(to(point), i));
    for (const { line, along, by } of heads) {
      const leg = gap(line[0], line[1]);
      for (let at = Math.max(0, leg - 8); at <= leg + CELL; at += CELL / 2) {
        const p = [line[0][0] + along[0] * Math.min(at, leg), line[0][1] + along[1] * Math.min(at, leg)];
        for (const i of places.near(p, CELL / 2)) moves[i].set(by.map((v) => v.toFixed(3)).join(), by);
      }
    }
    const points = risers.flatMap(({ point }, i) => (moves[i].size ? [...moves[i].values()].map((by) => { const [x, y] = to(point); return from([x + by[0], y + by[1]]); }) : [point]));
    result.at = { risers, points };
    return points;
  };
  return result;
}
