import { fill } from './fill.js?v=__BUILD__';
import { terrainSpacing } from './terrain-pitch.js?v=__BUILD__';

const panelsOf = ({ tables }) => tables.reduce((sum, { modules }) => sum + modules.length, 0);
const startsOf = (pitch) => Math.min(24, Math.max(1, Math.ceil(pitch / 0.25)));

function pointToEdge([x, y], [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay, length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / length)) : 0;
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}

export function closerThan(a, b, reach) {
  const box = (ring) => [0, 1].flatMap((k) => [Math.min(...ring.map((p) => p[k])), Math.max(...ring.map((p) => p[k]))]);
  const [ax0, ax1, ay0, ay1] = box(a), [bx0, bx1, by0, by1] = box(b);
  if (bx0 - ax1 >= reach || ax0 - bx1 >= reach || by0 - ay1 >= reach || ay0 - by1 >= reach) return false;
  const near = (from, to) => from.some((p) => to.some((q, i) => pointToEdge(p, q, to[(i + 1) % to.length]) < reach));
  return near(a, b) || near(b, a);
}

function groupsOf(sites, reach) {
  const group = sites.map((_, i) => i);
  for (let i = 0; i < sites.length; i++) for (let j = i + 1; j < sites.length; j++) {
    if (group[i] === group[j] || !closerThan(sites[i], sites[j], reach)) continue;
    const from = group[j], to = group[i];
    group.forEach((g, k) => { if (g === from) group[k] = to; });
  }
  return [...new Set(group)].map((g) => sites.flatMap((_, i) => (group[i] === g ? [i] : []))).filter((list) => list.length > 1);
}

export function fillSites(sites, zones, p, roads = [], junctions = true, ground = null, rules = 2) {
  const place = (i, start = null, rough = false) => fill(sites[i], zones, p, roads, sites, junctions, ground, { start, rules, rough });
  const results = sites.map((_, i) => place(i));
  if (rules < 2 || sites.length < 2) return results;
  const { frame, geom } = results[0];
  const spacing = p.terrainPitch && ground ? terrainSpacing(ground, p, geom, frame.toXY, rules) : null;
  for (const group of groupsOf(sites, p.pitch * (spacing ? 3 : 1))) {
    const starts = group.map((i) => results[i].start).filter((start) => start !== undefined);
    if (starts.length) {
      const count = startsOf(p.pitch);
      const tried = [...new Set([...starts, ...Array.from({ length: count }, (_, k) => starts[0] + (p.pitch * k) / count)])];
      let best = null;
      const total = (placed) => placed.reduce((sum, result) => sum + panelsOf(result), 0);
      const ranked = tried.map((start, order) => ({ start, order, most: total(group.map((i) => place(i, start, true))) })).sort((a, b) => b.most - a.most || a.order - b.order);
      for (const { start, order, most } of ranked) {
        if (best && most < best.panels) break;
        const placed = group.map((i) => place(i, start)), panels = total(placed);
        if (!best || panels > best.panels || (panels === best.panels && order < best.order)) best = { panels, placed, order };
      }
      group.forEach((i, k) => { results[i] = best.placed[k]; });
    }
    const reach = p.pitch * (spacing ? 3 : 1), kept = new Map(), band = ({ v }) => Math.floor(v / reach);
    for (const i of [...group].sort((a, b) => panelsOf(results[b]) - panelsOf(results[a]))) {
      const spans = results[i].tables.map((table) => {
        const [u, v] = frame.toUV(table.corners[0]), [end] = frame.toUV(table.corners[1]);
        return { u, v, end, table };
      });
      const clash = (a, b) => (spacing ? spacing.clash(a, b)
        : Math.min(a.end, b.end) - Math.max(a.u, b.u) > 1e-3 && Math.abs(a.v - b.v) > 1e-3 && Math.abs(a.v - b.v) < p.pitch - 1e-3);
      const free = spans.filter((span) => ![-1, 0, 1].some((step) => kept.get(band(span) + step)?.some((other) => clash(span, other))));
      if (free.length < spans.length) results[i] = { ...results[i], tables: free.map(({ table }) => table) };
      for (const span of free) kept.set(band(span), [...(kept.get(band(span)) || []), span]);
    }
  }
  return results;
}
