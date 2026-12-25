/**
 * PV Layout — the coordinate system of an imported drawing or file (pure).
 *
 * 'egsa' ΕΓΣΑ87, 'tm07' HTRS07 / TM07, 'utm34' and 'utm35' UTM on WGS84, 'merc' Web Mercator, 'wgs' longitude
 * and latitude. ETRS89, which HTRS07 stands on, is taken as WGS84.
 *
 * The northings of HTRS07 (about 2 000 km less) and of Web Mercator tell them apart. ΕΓΣΑ87 and UTM have the
 * same range of numbers in Greece, so only what the file says can separate them; without that it is read
 * as ΕΓΣΑ87 and marked 'assumed'.
 */
import { GRS80, WGS84, egsaToWgs, isGreeceLonLat, lonLatToMerc, mercToLonLat, tmForward, tmInverse, wgsToEgsa } from './geo.js?v=__BUILD__';

const tm = (ell, lon0, N0, box) => {
  const p = { lon0, lat0: 0, k0: 0.9996, E0: 500000, N0 };
  return { toWgs: (E, N) => tmInverse(ell, p, E, N), fromWgs: (lon, lat) => tmForward(ell, p, lon, lat), box };
};
/** toWgs(E, N) → [lon, lat], fromWgs(lon, lat) → [E, N]; `box` [E0, N0, E1, N1]: where Greece lies in the grid, with a margin. */
export const GRIDS = {
  egsa: { toWgs: egsaToWgs, fromWgs: (lon, lat) => wgsToEgsa(lon, lat), box: [50000, 3700000, 1100000, 4750000] },
  tm07: tm(GRS80, 24, -2000000, [50000, 1700000, 1100000, 2750000]),
  utm34: tm(WGS84, 21, 0, [50000, 3700000, 1200000, 4750000]),
  utm35: tm(WGS84, 27, 0, [-200000, 3700000, 900000, 4750000]),
  merc: { toWgs: mercToLonLat, fromWgs: lonLatToMerc, box: [2000000, 3900000, 3500000, 5300000] },
};
/** The systems the user can choose from. */
export const CHOICES = ['egsa', 'tm07', 'utm34', 'utm35'];
export const isSystem = (sys) => sys === 'wgs' || Object.hasOwn(GRIDS, sys);

export const inGrid = (sys, x, y) => {
  const [x0, y0, x1, y1] = GRIDS[sys].box;
  return x > x0 && x < x1 && y > y0 && y < y1;
};
/** Longitude and latitude in Greece or next to it. */
export const nearGreece = (lon, lat) => lon > 18 && lon < 35 && lat > 33 && lat < 43.5;
/** True when a point of the grid is in Greece: the numbers permit this system. */
export const permits = (sys, x, y) => inGrid(sys, x, y) && isGreeceLonLat(...GRIDS[sys].toWgs(x, y));

/** What a text says about the system: { sys } when it names one, `also` the names that leave a doubt. */
export function declaredSystem(text) {
  const s = String(text).toUpperCase(), found = new Set();
  if (/[ΕE]\W?[ΓG]\W?[ΣS]\W?[ΑA]\W{0,3}(19)?87|GGRS\W?(19)?87|GREEK\W?GRID|EPSG\D{0,8}2100(?!\d)/.test(s)) found.add('egsa');
  for (const [, zone] of s.matchAll(/EPSG\D{0,8}(?:326|258)(34|35)(?!\d)/g)) found.add(`utm${zone}`);
  const ed50 = /ED\W?50(?!\d)|EUROPEAN DATUM/.test(s);
  for (const m of s.matchAll(/UTM/g)) {
    const near = /(?<!\d)(34|35)(?!\d)/.exec(s.slice(m.index + 3, m.index + 27)) || /(?:ZONE|ΖΩΝΗ|ΖΏΝΗ)\W*(34|35)\W*$/.exec(s.slice(Math.max(0, m.index - 16), m.index));
    found.add(ed50 ? 'ed50' : near ? `utm${near[1]}` : 'utm');
  }
  if (found.size > 1) found.delete('utm');
  const [only] = found;
  if (found.size === 1 && GRIDS[only]) return { sys: only, also: [] };
  found.delete('egsa');
  return { sys: null, also: [...found] };
}

/** An EPSG code or a name of a GeoJSON `crs` → a system, or null when it is not one of ours. */
export function systemOfCrs(name) {
  const s = String(name).toUpperCase();
  if (/CRS:?84|EPSG:+(4326|4258|4979)$/.test(s)) return 'wgs';
  if (/EPSG:+(3857|900913|102100|3785)$/.test(s)) return 'merc';
  return declaredSystem(s).sys;
}

/**
 * The system of a set of coordinates. `xy` [x, y, …] one or more points of every object, `unit` metres per
 * unit as the file states it, `sure` a system stated by the file itself, `text` the texts of the drawing.
 * @returns {{ sys, scale, by: 'file' | 'text' | 'numbers' | 'assumed', also: string[] }
 *   | { error: 'swap' | 'units' | 'cutoff' | 'merc' | 'local' }}
 */
