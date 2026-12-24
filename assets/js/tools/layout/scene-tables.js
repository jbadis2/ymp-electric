import { inverterColor } from '../inverter-plan.js?v=__BUILD__';
import { clipGround, lerpPoint, tableSurface } from './terrain.js?v=__BUILD__';
import { rgbBytes, rise } from './scene-kit.js?v=__BUILD__';

const PANEL = [0.035, 0.058, 0.105];
const STEEL = rgbBytes([0.56, 0.59, 0.60]);
const FRAME = rgbBytes([0.66, 0.68, 0.70]);
const BACKING = rgbBytes([0.10, 0.12, 0.15]);

const GLASS_PORTRAIT = 2, GLASS_LANDSCAPE = 3, SHADOW = 4;
/** Surfaces of rackSurface() in shader-panels.js. */
export const RACK_MATERIAL = { steel: 5, frame: 6, backing: 7 };

const FRAME_DEPTH = 0.035;
const DETAILED_PANELS = 26000;   // above this, each table is one slab on a lighter rack

const add = (p, q, k = 1) => [p[0] + q[0] * k, p[1] + q[1] * k, p[2] + q[2] * k];
const scaled = (p, k) => [p[0] * k, p[1] * k, p[2] * k];
const unit = (p) => scaled(p, 1 / (Math.hypot(...p) || 1));

/** PV Layout 3D: the tables with their panels, racks and contact shadows. */
export function addTables(kit, terrain, design, overlay) {
  const { face, color } = kit;
  const panel = rgbBytes(PANEL);
  const inverterColors = new Map();
  const detailed = design.tables.reduce((sum, { modules }) => sum + modules.length, 0) <= DETAILED_PANELS;
  design.tables.forEach((table, tableIndex) => {
    const [a, b, c, d] = table.corners;
    const active = table.modules.filter(({ key }) => !design.removed.has(key));
    if (!active.length) return;
    const top = tableSurface(table.corners, design.tilt, 0, terrain);
    const at = (u, v) => lerpPoint(lerpPoint(a, b, u), lerpPoint(d, c, u), v);
    const onTable = (point) => [...point, top(point)];
    const width = Math.hypot(b[0] - a[0], b[1] - a[1]), depth = Math.hypot(d[0] - a[0], d[1] - a[1]);
    const A = onTable(a), east = add(onTable(b), A, -1), north = add(onTable(d), A, -1);
    const plane = {
      top, width, depth,
      point: (u, v, drop = 0) => add(onTable(at(u, v)), plane.up, -drop),
      along: unit(east), slope: unit(north), length: Math.hypot(...east), rake: Math.hypot(...north),
    };
    const up = unit([east[1] * north[2] - east[2] * north[1], east[2] * north[0] - east[0] * north[2], east[0] * north[1] - east[1] * north[0]]);
    plane.up = up[2] < 0 ? scaled(up, -1) : up;

    let backing = BACKING;
    active.forEach(({ key, corners }, index) => {
      const inverter = design.assignments?.get(key)?.inverter;
      let rgb = panel;
      if (inverter != null && inverter >= 0) {
        if (!inverterColors.has(inverter)) {
          const tint = color(inverterColor(inverter));
          const grey = (tint[0] + tint[1] + tint[2]) / 3;
          // Coloured glass: deeper and a little more saturated than the colour of the inverter.
          inverterColors.set(inverter, panel.map((channel, i) => (
            Math.round(Math.max(0, Math.min(255, channel * 0.5 + (grey + (tint[i] - grey) * 1.45) * 0.36))))));
        }
        rgb = inverterColors.get(inverter);
        backing = rgb.map((channel) => Math.round(channel * 0.7));
      }
      // A touch more or less blue per module; the shader tells them apart by it.
      rgb = [rgb[0], rgb[1], Math.max(3, Math.min(252, rgb[2])) + (tableIndex * 7919 + index * 104729) % 7 - 3];
      const surface = corners.map(onTable);
      const length = (p) => Math.hypot(...add(p, surface[0], -1));
      face(surface, rgb, true, length(surface[1]) <= length(surface[3]) ? GLASS_PORTRAIT : GLASS_LANDSCAPE);
      if (detailed) skirt(kit, surface, plane.up);
    });

    const complete = active.length === table.modules.length;
    if (complete) {
      const outline = table.corners.map(onTable);
      if (!detailed) skirt(kit, outline, plane.up);
      // Closes the thin gaps between modules when they are finer than a pixel.
      const inset = 0.006, u = inset / width, v = inset / depth;
      face([plane.point(u, v, 0.02), plane.point(1 - u, v, 0.02), plane.point(1 - u, 1 - v, 0.02), plane.point(u, 1 - v, 0.02)],
        backing, true, RACK_MATERIAL.backing);
      contactShadow(kit, terrain, at, width, depth, overlay);
    }
    addRack(kit, terrain, table, plane, detailed);
  });
}

// The four sides of a frame, from the glass down.
function skirt({ face }, ring, up) {
  const low = ring.map((p) => add(p, up, -FRAME_DEPTH));
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    face([low[i], low[j], ring[j], ring[i]], FRAME, true, RACK_MATERIAL.frame);
  }
}

// Fade a contact shadow along the grade beneath each complete rack.
function contactShadow({ face }, terrain, at, width, depth, overlay) {
  const padU = Math.min(0.12, 0.55 / width), padV = Math.min(0.16, 0.65 / depth);
  const shadow = [at(-padU, -padV), at(1 + padU, -padV), at(1 + padU, 1 + padV), at(-padU, 1 + padV)];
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
    face(ring.map((point) => rise(point, overlay * 0.4)), [17, 26, 19], false, SHADOW, ring.map(uv));
  }
}

