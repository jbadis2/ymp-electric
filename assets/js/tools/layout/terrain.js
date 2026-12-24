import { lonLatToMerc, MERC_MAX } from './geo.js?v=__BUILD__';

export const DEFAULT_MOUNT_HEIGHT = 0.8;
export const MAX_MOUNT_HEIGHT = 20;

export function heightFromProject(value) {
  return Number.isFinite(value) && value >= 0 && value <= MAX_MOUNT_HEIGHT ? value : DEFAULT_MOUNT_HEIGHT;
}

export const lerpPoint = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const cross = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
const clamp = (x, max) => Math.min(max, Math.max(0, x));

export function boundsOf(rings) {
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const ring of rings) for (const [x, y] of ring) {
    box[0] = Math.min(box[0], x);
    box[1] = Math.min(box[1], y);
    box[2] = Math.max(box[2], x);
    box[3] = Math.max(box[3], y);
  }
  return box;
}

// The same two triangles per cell are used by the renderer and by the
// clearance calculation. In particular, ground is linear within a triangle.
export function createTerrain([west, south, east, north], columns, rows, elevations) {
  const dx = (east - west) / columns, dy = (north - south) / rows;
  const get = (i, j) => elevations[j * (columns + 1) + i];
  const point = (i, j) => [west + i * dx, south + j * dy, get(i, j)];
  function cell(i, j) {
    const a = point(i, j), b = point(i + 1, j), c = point(i + 1, j + 1), d = point(i, j + 1);
    return [[a, b, c], [a, c, d]];
  }
  function height([x, y]) {
    const gx = clamp((x - west) / dx, columns), gy = clamp((y - south) / dy, rows);
    const i = Math.min(Math.floor(gx), columns - 1), j = Math.min(Math.floor(gy), rows - 1);
    const u = gx - i, v = gy - j;
    const a = get(i, j), c = get(i + 1, j + 1);
    return u >= v
      ? a * (1 - u) + get(i + 1, j) * (u - v) + c * v
      : a * (1 - v) + get(i, j + 1) * (v - u) + c * u;
  }
  function* trianglesUnder(ring) {
    const [x0, y0, x1, y1] = boundsOf([ring]);
    const i0 = clamp(Math.floor((x0 - west) / dx), columns - 1), i1 = clamp(Math.floor((x1 - west) / dx), columns - 1);
    const j0 = clamp(Math.floor((y0 - south) / dy), rows - 1), j1 = clamp(Math.floor((y1 - south) / dy), rows - 1);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) yield* cell(i, j);
  }
  return { bounds: [west, south, east, north], columns, rows, dx, dy, point, cell, height, trianglesUnder };
}

/** Clip a ground triangle to a convex footprint, preserving its elevations. */
export function clipGround(triangle, ring) {
  const side = Math.sign(ring.reduce((area, p, i) => area + cross(ring[0], p, ring[(i + 1) % ring.length]), 0));
  if (!side) return [];
  let polygon = triangle;
  for (let i = 0; i < ring.length && polygon.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], input = polygon;
    polygon = [];
    for (let j = 0; j < input.length; j++) {
      const p = input[j], q = input[(j + 1) % input.length];
      const pSide = side * cross(a, b, p), qSide = side * cross(a, b, q);
      if (pSide >= 0) polygon.push(p);
      if ((pSide >= 0) !== (qSide >= 0)) {
        const t = pSide / (pSide - qSide);
        polygon.push([...lerpPoint(p, q, t), p[2] + (q[2] - p[2]) * t]);
      }
    }
  }
  return polygon;
}

/**
 * How a box stands on the ground: the plane that follows the slope under its rectangle, raised
 * until no ground comes through. Returns its middle, its axes (length, width, up; orthonormal)
 * and `gap`, the deepest hollow left under it.
 */
export function restingPlane(corners, terrain) {
  const [a, b, c, d] = corners, mid = [0, 1].map((k) => (a[k] + c[k]) / 2);
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]), width = Math.hypot(d[0] - a[0], d[1] - a[1]);
  const U = [(b[0] - a[0]) / length, (b[1] - a[1]) / length], V = [-U[1], U[0]];
  const GRID = [-0.5, -0.25, 0, 0.25, 0.5], SPREAD = 0.625;   // sum of the squares of GRID
  let level = 0, alongU = 0, alongV = 0;
  for (const i of GRID) for (const j of GRID) {
    const h = terrain.height([mid[0] + U[0] * i * length + V[0] * j * width, mid[1] + U[1] * i * length + V[1] * j * width]);
    level += h / 25;
    alongU += h * i / (5 * SPREAD * length);
    alongV += h * j / (5 * SPREAD * width);
  }
  let above = -Infinity, below = Infinity;
  for (const triangle of terrain.trianglesUnder(corners)) for (const [x, y, h] of clipGround(triangle, corners)) {
    const dx = x - mid[0], dy = y - mid[1];
    const over = h - level - alongU * (dx * U[0] + dy * U[1]) - alongV * (dx * V[0] + dy * V[1]);
    above = Math.max(above, over);
    below = Math.min(below, over);
  }
  if (!Number.isFinite(above)) above = below = 0;
  const lu = Math.hypot(1, alongU), lup = Math.hypot(1, alongU, alongV);
  const E = [U[0] / lu, U[1] / lu, alongU / lu];
  const N = [(-U[0] * alongU - V[0] * alongV) / lup, (-U[1] * alongU - V[1] * alongV) / lup, 1 / lup];
  const W = [N[1] * E[2] - N[2] * E[1], N[2] * E[0] - N[0] * E[2], N[0] * E[1] - N[1] * E[0]];
  return { middle: [...mid, level + above], axes: [E, W, N], gap: above - below };
}

