import { lonLatToMerc, MERC_MAX } from './geo.js?v=__BUILD__';

// The same Esri World Imagery tiles as the 2D map, draped over the 3D ground.
const tileUrl = (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
// Zoom 19 is missing in many rural areas, where Esri serves a "no data" picture.
const TILE = 256, MAX_ZOOM = 18, MAX_TILES = 64;

function loadImage(src, signal) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    const abort = () => { image.src = ''; reject(new Error('aborted')); };
    if (signal.aborted) { abort(); return; }
    signal.addEventListener('abort', abort, { once: true });
    image.onload = () => { signal.removeEventListener('abort', abort); resolve(image); };
    image.onerror = () => { signal.removeEventListener('abort', abort); reject(new Error('Imagery tile failed')); };
    image.src = src;
  });
}

/**
 * A square power-of-two canvas covering the local bounds [w, s, e, n]:
 * column 0 is west, row 0 is north. The local frame is conformal, so a single
 * affine map from canvas pixels to Mercator pixels is exact enough at site scale.
 */
export async function fetchImagery(frame, [w, s, e, n], signal) {
  const unit = (x, y) => {
    const [mx, my] = lonLatToMerc(...frame.toLonLat(x, y));
    return [0.5 + mx / (2 * MERC_MAX), 0.5 - my / (2 * MERC_MAX)];
  };
  const corners = [unit(w, n), unit(e, n), unit(w, s), unit(e, s)];
  const span = Math.max(Math.hypot(corners[1][0] - corners[0][0], corners[1][1] - corners[0][1]),
    Math.hypot(corners[2][0] - corners[0][0], corners[2][1] - corners[0][1]));
  if (!(span > 0)) throw new Error('Empty imagery bounds');
  const finest = span * TILE * 2 ** MAX_ZOOM;
  const size = Math.max(512, Math.min(2048, 2 ** Math.ceil(Math.log2(finest))));
  let zoom = Math.min(MAX_ZOOM, Math.max(1, Math.ceil(Math.log2(size / (span * TILE)))));
  const range = (z) => {
    const px = corners.map(([x, y]) => [x * TILE * 2 ** z, y * TILE * 2 ** z]);
    const tx = px.map(([x]) => Math.floor(x / TILE)), ty = px.map(([, y]) => Math.floor(y / TILE));
    return [Math.min(...tx), Math.min(...ty), Math.max(...tx), Math.max(...ty)];
  };
  let box = range(zoom);
  while (zoom > 1 && (box[2] - box[0] + 1) * (box[3] - box[1] + 1) > MAX_TILES) box = range(--zoom);
  const world = TILE * 2 ** zoom;
  const jobs = [];
  for (let y = box[1]; y <= box[3]; y++) for (let x = box[0]; x <= box[2]; x++) {
    jobs.push(loadImage(tileUrl(zoom, ((x % 2 ** zoom) + 2 ** zoom) % 2 ** zoom, y), signal).then((image) => [x, y, image]));
  }
  const tiles = await Promise.all(jobs);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  // canvas → Mercator pixels: origin + cx·X + cy·Y; draw tiles with the inverse.
  const [o, east, south] = corners.map(([x, y]) => [x * world, y * world]);
  const X = [(east[0] - o[0]) / size, (east[1] - o[1]) / size], Y = [(south[0] - o[0]) / size, (south[1] - o[1]) / size];
  const det = X[0] * Y[1] - X[1] * Y[0];
  const a = Y[1] / det, b = -X[1] / det, c = -Y[0] / det, d = X[0] / det;
  ctx.setTransform(a, b, c, d, -(a * o[0] + c * o[1]), -(b * o[0] + d * o[1]));
  ctx.imageSmoothingQuality = 'high';
  for (const [x, y, image] of tiles) ctx.drawImage(image, x * TILE - 0.25, y * TILE - 0.25, TILE + 0.5, TILE + 0.5);
  return canvas;
}
