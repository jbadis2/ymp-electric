/**
 * PV Layout — geodesy.
 *
 * - WGS84 longitude/latitude ↔ Web Mercator (the map tiles).
 * - ΕΓΣΑ87 / Greek Grid (EPSG:2100) ↔ WGS84: Transverse Mercator on GRS80
 *   (λ0 = 24°, k0 = 0.9996, E0 = 500 000 m) and the 3-parameter datum shift
 *   GGRS87 → WGS84 of EPSG:1272 (ΔX −199.87, ΔY 74.79, ΔZ 246.62 m).
 * - A local plane in metres around a point (Transverse Mercator with k0 = 1
 *   at that point): every length, area and panel position is computed there,
 *   so distances are true ground distances and y points to true north.
 *
 * Transverse Mercator uses Krüger's series to n⁴ (sub-millimetre within the
 * Greek zone). Pure functions, no DOM: runs in the browser and in Node.
 */

const D2R = Math.PI / 180;
const R2D = 180 / Math.PI;

export const WGS84 = { a: 6378137, f: 1 / 298.257223563 };
export const GRS80 = { a: 6378137, f: 1 / 298.257222101 };
export const EGSA87 = { lon0: 24, lat0: 0, k0: 0.9996, E0: 500000, N0: 0 };
/** GGRS87 → WGS84 geocentric translation, metres (EPSG:1272). */
export const EGSA_SHIFT = [-199.87, 74.79, 246.62];

/* ── Web Mercator ────────────────────────────────────────────────────── */
export const MERC_R = 6378137;
export const MERC_MAX = Math.PI * MERC_R;          // half the world width, metres

export function lonLatToMerc(lon, lat) {
  const la = Math.max(-85.05112878, Math.min(85.05112878, lat));
  return [MERC_R * lon * D2R, MERC_R * Math.log(Math.tan(Math.PI / 4 + (la * D2R) / 2))];
}
export function mercToLonLat(x, y) {
  return [(x / MERC_R) * R2D, (2 * Math.atan(Math.exp(y / MERC_R)) - Math.PI / 2) * R2D];
}

/* ── Transverse Mercator (Krüger series) ─────────────────────────────── */
function tmSeries(ell) {
  const n = ell.f / (2 - ell.f);
  const n2 = n * n, n3 = n2 * n, n4 = n3 * n;
  return {
    A: (ell.a / (1 + n)) * (1 + n2 / 4 + n4 / 64),
    e: (2 * Math.sqrt(n)) / (1 + n),
    alpha: [n / 2 - (2 * n2) / 3 + (5 * n3) / 16 + (41 * n4) / 180,
      (13 * n2) / 48 - (3 * n3) / 5 + (557 * n4) / 1440,
      (61 * n3) / 240 - (103 * n4) / 140,
      (49561 * n4) / 161280],
    beta: [n / 2 - (2 * n2) / 3 + (37 * n3) / 96 - n4 / 360,
      n2 / 48 + n3 / 15 - (437 * n4) / 1440,
      (17 * n3) / 480 - (37 * n4) / 840,
      (4397 * n4) / 161280],
    delta: [2 * n - (2 * n2) / 3 - 2 * n3 + (116 * n4) / 45,
      (7 * n2) / 3 - (8 * n3) / 5 - (227 * n4) / 45,
      (56 * n3) / 15 - (136 * n4) / 35,
      (4279 * n4) / 630],
  };
}
const SERIES = new Map();
const seriesFor = (ell) => {
  let s = SERIES.get(ell);
  if (!s) { s = tmSeries(ell); SERIES.set(ell, s); }
  return s;
};

/** (ξ, η) of a point on the unit-less conformal sphere → scaled by A later. */
function tmXiEta(s, lat, dlon) {
  const sinp = Math.sin(lat * D2R);
  const t = Math.sinh(Math.atanh(sinp) - s.e * Math.atanh(s.e * sinp));
  const xi1 = Math.atan2(t, Math.cos(dlon * D2R));
  const eta1 = Math.atanh(Math.sin(dlon * D2R) / Math.sqrt(1 + t * t));
  let xi = xi1, eta = eta1;
  for (let j = 1; j <= 4; j++) {
    xi += s.alpha[j - 1] * Math.sin(2 * j * xi1) * Math.cosh(2 * j * eta1);
    eta += s.alpha[j - 1] * Math.cos(2 * j * xi1) * Math.sinh(2 * j * eta1);
  }
  return [xi, eta];
}

/** Geographic (lon, lat in degrees) → projected (E, N) in metres. */
export function tmForward(ell, p, lon, lat) {
  const s = seriesFor(ell);
  const [xi, eta] = tmXiEta(s, lat, lon - p.lon0);
  const xi0 = p.lat0 ? tmXiEta(s, p.lat0, 0)[0] : 0;
  return [p.E0 + p.k0 * s.A * eta, p.N0 + p.k0 * s.A * (xi - xi0)];
}

/** Projected (E, N) in metres → geographic (lon, lat in degrees). */
export function tmInverse(ell, p, E, N) {
  const s = seriesFor(ell);
  const xi0 = p.lat0 ? tmXiEta(s, p.lat0, 0)[0] : 0;
  const xi = (N - p.N0) / (p.k0 * s.A) + xi0;
  const eta = (E - p.E0) / (p.k0 * s.A);
  let xi1 = xi, eta1 = eta;
  for (let j = 1; j <= 4; j++) {
    xi1 -= s.beta[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta);
    eta1 -= s.beta[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta);
  }
  const chi = Math.asin(Math.sin(xi1) / Math.cosh(eta1));
  let lat = chi;
  for (let j = 1; j <= 4; j++) lat += s.delta[j - 1] * Math.sin(2 * j * chi);
  const lon = p.lon0 + Math.atan2(Math.sinh(eta1), Math.cos(xi1)) * R2D;
  return [lon, lat * R2D];
}

