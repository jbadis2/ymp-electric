/**
 * PV Layout 3D: the renderer. WebGL 2 gives cast shadows and the backdrop; on WebGL 1 the same
 * scene is drawn without them, over the background of the page.
 */
import { TERRAIN_VERTEX_BYTES } from './scene-kit.js?v=__BUILD__';
import { cameraFrame, fitted, shadowFrame } from './terrain-camera.js?v=__BUILD__';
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

// Shader dialects: the sources are written once, for GLSL ES 1.00 and 3.00.
const VERTEX_HEAD = (modern) => (modern ? '#version 300 es\n#define attribute in\n#define varying out\n' : '');
const FRAGMENT_HEAD = (modern, lit) => (modern
  ? '#version 300 es\nprecision highp float;\n#define varying in\nout vec4 pixel;\n'
  : `${lit ? '#extension GL_OES_standard_derivatives : enable\n' : ''}
#ifdef GL_FRAGMENT_PRECISION_HIGH
  precision highp float;
#else
  precision mediump float;
#endif
#define pixel gl_FragColor
`);

// The scene. With `lit`, each face takes its normal from screen-space derivatives and is shaded
// by the sun, the sky and the haze.
const SHADERS = (modern, lit) => [`${VERTEX_HEAD(modern)}
    attribute vec3 position;
    attribute vec4 style;
    attribute vec3 material;
    uniform vec3 horizontal, vertical, towards;
    uniform vec3 lens;
    uniform vec3 target;
    uniform mediump float clearance;
    varying mediump vec3 rgb;
    varying mediump vec3 surface;
    varying vec3 world;
    void main() {
      vec3 p = position + vec3(0., 0., style.a * clearance);
      vec3 q = p - target;
      // Metres in front of the camera; the picture has its true scale at the target.
      float ahead = lens.x - dot(q, towards);
      gl_Position = vec4(dot(q, horizontal), dot(q, vertical), (ahead * lens.y + lens.z) / lens.x, ahead / lens.x);
      rgb = style.rgb;
      surface = vec3(material.xy / 255., material.z);
      world = p;
    }
  `, `${FRAGMENT_HEAD(modern, lit)}
    uniform float focus;
    uniform float lineMode;
    uniform vec3 sun, camera, backdrop;
    uniform vec2 fog;
    uniform mediump float clearance;
    ${modern ? `uniform highp sampler2DShadow shadowMap;
    uniform mat4 shadowMatrix;
    uniform vec3 shadowSize;` : ''}
    varying mediump vec3 rgb;
    varying mediump vec3 surface;
    varying vec3 world;
    const vec3 SUNLIGHT = vec3(1., .945, .835);
    const vec3 ZENITH = vec3(.23, .41, .66);
    const vec3 HORIZON = vec3(.68, .76, .82);
    // Of this pixel: direction to the camera, scale, and how much of the sun reaches it (0 in a cast shadow .. 1).
    vec3 eye;
    float pixelsPerMetre;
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
      float glow = max(dot(r, sun), 0.);
      return mix(HORIZON, ZENITH, sqrt(clamp(r.z, 0., 1.))) + SUNLIGHT * (.16 * glow * glow + .55 * pow(glow, 14.)) * sunlit;
    }

    vec3 facing() {
      ${lit ? `vec3 n = normalize(cross(dFdx(world), dFdy(world)));
      return dot(n, eye) < 0. ? -n : n;` : 'return vec3(0., 0., 1.);'}
    }

    // Light on a face: warm sun, cool sky from above, a little green-brown bounce from below.
    vec3 lighting(vec3 n) {
      return mix(vec3(.45, .43, .37), vec3(.44, .50, .58), .5 + .5 * n.z)
        + SUNLIGHT * max(dot(n, sun), 0.) * sunlit * 1.10;
    }

    // One octave of ground texture, gone before it is finer than the pixels.
    float octave(vec2 p, float perMetre) {
      float seen = smoothstep(1.3, 3.4, pixelsPerMetre / perMetre);
      return seen > 0. ? (field(p * perMetre) - .5) * seen : 0.;
    }

    // Dry grass: broad patches of green, straw and bare soil, tufts and blades up close.
    vec3 ground(vec3 n) {
      vec2 p = mod(world.xy + 1024., 2048.);
      vec2 q = mat2(.8, .6, -.6, .8) * p;
      float broad = field(q * .016) * .65 + field(p * .047) * .35;
      float mid = octave(p, .21) + .6 * octave(q, .67);
      float broadTuft = octave(q, 1.7), smallTuft = octave(p, 4.1), tufts = broadTuft + .8 * smallTuft;
      float fine = octave(q, 9.5) + .9 * octave(p, 23.);
      vec2 blade = vec2(q.x * 34., q.y * 12.);
      if (pixelsPerMetre > 42.) fine += (field(blade) - .5) * smoothstep(42., 100., pixelsPerMetre);
      float dry = smoothstep(.34, .80, broad + mid * .20 + tufts * .10 + fine * .05);
      float bare = smoothstep(.70, 1., broad + mid * .40 + tufts * .26 + fine * .10);
      vec3 colour = mix(rgb, vec3(.555, .535, .355), dry * .60);
      colour = mix(colour, vec3(.52, .455, .355), bare * .60);
      colour *= 1. + mid * .10 + tufts * .12 + fine * .36;
      // Scattered clumps of darker weeds.
      float clump = smoothstep(.62, .98, field(q * .83 + 40.) + tufts * .30) * smoothstep(1.5, 6., pixelsPerMetre);
      colour = mix(colour, vec3(.27, .335, .185), clump * .42);
      // Tufts lean the surface a little, so the sun models them.
      float relief = octave(q + sun.xy * .10, 1.7) - broadTuft + octave(p + sun.xy * .04, 4.1) - smallTuft;
      return colour * lighting(n) * (1. - relief * .28 * sunlit);
    }

    // The cut side of the block: topsoil, then layers of earth to the base.
    vec3 section(vec3 n) {
      float along = world.x + world.y, deep = surface.y;
      float wave = (field(vec2(along * .05, 3.)) - .5) * .10 + (field(vec2(along * .22, 9.)) - .5) * .035;
      float layer = deep + wave;
      vec3 colour = mix(vec3(.33, .275, .205), vec3(.47, .405, .31), smoothstep(.13, .20, layer));
      colour = mix(colour, vec3(.415, .365, .295), smoothstep(.44, .49, layer));
      colour = mix(colour, vec3(.505, .465, .39), smoothstep(.70, .76, layer));
      colour *= 1. + .16 * octave(vec2(along * .12, world.z), 2.3) + .14 * octave(vec2(along * .5, world.z), 6.1)
        + .12 * octave(vec2(along, world.z * 1.3), 19.);
      return colour * lighting(n) * (1. - .28 * smoothstep(.55, 1., deep));
    }

    ${modern ? `// Sun shadow, soft over five texels (nine hardware-filtered samples).
    float sunShadow(vec3 n) {
      if (shadowSize.z < .5) return 1.;
      vec3 p = (shadowMatrix * vec4(world + n * shadowSize.y, 1.)).xyz;
      if (any(lessThan(p, vec3(0.))) || any(greaterThan(p, vec3(1.)))) return 1.;
      vec2 uv = p.xy * shadowSize.x, base = floor(uv + .5), f = uv + .5 - base;
      base = (base - .5) / shadowSize.x;
      vec3 wu = vec3(4. - 3. * f.x, 7., 1. + 3. * f.x), wv = vec3(4. - 3. * f.y, 7., 1. + 3. * f.y);
      vec3 u = (vec3(3. - 2. * f.x, 3. + f.x, f.x) / wu + vec3(-2., 0., 2.)) / shadowSize.x + base.x;
      vec3 v = (vec3(3. - 2. * f.y, 3. + f.y, f.y) / wv + vec3(-2., 0., 2.)) / shadowSize.x + base.y;
      float sum = 0.;
      for (int j = 0; j < 3; j++) {
        sum += wv[j] * dot(wu, vec3(texture(shadowMap, vec3(u.x, v[j], p.z)),
          texture(shadowMap, vec3(u.y, v[j], p.z)), texture(shadowMap, vec3(u.z, v[j], p.z))));
      }
      return sum / 144.;
    }
` : ''}
${PANEL_SURFACES}${EQUIPMENT_SURFACES}${ROAD_SURFACES}
    void main() {
      vec3 shaded = rgb;
      float opacity = 1.;
      eye = normalize(camera - world);
      pixelsPerMetre = focus * gl_FragCoord.w;
      if (surface.z > 3.5 && surface.z < 4.5) {
        // Under a table the sky is hidden too; without cast shadows this stands for both.
        vec2 edge = min(surface.xy, 1. - surface.xy);
        opacity = smoothstep(0., .22, edge.x) * smoothstep(0., .30, edge.y)
          * smoothstep(.06, .30, clearance) * ${modern ? '(shadowSize.z > .5 ? .24 : .36)' : '.36'} / (1. + clearance * .20);
        if (opacity < .005) discard;
      } else if (lineMode < .5) {
        vec3 n = facing();
        ${modern ? 'if (dot(n, sun) > 0.) sunlit = sunShadow(n);' : ''}
        vec3 light = lighting(n);
        if (surface.z > 29.5) shaded = section(n);
        else if (surface.z > 19.5) shaded = roadSurface(surface.z, surface.xy, n, light);
        else if (surface.z > 9.5) shaded = equipmentSurface(surface.z, surface.xy, n, light);
        else if (surface.z > 4.5) shaded = rackSurface(surface.z, surface.xy, n, light);
        else if (surface.z > 1.5) shaded = glass(surface.xy, n, light);
        else if (surface.z > .5) shaded = ground(normalize(vec3(surface.xy * 2. - 1., 1.)));
        else shaded = rgb * light;
      } else opacity = .9;
      // Highlights roll off instead of clipping; the far side fades a little into the backdrop.
      shaded = mix(shaded, 1. - .4 * exp(1.5 - shaded * 2.5), step(.6, shaded));
      shaded = mix(shaded, backdrop, .34 * smoothstep(fog.x, fog.y, 1. / gl_FragCoord.w));
      pixel = vec4(shaded, opacity * cover);
    }
  `];

