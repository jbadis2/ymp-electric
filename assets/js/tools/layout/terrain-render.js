/**
 * PV Layout 3D: the renderer. On WebGL 2 the scene is lit by a painted sky, stands in its
 * landscape and grows into a soft, photographic picture while the view rests (render-film.js).
 * Where the graphics card cannot do that, the same scene is drawn plainly over the page.
 */
import { TERRAIN_VERTEX_BYTES } from './scene-kit.js?v=__BUILD__';
import { cameraFrame, fitted, seenBlock, shadowFrame } from './terrain-camera.js?v=__BUILD__';
import { LIGHTING, LIGHT_UNIFORMS, MEADOW, MOODS, NOISE, SKY } from './shader-common.js?v=__BUILD__';
import { GROUND_SURFACES } from './shader-ground.js?v=__BUILD__';
import { PANEL_SURFACES } from './shader-panels.js?v=__BUILD__';
import { EQUIPMENT_SURFACES } from './shader-equipment.js?v=__BUILD__';
import { ROAD_SURFACES } from './shader-roads.js?v=__BUILD__';
import { BACKDROP_SHADERS, PANORAMA_SHADERS } from './shader-sky.js?v=__BUILD__';
import { BLADES, HAZE, TAKEN_SHADERS, TREE_SHADERS, TUFT_SHADERS } from './shader-nature.js?v=__BUILD__';
import { filmOf } from './render-film.js?v=__BUILD__';
import { sceneTextures } from './render-textures.js?v=__BUILD__';
import { treeMesh } from './scene-land.js?v=__BUILD__';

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
  ? '#version 300 es\nprecision highp float;\nprecision highp sampler2D;\n#define varying in\nout vec4 pixel;\n'
  : `${lit ? '#extension GL_OES_standard_derivatives : enable\n' : ''}
#ifdef GL_FRAGMENT_PRECISION_HIGH
  precision highp float;
#else
  precision mediump float;
#endif
#define pixel gl_FragColor
`);

