import { TERRAIN_VERTEX_BYTES } from './terrain-scene.js?v=__BUILD__';

function shader(gl, type, source) {
  const compiled = gl.createShader(type);
  gl.shaderSource(compiled, source);
  gl.compileShader(compiled);
  if (!gl.getShaderParameter(compiled, gl.COMPILE_STATUS)) {
    const details = gl.getShaderInfoLog(compiled);
    gl.deleteShader(compiled);
    throw new Error(`Terrain shader could not compile: ${details}`);
  }
  return compiled;
}

export function terrainRenderer(canvas) {
  const gl = canvas.getContext('webgl', { alpha: true, antialias: true });
  if (!gl || gl.isContextLost()) throw new Error('WebGL unavailable');
  const vertex = shader(gl, gl.VERTEX_SHADER, `
    attribute vec3 position;
    attribute vec4 style;
    attribute vec3 material;
    uniform vec3 horizontal, vertical, depth;
    uniform float centreZ;
    uniform mediump float clearance;
    varying mediump vec3 rgb;
    varying mediump vec3 surface;
    varying mediump vec2 metres;
    void main() {
      vec3 p = position + vec3(0., 0., style.a * clearance - centreZ);
      gl_Position = vec4(dot(p, horizontal), dot(p, vertical), dot(p, depth), 1.);
      rgb = style.rgb;
      surface = vec3(material.xy / 255., material.z);
      metres = position.xy;
    }
  `);
  const fragment = shader(gl, gl.FRAGMENT_SHADER, `
    #ifdef GL_FRAGMENT_PRECISION_HIGH
      precision highp float;
    #else
      precision mediump float;
    #endif
    uniform float pixelsPerMetre;
    uniform float skyReflection;
    uniform mediump float clearance;
    varying mediump vec3 rgb;
    varying mediump vec3 surface;
    varying mediump vec2 metres;

    float grain(vec2 p) {
      vec2 q = fract(p * vec2(.1031, .0973));
      q += dot(q, q.yx + 19.19);
      return fract((q.x + q.y) * q.x);
    }

    float field(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3. - 2. * f);
      return mix(mix(grain(i), grain(i + vec2(1., 0.)), f.x),
                 mix(grain(i + vec2(0., 1.)), grain(i + vec2(1., 1.)), f.x), f.y);
    }

    vec3 glass(vec2 uv) {
      vec2 edge = min(uv, 1. - uv);
      float edgeDist = min(edge.x, edge.y);
      float frame = 1. - smoothstep(.016, .025, edgeDist);
      vec2 cells = surface.z > 2.5 ? vec2(12., 6.) : vec2(6., 12.);
      vec2 local = fract(uv * cells);
      vec2 gap = min(local, 1. - local);
      float space = 1. - smoothstep(.015, .062, min(gap.x, gap.y));
      float seams = smoothstep(13., 31., pixelsPerMetre);
      float variation = grain(floor(uv * cells));
      float polish = .82 + (.18 + .17 * skyReflection) * uv.y;
      vec3 coated = rgb * polish + vec3(.024, .053, .073) * skyReflection;
      coated *= 1. + seams * (.095 * (variation - .5) - .40 * space);
      vec3 aluminium = vec3(.47, .55, .59) * (.79 + .21 * uv.y);
      return gl_FrontFacing ? mix(coated, aluminium, frame) : mix(rgb * .51, aluminium * .7, frame);
    }

    void main() {
      vec3 shaded = rgb;
      float opacity = 1.;
      if (surface.z > 3.5) {
        vec2 edge = min(surface.xy, 1. - surface.xy);
        opacity = smoothstep(0., .12, edge.x) * smoothstep(0., .16, edge.y)
          * smoothstep(.06, .30, clearance) * .29 / (1. + clearance * .20);
        if (opacity < .005) discard;
      } else if (surface.z > 1.5) {
        shaded = glass(surface.xy);
      } else if (surface.z > .5) {
        vec2 p = mod(metres + 1024., 2048.);
        float patches = field(p * .13) - .5;
        float grass = (field(p * 2.1) - .5) * smoothstep(4., 13., pixelsPerMetre);
        shaded = rgb + vec3(.12, .10, .061) * patches + vec3(.07, .065, .046) * grass;
      }
      gl_FragColor = vec4(shaded, opacity);
    }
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
  const material = gl.getAttribLocation(program, 'material');
  const horizontal = gl.getUniformLocation(program, 'horizontal'), vertical = gl.getUniformLocation(program, 'vertical');
  const depth = gl.getUniformLocation(program, 'depth'), centreZ = gl.getUniformLocation(program, 'centreZ');
  const clearanceUniform = gl.getUniformLocation(program, 'clearance');
  const pixelsPerMetre = gl.getUniformLocation(program, 'pixelsPerMetre');
  const skyReflection = gl.getUniformLocation(program, 'skyReflection');
  const faces = gl.createBuffer(), edges = gl.createBuffer();
  let scene = null;
  let { width, height } = canvas.getBoundingClientRect();
  function resize(w, h) { width = w; height = h; }
  gl.clearColor(0, 0, 0, 0);
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.depthFunc(gl.LEQUAL);
  gl.useProgram(program);
  gl.enableVertexAttribArray(position);
  gl.enableVertexAttribArray(style);
  gl.enableVertexAttribArray(material);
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
    gl.uniform1f(pixelsPerMetre, Math.min(width, height) * scale / 2);
    gl.uniform1f(skyReflection, 0.45 * u + 0.55 * Math.max(0, c * v));
    const render = (buffer, mode, count) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.vertexAttribPointer(position, 3, gl.FLOAT, false, TERRAIN_VERTEX_BYTES, 0);
      gl.vertexAttribPointer(style, 4, gl.UNSIGNED_BYTE, true, TERRAIN_VERTEX_BYTES, 12);
      gl.vertexAttribPointer(material, 3, gl.UNSIGNED_BYTE, false, TERRAIN_VERTEX_BYTES, 16);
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
