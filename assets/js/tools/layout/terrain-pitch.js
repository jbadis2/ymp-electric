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
  const { bounds, columns, rows, heights, latitude, steady } = value || {};
  const size = (n) => Number.isInteger(n) && n >= 1 && n <= 200;
  if (!Array.isArray(bounds) || bounds.length !== 4 || !bounds.every(Number.isFinite) || !(bounds[2] > bounds[0]) || !(bounds[3] > bounds[1])
    || !size(columns) || !size(rows) || !Array.isArray(heights) || heights.length !== (columns + 1) * (rows + 1)
    || !heights.every(Number.isFinite) || !Number.isFinite(latitude)) return null;
  return { bounds: [...bounds], columns, rows, heights: [...heights], latitude, ...(steady === true && { steady }) };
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

export function terrainSpacing({ terrain, latitude }, p, g, toXY, rules = 2) {
  const alpha = 90 - Math.abs(latitude) - 23.5;
  if (!(alpha > 1)) return null;
  const tan = Math.tan(alpha * D2R);
  const northward = rules >= 2 && Math.abs(p.azimuth) > 90;
  const climb = tan + steepest(terrain, toXY(0, northward ? -1 : 1));
  const first = centimetres(g.a + p.minGap);
  const [west, south, east, north] = terrain.bounds;
  const side = Math.abs(p.azimuth) < 85 ? Math.tan(p.azimuth * D2R) : northward && Math.abs(p.azimuth) > 95 ? -Math.tan(p.azimuth * D2R) : 0;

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

  function shadeOn(t, front, behind) {
    if (behind < -TOLERANCE) return -Infinity;
    let deepest = -Infinity;
    const back = behind + g.a, shift = behind * side;
    const look = (u, z) => {
      const at = u + shift;
      if (at >= front.u - 1e-9 && at <= front.end + 1e-9) { deepest = Math.max(deepest, heightAt(front, at) + g.h - behind * tan - z); return; }
      const edge = side > 0 ? front.u : front.end, run = side ? (edge - u) / side : -1;
      if (run >= behind && run <= back) deepest = Math.max(deepest, heightAt(front, edge) + (g.h * (back - run)) / g.a - run * tan - z);
    };
    if (Math.min(t.end, front.end) - Math.max(t.u, front.u) >= 1e-6) {
      for (const u of [Math.max(t.u, front.u), Math.min(t.end, front.end)]) deepest = Math.max(deepest, heightAt(front, u) + g.h - behind * tan - heightAt(t, u));
    }
    if (!side) return deepest;
    const turns = [front.u - shift, front.end - shift, (side > 0 ? front.u : front.end) - back * side];
    const line = (a, za, b, zb) => {
      const lo = Math.min(a, b), hi = Math.max(a, b);
      for (const u of [lo, hi, ...turns]) if (u >= lo - 1e-9 && u <= hi + 1e-9) look(u, hi - lo < 1e-9 ? Math.min(za, zb) : za + ((zb - za) * (u - a)) / (b - a));
    };
    line(t.u, t.z0, t.end, t.z1);
    const far = side > 0 ? [t.end, t.z1] : [t.u, t.z0];
    line(far[0], far[1], far[0] + g.a * side, far[1] + g.h + g.a * tan);
    return deepest;
  }
  const shadeBetween = (t, v, front, frontV) => {
    if (rules < 2) return depth(t, v, front, frontV);
    return northward ? shadeOn(front, t, v - frontV - g.a) : shadeOn(t, front, v - frontV - g.a);
  };

  const advance = (shade) => Math.max(1, Math.floor(shade / climb * 100));

  function rows({ v0, vMax, exact, itemsAt, width }) {
    const placed = [], reach = [];
    const past = rules < 2 ? 0 : 2 * g.a;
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
      const tallest = Math.max(...line.map((t) => Math.max(t.z0, t.z1)));
      let shade = 0;
      for (let i = placed.length - 1; i >= 0; i--) {
        const row = placed[i];
        if (northward) {
          if (tallest + g.h - (v - g.a) * tan <= reach[i]) break;
          if (tallest + g.h - (v - row.v - g.a) * tan <= row.low) continue;
        } else {
          if (reach[i] - (v - g.a) * tan <= low) break;
          if (row.top + g.h - (v - row.v - g.a) * tan <= low) continue;
        }
        const spread = side ? Math.abs((v - row.v - g.a + past) * side) : 0;
        let near = 0;
        for (const t of line) {
          while (near < row.line.length && row.line[near].end + spread <= t.u) near++;
          for (let k = near; k < row.line.length && row.line[k].u - spread < t.end; k++) shade = Math.max(shade, shadeBetween(t, v, row.line[k], row.v));
        }
      }
      if (shade > TOLERANCE) { cm += advance(shade); continue; }
      if (quick && exact) { quick = false; cm = least; continue; }
      const pitch = previous === null ? undefined : v - previous;
      placed.push({ v, line, top: tallest, low, items: pitch ? items.map((item) => ({ ...item, pitch })) : items });
      reach.push(northward ? Math.min(reach.at(-1) ?? Infinity, low - v * tan) : Math.max(reach.at(-1) ?? -Infinity, tallest + g.h + v * tan));
      from = previous = v;
      cm = least = first;
      quick = true;
    }
    return placed;
  }

  const surfaces = new WeakMap();
  const surfaceOf = (span) => {
    if (!surfaces.has(span)) surfaces.set(span, edge(span.u, span.end - span.u, span.v, true));
    return surfaces.get(span);
  };
  rows.clash = (a, b) => {
    const [front, back] = a.v <= b.v ? [a, b] : [b, a], step = back.v - front.v;
    if (step < 1e-3 || step > 3 * p.pitch || Math.max(a.u, b.u) - Math.min(a.end, b.end) > Math.abs(side) * (step + g.a)) return false;
    if (Math.min(a.end, b.end) - Math.max(a.u, b.u) > 1e-3 && step < g.a + p.minGap - 1e-3) return true;
    return shadeBetween(surfaceOf(back), back.v, surfaceOf(front), front.v) > 1e-3;
  };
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
