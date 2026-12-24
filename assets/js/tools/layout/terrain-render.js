import { TERRAIN_VERTEX_BYTES } from './scene-kit.js?v=__BUILD__';
import { PANEL_SURFACES } from './shader-panels.js?v=__BUILD__';
import { EQUIPMENT_SURFACES } from './shader-equipment.js?v=__BUILD__';
import { ROAD_SURFACES } from './shader-roads.js?v=__BUILD__';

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

// Vertex and fragment shaders. With `lit`, each face takes its normal from
// screen-space derivatives and is shaded by the sun, the sky and the haze.
const SHADERS = (lit) => [`
    attribute vec3 position;
    attribute vec4 style;
    attribute vec3 material;
    uniform vec3 horizontal, vertical, depth;
    uniform vec3 target;
    uniform mediump float clearance;
    varying mediump vec3 rgb;
    varying mediump vec3 surface;
    varying mediump float haze;
    varying vec3 world;
    void main() {
      vec3 p = position + vec3(0., 0., style.a * clearance);
      vec3 q = p - target;
      gl_Position = vec4(dot(q, horizontal), dot(q, vertical), dot(q, depth), 1.);
      rgb = style.rgb;
      surface = vec3(material.xy / 255., material.z);
      haze = .30 * smoothstep(-.45, 1.15, gl_Position.z);
      world = p;
    }
  `, `${lit ? '#extension GL_OES_standard_derivatives : enable\n' : ''}
    #ifdef GL_FRAGMENT_PRECISION_HIGH
      precision highp float;
    #else
      precision mediump float;
    #endif
    uniform float pixelsPerMetre;
    uniform float lineMode;
    uniform vec3 sun, eye;
    uniform mediump float clearance;
    varying mediump vec3 rgb;
    varying mediump vec3 surface;
    varying mediump float haze;
    varying vec3 world;
    const vec3 SUNLIGHT = vec3(1., .96, .88);
    const vec3 HAZE = vec3(.25, .33, .38);
    const vec3 ZENITH = vec3(.20, .36, .58);
    const vec3 HORIZON = vec3(.62, .69, .74);

    // How much of the sun reaches this point: 0 in a cast shadow .. 1.
    float sunlit = 1.;
    // Opacity a surface may lower: soft edges, paint and mesh that fade from afar.
    float cover = 1.;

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

    // The sky seen in a direction (z up), for reflections.
    vec3 skyAt(vec3 r) {
      return mix(HORIZON, ZENITH, sqrt(clamp(r.z, 0., 1.)));
    }

    vec3 facing() {
      ${lit ? `vec3 n = normalize(cross(dFdx(world), dFdy(world)));
      return dot(n, eye) < 0. ? -n : n;` : 'return vec3(0., 0., 1.);'}
    }

    // Plain grass: broad, gentle patches and a faint fine grain up close.
    vec3 ground() {
      vec2 p = mod(world.xy + 1024., 2048.);
      float patches = field(p * .06) - .5;
      float grass = (field(p * 1.7) - .5) * smoothstep(6., 16., pixelsPerMetre);
      return rgb + vec3(.035, .055, .022) * patches + vec3(.022, .03, .015) * grass;
    }

${PANEL_SURFACES}${EQUIPMENT_SURFACES}${ROAD_SURFACES}
    void main() {
      vec3 shaded = rgb;
      float opacity = 1.;
      if (surface.z > 3.5 && surface.z < 4.5) {
        vec2 edge = min(surface.xy, 1. - surface.xy);
        opacity = smoothstep(0., .12, edge.x) * smoothstep(0., .16, edge.y)
          * smoothstep(.06, .30, clearance) * .34 / (1. + clearance * .20);
        if (opacity < .005) discard;
      } else if (lineMode < .5) {
        vec3 n = facing();
        float direct = max(dot(n, sun), 0.);
        vec3 light = mix(vec3(.30, .29, .26), vec3(.43, .49, .57), .5 + .5 * n.z) + SUNLIGHT * direct * sunlit * .82;
        if (surface.z > 19.5) shaded = roadSurface(surface.z, surface.xy, n, light);
        else if (surface.z > 9.5) shaded = equipmentSurface(surface.z, surface.xy, n, light);
        ${PANEL_SURFACES.includes('rackSurface') ? 'else if (surface.z > 4.5) shaded = rackSurface(surface.z, surface.xy, n, light);' : ''}
        else if (surface.z > 1.5) shaded = glass(surface.xy, n, light);
        else shaded = (surface.z > .5 ? ground() : rgb) * light;
      }
      gl_FragColor = vec4(mix(shaded, HAZE, haze), opacity * cover);
    }
  `];

export function terrainRenderer(canvas) {
  const gl = canvas.getContext('webgl', { alpha: true, antialias: true });
  if (!gl || gl.isContextLost()) throw new Error('WebGL unavailable');
  const lit = !!gl.getExtension('OES_standard_derivatives');
  const [vertexSource, fragmentSource] = SHADERS(lit);
  const vertex = shader(gl, gl.VERTEX_SHADER, vertexSource);
  const fragment = shader(gl, gl.FRAGMENT_SHADER, fragmentSource);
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
  const depth = gl.getUniformLocation(program, 'depth'), target = gl.getUniformLocation(program, 'target');
  const clearanceUniform = gl.getUniformLocation(program, 'clearance');
  const pixelsPerMetre = gl.getUniformLocation(program, 'pixelsPerMetre');
  const lineMode = gl.getUniformLocation(program, 'lineMode');
  const sun = gl.getUniformLocation(program, 'sun'), eye = gl.getUniformLocation(program, 'eye');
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
  function draw({ azimuth, pitch, zoom, target: [tx, ty] = [0, 0] }, clearance) {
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
    gl.uniform3f(target, tx, ty, tx || ty ? scene.groundAt?.(tx, ty) ?? 0 : (scene.low + high) / 2);
    gl.uniform1f(clearanceUniform, clearance);
    gl.uniform1f(pixelsPerMetre, Math.min(width, height) * scale / 2);
    const [lx, ly, lz] = scene.sun || [0.46, -0.66, 0.6];
    const light = Math.hypot(lx, ly, lz);
    gl.uniform3f(sun, lx / light, ly / light, lz / light);
    gl.uniform3f(eye, s * v, -c * v, u);
    const render = (buffer, mode, count) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.vertexAttribPointer(position, 3, gl.FLOAT, false, TERRAIN_VERTEX_BYTES, 0);
      gl.vertexAttribPointer(style, 4, gl.UNSIGNED_BYTE, true, TERRAIN_VERTEX_BYTES, 12);
      gl.vertexAttribPointer(material, 3, gl.UNSIGNED_BYTE, false, TERRAIN_VERTEX_BYTES, 16);
      gl.drawArrays(mode, 0, count);
    };
    gl.uniform1f(lineMode, 0);
    render(faces, gl.TRIANGLES, scene.faceCount);
    gl.uniform1f(lineMode, 1);
    render(edges, gl.LINES, scene.edgeCount);
  }
  function destroy() {
    gl.deleteBuffer(faces);
    gl.deleteBuffer(edges);
    gl.deleteProgram(program);
  }
  return { setScene, resize, draw, destroy };
}
