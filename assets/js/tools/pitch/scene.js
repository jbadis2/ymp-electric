/**
 * Pitch Calculator — the 3D model of the rows and the camera that looks at it.
 * Pure functions, no DOM: the geometry can be tested in Node.
 *
 * Model frame, in metres: x along the rows, away from the viewer; u along the
 * roof, from the sun's side towards the next row; v normal to the roof. The
 * section with the calculated dimensions is the plane x = 0, at the near end of
 * the rows. The roof slope γ enters only through the camera and the light.
 */
const D2R = Math.PI / 180;
export const FLOATS = 9;                       // position 3, normal 3, uv 2, material 1
export const MATERIAL = { roof: 0, glass: 1, frame: 2, steel: 3, back: 4, cut: 5, slab: 6, block: 7, floor: 8, cable: 9 };
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function meshWriter() {
  let data = new Float32Array(1 << 15), n = 0;
  const vertex = (p, normal, uv, material) => {
    if (n + FLOATS > data.length) { const next = new Float32Array(data.length * 2); next.set(data); data = next; }
    data.set(p, n); data.set(normal, n + 3); data.set(uv, n + 6); data[n + 8] = material;
    n += FLOATS;
  };
  const NO_UV = [[0, 0], [0, 0], [0, 0], [0, 0]];
  const face = (ring, normal, material, uv = NO_UV) => {
    for (let i = 1; i < ring.length - 1; i++) for (const j of [0, i, i + 1]) vertex(ring[j], normal, uv[j] ?? NO_UV[0], material);
  };
  /** A section outline (counter-clockwise [u, v] points) extruded from x0 to x1. `sides`: material per edge, null for none. */
  const prism = (ring, x0, x1, material, { sides = [], near = material, uv = {} } = {}) => {
    face(ring.map(([u, v]) => [x0, u, v]), [-1, 0, 0], near);
    face(ring.map(([u, v]) => [x1, u, v]), [1, 0, 0], material);
    ring.forEach(([u0, v0], i) => {
      const [u1, v1] = ring[(i + 1) % ring.length];
      const l = Math.hypot(u1 - u0, v1 - v0);
      if (l < 1e-9 || sides[i] === null) return;
      face([[x0, u0, v0], [x1, u0, v0], [x1, u1, v1], [x0, u1, v1]], [0, (v1 - v0) / l, (u0 - u1) / l], sides[i] ?? material, uv[i]);
    });
  };
  return { face, prism, data: () => data.slice(0, n) };
}

/**
 * The model for a calculated layout. `under`: metres of ground shown below the
 * roof surface on the cut face, `lead`: metres of it before row 1, so the dimensions fit there.
 */
