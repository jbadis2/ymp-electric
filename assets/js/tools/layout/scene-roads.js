import { clipGround, lerpPoint } from './terrain.js?v=__BUILD__';
import { rgbBytes } from './scene-kit.js?v=__BUILD__';

const ROAD = [0.30, 0.32, 0.33];
const EDGE = [0.78, 0.94, 0.24];

/** PV Layout 3D: the roads on the ground. */
export function addRoads({ face }, terrain, design, overlay) {
  const roadColor = rgbBytes(ROAD);
  for (const road of design.roads) for (const triangle of terrain.trianglesUnder(road)) {
    face(clipGround(triangle, road).map(([a, b, h]) => [a, b, h + overlay]), roadColor);
  }
}

/** PV Layout 3D: the edges of the plots. */
export function addSites({ line }, terrain, design, overlay) {
  const edge = rgbBytes(EDGE);
  for (const ring of design.sites) for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const count = Math.ceil(2 * Math.hypot((b[0] - a[0]) / terrain.dx, (b[1] - a[1]) / terrain.dy));
    const onGround = (point) => [...point, terrain.height(point) + 2 * overlay];
    let start = onGround(a);
    for (let k = 1; k <= count; k++) {
      const end = onGround(lerpPoint(a, b, k / count));
      line(start, end, edge);
      start = end;
    }
  }
}

/** PV Layout 3D: the fence along the plots; last, its mesh is see-through. */
export function addFence() {}
