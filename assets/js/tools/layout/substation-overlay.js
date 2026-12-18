/**
 * PV Layout — the substations on the map: a concrete kiosk seen from above with its
 * compartments, the AC panel on the LV side, the dashed keep-out line and the label.
 */
const CONCRETE = 'rgba(206, 209, 201, 0.94)', ROOF_EDGE = '#171d19', TRANSFORMER = 'rgba(160, 166, 158, 0.95)';
const KEEPOUT = '#ff6b5e', AC = '#ceadf3', HALO = 'rgba(10, 11, 10, 0.78)', LIME = '#c8f03c', WARN = '#ff4d4d';

/**
 * stations: [{ id, corners, walls, panel, kva, clearance, … }] (lon/lat)
 * options: { name(station) → text, over: Set of overloaded ids, keepout(station) → m,
 *            ghost: { corners, walls, panel } | null (a station about to be placed) }
 */
export function drawSubstations(ctx, map, stations, { name = () => '', over = new Set(), keepout = (s) => s.clearance, ghost = null, detail = false, labels = true } = {}) {
  if (!stations.length && !ghost) return;
  const P = (point) => map.lonLatToScreen(...point);
  const mpp = map.metresPerPixel();
  const ring = (points) => {
    ctx.beginPath();
    points.forEach((p, i) => { const [x, y] = P(p); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
    ctx.closePath();
  };
  ctx.save();
  ctx.setLineDash([]);
  ctx.lineJoin = 'round';
  for (const station of stations) {
    const { corners, walls, panel } = station;
    const screen = corners.map(P);
    // the keep-out line: the footprint grown by its clearance
    const reach = keepout(station);
    if (reach > 0 && reach / mpp > 2) {
      const [a, b, , d] = screen;
      const len = (p, q) => Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      const ux = [(b[0] - a[0]) / len(a, b), (b[1] - a[1]) / len(a, b)], vx = [(d[0] - a[0]) / len(a, d), (d[1] - a[1]) / len(a, d)];
      const grow = reach / mpp, signs = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      ctx.beginPath();
      screen.forEach(([x, y], i) => {
        const [su, sv] = signs[i];
        const px = x + (su * ux[0] + sv * vx[0]) * grow, py = y + (su * ux[1] + sv * vx[1]) * grow;
        if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
      });
      ctx.closePath();
      ctx.setLineDash([6, 4]);
      ctx.lineWidth = 3; ctx.strokeStyle = HALO; ctx.stroke();
      ctx.lineWidth = 1.4; ctx.strokeStyle = KEEPOUT; ctx.stroke();
      ctx.setLineDash([]);
    }
    ring(corners);
    ctx.fillStyle = CONCRETE; ctx.fill();
    // the transformer compartment, between the two inner walls
    if (walls.length === 2) {
      ring([walls[0][0], walls[1][0], walls[1][1], walls[0][1]]);
      ctx.fillStyle = TRANSFORMER; ctx.fill();
    }
    ring(corners);
    ctx.lineWidth = 3.2; ctx.strokeStyle = HALO; ctx.stroke();
    ctx.lineWidth = 1.6; ctx.strokeStyle = over.has(station.id) ? WARN : ROOF_EDGE; ctx.stroke();
    ctx.lineWidth = 1;
    ctx.strokeStyle = ROOF_EDGE;
    for (const [a, b] of walls) { ctx.beginPath(); ctx.moveTo(...P(a)); ctx.lineTo(...P(b)); ctx.stroke(); }
    // the AC panel: the LV board of the station
    const [px, py] = P(panel), half = Math.max(3.5, Math.min(7, 0.45 / mpp));
    ctx.fillStyle = AC;
    ctx.fillRect(px - half, py - half, 2 * half, 2 * half);
    ctx.lineWidth = 1.2; ctx.strokeStyle = ROOF_EDGE;
    ctx.strokeRect(px - half, py - half, 2 * half, 2 * half);
  }
  if (labels) drawSubstationLabels(ctx, map, stations, { name, over, detail });
  if (ghost) {
    ring(ghost.corners);
    ctx.fillStyle = 'rgba(200, 240, 60, 0.18)'; ctx.fill();
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 3; ctx.strokeStyle = HALO; ctx.stroke();
    ctx.lineWidth = 1.6; ctx.strokeStyle = LIME; ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();
}

/** The label above each station; drawn after the cables so that none runs over it. */
export function drawSubstationLabels(ctx, map, stations, { name = () => '', over = new Set(), detail = false } = {}) {
  ctx.save();
  ctx.setLineDash([]);
  ctx.lineJoin = 'round';
  ctx.font = `700 ${detail ? 12 : 11}px "JetBrains Mono", ui-monospace, monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  for (const station of stations) {
    const text = name(station);
    if (!text) continue;
    const screen = station.corners.map((point) => map.lonLatToScreen(...point));
    const top = Math.min(...screen.map(([, y]) => y)), cx = screen.reduce((s, [x]) => s + x, 0) / screen.length;
    ctx.lineWidth = 4; ctx.strokeStyle = HALO; ctx.strokeText(text, cx, top - 4);
    ctx.fillStyle = over.has(station.id) ? WARN : '#ffffff';
    ctx.fillText(text, cx, top - 4);
  }
  ctx.restore();
}

/** The selected stations: a lime outline, and a thin line from the panel to each of their inverters. */
export function drawSubstationFocus(ctx, map, stations, inverterPoint, { line, glow }) {
  const P = (point) => map.lonLatToScreen(...point);
  ctx.save();
  for (const { corners, panel, inverters } of stations) {
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = line;
    for (const id of inverters) {
      const point = inverterPoint(id);
      if (!point) continue;
      ctx.beginPath(); ctx.moveTo(...P(panel)); ctx.lineTo(...P(point)); ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.beginPath();
    corners.forEach((p, i) => { const [x, y] = P(p); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
    ctx.closePath();
    ctx.lineWidth = 7; ctx.strokeStyle = glow; ctx.stroke();
    ctx.lineWidth = 2.4; ctx.strokeStyle = line; ctx.stroke();
  }
  ctx.restore();
}
