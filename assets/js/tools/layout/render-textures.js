/**
 * PV Layout 3D: the textures of the ground and the trees. The page draws them itself, once per
 * view, so nothing is downloaded. All of them tile.
 */
function dice(seed) {
  let state = seed >>> 0;
  return () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
}
const hsl = (h, s, l) => `hsl(${h.toFixed(1)} ${s.toFixed(1)}% ${l.toFixed(1)}%)`;

function sheet(size, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  paint(canvas.getContext('2d'), size);
  return canvas;
}

/** Draws a mark, and again on the other side where it crosses the edge of the tile. */
function wrapped(size, x, y, reach, draw) {
  for (const dx of [0, x < reach ? size : x > size - reach ? -size : null]) {
    if (dx === null) continue;
    for (const dy of [0, y < reach ? size : y > size - reach ? -size : null]) if (dy !== null) draw(x + dx, y + dy);
  }
}

/** Grass from above: layers of blades from the dark thatch up to the lit tips. */
export const meadowTile = () => sheet(1024, (ctx, size) => {
  const next = dice(7);
  ctx.fillStyle = '#39401f';
  ctx.fillRect(0, 0, size, size);
  ctx.lineCap = 'round';
  const BLADES = 30000;
  for (let i = 0; i < BLADES; i++) {
    const up = i / BLADES, straw = next() < 0.13, x = next() * size, y = next() * size;
    const angle = next() * Math.PI * 2, length = 7 + next() * 15, bend = (next() - 0.5) * 8;
    ctx.strokeStyle = straw ? hsl(48 + next() * 10, 28 + next() * 18, 26 + up * 34 + next() * 8)
      : hsl(70 + next() * 28, 30 + next() * 22, 13 + up * 27 + next() * 9);
    ctx.lineWidth = 1 + next() * 1.5;
    const ex = Math.cos(angle) * length, ey = Math.sin(angle) * length;
    wrapped(size, x, y, 24, (px, py) => {
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.quadraticCurveTo(px + ex / 2 - ey / length * bend, py + ey / 2 + ex / length * bend, px + ex, py + ey);
      ctx.stroke();
    });
  }
  // clover and small leaves
  for (let i = 0; i < 1500; i++) {
    const x = next() * size, y = next() * size, r = 1.6 + next() * 2.2;
    ctx.fillStyle = hsl(84 + next() * 26, 32 + next() * 16, 24 + next() * 18);
    wrapped(size, x, y, 10, (px, py) => {
      for (let k = 0; k < 3; k++) {
        ctx.beginPath();
        ctx.arc(px + Math.cos(k * 2.1 + i) * r, py + Math.sin(k * 2.1 + i) * r, r, 0, 7);
        ctx.fill();
      }
    });
  }
});

/** Small stones on earth: gravel, bare soil and the aggregate of asphalt, by its tint. */
export const gritTile = () => sheet(512, (ctx, size) => {
  const next = dice(23);
  ctx.fillStyle = '#7b7b7b';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 9000; i++) {
    const x = next() * size, y = next() * size, r = 1 + next() ** 3 * 6.5, flat = 0.6 + next() * 0.4, turn = next() * 3.2;
    const shade = Math.round(92 + next() * 96), warm = Math.round((next() - 0.4) * 14);
    wrapped(size, x, y, 12, (px, py) => {
      ctx.fillStyle = 'rgba(38,36,33,.55)';
      ctx.beginPath();
      ctx.ellipse(px + r * 0.28, py + r * 0.34, r, r * flat, turn, 0, 7);
      ctx.fill();
      ctx.fillStyle = `rgb(${shade + warm} ${shade} ${shade - warm})`;
      ctx.beginPath();
      ctx.ellipse(px, py, r * 0.92, r * flat * 0.92, turn, 0, 7);
      ctx.fill();
    });
  }
});

/** A spray of leaves on nothing: the crowns of the trees are made of these. */
export const leafTile = () => sheet(256, (ctx, size) => {
  const next = dice(41);
  for (let i = 0; i < 330; i++) {
    const far = Math.sqrt(next()) * size * 0.42, turn = next() * 7, up = i / 330;
    const x = size / 2 + Math.cos(turn) * far, y = size / 2 + Math.sin(turn) * far, r = 7 + next() * 8;
    ctx.fillStyle = hsl(72 + next() * 26, 22 + next() * 16, 34 + up * 34 + next() * 12);
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * (0.32 + next() * 0.16), turn + (next() - 0.5) * 2, 0, 7);
    ctx.fill();
  }
});

/** Four independent fields of soft noise, one per channel, over `size` texels. */
export function noiseTile(size = 256) {
  const data = new Uint8Array(size * size * 4), sum = new Float32Array(size * size);
  for (let channel = 0; channel < 4; channel++) {
    const next = dice(101 + channel * 57);
    sum.fill(0);
    let total = 0;
    for (let cells = 4, part = 1; cells <= 64; cells *= 2, part *= 0.55) {
      const grid = Float32Array.from({ length: cells * cells }, next), step = size / cells;
      total += part;
      for (let y = 0; y < size; y++) {
        const gy = y / step, j = Math.floor(gy), v = gy - j, sv = v * v * (3 - 2 * v), low = j * cells, high = ((j + 1) % cells) * cells;
        for (let x = 0; x < size; x++) {
          const gx = x / step, i = Math.floor(gx), u = gx - i, su = u * u * (3 - 2 * u), k = (i + 1) % cells;
          const a = grid[low + i] + (grid[low + k] - grid[low + i]) * su, b = grid[high + i] + (grid[high + k] - grid[high + i]) * su;
          sum[y * size + x] += part * (a + (b - a) * sv);
        }
      }
    }
    // stretched so that its values fill 0..1
    for (let i = 0; i < sum.length; i++) data[i * 4 + channel] = Math.max(0, Math.min(255, ((sum[i] / total - 0.5) * 1.75 + 0.5) * 255));
  }
  return data;
}

/** The textures on the graphics card. */
export function sceneTextures(gl) {
  const sharp = gl.getExtension('EXT_texture_filter_anisotropic');
  const make = (fill, wrap = gl.REPEAT) => {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    fill();
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(sharp.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    return texture;
  };
  const picture = (canvas, wrap) => make(() => gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, canvas), wrap);
  const noise = noiseTile();
  return {
    meadow: picture(meadowTile()), grit: picture(gritTile()), leaves: picture(leafTile(), gl.CLAMP_TO_EDGE),
    noise: make(() => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, noise)),
  };
}
