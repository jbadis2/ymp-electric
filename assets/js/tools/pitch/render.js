/**
 * Pitch Calculator — WebGL renderer of the 3D model (scene.js).
 *
 * Same approach as the 3D view of PV Layout (one vertex buffer, lighting by sun
 * and sky, glass by material, painted only on demand), with a perspective camera
 * and cast shadows. The rows are plane rectangles, so shadow and ambient light
 * are traced against them exactly in the fragment shader: the edge
 * of the shadow is the calculated one, not the edge of a shadow map.
 */
import { FLOATS } from './scene.js?v=__BUILD__';

const VERTEX = `#version 300 es
  layout(location = 0) in vec3 position;
  layout(location = 1) in vec3 normal;
  layout(location = 2) in vec2 uv;
  layout(location = 3) in float material;
  uniform mat4 camera;
  out vec3 P; out vec3 N; out vec2 T; flat out int kind;
  void main() {
    gl_Position = camera * vec4(position, 1.);
    P = position; N = normal; T = uv; kind = int(material + .5);
  }`;

const FRAGMENT = `#version 300 es
  precision highp float;
  in vec3 P; in vec3 N; in vec2 T; flat in int kind;
  out vec4 color;
  uniform vec3 eye, sun, up;
  uniform vec4 table;                 // cos β, sin β, L, height of the lower edge
  uniform vec4 module;                // across, along, gap, modules per row
  uniform vec2 rows;                  // count, pitch
  uniform vec4 floorBox;              // where the block stands on the floor, and the margin around it
  uniform float pitched, exposure;

  const vec3 SUN = vec3(1., .93, .80);
  const vec3 ZENITH = vec3(.22, .42, .80), HORIZON = vec3(.78, .88, 1.);

  float hash(vec2 p) { p = fract(p * vec2(.1031, .1130)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float inside(float v, float a, float b, float w) { return smoothstep(a - w, a + w, v) - smoothstep(b - w, b + w, v); }
  /** A line of half width w around 0, never thinner than what the pixel can show. */
  float line(float v, float w) { float p = fwidth(v); return clamp((w - abs(v)) / max(p, 1e-6) + .5, 0., 1.) * min(1., 2. * w / max(p, 1e-6) + .15); }

  vec3 sky(vec3 d) {
    float e = dot(d, up);
    vec3 s = mix(HORIZON, ZENITH, smoothstep(-.05, .9, e));
    return s + SUN * (.5 * pow(max(dot(d, sun), 0.), 6.) + .15);
  }

  /** How much of a ray is stopped by the tables; spread: tangent of its cone. */
  float blocked(vec3 o, vec3 d, float spread, bool sharp) {
    vec2 t = table.xy, n = vec2(-t.y, t.x);
    float dn = dot(d.yz, n), open = 1.;
    if (abs(dn) < 1e-4) return 0.;
    float width = module.x * module.w - module.z;
    for (int i = 0; i < int(rows.x); i++) {
      vec2 q = o.yz - vec2(float(i) * rows.y, table.w);
      float s = -dot(q, n) / dn;
      if (s <= 0.) continue;
      vec3 h = vec3(o.x, q) + s * d;
      float w = spread * s + .0015 * module.y;
      float along = dot(h.yz, t);
      float c = inside(along, 0., table.z, w) * inside(h.x, 0., width, w);
      if (sharp) {                                         // light through the joints of the modules
        float gx = abs(fract((h.x + module.z * .5) / module.x + .5) - .5) * module.x;
        float gy = abs(fract(along / module.y + .5) - .5) * module.y;
        float inner = step(.3 * module.y, along) * step(along, table.z - .3 * module.y);
        float slit = max(1. - smoothstep(module.z * .5 - w, module.z * .5 + w, gx),
                         inner * (1. - smoothstep(module.z * .5 - w, module.z * .5 + w, gy)));
        c *= 1. - slit * clamp(module.z / max(w * 2.5, 1e-5), 0., 1.);
      }
      open *= 1. - c * smoothstep(.012, .03, s / module.y);
    }
    return 1. - open;
  }

  /** Light from the whole sky and from the ground, less what the tables hide. */
  vec3 ambient(vec3 p, vec3 n) {
    vec3 sum = vec3(0.); float total = 0.;
    vec3 bounce = mix(vec3(.30, .30, .29), vec3(.17, .19, .22), pitched) * (.55 + .5 * sun.z);
    for (int i = 0; i < 18; i++) {
      float z = 1. - (float(i) + .5) / 9., r = sqrt(max(0., 1. - z * z)), a = float(i) * 2.39996;
      vec3 d = vec3(r * cos(a), r * sin(a), z);
      float w = max(dot(n, d), 0.);
      if (w <= .02) continue;
      total += w;
      sum += w * (d.z < 0. ? bounce : sky(d) * (1. - .96 * blocked(p, d, .42, false)));
    }
    return sum / max(total, .001);
  }

  vec3 glass(vec3 n, vec3 v, float lit, vec3 amb) {
    vec2 side = module.xy - vec2(module.z, 0.);
    vec2 m = T * side;                                    // metres from the module's corner
    vec2 e = min(m, side - m);
    float px = length(fwidth(m));
    float rim = .017 * module.y;
    float frame = 1. - smoothstep(rim - px * .5, rim + px * .5, min(e.x, e.y));
    vec2 cells = module.x > module.y ? vec2(12., 6.) : vec2(6., 12.);
    vec2 area = side - 3.2 * rim, c = (m - 1.6 * rim) / area * cells, id = floor(c);
    vec2 g = (fract(c) - .5) * area / cells, half_ = area / cells * .5;
    float seam = max(line(half_.x - abs(g.x), .0045 * module.y), line(half_.y - abs(g.y), .0045 * module.y));
    float outer = 1. - step(0., c.x) * step(0., c.y) * step(c.x, cells.x) * step(c.y, cells.y);
    float bus = module.x > module.y ? line(abs(fract(c.y * 3.) - .5) / 3. * area.y / cells.y, .0016 * module.y)
                                    : line(abs(fract(c.x * 3.) - .5) / 3. * area.x / cells.x, .0016 * module.y);
    vec3 cell = vec3(.007, .024, .098) * (.85 + .3 * hash(id + floor(P.xy)));
    cell = mix(cell, vec3(.20, .27, .38), bus * .16 * (1. - outer));
    cell = mix(cell, vec3(.34, .42, .54), max(seam, outer) * .26);
    vec3 r = reflect(-v, n);
    float fresnel = 0.04 + .42 * pow(1. - max(dot(n, v), 0.), 5.);
    vec3 mirror = sky(r);                                 // the sky only: a mirrored row would read as a shadow
    float spark = pow(max(dot(r, sun), 0.), 240.) * 3. + pow(max(dot(r, sun), 0.), 18.) * .25;
    vec3 front = cell * (SUN * lit * 1.25 + amb * .8) + mirror * fresnel * .75 + SUN * spark * step(.01, lit);
    vec3 metal = vec3(.62, .65, .69) * (SUN * lit * 1.25 + amb * .85);
    return mix(front, metal, frame);
  }

  void main() {
    if (kind == 8) {                                      // the floor under the model
      vec2 q = max(floorBox.xy - T, T - (1. - floorBox.xy)) / floorBox.xy;
      float d = length(max(q, 0.));
      color = vec4(0., 0., 0., .62 * pow(clamp(1. - d, 0., 1.), 2.4));
      return;
    }
    vec3 n = normalize(N), v = normalize(eye - P);
    if (dot(n, v) < 0.) n = -n;
    vec3 from = P + n * .004 * module.y;
    float facing = max(dot(n, sun), 0.);
    float lit = facing * exposure;
    if (lit > 0.) lit *= 1. - blocked(from, sun, .007, true);
    vec3 amb = ambient(from, n) * .62;
    vec3 base;
    if (kind == 1) {
      color = vec4(glass(n, v, lit, amb), 1.);
    } else {
      float rough = 1.;
      if (kind == 0) {
        if (pitched > .5) {
          base = vec3(.150, .172, .205) * (.93 + .14 * noise(P.xy * vec2(9., .9) / module.y));
        } else {
          vec2 tile = P.xy / (.55 * module.y), f = abs(fract(tile) - .5);
          float joint = max(line(.5 - f.x, .008), line(.5 - f.y, .008));
          base = vec3(.30, .295, .285) * (.90 + .14 * hash(floor(tile)) + .10 * (noise(P.xy * 26. / module.y) - .5));
          base *= 1. - .42 * joint;
        }
      } else if (kind == 2) base = vec3(.62, .65, .69);
      else if (kind == 3) base = vec3(.46, .49, .52);
      else if (kind == 4) {                                // the back of a module: cells behind a pale sheet, in its frame
        vec2 e = min(T, 1. - T) * module.xy;
        base = mix(vec3(.40, .42, .45), vec3(.62, .65, .69), 1. - step(.03 * module.y, min(e.x, e.y)));
      } else if (kind == 5) {                              // the cut: calm and dark, the dimensions stand on it
        base = vec3(.034, .043, .060);
        color = vec4(base * (.9 + .5 * max(-n.y, 0.) * exposure) , 1.);
        color.rgb = pow(color.rgb, vec3(1. / 2.2));
        return;
      } else if (kind == 6) base = pitched > .5 ? vec3(.20, .225, .26) : vec3(.36, .355, .34);
      else base = vec3(.44, .44, .43);
      vec3 h = normalize(sun + v);
      float gloss = kind == 2 || kind == 3 || (pitched > .5 && kind != 4) ? .35 * pow(max(dot(n, h), 0.), 28.) : 0.;
      color = vec4(base * (SUN * lit * 1.75 + amb * .95) + SUN * gloss * lit, 1.);
    }
    vec3 c = color.rgb;                                   // filmic curve, then display gamma
    c = c * (2.51 * c + .03) / (c * (2.43 * c + .59) + .14);
    color.rgb = pow(clamp(c, 0., 1.), vec3(1. / 2.2));
  }`;

