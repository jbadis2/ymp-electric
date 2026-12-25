/**
 * PV Layout 3D: the mesh the scene modules write into. A vertex is XYZ, RGB + lift flag, and
 * UV + surface type (MATERIAL), 20 bytes. Lifted vertices rise with the mounting height.
 */
export const TERRAIN_VERTEX_BYTES = 20;

/** Surface types the fragment shader knows. 0-9 terrain and panels, 10-19 and 30-39 equipment, 20-28 roads, 29 the cut side of the block. */
export const MATERIAL = { plain: 0, ground: 1, glassPortrait: 2, glassLandscape: 3, shadow: 4, section: 29 };

export const UV = [[0, 0], [255, 0], [255, 255], [0, 255]];
export const rise = ([x, y, z], h) => [x, y, z + h];
export const rgbBytes = (rgb) => rgb.map((value) => Math.round(Math.max(0, Math.min(1, value)) * 255));

function colorReader() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d');
  const cache = new Map();
  return (css) => {
    if (!cache.has(css)) {
      ctx.fillStyle = css;
      ctx.fillRect(0, 0, 1, 1);
      cache.set(css, ctx.getImageData(0, 0, 1, 1).data);
    }
    return cache.get(css);
  };
}

// XYZ, RGB + lift flag, and UV + surface type for the fragment shader.
function meshWriter() {
  let bytes = new Uint8Array(4096);
  let coords = new Float32Array(bytes.buffer);
  let offset = 0;
  return {
    vertex(x, y, z, rgb, lifted, [u, v], material) {
      if (offset + TERRAIN_VERTEX_BYTES > bytes.length) {
        const next = new Uint8Array(bytes.length * 2);
        next.set(bytes);
        bytes = next;
        coords = new Float32Array(bytes.buffer);
      }
      const i = offset / Float32Array.BYTES_PER_ELEMENT;
      coords[i] = x;
      coords[i + 1] = y;
      coords[i + 2] = z;
      bytes[offset + 12] = rgb[0];
      bytes[offset + 13] = rgb[1];
      bytes[offset + 14] = rgb[2];
      bytes[offset + 15] = lifted ? 255 : 0;
      bytes[offset + 16] = u;
      bytes[offset + 17] = v;
      bytes[offset + 18] = material;
      offset += TERRAIN_VERTEX_BYTES;
    },
    data: () => bytes.subarray(0, offset),
  };
}

/** Writers for one scene around the origin [x, y, z] of the terrain. */
export function sceneKit([x, y, z]) {
  const triangles = meshWriter(), lines = meshWriter();
  let low = Infinity, high = -Infinity, raisedHigh = -Infinity;
  let readColor;
  const color = (css) => (readColor ??= colorReader())(css);
  const vertex = (buffer, [px, py, pz], rgb, lifted = false, uv = UV[0], material = 0) => {
    const height = pz - z;
    low = Math.min(low, height);
    if (lifted) raisedHigh = Math.max(raisedHigh, height);
    else high = Math.max(high, height);
    buffer.vertex(px - x, py - y, height, rgb, lifted, uv, material);
  };
  const face = (ring, rgb, lifted, material, uv = UV) => {
    for (let i = 1; i < ring.length - 1; i++) {
      vertex(triangles, ring[0], rgb, lifted, uv[0], material);
      vertex(triangles, ring[i], rgb, lifted, uv[i], material);
      vertex(triangles, ring[i + 1], rgb, lifted, uv[i + 1], material);
    }
  };
  const line = (a, b, rgb, lifted) => {
    vertex(lines, a, rgb, lifted);
    vertex(lines, b, rgb, lifted);
  };
  const solid = (bottom, top, rgb, topLifted, bottomLifted) => {
    face(top, rgb, topLifted);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      vertex(triangles, bottom[i], rgb, bottomLifted);
      vertex(triangles, bottom[j], rgb, bottomLifted);
      vertex(triangles, top[j], rgb, topLifted);
      vertex(triangles, bottom[i], rgb, bottomLifted);
      vertex(triangles, top[j], rgb, topLifted);
      vertex(triangles, top[i], rgb, topLifted);
    }
  };
  return { vertex, face, line, solid, color, triangles, lines, bounds: () => ({ low, high, raisedHigh }) };
}
