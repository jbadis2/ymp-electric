/**
 * PV Layout — canvas overlay on the map: sites, zones, roads, PV modules, handles, drawing and
 * editing previews, ruler, work area, search pin; also the scale bar. drawOverlay(ctx, map, forExport)
 * draws the PNG export too.
 */
import { lonLatToMerc, planFrame } from './geo.js?v=__BUILD__';
import { geographicRoads } from './road-junctions.js?v=__BUILD__';
import { drawElectricalOverlay } from './electrical-overlay.js?v=__BUILD__';
import { manualElectricalLayers } from './manual-electrical.js?v=__BUILD__';
import { rowSpacing } from './terrain-pitch.js?v=__BUILD__';
import { inverterColor } from '../inverter-plan.js?v=__BUILD__';
import { drawSubstationLabels, drawSubstations } from './substation-overlay.js?v=__BUILD__';
import { keepoutOf } from './substation.js?v=__BUILD__';
import { drawObjectMarkers, drawStorage, drawStorageLabels } from './storage-overlay.js?v=__BUILD__';

// Map overlay colours: the map is always a dark photo, so these do not follow the theme.
const C = {
  site: '#c8f03c', siteFill: 'rgba(200, 240, 60, 0.07)', zone: '#ff6b5e', zoneFill: 'rgba(255, 90, 75, 0.2)',
  road: '#536069', roadEdge: '#cbd4ce', roadDash: '#edf2ea', roadBand: 'rgba(200, 240, 60, 0.24)',
  mod: '#244579', modEdge: '#a9bfdc', bad: '#ff4d4d',
  halo: 'rgba(10, 11, 10, 0.78)', text: '#ffffff', sel: '#ffe14a',
};