// Depth of the scene seen from the sun. The contact shadows (4) and the road family (20-29) cast nothing.
const SHADOW_SHADERS = [`${VERTEX_HEAD(true)}
    attribute vec3 position;
    attribute vec4 style;
    attribute vec3 material;
    uniform mat4 shadowMatrix;
    uniform float clearance;
    void main() {
      bool casts = abs(material.z - 4.) > .5 && (material.z < 19.5 || material.z > 29.5);
      vec4 p = shadowMatrix * vec4(position + vec3(0., 0., style.a * clearance), 1.);
      gl_Position = casts ? vec4(p.xyz * 2. - 1., 1.) : vec4(2., 2., 2., 1.);
    }
  `, `#version 300 es
    precision mediump float;
    void main() {}
  `];

// The backdrop: a seamless studio floor under the block with its soft shadow, up to a calm sky.
const BACKDROP_SHADERS = [`#version 300 es
    uniform vec3 right, upward, forward;
    out vec3 ray;
    void main() {
      vec2 p = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.);
      ray = forward + right * p.x + upward * p.y;
      gl_Position = vec4(p, 1., 1.);
    }
  `, `#version 300 es
    precision highp float;
    uniform vec3 camera, sun, low, middle, high;
    uniform vec4 block;
    uniform float glow;
    in vec3 ray;
    out vec4 pixel;
    void main() {
      vec3 r = normalize(ray);
      vec3 colour = mix(middle, high, smoothstep(0., .5, r.z));
      if (r.z < 0.) {
        vec2 p = camera.xy + r.xy * (block.z - camera.z) / min(r.z, -.0001);
        float reach = length(p) / block.w;
        colour = mix(middle, low, 1. - exp(r.z * 3.6));
        // Pool of light around the block, and its shadow: tight at the foot, wide around it.
        colour *= 1. + .55 * glow * exp(-reach * reach * .55);
        vec2 q = abs(p) - block.xy, s = abs(p + sun.xy * block.w * .035) - block.xy;
        float near = length(max(q, 0.)) / block.w, thrown = length(max(s, 0.)) / block.w;
        colour *= 1. - .34 * exp(-near * 34.) - .26 * exp(-thrown * 7.);
      }
      float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5;
      pixel = vec4(colour + dither / 255., .84);   // the stage and its mark show through a little
    }
  `];