export function buildModel(mode, input, result, { under = null, lead = 0 } = {}) {
  const { base: a, height: h, pitch: d, L, alpha } = result;
  const gamma = mode === 'pitched' ? input.gamma : 0;
  const g = gamma * D2R, b = input.beta * D2R;
  const cos = Math.cos(b), sin = Math.sin(b);
  const m = input.moduleDim;                          // module side along the tilt
  const across = m > 1.45 ? m / 1.95 : m * 1.75;       // its other side: portrait or landscape
  const k = Math.max(0.06 * L, 0.15 * m);              // lower edge above the roof
  const rows = d < 0.06 * L ? 1 : d < (gamma ? 2.2 : 3.2) * L ? 3 : 2;          // upright modules and no shadow: all rows fall on one line
  const last = (rows - 1) * d;
  const length = Math.max(last + a, 0.5 * L);
  const count = clamp(Math.round(clamp(0.62 * length + 0.8 * L, 2.6 * L, 9 * L) / across), 3, 14);
  const gap = 0.018 * m;
  const width = count * across - gap;
  const { prism, face, data } = meshWriter();
  const M = MATERIAL;

  /* the ground: a block cut out of the roof, its near face just before the section */
  const near = -0.1 * L;
  const far = width + 0.3 * L;
  const rel = (alpha + gamma) * D2R;
  // behind the last row, room for the whole shadow: its edge is where the next row would stand
  const tail = Math.min(result.gap + k / Math.tan(Math.min(rel, 1.5)), 0.9 * L, 0.25 * length);
  const u0 = -Math.max(0.42 * L, 0.05 * length, lead), u1 = length + tail + Math.max(0.22 * L, 0.03 * length);
  const skin = clamp(0.035 * L, 0.02 * length, 0.05 * length);          // the covering, seen as a line on the cut
  const deep = under ?? 0.12 * length;
  // world up/horizontal in the model frame, to end a sloped roof on a level base
  const level = (u, v) => u * Math.sin(g) + v * Math.cos(g);
  const floor = gamma ? Math.min(level(u0, -skin * 1.6), level(0, -deep)) : -deep;
  const dropTo = (u) => {                                                  // the point of the base vertically under (u, -skin)
    const drop = level(u, -skin) - floor;
    return [u - drop * Math.sin(g), -skin - drop * Math.cos(g)];
  };
  prism([[u0, -skin], [u1, -skin], [u1, 0], [u0, 0]], near, far, M.slab, { sides: [null, M.slab, M.roof, M.slab] });
  const toe = dropTo(u0), heel = dropTo(u1);
  prism([toe, heel, [u1, -skin], [u0, -skin]], near, far, M.cut, { sides: [M.cut, M.cut, null, M.cut] });
  if (gamma) {
    // standing seams of a metal roof
    const step = clamp(0.42 * m, length / 40, length / 6), rib = 0.03 * m;
    for (let x = near + step * 0.6; x < far - rib; x += step) prism([[u0, 0], [u1, 0], [u1, rib * 1.1], [u0, rib * 1.1]], x, x + rib * 0.6, M.slab);
  }

  /* rows */
  const thick = 0.034 * m, purlin = 0.032 * m, rafter = 0.042 * m, tube = 0.034 * m;
  const frames = [];
  const bays = count > 7 ? Math.ceil(count / 2) : count;
  for (let i = 0; i <= bays; i++) frames.push(0.16 * across + (width - 0.32 * across) * (i / bays));
  for (let r = 0; r < rows; r++) {
    const o = r * d;
    const at = (s, depth) => [o + s * cos + depth * sin, k + s * sin - depth * cos];        // depth below the glass
    const bar = (s0, s1, top, bottom) => [at(s0, bottom), at(s1, bottom), at(s1, top), at(s0, top)];
    for (let j = 0; j < input.stack; j++) {
      const s0 = j ? j * m + gap / 2 : 0, s1 = j < input.stack - 1 ? (j + 1) * m - gap / 2 : L;
      const ring = bar(s0, s1, 0, thick);
      for (let i = 0; i < count; i++) {
        const x0 = i * across, x1 = x0 + across - gap;
        prism(ring, x0, x1, M.frame, { sides: [M.back, M.frame, M.glass, M.frame], uv: { 0: [[0, 0], [1, 0], [1, 1], [0, 1]], 2: [[0, 1], [1, 1], [1, 0], [0, 0]] } });
      }
      for (const f of [0.24, 0.76]) {
        const s = j * m + f * m;
        prism(bar(s - purlin * 0.7, s + purlin * 0.7, thick, thick + purlin), 0.02 * across, width - 0.02 * across, M.steel);
      }
    }
    // supports: rafter, legs, base rail and feet, one frame per bay
    const top = thick + purlin, under2 = top + rafter;
    const front = at(0.13 * L, under2), rear = at(0.84 * L, under2);
    const foot = mode === 'flat' ? 0.05 * m : 0.012 * m;
    const footF = front[0], footR = Math.max(rear[0], footF + 0.42 * h);
    const post = (p, q) => {
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, n = [-(q[1] - p[1]) / l * tube / 2, (q[0] - p[0]) / l * tube / 2];
      return [[p[0] - n[0], p[1] - n[1]], [q[0] - n[0], q[1] - n[1]], [q[0] + n[0], q[1] + n[1]], [p[0] + n[0], p[1] + n[1]]];
    };
    for (const x of frames) {
      const x0 = x - tube / 2, x1 = x + tube / 2;
      prism(bar(0.04 * L, 0.96 * L, top, under2), x0, x1, M.steel);
      if (front[1] - foot > tube) prism(post([footF, foot], front), x0, x1, M.steel);
      prism(post([footR, foot], rear), x0, x1, M.steel);
      if (h > 0.45 * L) prism(post([footF + 0.25 * (footR - footF), foot + tube], at(0.5 * L, under2)), x0, x1, M.steel);
      prism([[footF - tube, foot], [footR + tube, foot], [footR + tube, foot + tube * 0.8], [footF - tube, foot + tube * 0.8]], x0, x1, M.steel);
      const size = mode === 'flat' ? 0.11 * m : 0.05 * m;
      for (const c of [footF, footR]) prism([[c - size, 0], [c + size, 0], [c + size, foot], [c - size, foot]], x - size * 0.8, x + size * 0.8, mode === 'flat' ? M.block : M.steel);
    }
  }

  /* the soft shadow of the whole block on the table it stands on */
  const spread = 0.16 * length + 0.2 * L;
  const n0 = toe[0] * Math.cos(g) - toe[1] * Math.sin(g), n1 = heel[0] * Math.cos(g) - heel[1] * Math.sin(g);
  const onFloor = (x, n) => [x, n * Math.cos(g) + floor * Math.sin(g), -n * Math.sin(g) + floor * Math.cos(g)];
  const fx = [near - spread, far + spread], fn = [n0 - spread, n1 + spread];
  face([onFloor(fx[0], fn[0]), onFloor(fx[1], fn[0]), onFloor(fx[1], fn[1]), onFloor(fx[0], fn[1])], [0, Math.sin(g), Math.cos(g)], M.floor,
    [[0, 0], [1, 0], [1, 1], [0, 1]]);

  const block = [];
  for (const x of [near, far]) for (const [u, v] of [toe, heel, [u1, 0], [u0, 0]]) block.push([x, u, v]);
  const tables = [];
  for (const x of [0, width]) for (let r = 0; r < rows; r++) for (const s of [0, L]) tables.push([x, r * d + s * cos, k + s * sin]);
  return {
    vertices: data(), count, rows, width, across, near, far, k, skin, gamma, u0, u1, last, length, toe, heel, noShade: result.noShade,
    a, h, d, L, c: result.gap, alpha, beta: input.beta, moduleDim: m,
    sun: [0, -Math.cos(rel), Math.sin(rel)], up: [0, Math.sin(g), Math.cos(g)],
    floorBox: [(near - fx[0]) / (fx[1] - fx[0]), (n0 - fn[0]) / (fn[1] - fn[0])],
    solid: [...block, ...tables],
  };
}

