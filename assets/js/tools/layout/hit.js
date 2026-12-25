/**
 * PV Layout — hit testing and snapping on the map: handles, modules, tables, sites and zones under
 * the pointer; the snap of every drawing tool (snapPt); the work area (AOI) test.
 */
import { lonLatToMerc, mercToLonLat } from './geo.js?v=__BUILD__';
import { quadInBox, quadHitsBox } from './edit.js?v=__BUILD__';
import { nearestRoadEdge } from './roads.js?v=__BUILD__';
import { isRoad, roadUnder, visibleHandles } from './road-edit.js?v=__BUILD__';

export function createHitTest(app) {
  const { state, map, underlay } = app;

  /* ── geometry helpers ────────────────────────────────────────────── */
  const ringRef = (r) => (isRoad(r) ? state.roads[Number(r.slice(1))]?.points : typeof r === 'string' ? state.sites[Number(r.slice(1))] : state.zones[r]);
  const scr = (lon, lat) => map.lonLatToScreen(lon, lat);
  /** The road whose points are shown: the selected one, or the one of the selected point. */
  const pickedRoad = () => (isRoad(app.selectedVertex?.ring) ? Number(app.selectedVertex.ring.slice(1)) : app.selectedRoad);
  /** The handles of that road on the screen, also while one is dragged. */
  function roadHandles() {
    const road = pickedRoad(), ring = `r${road}`, points = app.dragging?.points || ringRef(ring);
    if (!points) return null;
    const active = app.selectedVertex?.ring === ring ? app.selectedVertex.index : -1;
    const q = points.map((p) => scr(...p)), { points: shown, mids } = visibleHandles(q, active, state.roads[road]?.closed);
    return {
      ring, active, vertices: shown.map((index) => ({ index, at: q[index] })),
      mids: mids.map((index) => {
        const [a, b] = [q[index], q[(index + 1) % q.length]];
        return { index, at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] };
      }),
    };
  }
  function hitRoadHandle(pt) {
    const handles = roadHandles(), finger = pt.e?.pointerType === 'touch';
    if (!handles) return null;
    let best = null, near = Infinity;
    for (const [kind, list, reach] of [['vertex', handles.vertices, finger ? 18 : 9], ['mid', handles.mids, finger ? 14 : 8]]) {
      for (const { index, at: [x, y] } of list) {
        const d = Math.hypot(x - pt.sx, y - pt.sy);
        if (d < reach && d < near) { near = d; best = { kind, ring: handles.ring, index }; }
      }
    }
    return best;
  }
  function roadAt(pt) {
    const { roads } = app.roadShapes, mpp = map.metresPerPixel();
    return roadUnder([pt.sx, pt.sy], roads.map(({ axis, width, body }, i) => ({
      closed: state.roads[i]?.closed, axis: axis.map((p) => scr(...p)), half: width / 2 / mpp, body: body.map((ring) => ring.map((p) => scr(...p))),
    })), 6);
  }
  function hitHandle(pt) {
    const onRoad = hitRoadHandle(pt);          // the selected road is on top
    if (onRoad) return onRoad;
    const rings = [];
    state.sites.forEach((b, i) => rings.push([`s${i}`, b]));
    state.zones.forEach((z, i) => rings.push([i, z]));
    for (const [r, ring] of rings) {
      for (let i = 0; i < ring.length; i++) {
        const [x, y] = scr(...ring[i]);
        if (Math.hypot(x - pt.sx, y - pt.sy) < 9) return { kind: 'vertex', ring: r, index: i };
      }
    }
    for (const [r, ring] of rings) {
      for (let i = 0; i < ring.length; i++) {
        const [x1, y1] = scr(...ring[i]), [x2, y2] = scr(...ring[(i + 1) % ring.length]);
        if (Math.hypot(x2 - x1, y2 - y1) < 40) continue;
        if (Math.hypot((x1 + x2) / 2 - pt.sx, (y1 + y2) / 2 - pt.sy) < 8) return { kind: 'mid', ring: r, index: i };
      }
    }
    return null;
  }
  /** The handle under the pointer, when it belongs to what is selected: it is on top of a battery there. */
  function hitOwnHandle(pt) {
    const handle = hitHandle(pt);
    if (!handle || isRoad(handle.ring) || app.selectedVertex?.ring === handle.ring) return handle;
    const now = app.selected(), site = typeof handle.ring === 'string';
    return now?.kind === (site ? 'site' : 'zone') && now.ids.has(site ? Number(handle.ring.slice(1)) : handle.ring) ? handle : null;
  }
  const inQuad = (mx, my, q) => {
    let c = false;
    for (let i = 0, j = 3; i < 4; j = i++) {
      const xi = q[i * 2], yi = q[i * 2 + 1], xj = q[j * 2], yj = q[j * 2 + 1];
      if ((yi > my) !== (yj > my) && mx < ((xj - xi) * (my - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  };
  function moduleAt(pt) {
    if (!app.layout) return null;
    const [mx, my] = map.screenToMerc(pt.sx, pt.sy);
    for (const md of app.layout.mods) if (!state.removed.has(md.key) && inQuad(mx, my, md.m)) return md;
    return null;
  }
  /** The removed module that was under the pointer: the one Shift brings back with the eraser. */
  function removedAt(pt) {
    if (!app.layout || !state.removed.size) return null;
    const [mx, my] = map.screenToMerc(pt.sx, pt.sy);
    return app.layout.mods.find((md) => state.removed.has(md.key) && inQuad(mx, my, md.m)) || null;
  }
  /** Modules crossed by a pointer drag, in travel order even when pointer events skip a module. */
  function modulesAlong(from, to) {
    const layout = app.layout;
    if (!layout) return [];
    const [x, y] = map.screenToMerc(from.sx, from.sy);
    const [endX, endY] = map.screenToMerc(to.sx, to.sy);
    const dx = endX - x, dy = endY - y;
    const lowX = Math.min(x, endX), highX = Math.max(x, endX);
    const lowY = Math.min(y, endY), highY = Math.max(y, endY);
    const hits = [];
    const entry = (q) => {
      if (inQuad(x, y, q)) return 0;
      let first = Infinity;
      for (let i = 0; i < 8; i += 2) {
        const j = (i + 2) % 8;
        const ex = q[j] - q[i], ey = q[j + 1] - q[i + 1];
        const denom = dx * ey - dy * ex;
        if (Math.abs(denom) < 1e-10) continue;
        const ax = q[i] - x, ay = q[i + 1] - y;
        const travel = (ax * ey - ay * ex) / denom;
        const edge = (ax * dy - ay * dx) / denom;
        if (travel >= 0 && travel <= 1 && edge >= 0 && edge <= 1) first = Math.min(first, travel);
      }
      return first;
    };
    let start = 0;
    for (let i = 0; i < layout.tq.length; i++) {
      const { box } = layout.tq[i];
      const stop = start + layout.result.tables[i].modules.length;
      if (box[0] <= highX && box[2] >= lowX && box[1] <= highY && box[3] >= lowY) {
        for (let j = start; j < stop; j++) {
          const module = layout.mods[j];
          if (state.removed.has(module.key)) continue;
          const travel = entry(module.m);
          if (Number.isFinite(travel)) hits.push({ travel, module });
        }
      }
      start = stop;
    }
    return hits.sort((a, b) => a.travel - b.travel).map(({ module }) => module);
  }
  /* Tables on the map: layout.tq[i] = { id, q, box } (Mercator), in the order of layout.result.tables. */
  const liveTable = (i) => app.layout.result.tables[i].modules.some((md) => !state.removed.has(md.key));
  function tableAt(pt) {
    if (!app.layout) return null;
    const [mx, my] = map.screenToMerc(pt.sx, pt.sy);
    for (let i = app.layout.tq.length - 1; i >= 0; i--) {
      const { id, q, box } = app.layout.tq[i];
      if (mx < box[0] || mx > box[2] || my < box[1] || my > box[3]) continue;
      if (inQuad(mx, my, q) && liveTable(i)) return id;
    }
    return null;
  }
  /** Tables in a screen box: left → right only those fully inside (window), right → left those touched (crossing). */
  function tablesInBox(b) {
    const [x0, y1] = map.screenToMerc(Math.min(b.x0, b.x1), Math.min(b.y0, b.y1));
    const [x1, y0] = map.screenToMerc(Math.max(b.x0, b.x1), Math.max(b.y0, b.y1));
    const box = [x0, y0, x1, y1], window = b.x1 >= b.x0;
    const out = [];
    app.layout.tq.forEach(({ id, q }, i) => { if ((window ? quadInBox(q, box) : quadHitsBox(q, box)) && liveTable(i)) out.push(id); });
    return out;
  }

  /** Map Mercator offset → local metres, at the given lon/lat. */
  function localDelta(fromLL, toLL) {
    const f = app.layout.frame;
    const [ax, ay] = f.toLocal(...fromLL), [bx, by] = f.toLocal(...toLL);
    return [bx - ax, by - ay];
  }

  const zoneAt = (pt) => ringAt(pt, state.zones);
  const siteAt = (pt) => ringAt(pt, state.sites);
  function ringAt(pt, list) {
    const [mx, my] = map.screenToMerc(pt.sx, pt.sy);
    for (let i = list.length - 1; i >= 0; i--) {
      const q = list[i].map(([lon, lat]) => lonLatToMerc(lon, lat));
      let c = false;
      for (let a = 0, b = q.length - 1; a < q.length; b = a++) {
        if ((q[a][1] > my) !== (q[b][1] > my) && mx < ((q[b][0] - q[a][0]) * (my - q[a][1])) / (q[b][1] - q[a][1]) + q[a][0]) c = !c;
      }
      if (c) return i;
    }
    return -1;
  }

  /* ── snapping ────────────────────────────────────────────────────── */
  /*
   * Snap for every drawing tool: corners first (sites, zones, roads, the line
   * being drawn and, zoomed in, table corners). Cable tools see manual guides.
   * within 12 px, then the nearest point on a site / zone edge or trench within 9 px.
   */
  function snapPt(pt) {
    let best = null, bd = 12;
    const tryLL = (lon, lat) => { const [x, y] = scr(lon, lat); const d = Math.hypot(x - pt.sx, y - pt.sy); if (d < bd) { bd = d; best = [lon, lat]; } };
    const guides = app.mode === 'electrical' && app.electricalControls?.snapRoute() ? state.manualElectrical.trenches : [];
    // a road point being dragged does not catch on itself or on the ones beside it
    const { points: dragged, at, road: own } = app.dragging || {};
    const beside = (i) => Math.abs(i - at) <= 1 || (own.closed && Math.abs(i - at) === dragged.length - 1);
    const roads = state.roads.map((road) => (dragged && road === own ? dragged.filter((_, i) => !beside(i)) : road.points));
    const lines = [...state.sites, ...state.zones, ...roads, ...guides,
      ...(app.drawing?.length ? [app.drawing] : [])];
    for (const r of lines) for (const [lon, lat] of r) tryLL(lon, lat);
    if (app.layout && Math.min(app.layout.result.geom.mw, app.layout.result.geom.ml) / map.metresPerPixel() > 4) {
      for (const q of (state.removed.size ? app.layout.mods.filter((md) => !state.removed.has(md.key)).map((md) => md.m) : app.layout.tabs)) {
        for (let i = 0; i < 4; i++) {
          const [x, y] = map.mercToScreen(q[i * 2], q[i * 2 + 1]);
          const d = Math.hypot(x - pt.sx, y - pt.sy);
          if (d < bd) { bd = d; best = mercToLonLat(q[i * 2], q[i * 2 + 1]); }
        }
      }
    }
    const uc = underlay.snapCorner(pt, bd);      // DXF underlay vertices and survey points
    if (uc) { bd = uc.d; best = [uc.lon, uc.lat]; }
    if (!best) {
      let ed = 9;
      const edges = (r, closed) => {
        const q = r.map(([lon, lat]) => scr(lon, lat));
        for (let i = 0; i + (closed ? 0 : 1) < q.length; i++) {
          const [ax, ay] = q[i], [bx, by] = q[(i + 1) % q.length], vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy;
          if (!l2) continue;
          const k = Math.max(0, Math.min(1, ((pt.sx - ax) * vx + (pt.sy - ay) * vy) / l2));
          const x = ax + k * vx, y = ay + k * vy, d = Math.hypot(x - pt.sx, y - pt.sy);
          if (d < ed) { ed = d; best = [x, y]; }
        }
      };
      for (const r of [...state.sites, ...state.zones]) if (r.length > 2) edges(r, true);
      for (const r of guides) edges(r, false);
      const ue = underlay.snapEdge(pt, ed);
      if (ue) { ed = ue.d; best = [ue.sx, ue.sy]; }
      if (best) return { ...mercToLL(map.screenToMerc(...best)), sx: best[0], sy: best[1], snapped: true, edge: true };
    }
    if (!best) return { lon: pt.lon, lat: pt.lat, sx: pt.sx, sy: pt.sy, snapped: false };
    const [sx, sy] = scr(...best);
    return { lon: best[0], lat: best[1], sx, sy, snapped: true };
  }
  const mercToLL = ([x, y]) => { const [lon, lat] = mercToLonLat(x, y); return { lon, lat }; };

  /** The hover / click point after snapping, for the drawing tools. */
  const snapDraw = (pt) => (pt ? { ...pt, ...snapPt(pt) } : pt);
  /** The edge a road point catches on: the point on it, and the ends of the edge. */
  function snapRoadEdge(pt) {
    const [x, y] = map.screenToMerc(pt.sx, pt.sy);
    const [nearX] = map.screenToMerc(pt.sx + 12, pt.sy);
    // a site edge first, then the middle of another road, then its edge
    const hit = nearestRoadEdge([x, y], app.roadSnapSites, nearX - x)
      || (app.roadEdit < 0 && (app.dragging?.snapRoads || app.roadSnapRoads).map((rings) => nearestRoadEdge([x, y], rings, nearX - x)).find(Boolean));
    if (!hit) return null;
    const point = mercToLonLat(...hit.point), { ring, index } = hit;
    return insideAoi(...point) ? { point, ends: [ring[index], ring[(index + 1) % ring.length]].map((p) => mercToLonLat(...p)) } : null;
  }

  const allPoints = () => [
    ...state.sites.flat(), ...state.zones.flat(), ...state.roads.flatMap(({ points }) => points),
    ...state.manualElectrical.inverters.map(({ point }) => point),
    ...(state.manualElectrical.acPoint ? [state.manualElectrical.acPoint] : []),
    ...state.manualElectrical.substations.map(({ point }) => point),
    ...state.manualElectrical.trenches.flat(),
    ...state.storage.map(({ point }) => point),
  ];

  /* ── work area (AOI) ─────────────────────────────────────────────── */
  const insideAoi = (lon, lat) => !state.aoi
    || (lon >= state.aoi[0] && lon <= state.aoi[2] && lat >= state.aoi[1] && lat <= state.aoi[3]);
  const aoiMercator = () => state.aoi
    ? [...lonLatToMerc(state.aoi[0], state.aoi[1]), ...lonLatToMerc(state.aoi[2], state.aoi[3])] : null;

  return {
    ringRef, scr, pickedRoad, roadHandles, roadAt, hitHandle, hitOwnHandle, moduleAt, removedAt, modulesAlong, liveTable, tableAt, tablesInBox, localDelta, zoneAt, siteAt, snapPt,
    snapDraw, snapRoadEdge, allPoints, insideAoi, aoiMercator,
  };
}
