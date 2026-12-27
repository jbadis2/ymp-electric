import { basis, MAX_PITCH, rayThrough, zoomAt } from './terrain-camera.js?v=__BUILD__';
import { clearOf, groundHit, thingHit } from './terrain-ray.js?v=__BUILD__';

export const EYE_HEIGHT = 1.6;
const LEAST_PITCH = -0.7;
const LEAST_FOCUS = 2, STRIDE = 0.6;
const FARTHEST = 4.4;
const ROOM = 0.7;
const FLATTEST = -0.12;

const add = (a, b, k = 1) => a.map((value, i) => value + b[i] * k);
const dot = (a, b) => a.reduce((sum, value, i) => sum + value * b[i], 0);
const clamp = (x, low, high) => Math.max(low, Math.min(high, x));

function allowed(scene, span, camera) {
  const far = Math.hypot(...camera) / (span * FARTHEST);
  const [x, y, z] = clearOf(scene.things, far > 1 ? camera.map((value) => value / far) : camera, ROOM);
  return [x, y, Math.max(z, leastHeight(scene, x, y))];
}
function leastHeight(scene, x, y) {
  return EYE_HEIGHT + (Math.abs(x) <= scene.width / 2 && Math.abs(y) <= scene.height / 2 ? scene.groundAt?.(x, y) ?? 0 : scene.low);
}

export function overHill(scene, view, { camera: [x, y, z] }) {
  const [tx, ty, tz] = view.target, lift = Math.max(0, leastHeight(scene, x, y) - z);
  return { ...view, target: [tx, ty, tz + lift] };
}

const apart = (a, b) => Math.hypot(...add(a, b, -1));
function firstHit(scene, from, ray) {
  const thing = thingHit(scene.things, from, ray), ground = groundHit(scene, from, ray);
  return thing && (!ground || apart(thing, from) < apart(ground, from)) ? thing : ground;
}

function viewFrom(scene, frame, place, azimuth, pitch) {
  const camera = allowed(scene, frame.span, place), { eye } = basis(azimuth, pitch);
  const ray = eye.map((value) => -value), hit = firstHit(scene, camera, ray);
  const focus = clamp(hit ? apart(hit, camera) : frame.distance, LEAST_FOCUS, frame.span * 6);
  return { azimuth, pitch, zoom: zoomAt(focus, frame.span), target: add(camera, ray, focus) };
}

export function pointUnder(scene, frame, at) {
  const ray = rayThrough(frame, at), hit = firstHit(scene, frame.camera, ray);
  if (hit) return hit;
  const t = ray[2] < -0.02 ? (scene.low - frame.camera[2]) / ray[2] : Infinity;
  return t > 0 && t < frame.span * 5 ? add(frame.camera, ray, t) : null;
}

export const gripped = (scene, frame, at) => ({ at, frame, point: pointUnder(scene, frame, at) });

export function dragged(scene, view, { at: from, frame, point }, to) {
  const level = point ? point[2] : frame.target[2], drop = Math.min(level - frame.camera[2], -1);
  const reach = (at) => { const ray = rayThrough(frame, at), t = drop / Math.min(ray[2], FLATTEST); return [ray[0] * t, ray[1] * t, 0]; };
  return viewFrom(scene, frame, add(add(frame.camera, reach(from)), reach(to), -1), view.azimuth, view.pitch);
}

export function shifted(scene, view, { at: [x, y], frame, point }, [u, v]) {
  const ahead = point ? dot(add(frame.camera, point, -1), frame.eye) : frame.distance;
  const metres = 2 * Math.max(ahead, LEAST_FOCUS) / (frame.distance * frame.scale * Math.min(frame.width, frame.height));
  const place = add(add(frame.camera, frame.right, (x - u) * metres), [0, 0, 1], (v - y) * metres);
  return viewFrom(scene, frame, place, view.azimuth, view.pitch);
}

export function turned(scene, view, frame, point, across, up) {
  const azimuth = view.azimuth + across, pitch = clamp(view.pitch + up, LEAST_PITCH, MAX_PITCH);
  if (!point) return viewFrom(scene, frame, frame.camera, azimuth, pitch);
  const from = add(frame.camera, point, -1), next = basis(azimuth, pitch);
  const place = ['right', 'up', 'eye'].reduce((sum, axis) => add(sum, next[axis], dot(from, frame[axis])), point);
  return viewFrom(scene, frame, place, azimuth, pitch);
}

export function approached(scene, view, frame, by, at = [frame.width / 2, frame.height / 2]) {
  const ray = rayThrough(frame, at), length = Math.hypot(...ray), way = ray.map((value) => value / length);
  const point = pointUnder(scene, frame, at) || add(frame.camera, way, frame.distance);
  const far = apart(point, frame.camera), step = far * (1 - 1 / by);
  if (Math.abs(step) >= STRIDE * Math.abs(Math.log(by))) return viewFrom(scene, frame, add(frame.camera, way, step), view.azimuth, view.pitch);
  return viewFrom(scene, frame, add(frame.camera, way, STRIDE * Math.log(by)), view.azimuth, view.pitch);
}

export function walked(scene, view, frame, [across, along, up]) {
  const pace = clamp(frame.distance, 6, frame.span * 1.5), s = Math.sin(view.azimuth), c = Math.cos(view.azimuth);
  const place = add(frame.camera, [c * across - s * along, s * across + c * along, up], pace);
  return viewFrom(scene, frame, place, view.azimuth, view.pitch);
}

export function landed(scene, view, frame, point) {
  const far = apart(frame.camera, point), pitch = clamp(view.pitch, 0.3, 0.75);
  return viewFrom(scene, frame, add(point, basis(view.azimuth, pitch).eye, Math.min(Math.max(16, far * 0.3), Math.max(far, 16))), view.azimuth, pitch);
}

export const settled = (scene, view, frame) => (view.target.length > 2 ? viewFrom(scene, frame, frame.camera, view.azimuth, view.pitch) : view);