// The scene. With `lit`, each face takes its normal from screen-space derivatives. With `film`
// the light leaves as it is; without it the shader brings it to the screen itself.
const SHADERS = (modern, lit, film) => [`${VERTEX_HEAD(modern)}
    attribute vec3 position;
    attribute vec4 style;
    attribute vec3 material;
    uniform vec3 horizontal, vertical, towards;
    uniform vec3 lens;
    uniform vec3 target;
    uniform vec2 jitter;
    uniform mediump float clearance;
    varying mediump vec3 rgb;
    varying mediump vec3 surface;
    varying vec3 world;
    void main() {
      vec3 p = position + vec3(0., 0., style.a * clearance);
      vec3 q = p - target;
      // Metres in front of the camera; the picture has its true scale at the target.
      float ahead = lens.x - dot(q, towards), w = ahead / lens.x;
      gl_Position = vec4(dot(q, horizontal) + jitter.x * w, dot(q, vertical) + jitter.y * w, (ahead * lens.y + lens.z) / lens.x, w);
      rgb = style.rgb;
      surface = vec3(material.xy / 255., material.z);
      world = p;
    }
  `, `${FRAGMENT_HEAD(modern, lit)}
    ${film ? '#define HDR' : ''}
    uniform float focus;
    uniform float lineMode;
    uniform vec3 camera, block;
    uniform vec2 haze;
    uniform vec3 contours;          // step (m, 0 for none), elevation of the middle, strength
    uniform mediump float clearance;
    varying mediump vec3 rgb;
    varying mediump vec3 surface;
    varying vec3 world;
    // Of this pixel: direction to the camera, scale, and its colour in linear light.
    vec3 eye;
    float pixelsPerMetre;
    vec3 tint;
    // Opacity a surface may lower: soft edges, paint and mesh that fade from afar.
    float cover = 1.;
    ${film ? 'uniform sampler2D noise, meadow, grit;\n    #define NOISE_AT(p) texture(noise, p)' : ''}
    ${LIGHT_UNIFORMS}${NOISE}${SKY}${LIGHTING(modern)}${MEADOW}${film ? HAZE : ''}

    vec3 facing() {
      ${lit ? `vec3 n = normalize(cross(dFdx(world), dFdy(world)));
      return dot(n, eye) < 0. ? -n : n;` : 'return vec3(0., 0., 1.);'}
    }
${PANEL_SURFACES}${GROUND_SURFACES}${EQUIPMENT_SURFACES}${ROAD_SURFACES}
    // Lines of equal height, every fifth one stronger.
    vec3 contoured(vec3 colour) {
      ${modern ? `float level = (world.z + contours.y) / contours.x, wide = max(fwidth(level), 1e-5);
      float every = abs(fract(level + .5) - .5) / wide, fifth = abs(fract(level * .2 + .5) - .5) * 5. / wide;
      float seen = smoothstep(.45, .16, wide);
      float line_ = max(smoothstep(1.5, .4, every) * .55 * seen, smoothstep(2.1, .8, fifth) * .95 * smoothstep(1.6, .7, wide));
      return mix(colour, vec3(1.9, 2.05, 1.75), line_ * contours.z);` : 'return colour;'}
    }

    void main() {
      vec3 shaded;
      float opacity = 1., kind = surface.z;
      eye = normalize(camera - world);
      pixelsPerMetre = focus * gl_FragCoord.w;
      tint = pow(rgb, vec3(2.2));
      if (kind > 3.5 && kind < 4.5) {
        // Under a table the sky is hidden too; a still view finds that shadow by itself.
        vec2 edge = min(surface.xy, 1. - surface.xy);
        opacity = smoothstep(0., .22, edge.x) * smoothstep(0., .30, edge.y)
          * smoothstep(.06, .30, clearance) * .42 / (1. + clearance * .20) * (1. - refined);
        if (opacity < .005) discard;
        shaded = tint;
      } else if (kind > 24.5 && kind < 25.5) {
        opacity = .62 * smoothstep(1., .15, length(surface.xy * 2. - 1.));
        shaded = tint;
      } else if (lineMode < .5) {
        bool ground = (kind > .5 && kind < 1.5) || (kind > 28.5 && kind < 29.5);
        vec3 n = ground ? normalize(vec3(surface.xy * 2. - 1., 1.)) : facing();
        ${modern ? 'if (kind < 28.5 || kind > 29.5) findShadows(world, n);' : ''}
        if (kind > 29.5) shaded = equipmentSurface(kind, surface.xy, n);
        else if (kind > 28.5) shaded = groundSurface(kind, n);
        else if (kind > 19.5) shaded = roadSurface(kind, surface.xy, n);
        else if (kind > 9.5) shaded = equipmentSurface(kind, surface.xy, n);
        else if (kind > 4.5) shaded = rackSurface(kind, surface.xy, n);
        else if (kind > 1.5) shaded = glass(surface.xy, n);
        else if (kind > .5) shaded = groundSurface(kind, n);
        else shaded = tint * lighting(n);
        if (contours.x > 0. && ((kind > .5 && kind < 1.5) || (kind > 19.5 && kind < 20.5))) shaded = contoured(shaded);
      } else { opacity = .8; shaded = tint * 1.6; }
      ${film ? 'shaded = through(shaded, world);' : `shaded *= .62;
      shaded = clamp(shaded * (2.51 * shaded + .03) / (shaded * (2.43 * shaded + .59) + .14), 0., 1.);
      shaded = pow(shaded, vec3(.4545));`}
      pixel = vec4(shaded, opacity * cover);
    }
  `];

// Depth of the scene seen from the sun or a piece of sky. The contact shadows (4) and the road family (20-29) cast nothing.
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

const MAX_PIXELS = 2.6e6;
const PASSES = 80;                // of a still view, until its light is smooth
const SUN_SIZE = 0.011;           // radius of the sun for its soft shadows (radians, a little larger than life)
const GRASS_CELLS = 150;          // tufts across the patch of blades near the camera
const UNIT = { shadowMap: 0, skyMap: 1, panorama: 2, noise: 3, meadow: 4, grit: 5, leaves: 6, heights: 7, taken: 8 };
const BASE_PART = 1, MIN_PART = 0.6;   // share of the full size a moving view is drawn at

