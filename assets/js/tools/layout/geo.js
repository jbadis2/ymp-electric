const D2R = Math.PI / 180;
const R2D = 180 / Math.PI;

export const WGS84 = { a: 6378137, f: 1 / 298.257223563 };
export const GRS80 = { a: 6378137, f: 1 / 298.257222101 };
export const EGSA87 = { lon0: 24, lat0: 0, k0: 0.9996, E0: 500000, N0: 0 };
export const EGSA_SHIFT = [-199.87, 74.79, 246.62];

export const MERC_R = 6378137;
export const MERC_MAX = Math.PI * MERC_R;

export function lonLatToMerc(lon, lat) {
  const la = Math.max(-85.05112878, Math.min(85.05112878, lat));
  return [MERC_R * lon * D2R, MERC_R * Math.log(Math.tan(Math.PI / 4 + (la * D2R) / 2))];
}
export function mercToLonLat(x, y) {
  return [(x / MERC_R) * R2D, (2 * Math.atan(Math.exp(y / MERC_R)) - Math.PI / 2) * R2D];
}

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

export function tmForward(ell, p, lon, lat) {
  const s = seriesFor(ell);
  const [xi, eta] = tmXiEta(s, lat, lon - p.lon0);
  const xi0 = p.lat0 ? tmXiEta(s, p.lat0, 0)[0] : 0;
  return [p.E0 + p.k0 * s.A * eta, p.N0 + p.k0 * s.A * (xi - xi0)];
}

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

function toECEF(ell, lon, lat, h = 0) {
  const e2 = ell.f * (2 - ell.f);
  const sl = Math.sin(lat * D2R), cl = Math.cos(lat * D2R);
  const N = ell.a / Math.sqrt(1 - e2 * sl * sl);
  return [(N + h) * cl * Math.cos(lon * D2R), (N + h) * cl * Math.sin(lon * D2R), (N * (1 - e2) + h) * sl];
}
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

export function egsaToWgs(E, N) {
  const [lon, lat] = tmInverse(GRS80, EGSA87, E, N);
  const [X, Y, Z] = toECEF(GRS80, lon, lat);
  return fromECEF(WGS84, X + EGSA_SHIFT[0], Y + EGSA_SHIFT[1], Z + EGSA_SHIFT[2]).slice(0, 2);
}

export function wgsToEgsa(lon, lat, passes = 3) {
  let glon, glat, off, h = 0;
  for (let i = 0; i < passes; i++) {
    const [X, Y, Z] = toECEF(WGS84, lon, lat, h);
    [glon, glat, off] = fromECEF(GRS80, X - EGSA_SHIFT[0], Y - EGSA_SHIFT[1], Z - EGSA_SHIFT[2]);
    h -= off;
  }
  return tmForward(GRS80, EGSA87, glon, glat);
}

export const isGreeceLonLat = (lon, lat) => lon > 18.5 && lon < 30.5 && lat > 33.5 && lat < 42.5;

export function localFrame(lon0, lat0) {
  const p = { lon0, lat0, k0: 1, E0: 0, N0: 0 };
  return {
    lon0, lat0,
    toLocal: (lon, lat) => tmForward(WGS84, p, lon, lat),
    toLonLat: (x, y) => tmInverse(WGS84, p, x, y),
  };
}

export function planFrame(lon0, lat0, passes = 3) {
  if (!isGreeceLonLat(lon0, lat0)) return localFrame(lon0, lat0);
  const [E0, N0] = wgsToEgsa(lon0, lat0, passes).map(Math.round);
  return {
    lon0, lat0,
    toLocal: (lon, lat) => { const [E, N] = wgsToEgsa(lon, lat, passes); return [E - E0, N - N0]; },
    toLonLat: (x, y) => egsaToWgs(E0 + x, N0 + y),
  };
}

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