export function createOverlay(app) {
  const {
    $, F, state, map, electricalControls, ringRef, scr, liveTable, snapPt,
    insideAoi, underlay,
  } = app;

  const metres = (m) => `${F.m2.format(m)} m`;
  /** Snap marker: a square on a corner, a diamond on an edge. */
  function drawSnap(ctx, s) {
    if (!s?.snapped) return;
    ctx.save();
    ctx.translate(s.sx, s.sy);
    if (s.edge) ctx.rotate(Math.PI / 4);
    ctx.lineWidth = 3.5; ctx.strokeStyle = C.halo; ctx.strokeRect(-6, -6, 12, 12);
    ctx.lineWidth = 2; ctx.strokeStyle = C.site; ctx.strokeRect(-6, -6, 12, 12);
    ctx.restore();
  }

  /**
   * The guides in use: a thin line a little past both ends, a small cross on what it lines up with, and
   * the right angle where it leaves a road square to it. Solid over a road, beside its own dashes.
   */
  function drawGuides(ctx, lines, dash = [9, 4]) {
    if (!lines?.length) return;
    const line = new Path2D(), signs = new Path2D();
    for (const { a, b, marks, corner } of lines) {
      const [ax, ay] = scr(...a), [bx, by] = scr(...b), length = Math.hypot(bx - ax, by - ay);
      if (length < 1) continue;
      const ux = (bx - ax) / length, uy = (by - ay) / length, past = 36;
      line.moveTo(ax - ux * past, ay - uy * past); line.lineTo(bx + ux * past, by + uy * past);
      for (const p of marks) {
        const [x, y] = scr(...p);
        signs.moveTo(x - 4.5, y - 4.5); signs.lineTo(x + 4.5, y + 4.5); signs.moveTo(x - 4.5, y + 4.5); signs.lineTo(x + 4.5, y - 4.5);
      }
      if (corner && length > 30) {
        const [cx, cy] = scr(...corner), size = Math.hypot(cx - ax, cy - ay) || 1, vx = (cx - ax) / size, vy = (cy - ay) / size, s = 11;
        signs.moveTo(ax + ux * s, ay + uy * s); signs.lineTo(ax + (ux + vx) * s, ay + (uy + vy) * s); signs.lineTo(ax + vx * s, ay + vy * s);
      }
    }
    ctx.save();
    ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(10, 11, 10, 0.55)'; ctx.stroke(line); ctx.stroke(signs);
    ctx.lineWidth = 1.2; ctx.strokeStyle = C.site; ctx.stroke(signs);
    ctx.setLineDash(dash); ctx.stroke(line);
    ctx.restore();
  }

  /* ── overlay drawing ─────────────────────────────────────────────── */
  function label(ctx, text, x, y, opt = {}) {
    ctx.font = `${opt.bold ? 700 : 600} ${opt.size || 11}px "JetBrains Mono", ui-monospace, monospace`;
    ctx.textAlign = opt.align || 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 4;
    ctx.strokeStyle = C.halo;
    ctx.strokeText(text, x, y);
    ctx.fillStyle = opt.color || C.text;
    ctx.fillText(text, x, y);
  }
  const pathRing = (ctx, ring) => {
    ring.forEach(([lon, lat], i) => { const [x, y] = scr(lon, lat); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
    ctx.closePath();
  };

  /** Roads that meet, as one surface. */
  function drawRoads(ctx, m, { body, pavement, width, lines }) {
    const path = (rings) => {
      ctx.beginPath();
      for (const ring of rings) pathRing(ctx, ring);
    };
    ctx.save();
    const metresPerPixel = m.metresPerPixel();
    const pixels = width / metresPerPixel;
    path(body);
    ctx.fillStyle = pixels < 5 ? C.road : C.roadEdge;
    ctx.fill();
    if (pixels >= 5 || !body.length) {
      if (body.length) {
        ctx.clip();
        path(pavement);
        ctx.fillStyle = C.road;
        ctx.fill();
      }
      ctx.beginPath();
      for (const { points } of lines) points.forEach(([lon, lat], i) => {
        const [x, y] = m.lonLatToScreen(lon, lat);
        if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      });
      ctx.setLineDash([Math.max(3, 2.5 / metresPerPixel), Math.max(2, 1.8 / metresPerPixel)]);
      ctx.lineWidth = Math.min(1.6, Math.max(0.75, pixels * 0.045));
      ctx.lineJoin = 'round';
      ctx.strokeStyle = C.roadDash;
      ctx.stroke();
    }
    ctx.restore();
  }

  /** The surfaces to draw: the saved roads, with the road being drawn or edited joined to them. */
  /** The drawn line of a road: closed around a boundary. */
  const drawnLine = ({ points, closed }) => (closed ? [...points, points[0]] : points);
  let draftKey = '', draftShapes = null;
  function roadShapes(draft, index) {
    if (!draft) return app.roadShapes;
    const key = JSON.stringify([index, draft, state.roads, state.sites, state.origin]);
    if (key !== draftKey) {
      const roads = index < 0 ? [...state.roads, draft] : app.roadsWith(index, draft);
      draftShapes = geographicRoads(roads, state.sites, state.origin);
      // no valid width yet: the centre line alone
      if (!(draft.width > 0)) draftShapes.surfaces.push({ body: [], pavement: [], margin: [], width: 0, lines: [{ points: drawnLine(draft) }] });
      draftKey = key;
    }
    return draftShapes;
  }

  /** A lime edge around the selected road; the roads are drawn on top, so only the outside shows. */
  function drawRoadEdge(ctx, { body }) {
    ctx.beginPath();
    for (const ring of body) pathRing(ctx, ring);
    ctx.lineJoin = 'round';
    ctx.lineWidth = 9; ctx.strokeStyle = C.halo; ctx.stroke();
    ctx.lineWidth = 6; ctx.strokeStyle = C.site; ctx.stroke();
  }

  /** The line an offset is measured from, over the road. */
  function drawRoadLine(ctx, road) {
    ctx.save();
    ctx.beginPath();
    drawnLine(road).forEach((p, i) => { const [x, y] = scr(...p); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3.5; ctx.strokeStyle = C.halo; ctx.stroke();
    ctx.lineWidth = 1.6; ctx.strokeStyle = C.site; ctx.stroke();
    ctx.restore();
  }

  const ramp = (x, a, b) => Math.min(1, Math.max(0, (x - a) / (b - a)));
  const PV_LOOK = {
    glass: ['#294d8b', '#21427b', '#1a3567'], frame: '208, 216, 228', cell: '150, 184, 236', split: '214, 226, 242',
    shadow: 'rgba(4, 10, 6, 0.36)',
  };
  const pvLooks = new WeakMap();
  /** Per-layout constants in Mercator: extent of the panels, shadow offset and cell grid. */
  function pvLook(lay) {
    let look = pvLooks.get(lay);
    if (look && look.inverterGroups === lay.inverterGroups) return look;
    const g = lay.result.geom, p = lay.params;
    look = { box: null, shadow: [0, 0], grid: null };
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const { m: q } of lay.mods) {
      x0 = Math.min(x0, q[0], q[2], q[4], q[6]); x1 = Math.max(x1, q[0], q[2], q[4], q[6]);
      y0 = Math.min(y0, q[1], q[3], q[5], q[7]); y1 = Math.max(y1, q[1], q[3], q[5], q[7]);
    }
    if (x1 > x0 && y1 > y0) look.box = [x0, y0, x1, y1];
    // whole tables cast one shadow without seams; mods were stored table by table
    let next = 0;
    look.tables = lay.result.tables.map((tb, i) => {
      const q = lay.tq[i].q;                                      // the table quads of buildLayout()
      next += tb.modules.length;
      return { q, full: tb.modules.length === tb.cols * p.stack, mods: lay.mods.slice(next - tb.modules.length, next) };
    });
    // fill colours: the glass, or one per inverter
    look.colors = [null];
    look.group = null;
    look.inverterGroups = lay.inverterGroups;
    if (lay.inverterGroups) {
      look.group = new Map();
      for (const [inverter, mods] of lay.inverterGroups) {
        if (inverter == null) continue;
        for (const md of mods) look.group.set(md, look.colors.length);
        look.colors.push(inverterColor(inverter));
      }
    }
    // module corners: 0 front-left, 1 front-right, 2 back-right, 3 back-left; the back is away from the sun
    const q = lay.mods[0]?.m, depth = g.ml * Math.cos((p.tilt * Math.PI) / 180);
    if (q && depth > 1e-6) {
      const len = Math.min(0.5 * g.h, 0.4 * Math.max(0, (rowSpacing(p, app.layoutBase?.tables)?.min ?? p.pitch) - g.a)) / depth;   // stays inside the row gap
      look.shadow = [(q[6] - q[0]) * len, (q[7] - q[1]) * len];
    }
    // half-cut cells: 6 across the short side, two halves of n cells along the long side
    const short = Math.min(g.ml, g.mw), n = Math.max(1, Math.round(Math.max(g.ml, g.mw) / (short / 6)));
    look.grid = { longV: g.ml >= g.mw, across: 6, halves: 2 * n };
    pvLooks.set(lay, look);
    return look;
  }

  function drawModules(ctx, m, dim) {
    const g = app.layout.result.geom, look = pvLook(app.layout), removed = state.removed;
    const mpp = m.metresPerPixel();
    const px = Math.min(g.mw, g.ml) / mpp;                        // short side of a module on screen
    const [shx, shy] = look.shadow;
    const [o0, o1] = m.mercToScreen(0, 0), [s0, s1] = m.mercToScreen(shx, shy);
    const sdx = s0 - o0, sdy = s1 - o1;
    // cull to the view, widened by the shadow and the stroke width
    const [west, north] = m.screenToMerc(-4, -4), [east, south] = m.screenToMerc(m.width + 4, m.height + 4);
    const W0 = west - Math.max(0, shx), E0 = east - Math.min(0, shx), S0 = south - Math.max(0, shy), N0 = north - Math.min(0, shy);
    const visible = (q) => Math.min(q[0], q[2], q[4], q[6]) < E0 && Math.max(q[0], q[2], q[4], q[6]) > W0
      && Math.min(q[1], q[3], q[5], q[7]) < N0 && Math.max(q[1], q[3], q[5], q[7]) > S0;
    const corners = [];                                           // screen corners of live modules, for the detail
    const keep = px >= 12;
    // Quads end with a lineTo back to the start, not closePath(): in Chromium each closePath()
    // costs time proportional to the path so far, which made big layouts take seconds per frame.
    const put = (path, q, store) => {
      const [x0, y0] = m.mercToScreen(q[0], q[1]);
      path.moveTo(x0, y0);
      if (store) corners.push(x0, y0);
      for (let i = 1; i < 4; i++) {
        const [x, y] = m.mercToScreen(q[i * 2], q[i * 2 + 1]);
        path.lineTo(x, y);
        if (store) corners.push(x, y);
      }
      path.lineTo(x0, y0);
    };
    // While the gaps between modules are below a pixel, a whole table is one quad:
    // module quads would leave faint antialiasing seams across the glass.
    const frameA = ramp(px, 4, 20);
    const useTables = (app.layout.params.gapMod || 0) / mpp < 0.5;
    const bodies = look.colors.map(() => new Path2D()), edges = frameA > 0 ? new Path2D() : null;
    const groupOf = (md) => look.group?.get(md) ?? 0;
    for (const tb of look.tables) {
      if (!tb.mods.length || !visible(tb.q)) continue;
      const g0 = groupOf(tb.mods[0]);
      const whole = tb.full && useTables && tb.mods.every((md) => !removed.has(md.key) && groupOf(md) === g0);
      if (whole) put(bodies[g0], tb.q, false);
      if (whole && !edges) continue;
      for (const md of tb.mods) {
        if (removed.has(md.key)) continue;             // a removed module leaves no trace
        if (!whole) put(bodies[groupOf(md)], md.m, false);
        if (edges) put(edges, md.m, keep);
      }
    }
    ctx.save();
    ctx.globalAlpha = dim ? 0.45 : 1;
    // shadow on the ground behind each row
    const shade = ramp(px, 1, 3);
    if (shade > 0 && Math.hypot(sdx, sdy) > 0.4) {
      const shadow = new Path2D();
      for (const tb of look.tables) {
        if (!visible(tb.q)) continue;
        if (tb.full && !tb.mods.some((md) => removed.has(md.key))) put(shadow, tb.q, false);
        else for (const md of tb.mods) if (!removed.has(md.key)) put(shadow, md.m, false);
      }
      ctx.save();
      ctx.translate(sdx, sdy);
      ctx.globalAlpha *= shade;
      ctx.fillStyle = PV_LOOK.shadow;
      ctx.fill(shadow);
      ctx.restore();
    }
    // glass: one gradient over the whole layout, anchored to it
    let glass = PV_LOOK.glass[1];
    if (look.box) {
      const [a0, a1] = m.mercToScreen(look.box[0], look.box[3]), [b0, b1] = m.mercToScreen(look.box[2], look.box[1]);
      if (Math.hypot(b0 - a0, b1 - a1) > 1) {
        glass = ctx.createLinearGradient(a0, a1, b0, b1);
        PV_LOOK.glass.forEach((c, i) => glass.addColorStop(i / (PV_LOOK.glass.length - 1), c));
      }
    }
    bodies.forEach((path, i) => { ctx.fillStyle = look.colors[i] || glass; ctx.fill(path); });
    // cells and the half-cut line across the long side
    const cellA = ramp(px, 12, 24);
    if (cellA > 0 && corners.length) {
      const { longV, across, halves } = look.grid;
      const nu = longV ? across : halves, nv = longV ? halves : across;
      const halfA = ramp(Math.max(g.ml, g.mw) / mpp / halves, 4, 8);
      const major = new Path2D(), minor = new Path2D(), split = new Path2D();
      const pick = (i, n, long) => (!long ? major : i * 2 === n ? split : i % 2 ? (halfA > 0 ? minor : null) : major);
      for (let k = 0; k < corners.length; k += 8) {
        const x0 = corners[k], y0 = corners[k + 1], x1 = corners[k + 2], y1 = corners[k + 3];
        const x2 = corners[k + 4], y2 = corners[k + 5], x3 = corners[k + 6], y3 = corners[k + 7];
        for (let i = 1; i < nu; i++) {
          const path = pick(i, nu, !longV), t = i / nu;
          if (path) { path.moveTo(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t); path.lineTo(x3 + (x2 - x3) * t, y3 + (y2 - y3) * t); }
        }
        for (let j = 1; j < nv; j++) {
          const path = pick(j, nv, longV), t = j / nv;
          if (path) { path.moveTo(x0 + (x3 - x0) * t, y0 + (y3 - y0) * t); path.lineTo(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t); }
        }
      }
      const lw = Math.min(1, Math.max(0.5, px / 70));
      ctx.lineWidth = lw;
      ctx.strokeStyle = `rgba(${PV_LOOK.cell}, ${(0.3 * cellA).toFixed(3)})`; ctx.stroke(major);
      if (halfA > 0) { ctx.strokeStyle = `rgba(${PV_LOOK.cell}, ${(0.18 * cellA * halfA).toFixed(3)})`; ctx.stroke(minor); }
      ctx.lineWidth = lw * 1.6;
      ctx.strokeStyle = `rgba(${PV_LOOK.split}, ${(0.5 * cellA).toFixed(3)})`; ctx.stroke(split);
    }
    // aluminium frame, which also marks the seams between modules
    if (edges) {
      ctx.lineWidth = Math.min(2.2, Math.max(0.6, 0.035 / mpp));
      ctx.lineJoin = 'miter';
      ctx.lineCap = 'square';                                     // closes the corner where each quad starts
      ctx.strokeStyle = `rgba(${PV_LOOK.frame}, ${(0.75 * frameA).toFixed(3)})`;
      ctx.stroke(edges);
    }
    ctx.restore();
  }

  function drawEdit(ctx, m) {
    // quads end with a lineTo to the start, not closePath() (slow on long paths in Chromium)
    const putQ = (p, q) => {
      const [x0, y0] = m.mercToScreen(q[0], q[1]);
      p.moveTo(x0, y0);
      for (let i = 1; i < 4; i++) { const [x, y] = m.mercToScreen(q[i * 2], q[i * 2 + 1]); p.lineTo(x, y); }
      p.lineTo(x0, y0);
    };
    const [vx0, vy1] = m.screenToMerc(-20, -20), [vx1, vy0] = m.screenToMerc(m.width + 20, m.height + 20);
    const inView = (b, dx = 0, dy = 0) => b[2] + dx > vx0 && b[0] + dx < vx1 && b[3] + dy > vy0 && b[1] + dy < vy1;
    const conflicts = app.layout.conflicts, sel = app.selection;
    if (!conflicts.size && !sel.size && !app.selBox) return;
    const red = new Path2D(), lime = new Path2D(), grips = [];
    let selN = 0;
    app.layout.tq.forEach(({ id, q, box }, i) => {
      const isSel = sel.has(id), bad = conflicts.has(id);
      if ((!isSel && !bad) || !inView(box) || !liveTable(i)) return;
      if (bad) putQ(red, q);
      if (isSel) { putQ(lime, q); selN++; if (grips.length < 4000) for (let k = 0; k < 4; k++) grips.push(m.mercToScreen(q[k * 2], q[k * 2 + 1])); }
    });
    ctx.save();
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    if (selN) {
      ctx.fillStyle = 'rgba(200, 240, 60, 0.14)'; ctx.fill(lime);
      ctx.lineWidth = 3.5; ctx.strokeStyle = C.halo; ctx.stroke(lime);
      ctx.lineWidth = 1.8; ctx.strokeStyle = C.site; ctx.stroke(lime);
      // grips at the corners while a table is big enough on screen
      const big = app.layout.result.geom && Math.min(app.layout.result.geom.W || 0, app.layout.result.geom.a || 0) / m.metresPerPixel() > 18;
      if (big) {
        ctx.fillStyle = C.site; ctx.strokeStyle = '#0a0b0a'; ctx.lineWidth = 1;
        for (const [x, y] of grips) { ctx.fillRect(x - 3, y - 3, 6, 6); ctx.strokeRect(x - 3, y - 3, 6, 6); }
      }
    }
    // conflicts last, so a selected table in conflict still shows red
    if (conflicts.size) {
      ctx.lineWidth = 4; ctx.strokeStyle = C.halo; ctx.stroke(red);
      ctx.lineWidth = 2.2; ctx.strokeStyle = C.bad; ctx.stroke(red);
    }
    ctx.restore();
  }
  /** Live preview of a drag, Move, Copy or Paste: the tables at the destination and the displacement. */
  function drawEditPreview(ctx, m) {
    const { from, to, ids, length, snap, lines, grabbed } = app.editPreview() || {};
    const drawCorner = () => {
      if (!snap) return;
      const [x, y] = m.lonLatToScreen(...snap);
      ctx.lineWidth = 2; ctx.strokeStyle = C.site; ctx.strokeRect(x - 6, y - 6, 12, 12);
    };
    if (!from) { drawCorner(); return; }
    const [ax, ay] = lonLatToMerc(...from), [bx, by] = lonLatToMerc(...to);
    const dx = bx - ax, dy = by - ay;
    const path = new Path2D();
    const [vx0, vy1] = m.screenToMerc(-20, -20), [vx1, vy0] = m.screenToMerc(m.width + 20, m.height + 20);
    let n = 0, clear = null;                   // clear: just above the dragged table
    for (const { id, q, box } of app.layout.tq) {
      if (id === grabbed) clear = m.mercToScreen((box[0] + box[2]) / 2 + dx, box[3] + dy);
      if (!ids.has(id) || box[2] + dx < vx0 || box[0] + dx > vx1 || box[3] + dy < vy0 || box[1] + dy > vy1) continue;
      const [x0, y0] = m.mercToScreen(q[0] + dx, q[1] + dy);
      path.moveTo(x0, y0);
      for (let i = 1; i < 4; i++) { const [x, y] = m.mercToScreen(q[i * 2] + dx, q[i * 2 + 1] + dy); path.lineTo(x, y); }
      path.lineTo(x0, y0);
      n++;
    }
    ctx.save();
    if (n) {
      ctx.fillStyle = 'rgba(41, 77, 139, 0.75)'; ctx.fill(path);
      ctx.setLineDash([5, 3]); ctx.lineWidth = 1.6; ctx.strokeStyle = C.site; ctx.stroke(path); ctx.setLineDash([]);
    }
    drawGuides(ctx, lines);
    // from → to, with the distance in metres
    const [sx0, sy0] = m.mercToScreen(ax, ay), [sx1, sy1] = m.mercToScreen(bx, by);
    ctx.beginPath(); ctx.moveTo(sx0, sy0); ctx.lineTo(sx1, sy1);
    ctx.lineWidth = 3.5; ctx.strokeStyle = C.halo; ctx.stroke();
    ctx.lineWidth = 1.6; ctx.strokeStyle = C.site; ctx.stroke();
    for (const [x, y] of [[sx0, sy0], [sx1, sy1]]) { ctx.beginPath(); ctx.arc(x, y, 3.5, 0, Math.PI * 2); ctx.fillStyle = C.site; ctx.fill(); }
    drawCorner();
    label(ctx, metres(length), ...(clear ? [clear[0], clear[1] - 14] : [sx1 + 14, sy1 - 14]), { align: clear ? 'center' : 'left', color: C.site, bold: true, size: 13 });
    ctx.restore();
  }
  /**
   * Selection box: left → right a window (blue, solid), right → left a crossing (green, dashed), as AutoCAD.
   */
  function drawSelBox(ctx, b, window = b.x1 >= b.x0) {
    const x = Math.min(b.x0, b.x1), y = Math.min(b.y0, b.y1), w = Math.abs(b.x1 - b.x0), h = Math.abs(b.y1 - b.y0);
    ctx.save();
    ctx.fillStyle = window ? 'rgba(60, 130, 255, 0.16)' : 'rgba(70, 210, 110, 0.16)';
    ctx.fillRect(x, y, w, h);
    if (!window) ctx.setLineDash([6, 4]);
    ctx.lineWidth = 1.5; ctx.strokeStyle = window ? '#5c9dff' : '#52d67a';
    ctx.strokeRect(x, y, w, h);
    ctx.restore();
  }
  function drawOverlay(ctx, m, forExport) {
    const showHandles = !forExport && app.mode === 'pan';
    if (!forExport) underlay.draw(ctx, m);        // the DXF drawing, below our own geometry
    // keep-out zones
    state.zones.forEach((z, i) => {
      ctx.beginPath(); pathRing(ctx, z);
      ctx.fillStyle = C.zoneFill; ctx.fill();
      ctx.setLineDash([6, 4]); ctx.lineWidth = i === app.selectedZone && !forExport ? 2.6 : 1.8;
      ctx.strokeStyle = i === app.selectedZone && !forExport ? C.sel : C.zone; ctx.stroke(); ctx.setLineDash([]);
    });
    // sites
    state.sites.forEach((b, i) => {
      const sel = i === app.selectedSite && !forExport;
      ctx.beginPath(); pathRing(ctx, b);
      ctx.fillStyle = C.siteFill; ctx.fill();
      ctx.lineWidth = sel ? 3 : 2.2; ctx.strokeStyle = sel ? C.sel : C.site; ctx.stroke();
    });
    const roadDrag = !forExport && app.dragging?.points ? app.dragging : null;
    const byPoints = app.mode === 'road' && app.roadEdit < 0 && !app.roadAround;
    const aim = roadDrag ? roadDrag.aim : !forExport && byPoints && app.hoverPt ? app.aimRoad(app.hoverPt) : null;
    const { hover: roadHover, edge: roadSnap } = aim || {};
    const drafting = !forExport && app.mode === 'road' && app.drawing?.length > 0;
    let draftRoad = null;
    if (drafting) {
      const target = aim && (aim.exact || insideAoi(...aim.point)) ? aim.point : null;
      const points = target ? [...app.drawing, target] : app.drawing;
      if (points.length > 1) draftRoad = app.roadDraft(points);
    }
    if (roadDrag) draftRoad = { ...roadDrag.road, points: roadDrag.points };
    const { roads, surfaces } = roadShapes(draftRoad, roadDrag ? app.pickedRoad() : app.roadEdit);
    for (const { margin } of surfaces) {
      if (!margin.length) continue;
      ctx.beginPath();
      for (const ring of margin) pathRing(ctx, ring);
      ctx.fillStyle = C.roadBand;
      ctx.fill();
    }
    const pickedRoad = forExport ? null : roads[app.pickedRoad()];
    if (pickedRoad) drawRoadEdge(ctx, pickedRoad);
    for (const surface of surfaces) drawRoads(ctx, m, surface);
    const lined = draftRoad || (pickedRoad && state.roads[app.pickedRoad()]);
    if (!forExport && (lined?.shift || lined?.closed)) drawRoadLine(ctx, lined);
    const boundary = !forExport && app.mode === 'road' && app.boundaryUnder(app.hoverPt);
    if (boundary) {
      ctx.beginPath(); pathRing(ctx, boundary);
      ctx.fillStyle = C.roadBand; ctx.fill();
      ctx.lineWidth = 8; ctx.strokeStyle = C.halo; ctx.stroke();
      ctx.lineWidth = 4.5; ctx.strokeStyle = C.site; ctx.stroke();
    }
    if (!forExport) drawGuides(ctx, aim?.lines, []);
    if (roadHover?.snapped && !roadSnap) drawSnap(ctx, roadHover);
    if (drafting && !draftRoad?.closed) {
      ctx.fillStyle = C.roadEdge;
      for (const [lon, lat] of app.drawing) {
        const [x, y] = m.lonLatToScreen(lon, lat);
        ctx.beginPath(); ctx.arc(x, y, 2.5, 0, Math.PI * 2); ctx.fill();
      }
    }
    if (roadSnap) {
      const [x, y] = m.lonLatToScreen(...roadSnap);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = C.site; ctx.strokeStyle = C.halo; ctx.lineWidth = 2;
      ctx.fillRect(-5, -5, 10, 10);
      ctx.strokeRect(-5, -5, 10, 10);
      ctx.restore();
    }
    // modules
    if (app.layout) {
      drawModules(ctx, m, app.stale && !forExport);
      if (!forExport) drawEdit(ctx, m);
    }
    // modules still without a string, light, so the rest of the work shows
    if (!forExport && app.layout && !app.stale && state.manualElectrical.strings.length && electricalControls.open()) {
      const owners = app.layout.manualAssignments;
      ctx.beginPath();
      for (const mod of app.layout.mods) {
        if (state.removed.has(mod.key) || owners?.has(mod.key)) continue;
        const q = mod.m;
        let [x, y] = m.mercToScreen(q[0], q[1]);
        ctx.moveTo(x, y);
        for (let i = 1; i < 4; i++) { [x, y] = m.mercToScreen(q[i * 2], q[i * 2 + 1]); ctx.lineTo(x, y); }
        ctx.closePath();
      }
      ctx.fillStyle = 'rgba(236, 241, 245, 0.5)';
      ctx.fill();
    }
    // small tables the automatic joining left without a partner
    const left = !forExport && app.layout && !app.stale && electricalControls.leftTables();
    if (left) {
      ctx.beginPath();
      for (const { id, q } of app.layout.tq) {
        if (!left.has(id)) continue;
        for (let i = 0; i < 4; i++) { const p = m.mercToScreen(q[i * 2], q[i * 2 + 1]); if (i) ctx.lineTo(...p); else ctx.moveTo(...p); }
        ctx.closePath();
      }
      ctx.lineWidth = 5; ctx.strokeStyle = C.halo; ctx.stroke();
      ctx.lineWidth = 2.4; ctx.strokeStyle = C.text; ctx.stroke();
    }
    const drawing = !forExport && app.mode === 'electrical' && electricalControls.drawing();
    // while stringing, every + and − stays on the plan
    const stringing = drawing && (electricalControls.autoWiring() || electricalControls.joining() || electricalControls.copying());
    const focus = forExport || drawing ? null : electricalControls.focus();
    const elHover = drawing ? electricalControls.drawingPoint(app.hoverPt) : null;
    if (elHover) drawSnap(ctx, elHover);
    const draft = drawing ? electricalControls.preview(elHover, insideAoi) : null;
    if (draft?.modules) app.drawPanels(ctx, m, draft.modules);
    if (draft?.copy) app.drawCopyStep(ctx, m, draft.copy);
    const previewProject = !forExport && electricalControls.dragPreview();
    const data = previewProject
      ? manualElectricalLayers(app.electricalSolutionFor(previewProject), previewProject.visible)
      : app.electricalDrawing;
    // the batteries and the substations under the cables and the equipment
    const storage = app.storageControls.view(forExport);
    drawStorage(ctx, m, storage);
    const over = new Set(electricalControls.loads().filter((load) => load.over).map(({ id }) => id));
    const stationLabel = {
      name: (station) => {
        const name = electricalControls.names.substation(station);
        return m.metresPerPixel() < 0.6 || forExport ? `${name} · ${F.int.format(station.kva)} kVA` : name;
      },
      over, detail: forExport,
    };
    drawSubstations(ctx, m, data.substations || [], {
      ...stationLabel, labels: false,
      keepout: (station) => keepoutOf(station, app.layout?.params?.keepout ?? 0), ghost: draft?.ghost,
    });
    // a selection of the wiring stands out on a darker plan
    if (focus?.size) { ctx.fillStyle = 'rgba(8, 11, 9, 0.42)'; ctx.fillRect(0, 0, m.width, m.height); }
    if (!forExport && !drawing && !previewProject) app.drawSelection(ctx, m);
    const { trenches } = data;
    if (data.inverters.length || data.outlet || data.dc.length || data.ac.length || draft || trenches?.length) {
      drawElectricalOverlay(ctx, m, { data, focus, detail: forExport, draft, trenches, terminals: stringing });
    }
    drawObjectMarkers(ctx, m, storage);
    drawSubstationLabels(ctx, m, data.substations || [], stationLabel);
    drawStorageLabels(ctx, m, storage);
    if (!forExport) {
      // the cables being dragged, at their new place
      ctx.setLineDash([]);
      for (const line of electricalControls.cablePreview()) {
        ctx.beginPath();
        line.forEach((p, i) => { const q = scr(...p); if (i) ctx.lineTo(...q); else ctx.moveTo(...q); });
        ctx.lineWidth = 4; ctx.strokeStyle = C.halo; ctx.stroke();
        ctx.lineWidth = 2; ctx.strokeStyle = C.site; ctx.stroke();
      }
      if (draft?.label && elHover) {
        const left = elHover.sx > m.width - 200;      // on the side with room
        label(ctx, draft.label, elHover.sx + (left ? -14 : 14), elHover.sy - 14, { align: left ? 'right' : 'left', color: C.site, bold: true, size: 12 });
      }
      if (app.mode === 'erase') app.drawEraseTarget(ctx, m);
    }
    if (showHandles) {
      const rings = [];
      state.sites.forEach((b, i) => rings.push([b, i === app.selectedSite ? C.sel : C.site]));
      state.zones.forEach((z, i) => rings.push([z, i === app.selectedZone ? C.sel : C.zone]));
      for (const [ring, col] of rings) {
        ring.forEach(([lon, lat], i) => {
          const [x, y] = scr(lon, lat);
          const sel = app.selectedVertex && ringRef(app.selectedVertex.ring) === ring && app.selectedVertex.index === i;
          ctx.beginPath(); ctx.arc(x, y, sel ? 7 : 5, 0, Math.PI * 2);
          ctx.fillStyle = sel ? C.sel : '#0a0b0a'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = sel ? '#0a0b0a' : col; ctx.stroke();
          const [x2, y2] = scr(...ring[(i + 1) % ring.length]);
          if (Math.hypot(x2 - x, y2 - y) >= 40) {
            ctx.beginPath(); ctx.arc((x + x2) / 2, (y + y2) / 2, 3.2, 0, Math.PI * 2);
            ctx.fillStyle = col; ctx.globalAlpha = 0.75; ctx.fill(); ctx.globalAlpha = 1;
          }
        });
      }
      const handles = app.roadHandles();
      for (const { index, at } of handles?.vertices || []) {
        const sel = index === handles.active;
        ctx.beginPath(); ctx.arc(...at, sel ? 7 : 5, 0, Math.PI * 2);
        ctx.fillStyle = sel ? C.site : '#0a0b0a'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = sel ? '#0a0b0a' : C.site; ctx.stroke();
      }
      for (const { at } of handles?.mids || []) {
        ctx.beginPath(); ctx.arc(...at, 3.2, 0, Math.PI * 2);
        ctx.fillStyle = C.site; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = C.halo; ctx.stroke();
      }
    }
    if (!forExport && app.dragging?.snap) drawSnap(ctx, app.dragging.snap);      // a corner on its way
    // drawing in progress
    if (!forExport && (app.mode === 'draw' || app.mode === 'zone') && !app.drawing?.length && app.hoverPt) drawSnap(ctx, snapPt(app.hoverPt));
    if (!forExport && app.mode !== 'road' && app.drawing && app.drawing.length) {
      const col = app.mode === 'zone' ? C.zone : C.site;
      const pts = app.drawing.map(([lon, lat]) => scr(lon, lat));
      const hs = app.hoverPt ? snapPt(app.hoverPt) : null;
      const live = hs ? [hs.sx, hs.sy] : null;
      drawSnap(ctx, hs);
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      if (live) ctx.lineTo(...live);
      ctx.lineWidth = 2; ctx.strokeStyle = col; ctx.stroke();
      if (live && pts.length >= 2) {
        ctx.beginPath(); ctx.moveTo(...live); ctx.lineTo(...pts[0]);
        ctx.setLineDash([4, 4]); ctx.lineWidth = 1.2; ctx.stroke(); ctx.setLineDash([]);
      }
      pts.forEach(([x, y], i) => {
        ctx.beginPath(); ctx.arc(x, y, i === 0 && pts.length >= 3 ? 6.5 : 4.5, 0, Math.PI * 2);
        ctx.fillStyle = '#0a0b0a'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = col; ctx.stroke();
      });
    }
    // Work area preview and lock share the outline; the map clips tiles only after locking.
    const aoi = state.aoi || (!app.aoiBox && app.aoiDraft);
    if (aoi && !forExport) {
      const [x0, y0] = scr(aoi[0], aoi[3]), [x1, y1] = scr(aoi[2], aoi[1]);
      ctx.beginPath(); ctx.rect(0, 0, m.width, m.height); ctx.rect(x0, y0, x1 - x0, y1 - y0);
      ctx.fillStyle = 'rgba(10, 11, 10, 0.86)'; ctx.fill('evenodd');
      ctx.setLineDash([8, 5]); ctx.lineWidth = 1.5; ctx.strokeStyle = C.site; ctx.strokeRect(x0, y0, x1 - x0, y1 - y0); ctx.setLineDash([]);
    }
    if (app.aoiBox && !forExport) {
      ctx.setLineDash([8, 5]); ctx.lineWidth = 1.8; ctx.strokeStyle = C.site;
      ctx.strokeRect(Math.min(app.aoiBox.x0, app.aoiBox.x1), Math.min(app.aoiBox.y0, app.aoiBox.y1), Math.abs(app.aoiBox.x1 - app.aoiBox.x0), Math.abs(app.aoiBox.y1 - app.aoiBox.y0));
      ctx.setLineDash([]);
    }
    // ruler: metres of the plane of the layout, as the DXF and the areas
    if (!forExport && app.mode === 'measure') {
      const live = app.measure && !app.measure.done && app.hoverPt ? snapPt(app.hoverPt) : (!app.measure && app.hoverPt ? snapPt(app.hoverPt) : null);
      const ll = app.measure ? [...app.measure.pts, ...(live && !app.measure.done ? [[live.lon, live.lat]] : [])] : [];
      if (ll.length) {
        const f = planFrame(...ll[0]);
        const loc = ll.map((q) => f.toLocal(...q)), pts = ll.map((q) => scr(...q));
        ctx.beginPath();
        pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.lineWidth = 4; ctx.strokeStyle = C.halo; ctx.stroke();
        ctx.lineWidth = 2; ctx.strokeStyle = C.sel; ctx.stroke();
        let tot = 0;
        for (let i = 1; i < pts.length; i++) {
          const d = Math.hypot(loc[i][0] - loc[i - 1][0], loc[i][1] - loc[i - 1][1]);
          tot += d;
          const [x1, y1] = pts[i - 1], [x2, y2] = pts[i];
          if (Math.hypot(x2 - x1, y2 - y1) > 46) label(ctx, metres(d), (x1 + x2) / 2, (y1 + y2) / 2 - 12, { color: C.sel, bold: true });
        }
        pts.forEach(([x, y]) => { ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fillStyle = '#0a0b0a'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = C.sel; ctx.stroke(); });
        if (pts.length > 1) {
          const [lx, ly] = pts[pts.length - 1];
          label(ctx, pts.length > 2 ? `Σ ${metres(tot)}` : metres(tot), lx + 12, ly + 16, { align: 'left', color: C.sel, bold: true, size: 13 });
        }
      }
      if (live?.snapped) {
        const [x, y] = scr(live.lon, live.lat);
        ctx.lineWidth = 2; ctx.strokeStyle = C.sel; ctx.strokeRect(x - 6, y - 6, 12, 12);
      }
    }
    // table editing: move / copy preview and the selection box
    if (!forExport && app.layout && (app.mode === 'select' || app.tableDrag)) drawEditPreview(ctx, m);
    if (!forExport && app.selBox) drawSelBox(ctx, app.selBox);
    // selection box of the default tool, then the eraser's box
    if (!forExport && app.electricalBox) {
      const b = app.electricalBox;
      ctx.beginPath();
      ctx.rect(Math.min(b.x0, b.x1), Math.min(b.y0, b.y1), Math.abs(b.x1 - b.x0), Math.abs(b.y1 - b.y0));
      ctx.fillStyle = 'rgba(200, 240, 60, 0.12)'; ctx.fill();
      ctx.setLineDash([5, 4]); ctx.lineWidth = 1.4; ctx.strokeStyle = C.site; ctx.stroke(); ctx.setLineDash([]);
    }
    if (!forExport && app.eraseBox) {
      ctx.beginPath();
      ctx.rect(Math.min(app.eraseBox.x0, app.eraseBox.x1), Math.min(app.eraseBox.y0, app.eraseBox.y1), Math.abs(app.eraseBox.x1 - app.eraseBox.x0), Math.abs(app.eraseBox.y1 - app.eraseBox.y0));
      ctx.fillStyle = app.eraseBox.restore ? 'rgba(159, 192, 255, 0.15)' : 'rgba(255, 90, 75, 0.15)'; ctx.fill();
      ctx.setLineDash([5, 4]); ctx.lineWidth = 1.4; ctx.strokeStyle = app.eraseBox.restore ? C.modEdge : C.zone; ctx.stroke(); ctx.setLineDash([]);
    }
    // search pin
    if (state.pin && !forExport) {
      const [x, y] = scr(...state.pin);
      ctx.beginPath();
      ctx.moveTo(x, y); ctx.bezierCurveTo(x - 9, y - 12, x - 9, y - 24, x, y - 24); ctx.bezierCurveTo(x + 9, y - 24, x + 9, y - 12, x, y);
      ctx.fillStyle = C.site; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = '#0a0b0a'; ctx.stroke();
      ctx.beginPath(); ctx.arc(x, y - 16, 3, 0, Math.PI * 2); ctx.fillStyle = '#0a0b0a'; ctx.fill();
    }
  }

  /* ── scale bar ───────────────────────────────────────────────────── */
  function niceScale(mpp, maxPx = 110) {
    const raw = mpp * maxPx;
    const p = 10 ** Math.floor(Math.log10(raw));
    const n = [5, 2, 1].map((k) => k * p).find((v) => v <= raw) || p;
    return { m: n, px: n / mpp };
  }
  function updateScale() {
    const s = niceScale(map.metresPerPixelAcross());
    $('#ly-scale-bar').style.width = `${s.px.toFixed(1)}px`;
    $('#ly-scale-txt').textContent = s.m >= 1000 ? `${F.plain.format(s.m / 1000)} km` : `${F.plain.format(s.m)} m`;
  }

  return { label, drawOverlay, niceScale, updateScale };
}
