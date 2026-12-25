import { LIGHTING, LIGHT_UNIFORMS, MEADOW, NOISE, SKY } from './shader-common.js?v=__BUILD__';

const HEAD = (kind) => `#version 300 es
    #define HDR
    precision highp float;
    precision highp sampler2D;
    precision highp sampler2DShadow;
    ${kind === 'vertex' ? 'uniform vec3 horizontal, vertical, towards, lens, target;\n    uniform vec2 jitter;' : ''}
    uniform vec3 camera;
    ${LIGHT_UNIFORMS}
`;
const PLACE = `
    vec4 place(vec3 p) {
      vec3 q = p - target;
      float ahead = lens.x - dot(q, towards), w = ahead / lens.x;
      return vec4(dot(q, horizontal) + jitter.x * w, dot(q, vertical) + jitter.y * w, (ahead * lens.y + lens.z) / lens.x, w);
    }
`;
/** Blades of grass near the camera: the card invents them on a grid that stays with the ground. */
export const BLADES = 7;
export const TUFT_SHADERS = [`${HEAD('vertex')}
    uniform highp sampler2D noise, heights, taken;
    uniform vec4 grid;          // corner of the patch in cells (x, y), size of a cell (m), cells across
    uniform vec4 land;          // west, south, dx, dy of the terrain, from its middle
    uniform vec3 field_;        // how tall (0..1), half width and half height of the block
    out vec3 at, tone;
    out float up;
    #define NOISE_AT(p) textureLod(noise, p, 0.)
    ${MEADOW}
    ${NOISE}
    ${PLACE}
    float groundAt(vec2 p) {
      ivec2 last = textureSize(heights, 0) - 1;
      vec2 g = clamp((p - land.xy) / land.zw, vec2(0.), vec2(last));
      ivec2 i = min(ivec2(g), last - 1);
      vec2 f = g - vec2(i);
      float a = texelFetch(heights, i, 0).r, c = texelFetch(heights, i + 1, 0).r;
      return f.x >= f.y ? a * (1. - f.x) + texelFetch(heights, i + ivec2(1, 0), 0).r * (f.x - f.y) + c * f.y
        : a * (1. - f.y) + texelFetch(heights, i + ivec2(0, 1), 0).r * (f.y - f.x) + c * f.x;
    }
    const int ORDER[9] = int[9](0, 1, 2, 2, 1, 3, 2, 3, 4);
    void main() {
      int across = int(grid.w);
      vec2 id = grid.xy + vec2(gl_InstanceID % across, gl_InstanceID / across);
      vec2 wrapped_ = mod(id, 977.);
      vec3 luck = vec3(grain(wrapped_), grain(wrapped_ + 31.7), grain(wrapped_ + 71.3));
      vec2 p = (id + luck.xy) * grid.z;
      vec2 middle = (grid.xy + grid.w * .5) * grid.z;
      float far = length(p - middle) / (grid.w * .5 * grid.z);
      float bare;
      vec3 meadowly = meadowTint(p, bare);
      float tall = field_.x * smoothstep(1., .72, far) * (.55 + .75 * luck.z) * (1. - .8 * bare);
      tall *= .6 + .9 * textureLod(noise, p / 11., 0.).z;
      if (any(greaterThan(abs(p), field_.yz)) || textureLod(taken, p / (field_.yz * 2.) + .5, 0.).r > .1 || tall < .12) {
        gl_Position = vec4(2., 2., 2., 1.);
        return;
      }
      int blade = gl_VertexID / 9, k = ORDER[gl_VertexID % 9];
      float turn = float(blade) * 2.4 + luck.x * 6.3, lean = .35 + .5 * grain(wrapped_ + float(blade) * 5.1);
      vec2 way = vec2(cos(turn), sin(turn)), side = vec2(-way.y, way.x);
      float t = k < 2 ? 0. : k < 4 ? .55 : 1., high = .13 * tall * (.7 + .6 * fract(luck.y * 7. + float(blade) * .37));
      float width = .0052 * (1. - t * .55) * (k == 4 ? 0. : k % 2 == 0 ? -1. : 1.) * (1. + 2. * smoothstep(.2, 1., far));
      vec2 q = p + way * (.025 + lean * high * t * t) + side * width;
      at = vec3(q, groundAt(q) + high * t * (1. - .25 * lean * t));
      up = t;
      bool dry = fract(luck.z * 13. + float(blade) * .29) < .16;
      tone = (dry ? vec3(.270, .225, .125) : vec3(.096, .128, .044)) * meadowly * (.8 + .5 * luck.y);
      gl_Position = place(at);
    }
  `, `${HEAD('fragment')}
    in vec3 at, tone;
    in float up;
    out vec4 pixel;
    ${NOISE}
    ${SKY}
    ${LIGHTING(true)}
    void main() {
      vec3 n = vec3(0., 0., 1.);
      findShadows(at + vec3(0., 0., .03), n);
      vec3 light = lighting(n) + sunlight * sunlit * .5 * up * pow(max(dot(normalize(at - camera), sun), 0.), 2.);
      pixel = vec4(tone * light * mix(.42, 1.35, up), 1.);
    }
  `];

/** Where no grass grows: roads, gravel, slabs and equipment, seen from above. */
export const TAKEN_SHADERS = [`#version 300 es
    in vec3 position;
    in vec4 style;
    in vec3 material;
    uniform vec2 block;
    void main() {
      float kind = material.z;
      bool takes = (kind > 9.5 && kind < 23.5) || kind > 29.5;
      gl_Position = takes ? vec4(position.xy / block, 0., 1.) : vec4(2., 2., 2., 1.);
    }
  `, `#version 300 es
    precision mediump float;
    out vec4 pixel;
    void main() { pixel = vec4(1.); }
  `];
