import { TERRAIN_VERTEX_BYTES } from './terrain-scene.js?v=__BUILD__';

function shader(gl, type, source) {
  const compiled = gl.createShader(type);
  gl.shaderSource(compiled, source);
  gl.compileShader(compiled);
  if (!gl.getShaderParameter(compiled, gl.COMPILE_STATUS)) {
    gl.deleteShader(compiled);
    throw new Error('Terrain shader could not compile');
  }
  return compiled;
}

export function terrainRenderer(canvas) {
  const gl = canvas.getContext('webgl', { alpha: false, antialias: true });
  if (!gl || gl.isContextLost()) throw new Error('WebGL unavailable');
  const vertex = shader(gl, gl.VERTEX_SHADER, `
    attribute vec3 position;
    attribute vec4 style;
    uniform vec3 horizontal, vertical, depth;
    uniform float centreZ, clearance;
    varying vec3 rgb;
    void main() {
      vec3 p = position + vec3(0., 0., style.a * clearance - centreZ);
      gl_Position = vec4(dot(p, horizontal), dot(p, vertical), dot(p, depth), 1.);
      rgb = style.rgb;
    }
  `);
  const fragment = shader(gl, gl.FRAGMENT_SHADER, `
    precision mediump float;
    varying vec3 rgb;
    void main() { gl_FragColor = vec4(rgb, 1.); }
  `);
  const program = gl.createProgram();
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    throw new Error('Terrain shader could not link');
  }
  const position = gl.getAttribLocation(program, 'position'), style = gl.getAttribLocation(program, 'style');
  const horizontal = gl.getUniformLocation(program, 'horizontal'), vertical = gl.getUniformLocation(program, 'vertical');
  const depth = gl.getUniformLocation(program, 'depth'), centreZ = gl.getUniformLocation(program, 'centreZ');
  const clearanceUniform = gl.getUniformLocation(program, 'clearance');
  const faces = gl.createBuffer(), edges = gl.createBuffer();
  let scene = null;
  let { width, height } = canvas.getBoundingClientRect();
  function resize(w, h) { width = w; height = h; }
  gl.clearColor(0.08, 0.12, 0.16, 1);
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.useProgram(program);
  gl.enableVertexAttribArray(position);
  gl.enableVertexAttribArray(style);
  function setScene({ triangles, lines, ...bounds }) {
    scene = { ...bounds, faceCount: triangles.length / TERRAIN_VERTEX_BYTES, edgeCount: lines.length / TERRAIN_VERTEX_BYTES };
    gl.bindBuffer(gl.ARRAY_BUFFER, faces);
    gl.bufferData(gl.ARRAY_BUFFER, triangles, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, edges);
    gl.bufferData(gl.ARRAY_BUFFER, lines, gl.STATIC_DRAW);
  }
  function draw({ azimuth, pitch, zoom }, clearance) {
    if (!scene || gl.isContextLost()) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(width * ratio), h = Math.round(height * ratio);
    if (!w || !h) return;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const high = Math.max(scene.high, scene.raisedHigh + clearance);
    const span = Math.hypot(scene.width, scene.height, high - scene.low) / 2;
    const scale = zoom / (span * 1.05);
    const sx = scale * Math.min(1, h / w), sy = scale * Math.min(1, w / h);
    const s = Math.sin(azimuth), c = Math.cos(azimuth), u = Math.sin(pitch), v = Math.cos(pitch);
    gl.uniform3f(horizontal, c * sx, s * sx, 0);
    gl.uniform3f(vertical, -s * u * sy, c * u * sy, v * sy);
    gl.uniform3f(depth, -s * v / span, c * v / span, -u / span);
    gl.uniform1f(centreZ, (scene.low + high) / 2);
    gl.uniform1f(clearanceUniform, clearance);
    const render = (buffer, mode, count) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.vertexAttribPointer(position, 3, gl.FLOAT, false, TERRAIN_VERTEX_BYTES, 0);
      gl.vertexAttribPointer(style, 4, gl.UNSIGNED_BYTE, true, TERRAIN_VERTEX_BYTES, 12);
      gl.drawArrays(mode, 0, count);
    };
    render(faces, gl.TRIANGLES, scene.faceCount);
    render(edges, gl.LINES, scene.edgeCount);
  }
  function destroy() {
    gl.deleteBuffer(faces);
    gl.deleteBuffer(edges);
    gl.deleteProgram(program);
  }
  return { setScene, resize, draw, destroy };
}
