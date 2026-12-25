/**
 * PV Layout 3D: what every shader of the scene shares. All light is linear; terrain-render.js
 * brings it to the screen at the end. HDR is defined when the graphics card can hold the sky and
 * the textures; without it the same surfaces are drawn with plain gradients.
 */
export const MOODS = {
  // floor, wall and above: the studio around the block, as a colour of its floor and the light of its walls
  // the dark theme: low, soft light in a dark studio
  dark: {
    sunlight: [3.55, 3.02, 2.42], skylight: [0.50, 0.60, 0.80], bounce: [0.25, 0.25, 0.20], horizon: [0.62, 0.68, 0.76], zenith: [0.050, 0.120, 0.32],
    glow: [0.75, 0.55, 0.36], clouds: [1.35, 1.24, 1.12], shade: [0.30, 0.34, 0.44], exposure: 0.95,
    floor: [0.030, 0.036, 0.034], wall: [0.060, 0.074, 0.072], above: [0.012, 0.016, 0.017],
  },
  // the light theme: a clear day
  light: {
    sunlight: [3.55, 3.20, 2.65], skylight: [0.62, 0.80, 1.08], bounce: [0.26, 0.27, 0.16], horizon: [0.60, 0.80, 1.04], zenith: [0.060, 0.185, 0.56],
    glow: [0.55, 0.50, 0.38], clouds: [1.55, 1.52, 1.48], shade: [0.55, 0.64, 0.80], exposure: 0.92,
    floor: [0.300, 0.325, 0.335], wall: [1.02, 1.12, 1.18], above: [0.52, 0.72, 0.95],
  },
};

/** Uniforms of the light, for the vertex and the fragment shaders. */
export const LIGHT_UNIFORMS = `
    uniform vec3 sun, sunlight, skylight, bounce, horizon, zenith, glow;
`;

export const NOISE = `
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
`;

/** The sky in a direction (z up). The panorama holds the upper half: turn across, height up. */
export const SKY = `
    #ifdef HDR
    uniform sampler2D panorama;
    vec3 skyAt(vec3 r, float blur) {
      float up = max(r.z, 0.);
      vec3 seen = textureLod(panorama, vec2(atan(r.y, r.x) * .1591549 + .5, sqrt(up) * .998 + .001), blur).rgb;
      return mix(seen, (skylight + sunlight * .5) * vec3(.10, .115, .045), smoothstep(.01, -.12, r.z));
    }
    #else
    vec3 skyAt(vec3 r, float blur) {
      vec3 seen = mix(horizon, zenith, sqrt(clamp(r.z, 0., 1.))) + glow * pow(max(dot(r, sun), 0.), 8.);
      return mix(seen, (skylight + sunlight * .5) * vec3(.10, .115, .045), smoothstep(.01, -.12, r.z));
    }
    #endif
`;

/**
 * Light on a surface. A moving view takes the sun from one shadow map and the sky as a smooth
 * dome. A still view is refined: each of its passes has its own point of the sun and its own
 * piece of sky (skyward), each with its own shadow map, and their mean is the soft light of both.
 */
export const LIGHTING = (modern) => `
    uniform float refined;
    uniform vec3 skyward;
    // Of this pixel: the share of the sun and of the sky that reaches it.
    float sunlit = 1., skylit = 1.;
    ${modern ? `uniform highp sampler2DShadow shadowMap, skyMap;
    uniform mat4 shadowMatrix, skyMatrix;
    uniform vec4 shadowSize;

    float skyShadow(vec3 at, vec3 n) {
      vec3 p = (skyMatrix * vec4(at + n * shadowSize.w, 1.)).xyz;
      if (any(lessThan(p, vec3(0.))) || any(greaterThan(p, vec3(1.)))) return 1.;
      return textureLod(skyMap, p, 0.);
    }

    // Sun shadow, soft over five texels (nine hardware-filtered samples).
    float sunShadow(vec3 at, vec3 n) {
      if (shadowSize.z < .5) return 1.;
      vec3 p = (shadowMatrix * vec4(at + n * shadowSize.y, 1.)).xyz;
      if (any(lessThan(p, vec3(0.))) || any(greaterThan(p, vec3(1.)))) return 1.;
      if (refined > .5) return textureLod(shadowMap, p, 0.);
      vec2 uv = p.xy * shadowSize.x, base = floor(uv + .5), f = uv + .5 - base;
      base = (base - .5) / shadowSize.x;
      vec3 wu = vec3(4. - 3. * f.x, 7., 1. + 3. * f.x), wv = vec3(4. - 3. * f.y, 7., 1. + 3. * f.y);
      vec3 u = (vec3(3. - 2. * f.x, 3. + f.x, f.x) / wu + vec3(-2., 0., 2.)) / shadowSize.x + base.x;
      vec3 v = (vec3(3. - 2. * f.y, 3. + f.y, f.y) / wv + vec3(-2., 0., 2.)) / shadowSize.x + base.y;
      float sum = 0.;
      for (int j = 0; j < 3; j++) {
        sum += wv[j] * dot(wu, vec3(textureLod(shadowMap, vec3(u.x, v[j], p.z), 0.),
          textureLod(shadowMap, vec3(u.y, v[j], p.z), 0.), textureLod(shadowMap, vec3(u.z, v[j], p.z), 0.)));
      }
      return sum / 144.;
    }

    void findShadows(vec3 at, vec3 n) {
      sunlit = dot(n, sun) > 0. ? sunShadow(at, n) : 0.;
      if (refined > .5) skylit = dot(n, skyward) > 0. ? skyShadow(at, n) : 0.;
    }` : 'void findShadows(vec3 at, vec3 n) { }'}

    // Light on a face: the sun, the sky from above, the lit ground from below.
    vec3 lighting(vec3 n) {
      vec3 up = refined > .5 ? skylight * 2. * max(dot(n, skyward), 0.) * skylit : skylight * (.5 + .5 * n.z);
      return up + bounce * (.5 - .5 * n.z) * (refined > .5 ? .55 + .45 * skylit : 1.) + (skylight * .5 + bounce) * .19 + sunlight * max(dot(n, sun), 0.) * sunlit;
    }
`;

/** The colour of the meadow over a place, and in \`bare\` how much earth shows. NOISE_AT reads the noise texture. */
export const MEADOW = `
    #ifdef HDR
    vec3 meadowTint(vec2 p, out float bare) {
      vec4 a = NOISE_AT(p / 263.), b = NOISE_AT(p.yx / 71. + .31), c = NOISE_AT(p / 19.);
      float lush = a.x * .46 + b.x * .36 + c.x * .18;
      bare = smoothstep(.60, .80, b.y * .50 + c.y * .36 + a.y * .14);
      vec3 tint = mix(vec3(1.30, 1.06, 1.05), vec3(.78, .94, .96), smoothstep(.28, .64, lush));
      return tint * (.84 + .32 * c.z) * mix(vec3(1.), vec3(.74, .84, .80), smoothstep(.60, .8, c.w));
    }
    #endif
`;