const MAX_PIXELS = 2.6e6;
const THEMES = {
  dark: { low: [0.118, 0.140, 0.154], middle: [0.365, 0.410, 0.430], high: [0.10, 0.128, 0.150], glow: 1 },
  light: { low: [0.80, 0.825, 0.83], middle: [0.925, 0.94, 0.945], high: [0.66, 0.755, 0.83], glow: 0.12 },
};

function build(gl, [vertexSource, fragmentSource]) {
  const vertex = shader(gl, gl.VERTEX_SHADER, vertexSource);
  const fragment = shader(gl, gl.FRAGMENT_SHADER, fragmentSource);
  const program = gl.createProgram();
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  ['position', 'style', 'material'].forEach((name, i) => gl.bindAttribLocation(program, i, name));
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const details = gl.getProgramInfoLog(program);
    gl.deleteProgram(program);
    throw new Error(`Terrain shader could not link: ${details}`);
  }
  const uniforms = {};
  return { program, at: (name) => (uniforms[name] ??= gl.getUniformLocation(program, name)) };
}

export function terrainRenderer(canvas) {
  const options = { alpha: true, antialias: true };
  const modern = canvas.getContext('webgl2', options);
  const gl = modern || canvas.getContext('webgl', options);
  if (!gl || gl.isContextLost()) throw new Error('WebGL unavailable');
  const lit = !!modern || !!gl.getExtension('OES_standard_derivatives');
  const main = build(gl, SHADERS(!!modern, lit));
  const back = modern && build(gl, BACKDROP_SHADERS);
  const faces = gl.createBuffer(), edges = gl.createBuffer();
  let shadow = null, scene = null, theme = THEMES.dark;
  let { width, height } = canvas.getBoundingClientRect();
  function resize(w, h) { width = w; height = h; }
  gl.clearColor(0, 0, 0, 0);
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.depthFunc(gl.LEQUAL);
  for (let i = 0; i < 3; i++) gl.enableVertexAttribArray(i);

  function dropShadow() {
    if (!shadow) return;
    gl.deleteTexture(shadow.texture);
    gl.deleteFramebuffer(shadow.target);
    gl.deleteProgram(shadow.pass.program);
    shadow = null;
  }
  // A depth texture seen from the sun; null when this computer cannot have one.
  function shadowOf({ width: w, height: h }) {
    if (!modern) return null;
    const size = Math.min(Math.hypot(w, h) > 150 ? 4096 : 2048, gl.getParameter(gl.MAX_TEXTURE_SIZE) || 2048);
    if (shadow?.size === size) return shadow;
    dropShadow();
    const texture = gl.createTexture(), target = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT16, size, size);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, texture, 0);
    const complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!complete) {
      gl.deleteTexture(texture);
      gl.deleteFramebuffer(target);
      return null;
    }
    return { size, texture, target, pass: build(gl, SHADOW_SHADERS), drawnAt: null };
  }
  function setScene({ triangles, lines, ...bounds }) {
    const [x, y, z] = bounds.sun || [0.46, -0.66, 0.6], length = Math.hypot(x, y, z);
    scene = {
      ...bounds, sun: [x / length, y / length, z / length],
      faceCount: triangles.length / TERRAIN_VERTEX_BYTES, edgeCount: lines.length / TERRAIN_VERTEX_BYTES,
    };
    gl.bindBuffer(gl.ARRAY_BUFFER, faces);
    gl.bufferData(gl.ARRAY_BUFFER, triangles, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, edges);
    gl.bufferData(gl.ARRAY_BUFFER, lines, gl.STATIC_DRAW);
    shadow = shadowOf(scene);
    if (shadow) shadow.drawnAt = null;
  }
  const render = (buffer, mode, count) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, TERRAIN_VERTEX_BYTES, 0);
    gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, true, TERRAIN_VERTEX_BYTES, 12);
    gl.vertexAttribPointer(2, 3, gl.UNSIGNED_BYTE, false, TERRAIN_VERTEX_BYTES, 16);
    gl.drawArrays(mode, 0, count);
  };
  // Cast shadows, redrawn only for a new scene or mounting height: orbiting leaves them still.
  function drawShadow(clearance) {
    if (!shadow || shadow.drawnAt === clearance) return;
    const { matrix, texel } = shadowFrame(scene, clearance, shadow.size);
    Object.assign(shadow, { matrix, texel, drawnAt: clearance });
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, shadow.target);
    gl.viewport(0, 0, shadow.size, shadow.size);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(shadow.pass.program);
    gl.uniformMatrix4fv(shadow.pass.at('shadowMatrix'), false, matrix);
    gl.uniform1f(shadow.pass.at('clearance'), clearance);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1.5, 3);
    render(faces, gl.TRIANGLES, scene.faceCount);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  function drawBackdrop({ right, up, eye, camera, distance, sx, sy }) {
    gl.useProgram(back.program);
    gl.depthMask(false);
    gl.uniform3fv(back.at('right'), right.map((value) => value / (sx * distance)));
    gl.uniform3fv(back.at('upward'), up.map((value) => value / (sy * distance)));
    gl.uniform3fv(back.at('forward'), eye.map((value) => -value));
    gl.uniform3fv(back.at('camera'), camera);
    gl.uniform3fv(back.at('sun'), scene.sun);
    for (const name of ['low', 'middle', 'high']) gl.uniform3fv(back.at(name), theme[name]);
    gl.uniform1f(back.at('glow'), theme.glow);
    gl.uniform4f(back.at('block'), scene.width / 2, scene.height / 2, scene.low, Math.hypot(scene.width, scene.height) / 2);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 3, 1);
    gl.depthMask(true);
  }
  const pixels = () => {
    // Sharp on dense screens, within what integrated graphics can fill.
    const ratio = Math.min(2, window.devicePixelRatio || 1, Math.max(1, Math.sqrt(MAX_PIXELS / (width * height))));
    return [Math.round(width * ratio), Math.round(height * ratio)];
  };
  function draw(view, clearance) {
    if (!scene || gl.isContextLost()) return;
    const [w, h] = pixels();
    if (!w || !h) return;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    drawShadow(clearance);
    gl.viewport(0, 0, w, h);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const frame = cameraFrame(view, scene, clearance, w, h);
    const { right, up, eye, camera, target, distance, span, near, far, sx, sy } = frame;
    if (back) drawBackdrop(frame);
    gl.useProgram(main.program);
    gl.uniform3fv(main.at('horizontal'), right.map((value) => value * sx));
    gl.uniform3fv(main.at('vertical'), up.map((value) => value * sy));
    gl.uniform3fv(main.at('towards'), eye);
    gl.uniform3f(main.at('lens'), distance, (far + near) / (far - near), -2 * far * near / (far - near));
    gl.uniform3fv(main.at('target'), target);
    gl.uniform3fv(main.at('camera'), camera);
    gl.uniform3fv(main.at('sun'), scene.sun);
    gl.uniform3fv(main.at('backdrop'), theme.middle);
    gl.uniform2f(main.at('fog'), 1 - 0.25 * span / distance, 1 + 1.7 * span / distance);
    gl.uniform1f(main.at('clearance'), clearance);
    gl.uniform1f(main.at('focus'), Math.min(w, h) * frame.scale / 2);
    if (modern) {
      gl.uniform3f(main.at('shadowSize'), shadow?.size || 1, shadow ? shadow.texel * 1.6 : 0, shadow ? 1 : 0);
      if (shadow) {
        gl.uniformMatrix4fv(main.at('shadowMatrix'), false, shadow.matrix);
        gl.bindTexture(gl.TEXTURE_2D, shadow.texture);
      }
    }
    gl.uniform1f(main.at('lineMode'), 0);
    render(faces, gl.TRIANGLES, scene.faceCount);
    gl.uniform1f(main.at('lineMode'), 1);
    render(edges, gl.LINES, scene.edgeCount);
  }
  /** The view that frames the plots of the current scene. */
  const fit = (view, clearance) => (scene ? fitted(view, scene, clearance, width, height, scene.plot) : view);
  /** The camera of a view over the current scene, in CSS pixels; null before there is one. */
  const frameOf = (view, clearance) => (scene && width && height ? cameraFrame(view, scene, clearance, width, height) : null);
  function setTheme(name) { theme = THEMES[name] || THEMES.dark; }
  function destroy() {
    dropShadow();
    gl.deleteBuffer(faces);
    gl.deleteBuffer(edges);
    gl.deleteProgram(main.program);
    if (back) gl.deleteProgram(back.program);
  }
  return { setScene, setTheme, resize, draw, fit, frameOf, destroy };
}