/** Height of the roof of such a box over a point of the map, `height` metres above its floor. */
export function restingRoof(corners, height, terrain) {
  const { middle: [x0, y0, z0], axes: [,, [nx, ny, nz]] } = restingPlane(corners, terrain);
  return ([x, y]) => z0 + (height - (x - x0) * nx - (y - y0) * ny) / nz;
}

const CROSS_SLOPE = 0.15;   // the most a table follows the ground along its row (fixed racks take about 15 %)

/**
 * A rigid table at the requested tilt, laid along the ground of its row as
 * fixed racks are built (cross slope up to CROSS_SLOPE), so neighbouring
 * tables on a slope stay in line instead of stepping; find its clearance over
 * the whole modeled footprint.
 */
export function tableSurface(corners, tilt, clearance, terrain) {
  const [front, right, far, back] = corners;
  const dx = back[0] - front[0], dy = back[1] - front[1];
  const slope = Math.tan(tilt * Math.PI / 180) / Math.hypot(dx, dy);
  const ex = right[0] - front[0], ey = right[1] - front[1], span = Math.hypot(ex, ey) || 1;
  const fall = (terrain.height(right) + terrain.height(far) - terrain.height(front) - terrain.height(back)) / 2 / span;
  const along = Math.max(-CROSS_SLOPE, Math.min(CROSS_SLOPE, Number.isFinite(fall) ? fall : 0)) / span;
  const rise = ([x, y]) => ((x - front[0]) * dx + (y - front[1]) * dy) * slope + ((x - front[0]) * ex + (y - front[1]) * ey) * along;
  let base = -Infinity;
  for (const triangle of terrain.trianglesUnder(corners)) {
    for (const point of clipGround(triangle, corners)) base = Math.max(base, point[2] - rise(point));
  }
  return (point) => base + clearance + rise(point);
}

const TILE_SIZE = 512;
const TILE_URL = 'https://tiles.mapterhorn.com';
function pixelAt(frame, point, size) {
  const [x, y] = lonLatToMerc(...frame.toLonLat(...point));
  return [(0.5 + x / (2 * MERC_MAX)) * size - 0.5, (0.5 - y / (2 * MERC_MAX)) * size - 0.5];
}

async function loadTile(zoom, x, y, signal) {
  const count = 2 ** zoom;
  const wrapX = ((x % count) + count) % count;
  const response = await fetch(`${TILE_URL}/${zoom}/${wrapX}/${y}.webp`, { signal });
  if (!response.ok) throw new Error(`Terrain tile HTTP ${response.status}`);
  const bitmap = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none' });
  try {
    if (bitmap.width !== TILE_SIZE || bitmap.height !== TILE_SIZE) throw new Error('Unexpected terrain tile size');
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = TILE_SIZE;
    const ctx = canvas.getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' });
    ctx.drawImage(bitmap, 0, 0);
    return ctx.getImageData(0, 0, TILE_SIZE, TILE_SIZE).data;
  } finally {
    bitmap.close();
  }
}

export async function fetchTerrain(frame, bounds, signal) {
  const [w, s, e, n] = bounds;
  const extent = Math.max(e - w, n - s);
  const columns = Math.max(8, Math.ceil(72 * (e - w) / extent));
  const rows = Math.max(8, Math.ceil(72 * (n - s) / extent));
  const corners = [[w, s], [e, s], [e, n], [w, n]];
  const unit = boundsOf([corners.map((point) => pixelAt(frame, point, 1))]);
  // Limit requests for very large projects. Zoom 12 is Mapterhorn's global tier.
  const uvSpan = Math.max(unit[2] - unit[0], unit[3] - unit[1]);
  const zoom = Math.max(0, Math.min(12, Math.floor(Math.log2(2 / uvSpan))));
  const size = TILE_SIZE * 2 ** zoom;
  const [x0, y0, x1, y1] = boundsOf([corners.map((point) => pixelAt(frame, point, size))]);
  const tiles = new Map(), jobs = [];
  for (let y = Math.floor(y0 / TILE_SIZE); y <= Math.floor((Math.floor(y1) + 1) / TILE_SIZE); y++) {
    for (let x = Math.floor(x0 / TILE_SIZE); x <= Math.floor((Math.floor(x1) + 1) / TILE_SIZE); x++) {
      const tileY = clamp(y, 2 ** zoom - 1);
      jobs.push(loadTile(zoom, x, tileY, signal).then((data) => tiles.set(`${x}/${y}`, data)));
    }
  }
  await Promise.all(jobs);
  const pixel = (x, y) => {
    const tx = Math.floor(x / TILE_SIZE), ty = Math.floor(y / TILE_SIZE);
    const data = tiles.get(`${tx}/${ty}`);
    const i = 4 * ((y - ty * TILE_SIZE) * TILE_SIZE + x - tx * TILE_SIZE);
    if (!data || data[i + 3] !== 255) throw new Error('Missing elevation sample');
    return data[i] * 256 + data[i + 1] + data[i + 2] / 256 - 32768;
  };
  const heights = new Float64Array((columns + 1) * (rows + 1));
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= columns; i++) {
    const [px, gy] = pixelAt(frame, [w + (e - w) * i / columns, s + (n - s) * j / rows], size);
    const py = clamp(gy, size - 1.001);
    const x = Math.floor(px), y = Math.floor(py), fx = px - x, fy = py - y;
    heights[j * (columns + 1) + i] = (1 - fy) * ((1 - fx) * pixel(x, y) + fx * pixel(x + 1, y))
      + fy * ((1 - fx) * pixel(x, y + 1) + fx * pixel(x + 1, y + 1));
  }
  return createTerrain(bounds, columns, rows, heights);
}