export function readSystem({ xy, unit = 1, sure = null, text = '' }) {
  const total = xy.length / 2;
  const count = (test) => { let n = 0; for (let i = 0; i < xy.length; i += 2) if (test(xy[i], xy[i + 1])) n++; return n; };
  const enough = (n) => n >= 1 && (n >= total * 0.2 || n >= 10);
  const said = declaredSystem(text);
  const tries = [...new Set([sure, said.sys, ...CHOICES])].filter((sys) => GRIDS[sys]);
  for (const sys of tries) {
    const counts = [...new Set([unit, 1])].map((k) => ({ k, n: count((x, y) => inGrid(sys, x * k, y * k)) }));
    const { k, n } = counts.reduce((a, b) => (b.n > a.n ? b : a));
    if (!enough(n)) continue;
    let sx = 0, sy = 0;
    for (let i = 0; i < xy.length; i += 2) if (inGrid(sys, xy[i] * k, xy[i + 1] * k)) { sx += xy[i] * k; sy += xy[i + 1] * k; }
    if (sys !== 'egsa' && !permits(sys, sx / n, sy / n)) continue;
    const by = sys === sure ? 'file' : sys === said.sys ? 'text' : sys === 'tm07' ? 'numbers' : 'assumed';
    const others = [sure, said.sys, ...said.also].filter((other) => other && other !== sys);
    return { sys, scale: k, by, also: by === 'file' ? [] : [...new Set(others)] };
  }
  const most = (test) => count(test) >= Math.max(1, total * 0.5);
  if (most(nearGreece)) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < xy.length; i += 2) {
      if (!nearGreece(xy[i], xy[i + 1])) continue;
      x0 = Math.min(x0, xy[i]); x1 = Math.max(x1, xy[i]); y0 = Math.min(y0, xy[i + 1]); y1 = Math.max(y1, xy[i + 1]);
    }
    if (x1 - x0 <= 2 && y1 - y0 <= 2) return { sys: 'wgs', scale: 1, by: 'numbers', also: [] };
    return { error: 'local' };
  }
  const grid = (k, turned) => (x, y) => ['egsa', 'tm07'].some((sys) => (turned ? inGrid(sys, y * k, x * k) : inGrid(sys, x * k, y * k)));
  if (most(grid(unit, true)) || most(grid(1, true))) return { error: 'swap' };
  if (most((x, y) => isGreeceLonLat(y, x))) return { error: 'swap' };
  if (most(grid(0.001)) || most(grid(0.01))) return { error: 'units' };
  if (most((x, y) => inGrid('merc', x, y))) return { error: 'merc' };
  if (most((x, y) => x > 100000 && x < 1000000 && y > 1000 && y < 1000000)) return { error: 'cutoff' };
  return { error: 'local' };
}

/**
 * A smooth map (x, y) → [a, b] over a box [x0, y0, x1, y1] as a polynomial of the fifth degree: about ten times
 * faster than a projection, and used only when it matches it to 2e-11 (two microns) on a check grid.
 * Otherwise the map itself is returned.
 */
export function fastMap(fn, box, limit = Infinity) {
  const [x0, y0, x1, y1] = box;
  const xc = (x0 + x1) / 2, yc = (y0 + y1) / 2, S = Math.max(x1 - x0, y1 - y0) / 2;
  if (!(S > 0) || S > limit) return fn;
  const [a0, b0] = fn(xc, yc);                  // the fit works on differences from the centre
  const D = 5, K = ((D + 1) * (D + 2)) / 2;
  const terms = (u, v) => { const out = []; for (let i = 0; i <= D; i++) for (let j = 0; j <= D - i; j++) out.push(u ** i * v ** j); return out; };
  const A = Array.from({ length: K }, () => new Float64Array(K + 2));
  const node = (i) => Math.cos((Math.PI * (i + 0.5)) / 9);
  for (let i = 0; i < 9; i++) {
    for (let j = 0; j < 9; j++) {
      const u = node(i), v = node(j), t = terms(u, v), [a, b] = fn(xc + u * S, yc + v * S);
      for (let r = 0; r < K; r++) {
        for (let c = 0; c < K; c++) A[r][c] += t[r] * t[c];
        A[r][K] += t[r] * (a - a0); A[r][K + 1] += t[r] * (b - b0);
      }
    }
  }
  for (let c = 0; c < K; c++) {                 // Gauss–Jordan with partial pivoting
    let p = c;
    for (let r = c + 1; r < K; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    const d = A[c][c];
    if (!d) return fn;
    for (let b = c; b < K + 2; b++) A[c][b] /= d;
    for (let r = 0; r < K; r++) {
      if (r === c || !A[r][c]) continue;
      const f = A[r][c];
      for (let b = c; b < K + 2; b++) A[r][b] -= f * A[c][b];
    }
  }
  const ca = A.map((row) => row[K]), cb = A.map((row) => row[K + 1]);
  const fit = (x, y) => {
    const u = (x - xc) / S, v = (y - yc) / S;
    let a = 0, b = 0;
    for (let i = D, end = K; i >= 0; i--) {     // Horner in u over Horner in v
      let pa = 0, pb = 0;
      const start = end - (D - i + 1);
      for (let q = end - 1; q >= start; q--) { pa = pa * v + ca[q]; pb = pb * v + cb[q]; }
      a = a * u + pa; b = b * u + pb;
      end = start;
    }
    return [a0 + a, b0 + b];
  };
  for (let i = 0; i <= 10; i++) {
    for (let j = 0; j <= 10; j++) {
      const x = xc + (i / 5 - 1) * S, y = yc + (j / 5 - 1) * S, [a, b] = fn(x, y), [c, d] = fit(x, y);
      if (Math.abs(a - c) > 2e-11 || Math.abs(b - d) > 2e-11) return fn;
    }
  }
  return fit;
}
