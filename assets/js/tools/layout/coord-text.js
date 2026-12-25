/**
 * PV Layout — coordinates typed or pasted as text (pure): one point for the search, a list of corners for a plot.
 *
 * Read: ΕΓΣΑ87 and HTRS07 (E N or N E), WGS84 (lat, lon as Google Maps copies it, or lon, lat), degrees minutes
 * seconds, decimal points or commas, separated by spaces, commas, semicolons or tabs, with a number or name
 * before them, a height or a note after them, and labels ("X=… Y=…").
 * The columns, their order and the system are chosen once for the whole list, and a line that does not agree
 * with them is reported, never read in another way: a corner number can look like a longitude.
 */
import { isGreeceLonLat } from './geo.js?v=__BUILD__';
import { GRIDS, declaredSystem, inGrid } from './systems.js?v=__BUILD__';

const DMS = /([NSEW])?\s*([-+]?\d+(?:[.,]\d+)?)\s*[°º]\s*(?:(\d+(?:[.,]\d+)?)\s*['’′]\s*)?(?:(\d+(?:[.,]\d+)?)\s*(?:["”″]|''|’’)?\s*)?([NSEW])?/gi;
const value = (s) => Number(s.replace(',', '.'));
const sexagesimal = (d, m = 0, s = 0) => (d < 0 || Object.is(d, -0) ? -1 : 1) * (Math.abs(d) + m / 60 + s / 3600);

/** "38.1234" | "38,1234" | "38°07'24.2\"N" | "38 07 24.2" → degrees, or NaN. */
export function parseAngle(raw) {
  const s = String(raw).trim().replace(/[−–]/g, '-');
  const sign = /^[SW]|[SW]$/i.test(s) ? -1 : 1;
  const parts = s.replace(/[NSEW]/gi, '').trim().split(/[°º'"’”′″\s]+/).filter(Boolean).map(value);
  if (!parts.length || parts.length > 3 || !parts.every(Number.isFinite)) return NaN;
  return sign * sexagesimal(...parts);
}

/** A line → its columns: numbers, NaN for a word or a number that cannot be read in one way only. */
export function columns(line) {
  let s = String(line).replace(/[−–]/g, '-').replace(/\u00a0/g, ' ').trim();
  if (/[°º]/.test(s)) {
    const first = /^\s*[NSEW]/i.test(s);           // the letter stands before the degrees, or after them
    return [...s.matchAll(DMS)].map(([, before, d, m, sec, after]) => {
      const v = sexagesimal(value(d), m ? value(m) : 0, sec ? value(sec) : 0);
      return /[SW]/i.test((first ? before : after) || '') ? -v : v;
    });
  }
  // "38 07 24.2, 23 45 12.5"
  const halves = s.split(/\s*[,;]\s+|;/).map((h) => h.trim().split(/\s+/));
  if (halves.length === 2 && halves[0].length > 1 && halves[0].length === halves[1].length
    && halves.every((h) => h.length < 4 && /^[-+]?\d{1,3}$/.test(h[0]) && h.slice(1).every((p) => value(p.replace(/[NSEW]$/i, '')) < 60))) return halves.map((h) => parseAngle(h.join(' ')));
  s = s.replace(/^(\d+)\s*[:.)]\s+/, '$1 ')                                    // "1. …" "1) …"
    .replace(/(^|[\s,;(])\p{L}{1,12}\d{0,4}\s*[=:]\s*/gu, '$1 ')              // "X=…" "K1: …"
    .replace(/[()[\]]/g, ' ');
  const cut = /[;\t]/.test(s);
  let words = s.split(/[;\t\s]+/).map((w) => w.replace(/^,+|,+$/g, '')).filter(Boolean);
  // "E 397100.12 N 4335100.45"
  const letters = words.filter((w, i) => /^[ENXYΕΝΧΥφλ]$/i.test(w) && /^[-+]?\d/.test(words[i + 1] || ''));
  if (letters.length === 2) words = words.filter((w) => !letters.includes(w));
  // "38 07 24.2 23 45 12.5"
  if (words.length === 6 && [0, 3].every((k) => /^[-+]?\d{1,3}$/.test(words[k]) && /^\d{1,2}$/.test(words[k + 1]) && value(words[k + 1]) < 60 && value(words[k + 2]) < 60)) {
    return [words.slice(0, 3), words.slice(3)].map((h) => parseAngle(h.join(' ')));
  }
  const dots = words.some((w) => /\d\.\d/.test(w));
  return words.flatMap((w) => {
    if (/^[-+]?\d{1,3}(\.\d{3})+,\d+$/.test(w) || /^[-+]?\d{1,3}(,\d{3})+\.\d+$/.test(w) || /^\d{1,3}(,\d{3}){2,}$/.test(w)) return [NaN];   // thousands
    const parts = w.split(',');
    return parts.length === 1 || (parts.length === 2 && !dots && (cut || words.length > 1)) ? [number(w)] : parts.map(number);
  });
}
function number(w) {
  const m = /^([-+]?\d+(?:[.,]\d*)?)([NSEW]|m|μ)?$/i.exec(w);
  return m ? value(m[1]) * (/[SW]/i.test(m[2] || '') ? -1 : 1) : NaN;
}

// what a pair of neighbouring columns can be: [system, true when the first is the longitude / easting]
const KINDS = ['wgs', 'egsa', 'tm07'].flatMap((sys) => [[sys, false], [sys, true]]);
const lands = ([sys, xFirst], a, b) => {
  const [x, y] = xFirst ? [a, b] : [b, a];
  return sys === 'wgs' ? isGreeceLonLat(x, y) : inGrid(sys, x, y);
};
const world = (lat, lon) => Math.abs(lat) <= 85 && Math.abs(lon) <= 180;

/** The columns, the order and the system that fit most lines: { at, kind, ok(a, b) } or null. */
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
  // elsewhere on the earth: latitude, longitude, and at most a number and a height with them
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

/** One point from text: { lon, lat, sys } or null. */
export function parsePoint(line) {
  const row = columns(line), how = pairs(row) ? agree([row]) : null;
  return how && pointOf(how, row);
}

/**
 * Several points, one per line. Blank lines and headings before the first point are skipped.
 * @returns {{ points: [{ lon, lat, sys }], broken: [{ n, text }] lines with digits that were not read, sys, by (systems.js) }}
 */
export function parsePointList(text) {
  const lines = String(text).split(/\r?\n/).map((l) => l.trim());
  const rows = lines.map((l) => (l ? columns(l) : []));
  const how = agree(rows.filter(pairs));
  // ΕΓΣΑ87 and UTM have the same numbers: a heading can tell them apart
  const said = how?.kind[0] === 'egsa' ? declaredSystem(text).sys : null;
  if (/^utm/.test(said || '')) how.kind = [said, how.kind[1]];
  const points = [], broken = [];
  lines.forEach((l, i) => {
    const p = how && pointOf(how, rows[i]);
    if (p) points.push(p);
    // a heading may have small numbers ("ΕΓΣΑ87 (EPSG:2100)"), not something like a coordinate
    else if (/\d/.test(l) && (points.length || /(^|[\s;,(=:])[-+]?(\d{5,}|\d+[.,°]\d*)/.test(l))) broken.push({ n: i + 1, text: l });
  });
  // a closed ring repeats the first point at the end
  if (points.length > 3) {
    const f = points[0], e = points[points.length - 1];
    if (Math.abs(f.lon - e.lon) < 1e-9 && Math.abs(f.lat - e.lat) < 1e-9) points.pop();
  }
  return { points, broken, sys: how?.kind[0] ?? null, by: said ? 'text' : how?.kind[0] === 'egsa' ? 'assumed' : 'numbers' };
}
