import { isGreeceLonLat } from './geo.js?v=__BUILD__';
import { GRIDS, declaredSystem, inGrid } from './systems.js?v=__BUILD__';

const value = (s) => Number(s.replace(',', '.'));
const sexagesimal = (d, m = 0, s = 0) => (d < 0 || Object.is(d, -0) ? -1 : 1) * (Math.abs(d) + m / 60 + s / 3600);

const tidy = (raw) => String(raw).replace(/[−–‐‑‒—]/g, '-').replace(/[΄´`‘’′ʹ]/g, "'").replace(/[“”„″]/g, '"').replace(/''/g, '"').replace(/[\u00a0\u2000-\u200a\u202f]/g, ' ').trim();

function marked(s) {
  const heads = [...s.matchAll(/(?:([NSEW])\s*)?([-+]?\d+(?:[.,]\d+)?)\s*[°º]/gi)];
  const first = Boolean(heads[0]?.[1]);
  return heads.map((h, i) => {
    let rest = s.slice(h.index + h[0].length, heads[i + 1]?.index);
    const take = (mark) => {
      const m = new RegExp(`^\\s*(\\d+(?:[.,]\\d+)?)\\s*(${mark}|(?=[\\s,;NSEW]|$))`, 'i').exec(rest);
      if (!m || (!m[2] && value(m[1]) >= 60)) return null;
      rest = rest.slice(m[0].length);
      return value(m[1]);
    };
    const whole = (raw) => !/[.,]/.test(raw);
    let m = 0, sec = 0;
    if (whole(h[2])) {
      const before = rest, taken = take("'");
      m = taken ?? 0;
      if (taken === null || Number.isInteger(taken)) sec = take('"') ?? 0;
      if (taken !== null && /^\s*"/.test(rest)) { rest = before; m = 0; sec = take('"') ?? 0; }
    }
    if (m >= 60 || sec >= 60 || (i + 1 < heads.length && /\d/.test(rest))) return NaN;
    const v = sexagesimal(value(h[2]), m, sec), after = /^[\s,;]*([NSEW])(?![\p{L}\d])/iu.exec(rest)?.[1];
    return /[SW]/i.test((first ? h[1] : after) || '') ? -v : v;
  });
}

function unmarked(s) {
  const words = s.replace(/([NSEW])(?=\s*[-+]?\d)|(?<=\d\s*)[NSEW](?=[\s,;]|$)/gi, ' ').split(/[;\s]+/).map((w) => w.replace(/^,+|,+$/g, '')).filter(Boolean);
  const degree = (w) => /^\d{1,2}$/.test(w || ''), minute = (w, part) => (part ? /^\d{1,2}[.,]\d+$/ : /^\d{1,2}$/).test(w || '') && value(w) < 60;
  const second = (w) => /^\d{1,2}(?:[.,]\d+)?$/.test(w || '') && value(w) < 60;
  for (const size of [3, 2]) {
    for (const from of [0, 1]) {
      if (words.length < from + 2 * size || words.length > from + 2 * size + 1) continue;
      const halves = [words.slice(from, from + size), words.slice(from + size, from + 2 * size)];
      if (!halves.every((h) => degree(h[0]) && minute(h[1], size === 2) && (size === 2 || second(h[2])))) continue;
      const [a, b] = halves.map((h) => sexagesimal(...h.map(value)));
      if (isGreeceLonLat(a, b) || isGreeceLonLat(b, a)) return [a, b];
    }
  }
  return null;
}

export function parseAngle(raw) {
  const s = tidy(raw);
  const sign = /^[SW]|[SW]$/i.test(s) ? -1 : 1;
  const parts = s.replace(/[NSEW]/gi, '').trim().split(/[°º'"’”′″\s]+/).filter(Boolean).map(value);
  if (!parts.length || parts.length > 3 || !parts.every(Number.isFinite)) return NaN;
  return sign * sexagesimal(...parts);
}

export function columns(line) {
  let s = tidy(line);
  if (/[°º]/.test(s)) return marked(s);
  const plain = unmarked(s);
  if (plain) return plain;
  const halves = s.split(/\s*[,;]\s+|;/).map((h) => h.trim().split(/\s+/));
  if (halves.length === 2 && halves[0].length > 1 && halves[0].length === halves[1].length
    && halves.every((h) => h.length < 4 && /^[-+]?\d{1,3}$/.test(h[0]) && h.slice(1).every((p) => value(p.replace(/[NSEW]$/i, '')) < 60))) return halves.map((h) => parseAngle(h.join(' ')));
  s = s.replace(/^(\d+)\s*[:.)]\s+/, '$1 ')
    .replace(/(^|[\s,;(])\p{L}{1,12}\d{0,4}\s*[=:]\s*/gu, '$1 ')
    .replace(/[()[\]]/g, ' ');
  const cut = /[;\t]/.test(s);
  let words = s.split(/[;\t\s]+/).map((w) => w.replace(/^,+|,+$/g, '')).filter(Boolean);
  const letters = words.filter((w, i) => /^[ENXYΕΝΧΥφλ]$/i.test(w) && /^[-+]?\d/.test(words[i + 1] || ''));
  if (letters.length === 2) words = words.filter((w) => !letters.includes(w));
  if (words.length === 6 && [0, 3].every((k) => /^[-+]?\d{1,3}$/.test(words[k]) && /^\d{1,2}$/.test(words[k + 1]) && value(words[k + 1]) < 60 && value(words[k + 2]) < 60)) {
    return [words.slice(0, 3), words.slice(3)].map((h) => parseAngle(h.join(' ')));
  }
  const dots = words.some((w) => /\d\.\d/.test(w));
  return words.flatMap((w) => {
    if (/^[-+]?\d{1,3}(\.\d{3})+,\d+$/.test(w) || /^[-+]?\d{1,3}(,\d{3})+\.\d+$/.test(w) || /^\d{1,3}(,\d{3}){2,}$/.test(w)) return [NaN];
    const parts = w.split(',');
    return parts.length === 1 || (parts.length === 2 && !dots && (cut || words.length > 1)) ? [number(w)] : parts.map(number);
  });
}
function number(w) {
  const m = /^([-+]?\d+(?:[.,]\d*)?)([NSEW]|m|μ)?$/i.exec(w);
  return m ? value(m[1]) * (/[SW]/i.test(m[2] || '') ? -1 : 1) : NaN;
}

const KINDS = ['wgs', 'egsa', 'tm07'].flatMap((sys) => [[sys, false], [sys, true]]);
const lands = ([sys, xFirst], a, b) => {
  const [x, y] = xFirst ? [a, b] : [b, a];
  return sys === 'wgs' ? isGreeceLonLat(x, y) : inGrid(sys, x, y);
};
const world = (lat, lon) => Math.abs(lat) <= 85 && Math.abs(lon) <= 180;

function agree(rows) {
  const width = Math.max(0, ...rows.map((r) => r.length));
  const column = (c) => rows.map((r) => r[c]).filter((v) => v !== undefined);
  const counting = Array.from({ length: width }, (_, c) => {
    const v = column(c);
    return v.length > 1 && v.every(Number.isInteger) && v.filter((x, i) => i && x === v[i - 1] + 1).length >= (v.length - 1) * 0.7;
  });
  let best = null;
  for (let at = 0; at + 1 < width; at++) {
    for (const kind of KINDS) {
      const hits = rows.filter((r) => lands(kind, r[at], r[at + 1]));
      if (!hits.length) continue;
      const whole = hits.filter((r) => Number.isInteger(r[at]) !== Number.isInteger(r[at + 1])).length / hits.length;
      const score = [hits.length, counting[at] || counting[at + 1] ? 0 : 1, -whole];
      const d = best ? score.map((v, i) => v - best.score[i]).find(Boolean) || 0 : 1;
      if (d > 0) best = { at, kind, score, ok: (a, b) => lands(kind, a, b) };
    }
  }
  if (best) return best;
  if (!rows.length || rows.some((r) => r.filter(Number.isFinite).length > 4 || r.every((v) => !Number.isFinite(v) || Number.isInteger(v)))) return null;
  const at = [...Array(width).keys()].find((c) => !counting[c] && c + 1 < width && rows.every((r) => world(r[c], r[c + 1])));
  return at === undefined ? null : { at, kind: ['wgs', false], ok: world };
}

const pointOf = ({ at, kind: [sys, xFirst], ok }, row) => {
  const a = row[at], b = row[at + 1];
  if (!Number.isFinite(a) || !Number.isFinite(b) || !ok(a, b)) return null;
  const [x, y] = xFirst ? [a, b] : [b, a];
  const [lon, lat] = sys === 'wgs' ? [x, y] : GRIDS[sys].toWgs(x, y);
  return { lon, lat, sys };
};
const pairs = (row) => row.filter(Number.isFinite).length > 1;

export function parsePoint(line) {
  const row = columns(line), how = pairs(row) ? agree([row]) : null;
  return how && pointOf(how, row);
}

const samePoint = (p, q) => Math.abs(p.lon - q.lon) < 1e-9 && Math.abs(p.lat - q.lat) < 1e-9;

function otherColumns(how, rows) {
  const read = rows.filter((r) => pointOf(how, r)), width = Math.max(0, ...read.map((r) => r.length));
  const other = [...Array(width).keys()].find((c) => Math.abs(c - how.at) > 1 && read.length > 1
    && read.filter((r) => pointOf({ ...how, at: c }, r)).length * 2 >= read.length);
  if (other === undefined) return null;
  const starts = [how.at, other].sort((a, b) => a - b), found = [[], []];
  for (const [n, row] of rows.entries()) {
    for (const [k, at] of starts.entries()) {
      if (row[at] === undefined && row[at + 1] === undefined) continue;
      const p = pointOf({ ...how, at }, row);
      if (!p) return { n };
      found[k].push({ ...p, n, id: k && at - 1 < starts[0] + 2 ? NaN : row[at - 1] });
    }
  }
  const [left, right] = found, all = [...left, ...right], plain = (list) => list.map(({ lon, lat, sys }) => ({ lon, lat, sys }));
  if (right.every((p) => left.some((q) => samePoint(p, q)))) return { points: plain(left) };
  if (all.every((p) => Number.isInteger(p.id)) && new Set(all.map((p) => p.id)).size === all.length) return { points: plain(all.sort((a, b) => a.id - b.id)) };
  if (left.length === right.length && right.slice(0, -1).every((p, i) => samePoint(p, left[i + 1]))) return { points: plain([...left, right.at(-1)]) };
  return { n: right[0].n };
}

function ringsOf(points) {
  const rings = [];
  let from = 0;
  for (let i = 1; i < points.length; i++) {
    if (i - from < 3 || !samePoint(points[i], points[from])) continue;
    rings.push(points.slice(from, i));
    from = ++i;
  }
  const rest = points.slice(from);
  if (rest.length > 2) rings.push(rest);
  return rings.length > 1 && (!rest.length || rest.length > 2) ? rings : null;
}

export function parsePointList(text) {
  const lines = String(text).split(/\r?\n/).map((l) => l.trim());
  const rows = lines.map((l) => (l ? columns(l) : []));
  const how = agree(rows.filter(pairs));
  const named = how?.kind[0] === 'egsa' ? declaredSystem(text) : null, said = named?.sys;
  if (/^utm/.test(said || '')) how.kind = [said, how.kind[1]];
  let points = [];
  const broken = [];
  lines.forEach((l, i) => {
    const p = how && pointOf(how, rows[i]);
    if (p) points.push(p);
    else if (/\d/.test(l) && (points.length || /(^|[\s;,(=:])[-+]?(\d{5,}|\d+[.,°]\d*)/.test(l))) broken.push({ n: i + 1, text: l });
  });
  const more = how && !broken.length ? otherColumns(how, rows) : null;
  if (more?.points) points = more.points;
  else if (more) broken.push({ n: more.n + 1, text: lines[more.n] });
  const rings = broken.length ? null : ringsOf(points);
  if (rings) points = rings.flat();
  else if (points.length > 3) {
    const f = points[0], e = points[points.length - 1];
    if (samePoint(f, e)) points.pop();
  }
  return { points, ...(rings && { rings }), ...(named?.also.length && { also: named.also }), broken, sys: how?.kind[0] ?? null, by: said ? 'text' : how?.kind[0] === 'egsa' ? 'assumed' : 'numbers' };
}
