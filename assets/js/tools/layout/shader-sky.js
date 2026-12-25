import { LIGHT_UNIFORMS, NOISE, SKY } from './shader-common.js?v=__BUILD__';

const COVER = `#version 300 es
    out vec2 at;
    void main() {
      at = vec2(gl_VertexID == 1 ? 2. : 0., gl_VertexID == 2 ? 2. : 0.);
      gl_Position = vec4(at * 2. - 1., 1., 1.);
    }
`;

/** PV Layout 3D: the upper half of the sky, painted once into a panorama: air, sun and clouds. */
export const PANORAMA_SHADERS = [COVER, `#version 300 es
    precision highp float;
    ${LIGHT_UNIFORMS}
    uniform vec3 clouds, shade;
    in vec2 at;
    out vec4 pixel;
    ${NOISE}
    float billow(vec2 p) {
      float sum = 0., part = .5;
      mat2 turn = mat2(1.6, 1.2, -1.2, 1.6);
      for (int i = 0; i < 7; i++) { sum += part * field(p); p = turn * p + 7.3; part *= .5; }
      return sum;
    }
    float cloudAt(vec2 p) {
      vec2 lean = vec2(billow(p * .7 + 3.1), billow(p * .7 + 17.)) - .5;
      return billow(p + lean * .9) + .22 * (billow(p * .28 + 40.) - .5);
    }
    void main() {
      float turn = (at.x - .5) * 6.2831853, z = at.y * at.y, flat_ = sqrt(max(0., 1. - z * z));
      vec3 r = vec3(cos(turn) * flat_, sin(turn) * flat_, z);
      float toSun = max(dot(r, sun), 0.);
      vec2 low = normalize(r.xy), sunLow = normalize(sun.xy);
      float side = .5 + .5 * dot(low, sunLow);
      vec3 colour = mix(horizon, zenith, 1. - exp(-z * 3.4));
      colour += glow * exp(-z * 6.) * (.10 + .55 * side * side * side);
      colour += sunlight * (.035 * pow(toSun, 6.) + .10 * pow(toSun, 60.) + .5 * pow(toSun, 900.));
      // high thin streaks, then heaps lit from the side of the sun
      vec2 p = r.xy / (z + .13);
      float streak = smoothstep(.46, .86, billow(vec2(p.x * .55 + p.y * .2, p.y * 1.7) + 11.)) * smoothstep(.02, .3, z);
      colour = mix(colour, clouds * .82, streak * .34);
      float heap = cloudAt(p * .95), depth = smoothstep(.515, .70, heap) * smoothstep(.012, .11, z);
      float lit = clamp(.55 + (heap - cloudAt(p * .95 + sunLow * .16)) * 4.2, 0., 1.);
      vec3 puff = mix(shade, clouds, lit) * (1. - .22 * depth) + sunlight * .16 * pow(toSun, 10.) * (1. - depth);
      colour = mix(colour, mix(puff, horizon, .55 * exp(-z * 9.)), depth * .92);
      colour += sunlight * 9. * smoothstep(.99955, .99975, toSun) * (1. - depth);
      pixel = vec4(colour, 1.);
    }
  `];

/** The sky behind the scene, from the panorama. */
export const BACKDROP_SHADERS = [`#version 300 es
    uniform vec3 right, upward, forward;
    out vec3 ray;
    void main() {
      vec2 p = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.);
      ray = forward + right * p.x + upward * p.y;
      gl_Position = vec4(p, 1., 1.);
    }
  `, `#version 300 es
    #define HDR
    precision highp float;
    ${LIGHT_UNIFORMS}
    in vec3 ray;
    out vec4 pixel;
    ${SKY}
    void main() {
      vec3 r = normalize(ray);
      r.z = max(r.z, .0005);
      pixel = vec4(skyAt(r, 0.), 1.);
    }
  `];

/** Adds one picture to the mean of a still view. */
export const COPY_SHADERS = [COVER, `#version 300 es
    precision highp float;
    uniform sampler2D picture;
    uniform float share;
    in vec2 at;
    out vec4 pixel;
    void main() { pixel = vec4(min(texture(picture, at).rgb, vec3(24.)), share); }
  `];

/** The bright parts of the picture, at a quarter of its size: their blur is the bloom. */
export const BRIGHT_SHADERS = [COVER, `#version 300 es
    precision highp float;
    uniform sampler2D moving, still;
    uniform float share, exposure;
    in vec2 at;
    out vec4 pixel;
    void main() {
      vec3 sum = vec3(0.);
      vec2 step_ = 1. / vec2(textureSize(moving, 0));
      for (int i = 0; i < 4; i++) {
        vec2 p = at + step_ * vec2(i < 2 ? -1. : 1., i == 0 || i == 2 ? -1. : 1.);
        vec3 c = min(mix(texture(moving, p).rgb, texture(still, p).rgb, share) * exposure, vec3(9.));
        float top = max(c.r, max(c.g, c.b));
        sum += c * smoothstep(1.25, 3.2, top);
      }
      pixel = vec4(sum * .25, 1.);
    }
  `];

/** From light to the screen: bloom, film curve, a slight vignette. */
export const DEVELOP_SHADERS = [COVER, `#version 300 es
    precision highp float;
    uniform sampler2D moving, still, bright;
    uniform float share, exposure;
    in vec2 at;
    out vec4 pixel;
    vec3 film(vec3 x) {
      x *= .72;
      return clamp(x * (2.51 * x + .03) / (x * (2.43 * x + .59) + .14), 0., 1.);
    }
    void main() {
      vec3 c = mix(texture(moving, at).rgb, texture(still, at).rgb, share) * exposure;
      vec3 bloom = vec3(0.);
      for (int i = 1; i < 6; i++) {
        float lod = float(i);
        vec2 off = exp2(lod) * .5 / vec2(textureSize(bright, 0));
        bloom += (textureLod(bright, at + off * vec2(.5, 1.), lod).rgb + textureLod(bright, at + off * vec2(-1., .5), lod).rgb
          + textureLod(bright, at + off * vec2(-.5, -1.), lod).rgb + textureLod(bright, at + off * vec2(1., -.5), lod).rgb) * .25;
      }
      c += bloom * .11;
      vec2 q = at - .5;
      c *= 1. - .42 * dot(q, q);
      c = film(c);
      c = mix(vec3(dot(c, vec3(.2126, .7152, .0722))), c, 1.06);
      c = mix(c * 12.92, 1.055 * pow(max(c, vec3(.0001)), vec3(1. / 2.4)) - .055, step(.0031308, c));
      float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5;
      pixel = vec4(c + dither / 255., 1.);
    }
  `];