/** Where the purlins run: two under each row of modules, as shares of the depth. */
function purlinLines({ corners: [a, , , d], modules }, detailed) {
  const dx = d[0] - a[0], dy = d[1] - a[1], square = dx * dx + dy * dy;
  const bands = new Map();
  for (const { corners } of modules) {
    const shares = corners.map(([x, y]) => ((x - a[0]) * dx + (y - a[1]) * dy) / square);
    const low = Math.min(...shares), high = Math.max(...shares);
    const band = Math.round(low * 200);
    if (!bands.has(band)) bands.set(band, [low, high]);
  }
  const lines = [...bands.values()].sort(([p], [q]) => p - q).flatMap(([low, high]) => [low + (high - low) * 0.2, high - (high - low) * 0.2]);
  return detailed || lines.length < 3 ? lines : [lines[0], lines.at(-1)];
}

const PURLIN = { half: 0.025, depth: 0.08 }, RAFTER = { half: 0.03, depth: 0.1 };
const POST = { half: 0.03, depth: 0.12 };

/** Purlins on sloped rafters on driven C posts, with a brace from the rear posts. */
function addRack(kit, terrain, table, plane, detailed) {
  const { face, vertex, triangles } = kit;
  const { point, along, slope, up, width, depth, length, rake } = plane;
  const steel = (ring, y0, y1 = y0) => face(ring, STEEL, true, RACK_MATERIAL.steel, [[0, y0], [255, y0], [255, y1], [0, y1]]);
  // A box from p to q: `across` is half its width, its depth hangs from the line.
  const beam = (p, q, across, drop, shade, ends) => {
    const [p0, p1, q0, q1] = [add(p, across, -1), add(p, across), add(q, across, -1), add(q, across)];
    const [p2, p3, q2, q3] = [p0, p1, q0, q1].map((corner) => add(corner, drop));
    steel([p2, q2, q0, p0], shade);
    steel([p3, q3, q1, p1], shade);
    if (detailed) {
      steel([p2, q2, q3, p3], shade);
      steel([p0, q0, q1, p1], shade);
    }
    if (ends) {
      steel([p2, p3, p1, p0], shade);
      steel([q2, q3, q1, q0], shade);
    }
  };
  const underFrame = FRAME_DEPTH + 0.002;
  for (const v of purlinLines(table, detailed)) {
    const end = Math.min(0.02, 0.04 / width);
    beam(point(end, v, underFrame), point(1 - end, v, underFrame), scaled(slope, PURLIN.half), scaled(up, -PURLIN.depth), 150, detailed);
  }

  const rafterTop = underFrame + PURLIN.depth, rafterEnd = Math.min(0.12, 0.25 / rake);
  const overhang = Math.min(length * 0.16, 0.85), spacing = detailed ? 3.2 : 4.6;
  const count = Math.max(2, Math.round((length - 2 * overhang) / spacing) + 1);
  const legs = rake < 2.7 ? [0.5] : rake < 7.5 ? [0.2, 0.8] : [0.14, 0.5, 0.86];
  const rear = legs.at(-1), postTop = rafterTop + (detailed ? RAFTER.depth * 0.55 : 0);
  const brace = Math.min(1.1, depth * rear * Math.abs(slope[2] / (Math.hypot(slope[0], slope[1]) || 1)) * 0.62);
  const flatAlong = unit([along[0], along[1], 0]), flatSlope = unit([slope[0], slope[1], 0]);
  for (let i = 0; i < count; i++) {
    const u = (overhang + (length - 2 * overhang) * i / (count - 1)) / length;
    if (detailed) {
      beam(point(u, rafterEnd, rafterTop), point(u, 1 - rafterEnd, rafterTop), scaled(along, RAFTER.half), scaled(up, -RAFTER.depth), 130, true);
    }
    // Beside the rafter, so that both keep their own faces.
    const side = scaled(along, RAFTER.half + POST.half);
    for (const v of legs) {
      const head = add(point(u, v, postTop), side);
      // C section: a web between two flanges, open on the far side.
      const [web, front, back] = [scaled(flatAlong, -POST.half), scaled(flatSlope, -POST.depth / 2), scaled(flatSlope, POST.depth / 2)];
      const lip = scaled(flatAlong, POST.half);
      const section = [add(front, lip), add(front, web), add(back, web), add(back, lip)];
      const grade = section.map((offset) => { const [x, y] = add(head, offset); return [x, y, terrain.height([x, y])]; });
      for (let k = 0; k < 3; k++) {
        const top0 = add(head, section[k]), top1 = add(head, section[k + 1]);
        const post = (p, lifted, uv) => vertex(triangles, p, STEEL, lifted, uv, RACK_MATERIAL.steel);
        post(grade[k], false, [0, 0]); post(grade[k + 1], false, [255, 0]); post(top1, true, [255, 255]);
        post(grade[k], false, [0, 0]); post(top1, true, [255, 255]); post(top0, true, [0, 255]);
      }
    }
    if (detailed && brace > 0.3) {
      const reach = Math.min(0.42, brace * 1.15 / depth);
      const foot = add(point(u, rear, postTop), [0, 0, -brace]);
      const low = add(foot, side, -1), high = add(point(u, rear - reach, rafterTop + RAFTER.depth * 0.5), side, -1);
      const direction = unit(add(high, low, -1));
      const across = unit([direction[1] * flatAlong[2] - direction[2] * flatAlong[1], direction[2] * flatAlong[0] - direction[0] * flatAlong[2], direction[0] * flatAlong[1] - direction[1] * flatAlong[0]]);
      beam(low, high, scaled(flatAlong, 0.022), scaled(across, 0.045), 110, false);
    }
  }
}
