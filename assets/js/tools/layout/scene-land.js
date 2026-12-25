import { MATERIAL, rgbBytes, sceneKit } from './scene-kit.js?v=__BUILD__';

/**
 * PV Layout 3D: the country around the block, up to the hills on the horizon. Only the block has
 * measured elevations; from its edge the land eases into gentle, invented hills, so that the
 * plant stands in a landscape. Nothing here lies inside the block.
 */
const RINGS = 40, REACH = 24;               // REACH: the far edge, in half diagonals of the block
const SHADE = 25;                           // surface type: the shadow under a tree

function dice(seed) {
  let state = seed >>> 0;
  return () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
}
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const clamp = (x, low, high) => Math.max(low, Math.min(high, x));

/** Soft hills 0..1, a few octaves of value noise. */
function hills(x, y) {
  const lattice = (i, j) => { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); };
  let sum = 0, part = 0.55, total = 0;
  for (let k = 0; k < 4; k++) {
    const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v);
    const a = lattice(i, j) + (lattice(i + 1, j) - lattice(i, j)) * su, b = lattice(i, j + 1) + (lattice(i + 1, j + 1) - lattice(i, j + 1)) * su;
    sum += part * (a + (b - a) * sv);
    total += part;
    part *= 0.42;
    [x, y] = [1.62 * x + 1.18 * y + 5.2, -1.18 * x + 1.62 * y + 1.3];
  }
  return sum / total;
}

/** Heights outside the block: they leave its edge at the height and the slope the ground has there. */
export function landAround(terrain) {
  const [w, s, e, n] = terrain.bounds, half = Math.hypot(e - w, n - s) / 2;
  let sum = 0;
  for (let j = 0; j <= terrain.rows; j++) for (let i = 0; i <= terrain.columns; i++) sum += terrain.point(i, j)[2];
  const mean = sum / ((terrain.rows + 1) * (terrain.columns + 1));
  const height = ([x, y]) => {
    const edge = [clamp(x, w, e), clamp(y, s, n)], ox = x - edge[0], oy = y - edge[1], d = Math.hypot(ox, oy);
    const h = terrain.height(edge);
    if (d < 1e-6) return h;
    const back = Math.min(e - w, n - s) * 0.03, slope = clamp((h - terrain.height([edge[0] - ox / d * back, edge[1] - oy / d * back])) / back, -0.35, 0.35);
    const far = d / half, eased = h + (mean - h) * smooth(0.1, 2.4, far) * 0.85 + slope * d * Math.exp(-far * 4);
    const near = (hills(x / (half * 1.9) + 7.7, y / (half * 1.9) + 2.1) - 0.5) * half * 0.16 * smooth(0.15, 2, far);
    const ridge = hills(x / (half * 6.5) + 1.7, y / (half * 6.5) + 9.4);
    return eased + near + half * smooth(6.5, 17, far) * (0.35 + 3.6 * ridge * ridge);
  };
  return { height, half };
}

