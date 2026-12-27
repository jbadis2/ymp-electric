import { tableLines } from './manual-stringing.js?v=__BUILD__';

const MAX_GAP = 1;
const SAME_SIZE = 0.01;
const EPS = 1e-6;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];

function axesOf({ corners: [a, b] }) {
  const e = [b[0] - a[0], b[1] - a[1]], len = Math.hypot(...e) || 1, d = [e[0] / len, e[1] / len];
  return [d, [-d[1], d[0]]];
}
function reachOf(corners, axis) {
  const at = corners.map((p) => dot(p, axis)), from = Math.min(...at), to = Math.max(...at);
  return { from, to, mid: (from + to) / 2, size: to - from };
}

function everySecond(slots) {
  const out = slots.filter((_, i) => i % 2 === 0), back = slots.filter((_, i) => i % 2);
  return [...out, ...back.reverse()];
}

export function stringEnds({ table, size, start, live = () => true, free = () => true }) {
  const lines = tableLines(table), home = lines.findIndex((row) => row.includes(start));
  const open = (slot) => live(table.id, slot) && free(table.id, slot);
  if (home < 0 || !Number.isInteger(size) || size < 2 || !open(start)) return [];
  const [along] = axesOf(table), spots = table.modules.map(({ corners }) => reachOf(corners, along));
  const touching = (a, b) => Math.max(spots[a].from, spots[b].from) - Math.min(spots[a].to, spots[b].to) < MAX_GAP + EPS;
  const aligned = (a, b) => Math.abs(spots[a].mid - spots[b].mid) < spots[b].size / 3;
  const run = (row, from, step, count) => {
    const slots = [];
    for (let i = from; slots.length < count; i += step) {
      const slot = row[i];
      if (slot === undefined || !open(slot) || (slots.length && !touching(slots.at(-1), slot))) return null;
      slots.push(slot);
    }
    return slots;
  };
  const acrossRows = (rows, step) => {
    const blocks = [];
    let columns = null;
    for (const row of rows) {
      const cells = run(row, row.findIndex((slot) => aligned(slot, start)), step, size / rows.length);
      columns ||= cells;
      if (!cells?.every((slot, c) => aligned(slot, columns[c]))) return null;
      blocks.push(cells);
    }
    return blocks;
  };
  const closed = (step, count) => {
    const row = lines[home], at = row.indexOf(start) + step * count, next = row[at];
    return next === undefined || !open(next) || !touching(row[at - step], next);
  };

  const ends = new Map();
  const offer = (slots, wiring) => {
    if (slots && !ends.has(slots.at(-1))) ends.set(slots.at(-1), { slot: slots.at(-1), wiring, slots });
  };
  const runs = [1, -1].flatMap((step) => {
    const slots = run(lines[home], lines[home].indexOf(start), step, size);
    return slots ? [slots] : [];
  });
  for (const slots of runs) offer(slots, 'daisy');
  for (const slots of runs) offer(everySecond(slots), 'leapfrog');
  for (let count = 2; count <= lines.length; count++) {
    if (size % count) continue;
    const up = lines.slice(home, home + count), down = lines.slice(Math.max(0, home - count + 1), home + 1).reverse();
    const wide = size / count, steps = closed(-1, wide) && !closed(1, wide) ? [-1, 1] : [1, -1];
    const found = steps.flatMap((step) => [up, down].map((rows) => rows.length === count && acrossRows(rows, step)).filter(Boolean));
    for (const blocks of found) offer(blocks.flatMap((cells, i) => (i % 2 ? [...cells].reverse() : cells)), 'daisy');
    if (wide > 2 && count % 2) for (const blocks of found) offer(blocks.flatMap(everySecond), 'leapfrog');
  }
  return [...ends.values()];
}

export function stringPattern(strings, table) {
  if (!strings?.length) return null;
  const cells = new Map(tableLines(table).flatMap((row, r) => row.map((slot, c) => [slot, [r, c]])));
  if (strings.some(({ modules }) => modules.some(({ tableId, slot }) => tableId !== table.id || !cells.has(slot)))) return null;
  return strings.map(({ modules, reversed }) => ({ cells: modules.map(({ slot }) => cells.get(slot)), reversed: Boolean(reversed) }));
}

export function placePattern({ pattern, table, live = () => true, free = () => true }) {
  if (!pattern) return null;
  const lines = tableLines(table);
  const placed = pattern.map(({ cells, reversed }) => ({ slots: cells.map(([r, c]) => lines[r]?.[c]), reversed }));
  const open = (slot) => slot !== undefined && live(table.id, slot) && free(table.id, slot);
  return placed.every(({ slots }) => slots.every(open)) ? placed : null;
}

export function sameShape(a, b) {
  if (a.modules.length !== b.modules.length) return false;
  const inA = axesOf(a), inB = axesOf(b);
  const alike = (p, q) => inA.every((axis, i) => Math.abs(reachOf(p, axis).size - reachOf(q, inB[i]).size) < SAME_SIZE + EPS);
  if (!alike(a.corners, b.corners)) return false;
  const rowsA = tableLines(a), rowsB = tableLines(b);
  return rowsA.length === rowsB.length && rowsA.every((row, r) => row.length === rowsB[r].length
    && row.every((slot, c) => alike(a.modules[slot].corners, b.modules[rowsB[r][c]].corners)));
}
