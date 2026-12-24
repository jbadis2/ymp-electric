import { inverterColor } from '../inverter-plan.js?v=__BUILD__';
import { clipGround, lerpPoint, tableSurface } from './terrain.js?v=__BUILD__';
import { rgbBytes, rise } from './scene-kit.js?v=__BUILD__';

const PANEL = [0.07, 0.12, 0.20];
const SUPPORT = [0.62, 0.66, 0.68];

/** PV Layout 3D: the tables with their panels, rails, posts and contact shadows. */
export function addTables({ face, solid, color }, terrain, design, overlay) {
  const panel = rgbBytes(PANEL);
  const inverterColors = new Map();
  for (const table of design.tables) {
    const [a, b, c, d] = table.corners;
    const at = (u, v) => lerpPoint(lerpPoint(a, b, u), lerpPoint(d, c, u), v);
    const width = Math.hypot(b[0] - a[0], b[1] - a[1]), depth = Math.hypot(d[0] - a[0], d[1] - a[1]);
    const postU = 0.045 / width, postV = 0.045 / depth;
    const rackFootprint = (u0, v0, u1, v1) => [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)];
    let top;
    let active = 0;
    const onTable = (point) => [...point, top(point)];
    for (const { key, corners } of table.modules) {
      if (design.removed.has(key)) continue;
      active++;
      top ??= tableSurface(table.corners, design.tilt, 0, terrain);
      const inverter = design.assignments?.get(key)?.inverter;
      let rgb = panel;
      if (inverter != null && inverter >= 0) {
        if (!inverterColors.has(inverter)) {
          const tint = color(inverterColor(inverter));
          inverterColors.set(inverter, panel.map((channel, i) => Math.round(channel * 0.65 + tint[i] * 0.35)));
        }
        rgb = inverterColors.get(inverter);
      }
      const surface = corners.map(onTable);
      const length = (p) => Math.hypot(...p.map((coordinate, i) => coordinate - surface[0][i]));
      face(surface, rgb, true, length(surface[1]) <= length(surface[3]) ? 2 : 3);
    }
    if (!top) continue;
    if (active === table.modules.length) {
      // Fade a contact shadow along the grade beneath each complete rack.
      const padU = Math.min(0.12, 0.55 / width), padV = Math.min(0.16, 0.65 / depth);
      const shadow = rackFootprint(-padU, -padV, 1 + padU, 1 + padV);
      const [p, q, , r] = shadow;
      const uv = ([px, py]) => {
        const tx = px - p[0], ty = py - p[1];
        const project = ([endX, endY]) => {
          const dx = endX - p[0], dy = endY - p[1];
          return Math.round(255 * Math.max(0, Math.min(1, (tx * dx + ty * dy) / (dx * dx + dy * dy))));
        };
        return [project(q), project(r)];
      };
      for (const triangle of terrain.trianglesUnder(shadow)) {
        const ring = clipGround(triangle, shadow);
        face(ring.map((p) => rise(p, overlay * 0.4)), [17, 26, 19], false, 4, ring.map(uv));
      }
    }
    // Rails and posts make height visible even on flat sites.
    const steel = rgbBytes(SUPPORT);
    for (const v of [0.19, 0.81]) {
      const rail = rackFootprint(0.01, v - postV, 0.99, v + postV).map(onTable);
      solid(rail.map((p) => rise(p, -0.13)), rail.map((p) => rise(p, -0.035)), steel, true, true);
      for (const u of [0.19, 0.81]) {
        const foot = rackFootprint(u - postU, v - postV, u + postU, v + postV);
        solid(foot.map((p) => [...p, terrain.height(p)]), foot.map((p) => rise(onTable(p), -0.08)), steel, true, false);
      }
    }
  }
}