function build(gl, [vertexSource, fragmentSource]) {
  const vertex = shader(gl, gl.VERTEX_SHADER, vertexSource);
  const fragment = shader(gl, gl.FRAGMENT_SHADER, fragmentSource);
  const program = gl.createProgram();
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  if (/\bmaterial;/.test(vertexSource)) ['position', 'style', 'material'].forEach((name, i) => gl.bindAttribLocation(program, i, name));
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

/** Evenly spread numbers 0..1 in two dimensions, the i-th of an endless row. */
const spread = (i) => [(0.5 + i * 0.7548776662) % 1, (0.5 + i * 0.5698402910) % 1];
const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((value) => value / l); };

export function terrainRenderer(canvas) {
  const options = { alpha: true, antialias: false, preserveDrawingBuffer: false };
  const modern = canvas.getContext('webgl2', options);
  const gl = modern || canvas.getContext('webgl', { ...options, antialias: true });
  if (!gl || gl.isContextLost()) throw new Error('WebGL unavailable');
  const lit = !!modern || !!gl.getExtension('OES_standard_derivatives');
  const film = modern && filmOf(gl, (sources) => build(gl, sources));
  const main = build(gl, SHADERS(!!modern, lit, !!film));
  const nature = film && {
    back: build(gl, BACKDROP_SHADERS), sky: build(gl, PANORAMA_SHADERS), trees: build(gl, TREE_SHADERS), tufts: build(gl, TUFT_SHADERS),
    taken: build(gl, TAKEN_SHADERS), textures: sceneTextures(gl),
  };
  const faces = gl.createBuffer(), edges = gl.createBuffer();
  let country = null;             // land, trees, heights and the map of where grass grows, of this scene
  let shadow = null, scene = null, mood = MOODS.dark, painted = null, contours = null;
  let last = null, part = BASE_PART;
  let { width, height } = canvas.getBoundingClientRect();
  function resize(w, h) { width = w; height = h; }
  gl.clearColor(0, 0, 0, 0);
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.depthFunc(gl.LEQUAL);
  for (let i = 0; i < 3; i++) gl.enableVertexAttribArray(i);
  const bind = (name, texture) => { gl.activeTexture(gl.TEXTURE0 + UNIT[name]); gl.bindTexture(gl.TEXTURE_2D, texture); };
  const smooth = (wrapS, filter = gl.LINEAR, small = filter) => {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, small);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapS);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  };

  /** A depth texture that shadows are cast into; null when this computer cannot have one. */
  function depthMap(name, size) {
    const texture = gl.createTexture(), target = gl.createFramebuffer();
    bind(name, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT16, size, size);
    smooth(gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, texture, 0);
    const complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (complete) return { name, size, texture, target };
    gl.deleteTexture(texture);
    gl.deleteFramebuffer(target);
    return null;
  }
  function dropShadow() {
    if (!shadow) return;
    for (const map of [shadow.sun, shadow.sky]) if (map) { gl.deleteTexture(map.texture); gl.deleteFramebuffer(map.target); }
    gl.deleteProgram(shadow.pass.program);
    shadow = null;
  }
  function shadowOf({ width: w, height: h }) {
    if (!modern) return null;
    const size = Math.min(Math.hypot(w, h) > 150 ? 4096 : 2048, gl.getParameter(gl.MAX_TEXTURE_SIZE) || 2048);
    if (shadow?.sun.size === size) return shadow;
    dropShadow();
    const own = depthMap('shadowMap', size);
    return own && { sun: own, sky: film ? depthMap('skyMap', 2048) : null, pass: build(gl, SHADOW_SHADERS), drawnAt: null };
  }

  /** The sky as light sees it: painted once for a mood and a sun. */
  function paintSky() {
    if (!film || (painted?.mood === mood && painted.sun === scene.sun)) return;
    const W = 2048, H = 1024, pass = nature.sky;
    if (!painted) {
      painted = { texture: gl.createTexture(), target: gl.createFramebuffer() };
      bind('panorama', painted.texture);
      gl.texStorage2D(gl.TEXTURE_2D, 10, gl.RGBA16F, W, H);
      smooth(gl.REPEAT, gl.LINEAR, gl.LINEAR_MIPMAP_LINEAR);
      gl.bindFramebuffer(gl.FRAMEBUFFER, painted.target);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, painted.texture, 0);
    }
    Object.assign(painted, { mood, sun: scene.sun });
    gl.bindFramebuffer(gl.FRAMEBUFFER, painted.target);
    gl.viewport(0, 0, W, H);
    gl.useProgram(pass.program);
    lightOf(pass);
    gl.uniform3fv(pass.at('clouds'), mood.clouds);
    gl.uniform3fv(pass.at('shade'), mood.shade);
    whole(() => gl.drawArraysInstanced(gl.TRIANGLES, 0, 3, 1));
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    bind('panorama', painted.texture);
    gl.generateMipmap(gl.TEXTURE_2D);
  }
  /** Draws over everything: no depth, no blending. */
  function whole(paint) {
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    paint();
    gl.enable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
  }
  function lightOf(pass) {
    gl.uniform3fv(pass.at('sun'), scene.sunNow || scene.sun);
    for (const name of ['sunlight', 'skylight', 'bounce', 'horizon', 'zenith', 'glow']) gl.uniform3fv(pass.at(name), mood[name]);
  }

  function dropCountry() {
    if (!country) return;
    gl.deleteBuffer(country.land);
    gl.deleteBuffer(country.trees);
    gl.deleteBuffer(country.crown);
    gl.deleteVertexArray(country.wood);
    gl.deleteVertexArray(country.bare);
    gl.deleteTexture(country.heights);
    gl.deleteTexture(country.taken);
    country = null;
  }
  function countryOf({ land, grid }) {
    dropCountry();
    if (!film || !land || !grid) return;
    const buffer = (data) => { const made = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, made); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); return made; };
    const crown = treeMesh(), wood = gl.createVertexArray();
    country = {
      land: buffer(land.triangles), landCount: land.triangles.length / TERRAIN_VERTEX_BYTES,
      crown: buffer(crown), crownCount: crown.length / 5, trees: buffer(land.trees), treeCount: land.trees.length / 6, wood, bare: gl.createVertexArray(), grid,
    };
    gl.bindVertexArray(wood);
    const point = (at, size, stride, from, each) => {
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, size, gl.FLOAT, false, stride, from);
      gl.vertexAttribDivisor(at, each);
    };
    gl.bindBuffer(gl.ARRAY_BUFFER, country.crown);
    point(0, 3, 20, 0, 0);
    point(1, 2, 20, 12, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, country.trees);
    point(2, 4, 24, 0, 1);
    point(3, 2, 24, 16, 1);
    gl.bindVertexArray(null);
    country.heights = gl.createTexture();
    bind('heights', country.heights);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, grid.columns + 1, grid.rows + 1, 0, gl.RED, gl.FLOAT, grid.heights);
    smooth(gl.CLAMP_TO_EDGE, gl.NEAREST);
    // where roads, slabs and equipment are, from above: no grass there
    const size = 2048, target = gl.createFramebuffer(), pass = nature.taken;
    country.taken = gl.createTexture();
    bind('taken', country.taken);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, size, size);
    smooth(gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, country.taken, 0);
    gl.viewport(0, 0, size, size);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(pass.program);
    gl.uniform2f(pass.at('block'), scene.width / 2, scene.height / 2);
    whole(() => render(faces, gl.TRIANGLES, scene.faceCount));
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(target);
  }

  function setScene({ triangles, lines, ...bounds }) {
    scene = {
      ...bounds, sun: unit(bounds.sun || [0.46, -0.66, 0.6]),
      faceCount: triangles.length / TERRAIN_VERTEX_BYTES, edgeCount: lines.length / TERRAIN_VERTEX_BYTES,
    };
    gl.bindBuffer(gl.ARRAY_BUFFER, faces);
    gl.bufferData(gl.ARRAY_BUFFER, triangles, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, edges);
    gl.bufferData(gl.ARRAY_BUFFER, lines, gl.STATIC_DRAW);
    countryOf(scene);
    shadow = shadowOf(scene);
    if (shadow) shadow.drawnAt = null;
    last = null;
  }
  function render(buffer, mode, count) {
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, TERRAIN_VERTEX_BYTES, 0);
    gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, true, TERRAIN_VERTEX_BYTES, 12);
    gl.vertexAttribPointer(2, 3, gl.UNSIGNED_BYTE, false, TERRAIN_VERTEX_BYTES, 16);
    gl.drawArrays(mode, 0, count);
  }

  function castShadows(map, { matrix, texel }, clearance) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, map.target);
    gl.viewport(0, 0, map.size, map.size);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(shadow.pass.program);
    gl.uniformMatrix4fv(shadow.pass.at('shadowMatrix'), false, matrix);
    gl.uniform1f(shadow.pass.at('clearance'), clearance);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1.5, 3);
    render(faces, gl.TRIANGLES, scene.faceCount);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    Object.assign(map, { matrix, texel });
  }
  // The shadows of a moving view are redrawn only for a new scene or mounting height: orbiting leaves them still.
  function drawShadow(clearance) {
    if (!shadow || shadow.drawnAt === clearance) return;
    castShadows(shadow.sun, shadowFrame(scene, clearance, shadow.sun.size), clearance);
    shadow.drawnAt = clearance;
  }

  function cameraOf(pass, frame, jitter) {
    const { right, up, eye, camera, target, distance, near, far, sx, sy } = frame;
    gl.uniform3fv(pass.at('horizontal'), right.map((value) => value * sx));
    gl.uniform3fv(pass.at('vertical'), up.map((value) => value * sy));
    gl.uniform3fv(pass.at('towards'), eye);
    gl.uniform3f(pass.at('lens'), distance, (far + near) / (far - near), -2 * far * near / (far - near));
    gl.uniform3fv(pass.at('target'), target);
    gl.uniform3fv(pass.at('camera'), camera);
    gl.uniform2fv(pass.at('jitter'), jitter);
    // The air is clear up to the plant and thickens towards the hills.
    gl.uniform2f(pass.at('haze'), 0.085 / frame.span, distance * 0.8);
    lightOf(pass);
    if (film) for (const name of ['panorama', 'noise']) if (pass.at(name) !== null) gl.uniform1i(pass.at(name), UNIT[name]);
  }
  function shadowsOf(pass, skyward) {
    gl.uniform1f(pass.at('refined'), skyward ? 1 : 0);
    gl.uniform3fv(pass.at('skyward'), skyward || [0, 0, 1]);
    if (!modern) return;
    gl.uniform1i(pass.at('shadowMap'), UNIT.shadowMap);
    gl.uniform1i(pass.at('skyMap'), UNIT.skyMap);
    gl.uniform4f(pass.at('shadowSize'), shadow?.sun.size || 1, shadow ? shadow.sun.texel * 1.6 : 0, shadow ? 1 : 0, (shadow?.sky?.texel || 0) * 1.6);
    if (!shadow) return;
    bind('shadowMap', shadow.sun.texture);
    gl.uniformMatrix4fv(pass.at('shadowMatrix'), false, shadow.sun.matrix);
    if (skyward) {
      bind('skyMap', shadow.sky.texture);
      gl.uniformMatrix4fv(pass.at('skyMatrix'), false, shadow.sky.matrix);
    }
  }

  function drawSky(frame, jitter) {
    const { right, up, eye, distance, sx, sy } = frame, pass = nature.back;
    gl.useProgram(pass.program);
    gl.uniform3fv(pass.at('right'), right.map((value) => value / (sx * distance)));
    gl.uniform3fv(pass.at('upward'), up.map((value) => value / (sy * distance)));
    gl.uniform3fv(pass.at('forward'), eye.map((value, i) => -value - (right[i] * jitter[0] / sx + up[i] * jitter[1] / sy) / distance));
    gl.uniform1i(pass.at('panorama'), UNIT.panorama);
    lightOf(pass);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 3, 1);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
  }
  function drawTrees(frame, jitter) {
    const pass = nature.trees;
    gl.useProgram(pass.program);
    cameraOf(pass, frame, jitter);
    bind('leaves', nature.textures.leaves);
    gl.uniform1i(pass.at('leaves'), UNIT.leaves);
    gl.bindVertexArray(country.wood);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, country.crownCount, country.treeCount);
    gl.bindVertexArray(null);
  }
  // Blades of grass stand around the target once they are a few pixels tall.
  function drawTufts(frame, jitter, skyward, dense) {
    const pixelsPerMetre = dense * frame.scale / 2, tall = Math.max(0, Math.min(1, (pixelsPerMetre - 16) / 24));
    if (!tall) return;
    const { grid } = country, pass = nature.tufts, cell = Math.max(0.16, Math.min(0.34, 13 / pixelsPerMetre));
    // the patch reaches a little farther behind the target than in front of it
    const ahead = GRASS_CELLS * cell * 0.10, flat = Math.hypot(frame.eye[0], frame.eye[1]) || 1;
    const middle = [frame.target[0] - frame.eye[0] / flat * ahead, frame.target[1] - frame.eye[1] / flat * ahead];
    gl.useProgram(pass.program);
    cameraOf(pass, frame, jitter);
    shadowsOf(pass, skyward);
    bind('heights', country.heights);
    bind('taken', country.taken);
    for (const name of ['heights', 'taken']) gl.uniform1i(pass.at(name), UNIT[name]);
    gl.uniform4f(pass.at('grid'), ...middle.map((value) => Math.round(value / cell - GRASS_CELLS / 2)), cell, GRASS_CELLS);
    gl.uniform4f(pass.at('land'), grid.west, grid.south, grid.dx, grid.dy);
    gl.uniform3f(pass.at('field_'), tall, scene.width / 2, scene.height / 2);
    gl.bindVertexArray(country.bare);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, BLADES * 9, GRASS_CELLS * GRASS_CELLS);
    gl.bindVertexArray(null);
  }

  /** One picture of the scene into the target that is open. */
  function paint(frame, clearance, [w, h], jitter = [0, 0], skyward = null) {
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const wide = country ? { ...frame, far: Math.max(frame.far, frame.span * 32) } : frame, dense = Math.min(w, h);
    if (film) {
      bind('panorama', painted.texture);
      bind('noise', nature.textures.noise);
      drawSky(wide, jitter);
    }
    gl.useProgram(main.program);
    cameraOf(main, wide, jitter);
    shadowsOf(main, skyward);
    gl.uniform3f(main.at('block'), scene.width / 2, scene.height / 2, frame.span);
    gl.uniform3f(main.at('contours'), contours?.step || 0, contours?.base || 0, contours ? 0.75 : 0);
    gl.uniform1f(main.at('clearance'), clearance);
    gl.uniform1f(main.at('focus'), dense * frame.scale / 2);
    if (film) for (const name of ['meadow', 'grit']) { bind(name, nature.textures[name]); gl.uniform1i(main.at(name), UNIT[name]); }
    gl.uniform1f(main.at('lineMode'), 0);
    if (country) render(country.land, gl.TRIANGLES, country.landCount);
    if (country) {
      drawTrees(wide, jitter);
      drawTufts(wide, jitter, skyward, dense);
      gl.useProgram(main.program);
    }
    render(faces, gl.TRIANGLES, scene.faceCount);
    gl.uniform1f(main.at('lineMode'), 1);
    render(edges, gl.LINES, scene.edgeCount);
  }

  const pixels = () => {
    // Sharp on dense screens, within what integrated graphics can fill.
    const ratio = Math.min(2, window.devicePixelRatio || 1, Math.max(1, Math.sqrt(MAX_PIXELS / (width * height))));
    return [Math.round(width * ratio), Math.round(height * ratio)];
  };
  /** Draws a view at once. While it rests, refine() then makes it better. */
  function draw(view, clearance) {
    if (!scene || gl.isContextLost()) return;
    const [w, h] = pixels();
    if (!w || !h) return;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    paintSky();
    scene.sunNow = null;
    drawShadow(clearance);
    const size = film ? [w, h].map((value) => Math.max(1, Math.round(value * part))) : [w, h];
    const frame = cameraFrame(view, scene, clearance, ...size);
    if (film && film.openMoving(...size)) {
      paint(frame, clearance, size);
      film.closeMoving();
      film.show(w, h, mood.exposure, 0);
      last = { view: { ...view }, clearance, w, h };
    } else {
      gl.viewport(0, 0, w, h);
      paint(frame, clearance, [w, h]);
    }
  }
  /**
   * One more pass of the view that was drawn last: another point of the sun, another piece of
   * the sky, a slightly moved pixel. False once the picture is finished.
   */
  function refine() {
    if (!last || !film || !shadow?.sky || gl.isContextLost()) return false;
    const { view, clearance, w, h } = last, i = film.count;
    if (i >= PASSES) return false;
    const [u, v] = spread(i), [ju, jv] = spread(i + 17), [su, sv] = spread(i + 5);
    const high = 0.03 + 0.97 * u, flat = Math.sqrt(1 - high * high), turn = v * 2 * Math.PI;
    const skyward = [Math.cos(turn) * flat, Math.sin(turn) * flat, high];
    const r = Math.sqrt(su) * SUN_SIZE, a = sv * 2 * Math.PI, { sun } = scene;
    scene.sunNow = unit([sun[0] + Math.cos(a) * r, sun[1] + Math.sin(a) * r, sun[2]]);
    const frame = cameraFrame(view, scene, clearance, w, h), seen = seenBlock(frame, scene, clearance);
    castShadows(shadow.sun, shadowFrame({ ...scene, sun: scene.sunNow }, clearance, shadow.sun.size, seen), clearance);
    castShadows(shadow.sky, shadowFrame({ ...scene, sun: skyward }, clearance, shadow.sky.size, seen), clearance);
    shadow.drawnAt = null;
    if (!film.openStill(w, h)) { last = null; return false; }
    paint(frame, clearance, [w, h], [(ju * 2 - 1) / w, (jv * 2 - 1) / h], skyward);
    film.closeStill();
    scene.sunNow = null;
    film.show(w, h, mood.exposure, Math.min(1, film.count / 14) ** 1.5);
    return film.count < PASSES;
  }
  /** A moving view that is slow to draw gives up some sharpness, which the rest brings back. */
  function pace(milliseconds) {
    if (milliseconds > 42) part = Math.max(MIN_PART, part - 0.1);
    else if (milliseconds < 22) part = Math.min(BASE_PART, part + 0.05);
  }
  /** The view that frames the plots of the current scene. */
  const fit = (view, clearance) => (scene ? fitted(view, scene, clearance, width, height, scene.plot) : view);
  /** The camera of a view over the current scene, in CSS pixels; null before there is one. */
  const frameOf = (view, clearance) => (scene && width && height ? cameraFrame(view, scene, clearance, width, height) : null);
  function setTheme(name) { mood = MOODS[name] || MOODS.dark; }
  /** Lines of equal height on the ground every `step` metres; `base` is the elevation of its middle. Null: none. */
  function setContours(lines) { contours = lines; }
  function destroy() {
    last = null;
    dropShadow();
    dropCountry();
    gl.deleteBuffer(faces);
    gl.deleteBuffer(edges);
    gl.deleteProgram(main.program);
    if (!film) return;
    film.destroy();
    if (painted) { gl.deleteTexture(painted.texture); gl.deleteFramebuffer(painted.target); }
    painted = null;
    const { textures, ...passes } = nature;
    for (const texture of Object.values(textures)) gl.deleteTexture(texture);
    for (const pass of Object.values(passes)) gl.deleteProgram(pass.program);
  }
  return { setScene, setTheme, setContours, resize, draw, refine, pace, fit, frameOf, destroy };
}
