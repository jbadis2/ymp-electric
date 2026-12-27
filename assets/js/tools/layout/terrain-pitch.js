import { createTerrain, tableSurface } from './terrain.js?v=__BUILD__';

const D2R = Math.PI / 180;
const TOLERANCE = 1e-6;
const centimetres = (m) => Math.max(1, Math.ceil(m * 100 - 1e-9));

export function packGround({ bounds, columns, rows, point }) {
  const heights = [];
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= columns; i++) heights.push(Math.round(point(i, j)[2] * 100));
  return { bounds: [...bounds], columns, rows, heights };
}
export const unpackGround = ({ bounds, columns, rows, heights }) => createTerrain(bounds, columns, rows, heights.map((h) => h / 100));

export function parseGround(value) {
  const { bounds, columns, rows, heights, latitude } = value || {};
  const size = (n) => Number.isInteger(n) && n >= 1 && n <= 200;
  if (!Array.isArray(bounds) || bounds.length !== 4 || !bounds.every(Number.isFinite) || !(bounds[2] > bounds[0]) || !(bounds[3] > bounds[1])
    || !size(columns) || !size(rows) || !Array.isArray(heights) || heights.length !== (columns + 1) * (rows + 1)
    || !heights.every(Number.isFinite) || !Number.isFinite(latitude)) return null;
  return { bounds: [...bounds], columns, rows, heights: [...heights], latitude };
}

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

export function terrainSpacing({ terrain, latitude }, p, g, toXY) {
  const alpha = 90 - Math.abs(latitude) - 23.5;
  if (!(alpha > 1)) return null;
  const tan = Math.tan(alpha * D2R);
  const climb = tan + steepest(terrain, toXY(0, 1));
  const first = centimetres(g.a + p.minGap);
  const [west, south, east, north] = terrain.bounds;
  const side = Math.abs(p.azimuth) < 85 ? Math.tan(p.azimuth * D2R) : 0;

  function edge(u, width, v, exact) {
    const corners = [toXY(u, v), toXY(u + width, v), toXY(u + width, v + g.a), toXY(u, v + g.a)];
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

  const advance = (shade) => Math.max(1, Math.floor(shade / climb * 100));

  function rows({ v0, vMax, exact, itemsAt, width }) {
    const placed = [], reach = [];
    const edges = (items, v, precise) => {
      const spans = items.map((item) => [item.u, item.u + width(item)]).sort((a, b) => a[0] - b[0]);
      if (precise) return spans.map(([a, b]) => edge(a, b - a, v, true));
      const joined = [];
      for (const [a, b] of spans) {
        const last = joined.at(-1);
        if (last && a - last[1] < 0.1 && b - last[0] <= 8) last[1] = b; else joined.push([a, b]);
      }
      return joined.map(([a, b]) => edge(a, b - a, v, false));
    };
    let from = v0, cm = 0, least = 0, quick = true, previous = null;
    for (let v = v0; v + g.a <= vMax + 1e-9; v = from + cm / 100) {
      const items = itemsAt(v, !quick);
      if (!items.length) { from = v + p.pitch; cm = least = 0; quick = true; previous = null; continue; }
      const line = edges(items, v, !quick);
      const low = Math.min(...line.map((t) => Math.min(t.z0, t.z1)));
      let shade = 0;
      for (let i = placed.length - 1; i >= 0; i--) {
        const row = placed[i];
        if (reach[i] - (v - g.a) * tan <= low) break;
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

export function rowSpacing(p, tables = []) {
  if (!p) return null;
  if (!p.terrainPitch) return { min: p.pitch, max: p.pitch, mean: p.pitch };
  let min = Infinity, max = -Infinity, sum = 0, n = 0;
  for (const { pitch } of tables) if (pitch) { min = Math.min(min, pitch); max = Math.max(max, pitch); sum += pitch; n++; }
  return n ? { min, max, mean: sum / n } : null;
}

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