/* ── datum shift through geocentric coordinates ──────────────────────── */
function toECEF(ell, lon, lat, h = 0) {
  const e2 = ell.f * (2 - ell.f);
  const sl = Math.sin(lat * D2R), cl = Math.cos(lat * D2R);
  const N = ell.a / Math.sqrt(1 - e2 * sl * sl);
  return [(N + h) * cl * Math.cos(lon * D2R), (N + h) * cl * Math.sin(lon * D2R), (N * (1 - e2) + h) * sl];
}
/** Geocentric → [lon, lat, height]. */
function fromECEF(ell, X, Y, Z) {
  const e2 = ell.f * (2 - ell.f);
  const p = Math.hypot(X, Y);
  const lon = Math.atan2(Y, X);
  let lat = Math.atan2(Z, p * (1 - e2));
  for (let i = 0; i < 6; i++) {
    const sl = Math.sin(lat);
    const N = ell.a / Math.sqrt(1 - e2 * sl * sl);
    const h = p / Math.cos(lat) - N;
    lat = Math.atan2(Z, p * (1 - (e2 * N) / (N + h)));
  }
  const sl = Math.sin(lat);
  return [lon * R2D, lat * R2D, p * Math.cos(lat) + Z * sl - ell.a * Math.sqrt(1 - e2 * sl * sl)];
}

/** ΕΓΣΑ87 (E, N) metres → WGS84 [lon, lat]. */
export function egsaToWgs(E, N) {
  const [lon, lat] = tmInverse(GRS80, EGSA87, E, N);
  const [X, Y, Z] = toECEF(GRS80, lon, lat);
  return fromECEF(WGS84, X + EGSA_SHIFT[0], Y + EGSA_SHIFT[1], Z + EGSA_SHIFT[2]).slice(0, 2);
}

/**
 * WGS84 [lon, lat] → ΕΓΣΑ87 [E, N] metres: the exact inverse of egsaToWgs. The point is taken
 * at height 0 of GGRS87, which stands some tens of metres off the WGS84 ellipsoid.
 * One pass is the rule of 23/12/2026, up to 3 mm off, kept for the layouts saved with it.
 */
export function wgsToEgsa(lon, lat, passes = 3) {
  let glon, glat, off, h = 0;
  for (let i = 0; i < passes; i++) {
    const [X, Y, Z] = toECEF(WGS84, lon, lat, h);
    [glon, glat, off] = fromECEF(GRS80, X - EGSA_SHIFT[0], Y - EGSA_SHIFT[1], Z - EGSA_SHIFT[2]);
    h -= off;
  }
  return tmForward(GRS80, EGSA87, glon, glat);
}

/** True when (E, N) lies in the ΕΓΣΑ87 extent of Greece (with a margin). */
export const isEgsaRange = (E, N) => E > 50000 && E < 1150000 && N > 3550000 && N < 4650000;
/** True when (lon, lat) is inside the extent of Greece (with a margin). */
export const isGreeceLonLat = (lon, lat) => lon > 18.5 && lon < 30.5 && lat > 33.5 && lat < 42.5;

/* ── local plane in metres ───────────────────────────────────────────── */
/**
 * Local plane around (lon0, lat0): x east, y true north, metres, scale 1 at
 * the origin (error < 10⁻⁷ within a few km).
 */
export function localFrame(lon0, lat0) {
  const p = { lon0, lat0, k0: 1, E0: 0, N0: 0 };
  return {
    lon0, lat0,
    toLocal: (lon, lat) => tmForward(WGS84, p, lon, lat),
    toLonLat: (x, y) => tmInverse(WGS84, p, x, y),
  };
}

/**
 * The plane a layout is filled in. In Greece it is the ΕΓΣΑ87 grid itself, moved to a
 * whole metre near the origin: rows run along the axes of the topographic drawing and a
 * panel has its exact size in CAD. Grid north is within about 2° of true north.
 * Elsewhere it is the local plane. `passes`: see wgsToEgsa.
 */
export function planFrame(lon0, lat0, passes = 3) {
  if (!isGreeceLonLat(lon0, lat0)) return localFrame(lon0, lat0);
  const [E0, N0] = wgsToEgsa(lon0, lat0, passes).map(Math.round);
  return {
    lon0, lat0,
    toLocal: (lon, lat) => { const [E, N] = wgsToEgsa(lon, lat, passes); return [E - E0, N - N0]; },
    toLonLat: (x, y) => egsaToWgs(E0 + x, N0 + y),
  };
}

/**
 * Land area of a lon/lat ring, m². In Greece it is measured on the ΕΓΣΑ87 grid, as
 * topographic drawings and the cadastre state it (the grid is up to 0.08% smaller
 * than the ground near 24° E); elsewhere on the local plane.
 */
export function landArea(ring) {
  if (ring.length < 3) return 0;
  const plane = ring.every(([lon, lat]) => isGreeceLonLat(lon, lat)) ? wgsToEgsa : localFrame(...ring[0]).toLocal;
  const pts = ring.map(([lon, lat]) => plane(lon, lat));
  const [x0, y0] = pts[0];
  let s = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    s += (pts[i][0] - x0) * (pts[i + 1][1] - y0) - (pts[i + 1][0] - x0) * (pts[i][1] - y0);
  }
  return Math.abs(s) / 2;
}