/* ── camera ───────────────────────────────────────────────────────────── */
/** Degrees round towards the sun's side, and above. A sloped roof already leans towards the viewer. */
export const homeView = (gamma) => ({ yaw: 27, pitch: gamma ? 21 - Math.min(gamma, 27) / 3 : 21 });
const FOV = 27 * D2R;

export function axes({ yaw, pitch }, gamma) {
  const t = yaw * D2R, p = pitch * D2R, g = gamma * D2R;
  const toModel = ([x, n, z]) => [x, n * Math.cos(g) + z * Math.sin(g), -n * Math.sin(g) + z * Math.cos(g)];
  return {
    right: toModel([-Math.sin(t), Math.cos(t), 0]),
    up: toModel([Math.cos(t) * Math.sin(p), Math.sin(t) * Math.sin(p), Math.cos(p)]),
    ahead: toModel([Math.cos(t) * Math.cos(p), Math.sin(t) * Math.cos(p), -Math.sin(p)]),
  };
}

/** The camera that shows every point inside the padded W×H box, as large as possible. */
export function fitCamera(points, W, H, pad, gamma, view = homeView(gamma)) {
  const f = (H / 2) / Math.tan(FOV / 2);
  const { right, up, ahead } = axes(view, gamma);
  const solve = (axis, low, high) => {                 // low, high: tangents of the two padded edges
    let min = Infinity, max = -Infinity;
    for (const p of points) {
      const s = dot(p, axis), z = dot(p, ahead);
      min = Math.min(min, s + low * z);
      max = Math.max(max, s - high * z);
    }
    return { need: (max - min) / (low + high), at: (D) => (max - high * D + min + low * D) / 2 };
  };
  const x = solve(right, (W / 2 - pad.l) / f, (W / 2 - pad.r) / f);
  const y = solve(up, (H / 2 - pad.b) / f, (H / 2 - pad.t) / f);
  const D = Math.max(x.need, y.need);
  const cx = x.at(D), cy = y.at(D);
  const mid = dot(points.reduce((s, p) => [s[0] + p[0], s[1] + p[1], s[2] + p[2]], [0, 0, 0]).map((v) => v / points.length), ahead);
  const target = [0, 1, 2].map((i) => right[i] * cx + up[i] * cy + ahead[i] * mid);
  return cameraAt({ target, distance: D + mid, f, W, H, gamma }, view);
}

/** The same camera turned to another view around its target. */
export function cameraAt(base, view) {
  const { target, distance, f, W, H, gamma } = base;
  const { right, up, ahead } = axes(view, gamma);
  const eye = target.map((v, i) => v - ahead[i] * distance);
  const n = distance * 0.05, z = distance * 6;
  const row = (axis, scale) => [...axis.map((v) => v * scale), -dot(axis, eye) * scale];
  const X = row(right, 2 * f / W), Y = row(up, 2 * f / H), Z = row(ahead, 1);
  const zs = (z + n) / (z - n), zo = -2 * z * n / (z - n);
  const matrix = new Float32Array(16);
  for (let i = 0; i < 4; i++) {
    matrix[i * 4] = X[i]; matrix[i * 4 + 1] = Y[i];
    matrix[i * 4 + 2] = Z[i] * zs + (i === 3 ? zo : 0);
    matrix[i * 4 + 3] = Z[i];
  }
  const project = (p) => {
    const q = p.map((v, i) => v - eye[i]), s = f / dot(q, ahead);
    return [W / 2 + dot(q, right) * s, H / 2 - dot(q, up) * s];
  };
  return { ...base, view, eye, matrix, project, pixel: 1 / f, scaleAt: (p) => f / dot(p.map((v, i) => v - eye[i]), ahead) };
}
