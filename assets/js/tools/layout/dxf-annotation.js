// Place CAD symbols and horizontal text in clear space without moving the
// actual equipment coordinates that the electrical routes connect to.
const N = [0, 1], E = [1, 0], W = [-1, 0], S = [0, -1];
const D = Math.SQRT1_2;
const SIDES = [N, E, W, S, [D, D], [-D, D], [D, -D], [-D, -D]];

export function equipmentCorners([x, y], w, h, angle) {
  const c = Math.cos(angle), s = Math.sin(angle);
  return [[-w, -h], [w, -h], [w, h], [-w, h]]
    .map(([u, v]) => [x + u * c - v * s, y + u * s + v * c]);
}

function bounds(ring) {
  const xs = ring.map(([x]) => x), ys = ring.map(([, y]) => y);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

function overlaps(a, b) {
  // Both outlines are convex. Include all edge normals, since projection
  // into the CAD grid need not keep opposite panel sides exactly parallel.
  return [a, b].every((ring) => ring.every(([x, y], i) => {
    const [nx, ny] = ring[(i + 1) % ring.length];
    const projection = ([px, py]) => (px - x) * (ny - y) - (py - y) * (nx - x);
    const da = a.map(projection), db = b.map(projection);
    return Math.max(...da) >= Math.min(...db) && Math.max(...db) >= Math.min(...da);
  }));
}

function obstacles(modules, cell) {
  const cells = new Map();
  function* keys([xmin, ymin, xmax, ymax]) {
    for (let x = Math.floor(xmin / cell); x <= Math.floor(xmax / cell); x++) {
      for (let y = Math.floor(ymin / cell); y <= Math.floor(ymax / cell); y++) yield `${x}:${y}`;
    }
  }
  function add(ring) {
    const item = { ring, box: bounds(ring) };
    for (const key of keys(item.box)) {
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(item);
    }
  }
  function hits(ring) {
    const [x0, y0, x1, y1] = bounds(ring);
    for (const key of keys([x0, y0, x1, y1])) {
      for (const { ring: other, box: [a, b, c, d] } of cells.get(key) || []) {
        if (x0 <= c && x1 >= a && y0 <= d && y1 >= b && overlaps(ring, other)) return true;
      }
    }
    return false;
  }
  for (const { corners } of modules) if (corners.length === 4) add(corners);
  return { add, hits };
}

/**
 * Place the symbol and its label together, the label off the cables where a side
 * is free. Use a leader for an offset symbol.
 */
export function placeEquipment(items, modules, angle, [xmin, , xmax], u, cables = []) {
  if (!items.length) return [];
  const cell = Math.max(8, 24 * u);
  const occupied = obstacles(modules, cell), wired = obstacles([], cell);
  for (const path of cables) path.slice(1).forEach((p, i) => wired.add([path[i], p]));
  const gap = 0.7 * u;
  const placeAt = ({ w, h, textW, textH }, center) => {
    const shape = equipmentCorners(center, w, h, angle);
    const padded = equipmentCorners(center, w + gap / 2, h + gap / 2, angle);
    if (occupied.hits(padded)) return null;
    const [x0, y0, x1, y1] = bounds(padded);
    const [x, y] = center;
    const half = textW * 0.57 + gap;
    let crossed = null;
    for (const [dx, dy] of [N, E, W, S]) {
      const tx = dx === 0 ? x : dx > 0 ? x1 + half : x0 - half;
      const ty = dy === 0 ? y - textH * 0.35 : dy > 0 ? y1 + gap + textH * 0.3 : y0 - gap - textH * 1.1;
      const bottom = ty - textH * 0.3, top = ty + textH * 1.1;
      const textBox = [[tx - half, bottom], [tx + half, bottom], [tx + half, top], [tx - half, top]];
      if (occupied.hits(textBox)) continue;
      const placed = { center, shape, padded, labelPoint: [tx, ty], textBox };
      if (!wired.hits(textBox)) return placed;
      crossed ||= placed;
    }
    return crossed;
  };
  return items.map((item) => {
    const [x, y] = item.point;
    let result = placeAt(item, item.point);
    for (const step of [1, 2, 4, 8, 16]) {
      if (result) break;
      const distance = step * Math.max(item.w + item.h, 2.5 * u, 0.45);
      for (const [dx, dy] of SIDES) {
        result = placeAt(item, [x + dx * distance, y + dy * distance]);
        if (result) break;
      }
    }
    // At a crowded site, use the outer margin, on the closer side.
    const side = x - xmin < xmax - x ? -1 : 1;
    const outside = (side < 0 ? xmin : xmax) + side * (item.w + item.h + 3 * gap);
    const spacing = item.textH * 3 + item.w + item.h + 2 * gap;
    for (let row = 0; !result; row++) result = placeAt(item, [outside, y - row * spacing]);
    occupied.add(result.padded);
    occupied.add(result.textBox);
    const { center, shape, labelPoint } = result;
    let leader = null;
    if (center !== item.point) {
      const [dx, dy] = [x - center[0], y - center[1]];
      const c = Math.cos(angle), s = Math.sin(angle);
      const scale = 1 / Math.max(Math.abs(dx * c + dy * s) / item.w, Math.abs(dy * c - dx * s) / item.h);
      leader = [item.point, [center[0] + dx * scale, center[1] + dy * scale]];
    }
    return { ...item, center, shape, labelPoint, leader };
  });
}
