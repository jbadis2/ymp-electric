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
    attribute vec3 color;
    uniform vec3 horizontal, vertical, depth;
    uniform float centreZ;
    varying vec3 rgb;
    void main() {
      vec3 p = position - vec3(0., 0., centreZ);
      gl_Position = vec4(dot(p, horizontal), dot(p, vertical), dot(p, depth), 1.);
      rgb = color;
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
  const position = gl.getAttribLocation(program, 'position'), rgb = gl.getAttribLocation(program, 'color');
  const horizontal = gl.getUniformLocation(program, 'horizontal'), vertical = gl.getUniformLocation(program, 'vertical');
  const depth = gl.getUniformLocation(program, 'depth'), centreZ = gl.getUniformLocation(program, 'centreZ');
  const faces = gl.createBuffer(), edges = gl.createBuffer();
  let scene = null;
  function setScene(next) {
    scene = next;
    gl.bindBuffer(gl.ARRAY_BUFFER, faces);
    gl.bufferData(gl.ARRAY_BUFFER, scene.triangles, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, edges);
    gl.bufferData(gl.ARRAY_BUFFER, scene.lines, gl.STATIC_DRAW);
  }
  function draw({ azimuth, pitch, zoom }) {
    if (!scene || gl.isContextLost()) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const { width, height } = canvas.getBoundingClientRect();
    const w = Math.round(width * ratio), h = Math.round(height * ratio);
    if (!w || !h) return;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h);
    gl.clearColor(0.08, 0.12, 0.16, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.useProgram(program);
    const scale = zoom / (scene.span * 1.05);
    const sx = scale * Math.min(1, h / w), sy = scale * Math.min(1, w / h);
    const s = Math.sin(azimuth), c = Math.cos(azimuth), u = Math.sin(pitch), v = Math.cos(pitch);
    gl.uniform3f(horizontal, c * sx, s * sx, 0);
    gl.uniform3f(vertical, -s * u * sy, c * u * sy, v * sy);
    gl.uniform3f(depth, -s * v / scene.span, c * v / scene.span, -u / scene.span);
    gl.uniform1f(centreZ, scene.centreZ);
    const render = (buffer, mode, count) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.vertexAttribPointer(position, 3, gl.FLOAT, false, 24, 0);
      gl.vertexAttribPointer(rgb, 3, gl.FLOAT, false, 24, 12);
      gl.enableVertexAttribArray(position);
      gl.enableVertexAttribArray(rgb);
      gl.drawArrays(mode, 0, count / 6);
    };
    render(faces, gl.TRIANGLES, scene.triangles.length);
    render(edges, gl.LINES, scene.lines.length);
  }
  function destroy() {
    gl.deleteBuffer(faces);
    gl.deleteBuffer(edges);
    gl.deleteProgram(program);
  }
  return { setScene, draw, destroy };
}
