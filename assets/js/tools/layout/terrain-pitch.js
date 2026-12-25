/**
 * PV Layout — row spacing from the ground (p.terrainPitch): how far behind the rows in
 * front a straight row has to stand so that they do not shade it on 21 December at solar
 * noon, with every table at its own height on the terrain (terrain.js, as in the 3D view).
 * Pure, no DOM.
 *
 * Same rule as the automatic pitch, in the section across the rows: a shadow falls by
 * tan α per metre behind the top edge. With α = 90° − φ − 23.5° and level ground the
 * spacing is that of autoPitch(). Rows turned from the south also look at the tables
 * the noon sun crosses, one or more columns to the side.
 */
import { createTerrain, tableSurface } from './terrain.js?v=__BUILD__';

const D2R = Math.PI / 180;
const TOLERANCE = 1e-6;      // m of shadow
const centimetres = (m) => Math.max(1, Math.ceil(m * 100 - 1e-9));

/* ── the ground kept with a fill (centimetres, so that it reopens exactly) ── */
export function packGround({ bounds, columns, rows, point }) {
  const heights = [];
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= columns; i++) heights.push(Math.round(point(i, j)[2] * 100));
  return { bounds: [...bounds], columns, rows, heights };
}
export const unpackGround = ({ bounds, columns, rows, heights }) => createTerrain(bounds, columns, rows, heights.map((h) => h / 100));

/** A saved ground, checked, or null. */
export function parseGround(value) {
  const { bounds, columns, rows, heights, latitude } = value || {};
  const size = (n) => Number.isInteger(n) && n >= 1 && n <= 200;
  if (!Array.isArray(bounds) || bounds.length !== 4 || !bounds.every(Number.isFinite) || !(bounds[2] > bounds[0]) || !(bounds[3] > bounds[1])
    || !size(columns) || !size(rows) || !Array.isArray(heights) || heights.length !== (columns + 1) * (rows + 1)
    || !heights.every(Number.isFinite) || !Number.isFinite(latitude)) return null;
  return { bounds: [...bounds], columns, rows, heights: [...heights], latitude };
}

/** The steepest climb of the ground towards the back of the rows, m per m. */
function steepest(terrain, back) {
  let most = 0;
  const { dx, dy } = terrain;
  for (let j = 0; j < terrain.rows; j++) for (let i = 0; i < terrain.columns; i++) {
    const [[a, b, c], [, , d]] = terrain.cell(i, j);
    most = Math.max(most, (b[2] - a[2]) / dx * back[0] + (c[2] - b[2]) / dy * back[1],
      (c[2] - d[2]) / dx * back[0] + (d[2] - a[2]) / dy * back[1]);
  }
  return most;
}

/**
 * @param {{terrain:object, latitude:number}} ground
 * @param {object} p     fill inputs
 * @param {object} g     tableGeom(p)
 * @param {(u:number, v:number) => number[]} toXY  row frame → local metres
 */
