import { prepareRoad, roadFootprints } from './roads.js?v=__BUILD__';
import { roadNetwork } from './road-junctions.js?v=__BUILD__';

const EPS = 1e-7;
const MAX_CROSSING_CHOICES = 3;
const LOOP_CROSSING = 1.6;    // widths: a longer run on the asphalt of a loop goes along one of its sides
const EVERY_CROSSING = 10;    // metres a crossing costs more where a cable may take any of them
const STATION_SEPARATION = 1; // metres; try different aisles instead of nearby grid lines

// Each road footprint component is convex. A grid line intersects it in one interval.
function scanFootprint(polygon, along, station) {
  const across = 1 - along;
  let low = Infinity, high = -Infinity;
  const take = (value) => { low = Math.min(low, value); high = Math.max(high, value); };
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length];
    if (Math.abs(station - a[across]) <= EPS) take(a[along]);
    if ((a[across] < station) !== (b[across] < station)) {
      take(a[along] + (b[along] - a[along]) * (station - a[across]) / (b[across] - a[across]));
    }
  }
  return high - low > EPS ? { low, high } : null;
}

function scanRoads(roads, along, station) {
  const hits = [];
  roads.forEach(({ footprints }, road) => {
    for (const polygon of footprints) {
      const span = scanFootprint(polygon, along, station);
      if (span) hits.push({ ...span, road });
    }
  });
  hits.sort((a, b) => a.low - b.low);
  const spans = [];
  for (const hit of hits) {
    const last = spans.at(-1);
    if (!last || hit.low > last.high + EPS) spans.push(hit);
    else {
      last.high = Math.max(last.high, hit.high);
      if (last.road !== hit.road) last.road = -1;
    }
  }
  return spans;
}

function transverse(segments, along, station, { low, high }) {
  const across = 1 - along;
  return segments.some(({ a, b, dir }) => {
    if (Math.abs(dir[across]) + EPS < Math.abs(dir[along])) return false;
    const t = (station - a[across]) / (b[across] - a[across]);
    if (t < -EPS || t > 1 + EPS) return false;
    const at = a[along] + t * (b[along] - a[along]);
    return at >= low - EPS && at <= high + EPS;
  });
}

export function cableRoadShapes(roads, rings) {
  const drawn = roads.filter(({ points, width }) => width > 0 && points.length >= 2);
  // where roads meet, the rounded corners of the junction are pavement too
  const paved = drawn.map((road) => ({ ...road, offset: 0 }));
  const network = drawn.length > 1 || drawn.some(({ shift, closed }) => shift || closed) ? roadNetwork(paved, rings || []) : null;
  return drawn.flatMap(({ points, width, shift, closed }, i) => {
    const road = prepareRoad(points, width, rings || [], { shift, closed });
    const footprints = network ? network.roads[i].body : roadFootprints(road, width / 2);
    if (!footprints.length) return [];
    const shape = { segments: road.segments, footprints, radius: width / 2 };
    // the two edges of a loop as drawn, the asphalt on their left: its corners are not those of its middle line
    const edges = closed ? roadNetwork([paved[i]], rings || []).surfaces.flatMap(({ outlined, body }) => (outlined ? body : [])) : [];
    return [closed ? { ...shape, closed, edges } : shape];
  });
}

/** Whether a table may leave only a narrow verge next to a road. */
export function roadNearTable(roads, { u0, u1, v0, v1 }, clearance) {
  return roads.some(({ segments, radius }) => {
    const pad = radius + clearance;
    const low = [u0 - pad, v0 - pad], high = [u1 + pad, v1 + pad];
    return segments.some(({ a, b }) => {
      let enter = 0, leave = 1;
      for (const axis of [0, 1]) {
        const step = b[axis] - a[axis];
        if (Math.abs(step) < EPS) {
          if (a[axis] < low[axis] || a[axis] > high[axis]) return false;
        } else {
          const first = (low[axis] - a[axis]) / step, last = (high[axis] - a[axis]) / step;
          enter = Math.max(enter, Math.min(first, last));
          leave = Math.min(leave, Math.max(first, last));
        }
      }
      return enter <= leave;
    });
  });
}

/** Project each road onto the existing grid lines once, for both site passes. */
export function cableRoadCuts(shapes, us, vs) {
  if (!shapes.length) return null;
  const scans = [vs, us].map((stations, along) => stations.map((station) => scanRoads(shapes, along, station)
    .map((span) => {
      const shape = shapes[span.road], loop = shape?.closed === true;
      return {
        ...span, loop, transverse: Boolean(shape) && transverse(shape.segments, along, station, span),
        lengthwise: loop && span.high - span.low > 2 * shape.radius * LOOP_CROSSING,
      };
    })));
  return scans.some((lines) => lines.some((spans) => spans.length)) ? scans : null;
}

function lowerBound(values, value) {
  let low = 0, high = values.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (values[mid] < value) low = mid + 1;
    else high = mid;
  }
  return low;
}

