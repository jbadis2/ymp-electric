const HALF_ANGLE = 0.25;
export const MAX_PITCH = 1.52, MIN_ZOOM = 0.55, MAX_ZOOM = 18;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;

export function basis(azimuth, pitch) {
  const s = Math.sin(azimuth), c = Math.cos(azimuth), u = Math.sin(pitch), v = Math.cos(pitch);
  return { right: [c, s, 0], up: [-s * u, c * u, v], eye: [s * v, -c * v, u] };
}

export const zoomAt = (distance, span) => span * 1.05 / (distance * HALF_ANGLE);

export function cameraFrame({ azimuth, pitch, zoom, target: [tx, ty, tz] = [0, 0] }, scene, clearance, width, height) {
  const high = Math.max(scene.high, scene.raisedHigh + clearance);
  const span = Math.hypot(scene.width, scene.height, high - scene.low) / 2;
  const scale = zoom / (span * 1.05);
  const distance = 1 / (scale * HALF_ANGLE);
  const groundAt = (x, y) => scene.groundAt?.(x, y) ?? 0;
  const target = [tx, ty, tz ?? mix((scene.low + high) / 2, groundAt(tx, ty), smooth(1.3, 4, zoom))];
  const at = (angle) => {
    const axes = basis(azimuth, angle);
    return { angle, ...axes, camera: target.map((value, i) => value + axes.eye[i] * distance) };
  };
  let view = at(pitch);
  const buried = ({ camera: [x, y, z] }) => Math.abs(x) < scene.width / 2 && Math.abs(y) < scene.height / 2
    && z < groundAt(x, y) + clearance + 2.5;
  while (tz === undefined && view.angle < MAX_PITCH && buried(view)) view = at(Math.min(MAX_PITCH, view.angle + 0.02));
  const { right, up, eye, camera } = view;
  let near = Infinity, far = 0;
  for (const x of [-0.5, 0.5]) for (const y of [-0.5, 0.5]) for (const z of [scene.low, high]) {
    const d = dot(camera, eye) - dot([x * scene.width, y * scene.height, z], eye);
    near = Math.min(near, d);
    far = Math.max(far, d);
  }
  far = Math.max(far, distance) * 1.02 + 1;
  const over = camera[2] - (Math.abs(camera[0]) < scene.width / 2 && Math.abs(camera[1]) < scene.height / 2 ? groundAt(camera[0], camera[1]) : scene.low);
  near = Math.max(near * 0.98 - 1, Math.min(distance * 0.03, over * 0.2), 0.15);
  return {
    right, up, eye, camera, target, distance, span, scale, near, far, high,
    width, height, limits: [scene.width / 2, scene.height / 2],
    sx: scale * Math.min(1, height / width), sy: scale * Math.min(1, width / height),
  };
}

export function rayThrough({ right, up, eye, distance, sx, sy, width, height }, [x, y]) {
  const nx = 2 * x / width - 1, ny = 1 - 2 * y / height;
  return eye.map((value, i) => -value + right[i] * nx / (sx * distance) + up[i] * ny / (sy * distance));
}

export function pointOnGround(frame, at) {
  const { camera, target } = frame, ray = rayThrough(frame, at);
  if (ray[2] > -0.02) return null;
  const t = (target[2] - camera[2]) / ray[2];
  return [camera[0] + ray[0] * t, camera[1] + ray[1] * t];
}

export function pointOnCanvas({ right, up, eye, target, distance, sx, sy, width, height }, point) {
  const q = point.map((value, i) => value - target[i]), w = 1 - dot(q, eye) / distance;
  return [(dot(q, right) * sx / w + 1) * width / 2, (1 - dot(q, up) * sy / w) * height / 2];
}

export function fitted(view, scene, clearance, width, height, points, part = 0.85) {
  let next = { ...view };
  if (!points?.length || !width || !height) return next;
  for (let i = 0; i < 16; i++) {
    const frame = cameraFrame(next, scene, clearance, width, height);
    const seen = points.map((point) => pointOnCanvas(frame, point));
    const [xs, ys] = [seen.map(([x]) => x), seen.map(([, y]) => y)];
    const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const by = part / Math.max((right - left) / width, (bottom - top) / height);
    if (!Number.isFinite(by)) return { ...view };
    const middle = pointOnGround(frame, [(left + right) / 2, (top + bottom) / 2]);
    const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, next.zoom * Math.max(0.5, Math.min(2, by))));
    next = { ...next, zoom, target: held(middle || next.target, zoom, frame.limits) };
  }
  return next;
}

const held = ([x, y], zoom, [w, h]) => {
  const part = Math.max(0, Math.min(1, 1.15 - 1.15 / zoom));
  return [Math.max(-w * part, Math.min(w * part, x)), Math.max(-h * part, Math.min(h * part, y))];
};

export function shadowFrame(scene, clearance, size, seen) {
  const [x, y, z] = scene.sun, flat = Math.hypot(x, y) || 1;
  const axes = [[-y / flat, x / flat, 0], [-x * z / flat, -y * z / flat, flat], [-x, -y, -z]];
  const high = Math.max(scene.high, scene.raisedHigh + clearance);
  const corners = [-0.5, 0.5].flatMap((i) => [-0.5, 0.5].flatMap((j) => [scene.low, high].map((k) => [i * scene.width, j * scene.height, k])));
  const matrix = new Float32Array(16);
  matrix[15] = 1;
  let texel = 0;
  axes.forEach((axis, row) => {
    const reach = corners.map((corner) => dot(corner, axis));
    let from = Math.min(...reach) - 0.5, to = Math.max(...reach) + 0.5;
    if (seen && row < 2) {
      const part = seen.map((point) => dot(point, axis));
      from = Math.max(from, Math.min(...part) - 1);
      to = Math.min(to, Math.max(...part) + 1);
    }
    const length = Math.max(1, to - from);
    axis.forEach((value, column) => { matrix[column * 4 + row] = value / length; });
    matrix[12 + row] = -from / length;
    if (row < 2) texel = Math.max(texel, length / size);
  });
  return { matrix, texel };
}

export function seenBlock(frame, scene, clearance) {
  const { right, up, eye, camera, distance, sx, sy } = frame, high = Math.max(scene.high, scene.raisedHigh + clearance);
  const limits = [scene.width * 0.8, scene.height * 0.8], points = [];
  for (const nx of [-1, 1]) for (const ny of [-1, 1]) {
    const ray = eye.map((value, i) => -value + right[i] * nx / (sx * distance) + up[i] * ny / (sy * distance));
    for (const level of [scene.low, high]) {
      const t = ray[2] < -0.01 ? (level - camera[2]) / ray[2] : -1;
      if (t <= 0) return null;
      points.push([camera[0] + ray[0] * t, camera[1] + ray[1] * t]);
    }
  }
  const [[w, e], [s, n]] = limits.map((limit, k) => [Math.min, Math.max].map((pick) => Math.max(-limit, Math.min(limit, pick(...points.map((p) => p[k]))))));
  return [scene.low, high].flatMap((z) => [[w, s, z], [e, s, z], [e, n, z], [w, n, z]]);
}