/** The land as triangles (surface type 29, the slope in its UV), the shadows of the trees, and the trees: x, y, z, size, turn, look. */
export function landScene(terrain, origin) {
  const [w, s, e, n] = terrain.bounds, [ox, oy, oz] = origin, { height, half } = landAround(terrain);
  const kit = sceneKit(origin), mid = [(w + e) / 2, (s + n) / 2];
  // round the block along the corners of its grid, so that no gap opens, with extra points on a coarse one
  const cut = (count) => Math.max(1, Math.ceil(24 / count)), cx = cut(terrain.columns), cy = cut(terrain.rows);
  const across = terrain.columns * cx, down = terrain.rows * cy, edge = [];
  for (let i = 0; i < across; i++) edge.push([w + (e - w) * i / across, s]);
  for (let j = 0; j < down; j++) edge.push([e, s + (n - s) * j / down]);
  for (let i = across; i > 0; i--) edge.push([w + (e - w) * i / across, n]);
  for (let j = down; j > 0; j--) edge.push([w, s + (n - s) * j / down]);
  const rings = [];
  for (let k = 0; k <= RINGS; k++) {
    const grow = 1 + (REACH - 1) * (0.05 * k / RINGS + 0.95 * (k / RINGS) ** 3), step = half * (0.004 + 0.05 * (k / RINGS) ** 2 * REACH / 4);
    rings.push(edge.map((p) => {
      // the square opens into a circle, so the horizon is even
      const dx = p[0] - mid[0], dy = p[1] - mid[1], round = half / Math.hypot(dx, dy), out = grow * (1 + (round - 1) * smooth(1, 6, grow));
      const q = [mid[0] + dx * out, mid[1] + dy * out];
      const sx = (height([q[0] - step, q[1]]) - height([q[0] + step, q[1]])) / (2 * step), sy = (height([q[0], q[1] - step]) - height([q[0], q[1] + step])) / (2 * step);
      return { p: [...q, height(q)], uv: [sx, sy].map((value) => Math.round(127.5 + 127.5 * clamp(value, -1, 1))) };
    }));
  }
  const rgb = rgbBytes([0.4, 0.45, 0.25]);
  for (let k = 0; k < RINGS; k++) for (let i = 0; i < edge.length; i++) {
    const j = (i + 1) % edge.length, [a, b, c, d] = [rings[k][i], rings[k + 1][i], rings[k + 1][j], rings[k][j]];
    for (const q of [a, b, c, a, c, d]) kit.vertex(kit.triangles, q.p, rgb, false, q.uv, MATERIAL.land);
  }
  const next = dice(19), trees = [], sunny = [-0.55, -0.62], near = Math.max(14, half * 0.13);
  const plant = (x, y, size) => {
    const dx = Math.max(w - x, x - e, 0), dy = Math.max(s - y, y - n, 0);
    if (Math.hypot(dx, dy) < near) return;
    const h = height([x, y]);
    trees.push(x - ox, y - oy, h - oz - 0.1, size, next(), next());
    // its soft shadow on the ground, away from the sun
    const r = size * 0.62, c = [x - sunny[0] * size * 0.55, y - sunny[1] * size * 0.55];
    const ring = [[-r, -r], [r, -r], [r, r], [-r, r]].map(([u, v]) => { const q = [c[0] + u * 1.15, c[1] + v * 1.15]; return [...q, height(q) + 0.12 + size * 0.015]; });
    kit.face(ring, [6, 8, 5], false, SHADE);
  };
  for (let i = 0; i < 190; i++) {
    // groves and rows along the edges of the fields, thinner with the distance
    const angle = next() * Math.PI * 2, d = half * (1.02 + next() ** 1.7 * 5), x = mid[0] + Math.cos(angle) * d, y = mid[1] + Math.sin(angle) * d;
    const kind = next(), size = 3.6 + next() * 3.4;
    if (kind < 0.42) {
      const turn = next() * 3.1, count = 3 + Math.floor(next() * 5);
      for (let k = 0; k < count; k++) plant(x + Math.cos(turn) * k * 7.5 + (next() - 0.5) * 2, y + Math.sin(turn) * k * 7.5 + (next() - 0.5) * 2, size * (0.8 + next() * 0.4));
    } else if (kind < 0.60) {
      for (let k = 0; k < 6; k++) plant(x + (next() - 0.5) * 26, y + (next() - 0.5) * 26, size * (0.7 + next() * 0.7));
    } else plant(x, y, size * (0.8 + next() * 0.8));
  }
  return { triangles: kit.triangles.data(), trees: new Float32Array(trees) };
}

/** One tree of unit height: sprays of leaves (UV 0..1) all over a crown of a few lobes, and a trunk (U = 2). */
export function treeMesh() {
  const next = dice(5), out = [];
  const lobes = [[0, 0, 0.64, 0.36], [0.21, 0.09, 0.56, 0.26], [-0.18, 0.15, 0.55, 0.25], [-0.04, -0.22, 0.54, 0.25], [0.05, 0.03, 0.82, 0.22]];
  const norm = (v) => { const l = Math.hypot(...v) || 1; return v.map((value) => value / l); };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  for (const [cx, cy, cz, r] of lobes) for (let i = 0; i < 17; i++) {
    const z = 1 - 2 * (i + 0.5) / 17, turn = i * 2.39996 + cx * 9, flat = Math.sqrt(1 - z * z);
    const dir = [Math.cos(turn) * flat, Math.sin(turn) * flat, z], c = [cx + dir[0] * r * 0.72, cy + dir[1] * r * 0.72, cz + dir[2] * r * 0.62];
    const n = norm(dir.map((value) => value + (next() - 0.5) * 1.1)), a = norm(cross(n, [0.3, 0.2, 1])), b = cross(n, a), size = r * (0.52 + next() * 0.2);
    const at = (u, v) => [0, 1, 2].map((k) => c[k] + a[k] * u * size + b[k] * v * size);
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) out.push(...at(u, v), u * 0.5 + 0.5, v * 0.5 + 0.5);
  }
  for (let i = 0; i < 5; i++) {
    const [a, b] = [i, i + 1].map((k) => [Math.cos(k * 1.2566), Math.sin(k * 1.2566)]);
    for (const [p, z, r] of [[a, 0, 0.034], [b, 0, 0.034], [b, 0.5, 0.02], [a, 0, 0.034], [b, 0.5, 0.02], [a, 0.5, 0.02]]) out.push(p[0] * r, p[1] * r, z, 2, 0);
  }
  return new Float32Array(out);
}