function shader(gl, type, source) {
  const compiled = gl.createShader(type);
  gl.shaderSource(compiled, source);
  gl.compileShader(compiled);
  if (!gl.getShaderParameter(compiled, gl.COMPILE_STATUS)) throw new Error(`Shader: ${gl.getShaderInfoLog(compiled)}`);
  return compiled;
}

/** Throws when WebGL is not available; the caller then shows the flat drawing. */
export function createRenderer(canvas) {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: true });
  if (!gl || gl.isContextLost()) throw new Error('WebGL unavailable');
  const program = gl.createProgram();
  gl.attachShader(program, shader(gl, gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(program, shader(gl, gl.FRAGMENT_SHADER, FRAGMENT));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`Program: ${gl.getProgramInfoLog(program)}`);
  gl.useProgram(program);
  const at = (name) => gl.getUniformLocation(program, name);
  const U = Object.fromEntries(['camera', 'eye', 'sun', 'up', 'table', 'module', 'rows', 'floorBox', 'pitched', 'exposure'].map((n) => [n, at(n)]));
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  [[3, 0], [3, 3], [2, 6], [1, 8]].forEach(([size, offset], i) => {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, size, gl.FLOAT, false, FLOATS * 4, offset * 4);
  });
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(0, 0, 0, 0);
  let vertices = 0;
  return {
    setModel(model) {
      vertices = model.vertices.length / FLOATS;
      gl.bufferData(gl.ARRAY_BUFFER, model.vertices, gl.STATIC_DRAW);
      const b = model.beta * Math.PI / 180, gap = model.across * model.count - model.width;
      gl.uniform3fv(U.sun, model.sun);
      gl.uniform3fv(U.up, model.up);
      gl.uniform4f(U.table, Math.cos(b), Math.sin(b), model.L, model.k);
      gl.uniform4f(U.module, model.across, model.moduleDim, gap, model.count);
      gl.uniform2f(U.rows, model.rows, model.d);
      gl.uniform4f(U.floorBox, ...model.floorBox, 0, 0);
      gl.uniform1f(U.pitched, model.gamma ? 1 : 0);
      gl.uniform1f(U.exposure, 1.15 / Math.max(0.42, Math.sin(Math.min(Math.PI / 2, (model.alpha + model.gamma + 12) * Math.PI / 180))));
    },
    draw(camera) {
      if (gl.isContextLost()) return;
      const ratio = Math.min(2, Math.max(1, window.devicePixelRatio || 1) * 1.5);        // finer than the screen: clean edges
      const w = Math.round(camera.W * ratio), h = Math.round(camera.H * ratio);
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      gl.viewport(0, 0, w, h);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniformMatrix4fv(U.camera, false, camera.matrix);
      gl.uniform3fv(U.eye, camera.eye);
      gl.drawArrays(gl.TRIANGLES, 0, vertices);
    },
  };
}