/** Cut ordinary edges at the pavement. Transverse links can reconnect the banks. */
export function restrictCableRoads(grid, scans, us, vs, forced) {
  const hOK = grid.hOK.slice(), vOK = grid.vOK.slice();
  const crossings = new Map(), ingress = new Map();
  for (const along of [0, 1]) {
    const values = along === 0 ? us : vs, stations = along === 0 ? vs : us;
    const stride = along === 0 ? 1 : us.length, lineStride = along === 0 ? us.length : 1;
    const edges = along === 0 ? grid.hOK : grid.vOK, restricted = along === 0 ? hOK : vOK;
    for (let line = 0; line < stations.length; line++) {
      const offset = line * lineStride;
      const idAt = (index) => offset + index * stride;
      const spans = scans[along][line];
      for (const [spanIndex, span] of spans.entries()) {
        const first = lowerBound(values, span.low + EPS) - 1;
        const last = lowerBound(values, span.high - EPS);
        const start = Math.max(first, 0), end = Math.min(last, values.length - 1);
        for (let edge = start; edge < end; edge++) restricted[idAt(edge)] = 0;
        if (!span.transverse || start >= end) continue;

        const clear = (from, to) => {
          if (spans[spanIndex - 1]?.high > values[from] + EPS || spans[spanIndex + 1]?.low < values[to] - EPS) return false;
          for (let i = from; i < to; i++) if (!edges[idAt(i)]) return false;
          return true;
        };
        const link = (a, b) => ({ a: idAt(a), b: idAt(b), length: values[b] - values[a] });
        if (first === start && last === end && !span.lengthwise && clear(first, last)) {
          if (!crossings.has(span.road)) crossings.set(span.road, []);
          const point = [values[first], stations[line]];
          const other = [values[last], stations[line]];
          crossings.get(span.road).push({
            along,
            loop: span.loop,
            station: stations[line],
            point: along === 0 ? point : point.reverse(),
            other: along === 0 ? other : other.reverse(),
            links: [link(first, last)],
          });
        }

        // A device on the pavement is a destination, with a straight approach from either bank.
        for (let index = start; index <= end; index++) {
          const device = idAt(index);
          if (!forced.has(device) || values[index] <= span.low + EPS || values[index] >= span.high - EPS) continue;
          const links = [];
          if (start === first && clear(first, index)) links.push(link(first, index));
          if (end === last && clear(index, last)) links.push(link(index, last));
          if (!ingress.has(device)) ingress.set(device, new Map());
          const byRoad = ingress.get(device);
          const existing = byRoad.get(span.road);
          const distance = (list) => list.reduce((sum, { length }) => sum + length, 0);
          if (!existing || links.length > existing.length || (links.length === existing.length && distance(links) < distance(existing))) {
            byRoad.set(span.road, links);
          }
        }
      }
    }
  }
  const roadBlocksExit = (along, line, a, b) => scans[along][line].some(({ low, high }) =>
    low + EPS < Math.max(a, b) && high - EPS > Math.min(a, b));
  return { ...grid, hOK, vOK, crossings, ingress, roadBlocksExit };
}

/** The crossings of a loop by line: a straight run through it, in on one side and out on the other. */
function throughLoop(crossings) {
  const lines = new Map();
  for (const crossing of crossings) {
    const key = `${crossing.along}:${crossing.station}`, first = lines.get(key);
    if (first) first.links = [...first.links, ...crossing.links];
    else lines.set(key, { ...crossing });
  }
  return [...lines.values()].filter(({ links }) => links.length > 1);
}

/** Try a bounded set of distinct crossing stations near each inverter; with `through`, also straight through a loop. */
export function roadBridgeOptions(grid, source, inverter, through = false, every = false) {
  if (!grid.crossings) return [null];
  const ingress = grid.ingress.get(source) || new Map();
  if (every) {                                              // no way with one crossing a road: any square one, as few as it takes
    const links = new Map();
    const add = (a, b, length) => { if (!links.has(a)) links.set(a, []); links.get(a).push({ to: b, length }); };
    const both = ({ a, b, length }, more) => { add(a, b, length + more); add(b, a, length + more); };
    for (const list of ingress.values()) for (const link of list) both(link, 0);
    for (const crossings of grid.crossings.values()) for (const crossing of crossings) for (const link of crossing.links) both(link, EVERY_CROSSING);
    return [links.size ? links : null];
  }
  const choices = [...ingress.values()].map((links) => [{ links }]);
  const distance = (point) => Math.abs(point[0] - inverter[0]) + Math.abs(point[1] - inverter[1]);
  for (const [road, crossings] of grid.crossings) {
    if (ingress.has(road)) continue;
    const pairs = through && crossings[0].loop ? throughLoop(crossings) : [];
    const ranked = (pairs.length ? pairs : crossings).map((crossing) => ({
      ...crossing, distance: Math.min(distance(crossing.point), distance(crossing.other)),
    })).sort((a, b) => a.distance - b.distance);
    const selected = [];
    for (const crossing of ranked) {
      if (selected.some(({ along, station }) => along === crossing.along && Math.abs(station - crossing.station) < STATION_SEPARATION)) continue;
      selected.push(crossing);
      if (selected.length === MAX_CROSSING_CHOICES) break;
    }
    choices.push(selected);
  }

  const count = choices.reduce((max, options) => Math.max(max, options.length), 1);
  return Array.from({ length: count }, (_, option) => {
    const links = new Map();
    const add = (a, b, length) => {
      if (!links.has(a)) links.set(a, []);
      links.get(a).push({ to: b, length });
    };
    for (const options of choices) {
      for (const { a, b, length } of (options[option] || options[0]).links) {
        add(a, b, length);
        add(b, a, length);
      }
    }
    return links.size ? links : null;
  });
}