export function terrainSpacing({ terrain, latitude }, p, g, toXY) {
  const alpha = 90 - Math.abs(latitude) - 23.5;
  if (!(alpha > 1)) return null;
  const tan = Math.tan(alpha * D2R);
  const climb = tan + steepest(terrain, toXY(0, 1));
  const first = centimetres(g.a + p.minGap);
  const [west, south, east, north] = terrain.bounds;
  // towards the sun, a point moves sideways along the rows by this much per metre
  const side = Math.abs(p.azimuth) < 85 ? Math.tan(p.azimuth * D2R) : 0;

  /** Front edge of a table on the ground: heights at its two ends. */
  function edge(u, width, v, exact) {
    const corners = [toXY(u, v), toXY(u + width, v), toXY(u + width, v + g.a), toXY(u, v + g.a)];
    // a column can start outside the loaded area: there the ground goes on level from its edge
    if (exact && corners.every(([x, y]) => x >= west && x <= east && y >= south && y <= north)) {
      const z = tableSurface(corners, p.tilt, 0, terrain);
      return { u, end: u + width, z0: z(corners[0]), z1: z(corners[1]) };
    }
    const [a, b, c, d] = corners.map(terrain.height);
    const across = Math.max(-0.15, Math.min(0.15, (b + c - a - d) / 2 / width)) * width;
    const z = Math.max(a, b - across, c - g.h - across, d - g.h);
    return { u, end: u + width, z0: z, z1: z + across };
  }
  const heightAt = (t, u) => t.z0 + (t.z1 - t.z0) * (u - t.u) / (t.end - t.u);

  /** How deep the front edge `t`, at v, lies in the shadow of `front`, metres (≤ 0: in the sun). */
  function depth(t, v, front, frontV) {
    const behind = v - frontV - g.a;
    if (behind < -TOLERANCE) return -Infinity;
    let deepest = -Infinity;
    for (const shift of side ? [0, behind * side] : [0]) {
      const lo = Math.max(t.u, front.u - shift), hi = Math.min(t.end, front.end - shift);
      if (hi - lo < 1e-6) continue;
      for (const u of [lo, hi]) deepest = Math.max(deepest, heightAt(front, u + shift) + g.h - behind * tan - heightAt(t, u));
    }
    return deepest;
  }

  /** Whole centimetres that certainly have to be added before a shadow of this depth can clear. */
  const advance = (shade) => Math.max(1, Math.floor(shade / climb * 100));

  /** Straight rows: every row at the spacing its least favourable table needs. */
  function rows({ v0, vMax, exact, itemsAt, width }) {
    const placed = [], reach = [];     // reach: how high the shadows of the rows so far get at v = 0
    const edges = (items, v, precise) => {
      const spans = items.map((item) => [item.u, item.u + width(item)]).sort((a, b) => a[0] - b[0]);
      if (precise) return spans.map(([a, b]) => edge(a, b - a, v, true));
      // quick: the narrow tables of continuous rows are taken together
      const joined = [];
      for (const [a, b] of spans) {
        const last = joined.at(-1);
        if (last && a - last[1] < 0.1 && b - last[0] <= 8) last[1] = b; else joined.push([a, b]);
      }
      return joined.map(([a, b]) => edge(a, b - a, v, false));
    };
    // quick heights only find the place roughly, sometimes too far: the exact search starts over
    // v = from + cm / 100: whole centimetres from the row in front, as with a single pitch
    let from = v0, cm = 0, least = 0, quick = true, previous = null;
    for (let v = v0; v + g.a <= vMax + 1e-9; v = from + cm / 100) {
      const items = itemsAt(v, !quick);
      if (!items.length) { from = v + p.pitch; cm = least = 0; quick = true; previous = null; continue; }
      const line = edges(items, v, !quick);
      const low = Math.min(...line.map((t) => Math.min(t.z0, t.z1)));
      let shade = 0;
      for (let i = placed.length - 1; i >= 0; i--) {
        const row = placed[i];
        if (reach[i] - (v - g.a) * tan <= low) break;     // nothing further in front reaches here
        if (row.top + g.h - (v - row.v - g.a) * tan <= low) continue;
        const spread = side ? Math.abs((v - row.v - g.a) * side) : 0;
        let near = 0;
        for (const t of line) {
          while (near < row.line.length && row.line[near].end + spread <= t.u) near++;
          for (let k = near; k < row.line.length && row.line[k].u - spread < t.end; k++) shade = Math.max(shade, depth(t, v, row.line[k], row.v));
        }
      }
      if (shade > TOLERANCE) { cm += advance(shade); continue; }
      if (quick && exact) { quick = false; cm = least; continue; }
      const pitch = previous === null ? undefined : v - previous;
      const highest = Math.max(...line.map((t) => Math.max(t.z0, t.z1)));
      placed.push({ v, line, top: highest, items: pitch ? items.map((item) => ({ ...item, pitch })) : items });
      reach.push(Math.max(reach.at(-1) ?? -Infinity, highest + g.h + v * tan));
      from = previous = v;
      cm = least = first;
      quick = true;
    }
    return placed;
  }

  return rows;
}

/**
 * The row spacing of a layout as the results and drawings state it: { min, max, mean },
 * or null while it is not known (terrain pitch without a fill, or a single row).
 */
export function rowSpacing(p, tables = []) {
  if (!p) return null;
  if (!p.terrainPitch) return { min: p.pitch, max: p.pitch, mean: p.pitch };
  let min = Infinity, max = -Infinity, sum = 0, n = 0;
  for (const { pitch } of tables) if (pitch) { min = Math.min(min, pitch); max = Math.max(max, pitch); sum += pitch; n++; }
  return n ? { min, max, mean: sum / n } : null;
}

/** Pitch, clear gap and ground cover as text. `F`, `fmtLen`: the formatters of the tool. */
export function spacingText(p, g, tables, F, fmtLen) {
  const s = rowSpacing(p, tables);
  if (!s) return { pitch: '—', gap: '—', gcr: '—', range: '' };
  const range = (lo, hi) => (F.m2.format(lo) === F.m2.format(hi) ? fmtLen(hi) : `${F.m2.format(lo)}–${fmtLen(hi)}`);
  return {
    pitch: range(s.min, s.max),
    gap: range(Math.max(0, s.min - g.a), Math.max(0, s.max - g.a)),
    gcr: `${F.pct.format((g.D / s.mean) * 100)}%`,
    range: F.m2.format(s.min) === F.m2.format(s.max) ? F.m2.format(s.max) : `${F.m2.format(s.min)}–${F.m2.format(s.max)}`,
  };
}
