export const MOODS = {
  dark: {
    sunlight: [3.55, 3.02, 2.42], skylight: [0.50, 0.60, 0.80], bounce: [0.25, 0.25, 0.20], horizon: [0.62, 0.68, 0.76], zenith: [0.050, 0.120, 0.32],
    glow: [0.75, 0.55, 0.36], clouds: [1.35, 1.24, 1.12], shade: [0.30, 0.34, 0.44], exposure: 0.95,
    floor: [0.030, 0.036, 0.034], wall: [0.060, 0.074, 0.072], above: [0.012, 0.016, 0.017],
  },
  light: {
    sunlight: [3.55, 3.20, 2.65], skylight: [0.62, 0.80, 1.08], bounce: [0.26, 0.27, 0.16], horizon: [0.60, 0.80, 1.04], zenith: [0.060, 0.185, 0.56],
    glow: [0.55, 0.50, 0.38], clouds: [1.55, 1.52, 1.48], shade: [0.55, 0.64, 0.80], exposure: 0.92,
    floor: [0.300, 0.325, 0.335], wall: [1.02, 1.12, 1.18], above: [0.52, 0.72, 0.95],
  },
};

export const LIGHT_UNIFORMS = `
    uniform vec3 sun, sunlight, skylight, bounce, horizon, zenith, glow;
`;

export const NOISE = `
    float grain(vec2 p) {
      vec2 q = fract(p * vec2(.6180340, .7320508));
      float m = fract((q.x + 1.37) * (q.y + 2.71) * 43.7);
      return fract((m + q.x) * (m + q.y * 3.1) * 61.3);
    }

    float field(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3. - 2. * f);
      return mix(mix(grain(i), grain(i + vec2(1., 0.)), f.x),
                 mix(grain(i + vec2(0., 1.)), grain(i + vec2(1., 1.)), f.x), f.y);
    }
`;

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

export const LIGHTING = (modern) => `
    uniform float refined;
    uniform vec3 skyward;
    float sunlit = 1., skylit = 1.;
    ${modern ? `uniform highp sampler2DShadow shadowMap, skyMap;
    uniform mat4 shadowMatrix, skyMatrix;
    uniform vec4 shadowSize;

    float skyShadow(vec3 at, vec3 n) {
      vec3 p = (skyMatrix * vec4(at + n * shadowSize.w, 1.)).xyz;
      if (any(lessThan(p, vec3(0.))) || any(greaterThan(p, vec3(1.)))) return 1.;
      return textureLod(skyMap, p, 0.);
    }

    float sunShadow(vec3 at, vec3 n) {
      if (shadowSize.z < .5) return 1.;
      vec3 p = (shadowMatrix * vec4(at + n * shadowSize.y, 1.)).xyz;
      if (any(lessThan(p, vec3(0.))) || any(greaterThan(p, vec3(1.)))) return 1.;
      if (refined > .5) return textureLod(shadowMap, p, 0.);
      float sum = 0.;
      for (int row = -1; row <= 1; row++) for (int column = -1; column <= 1; column++) {
        float share = float((2 - abs(column)) * (2 - abs(row)));
        sum += share * textureLod(shadowMap, vec3(p.xy + vec2(column, row) * 1.25 / shadowSize.x, p.z), 0.);
      }
      return sum / 16.;
    }

    void findShadows(vec3 at, vec3 n) {
      sunlit = dot(n, sun) > 0. ? sunShadow(at, n) : 0.;
      if (refined > .5) skylit = dot(n, skyward) > 0. ? skyShadow(at, n) : 0.;
    }` : 'void findShadows(vec3 at, vec3 n) { }'}

    vec3 lighting(vec3 n) {
      vec3 up = refined > .5 ? skylight * 2. * max(dot(n, skyward), 0.) * skylit : skylight * (.5 + .5 * n.z);
      return up + bounce * (.5 - .5 * n.z) * (refined > .5 ? .55 + .45 * skylit : 1.) + (skylight * .5 + bounce) * .19 + sunlight * max(dot(n, sun), 0.) * sunlit;
    }
`;

export const MEADOW = `
    #ifdef HDR
    vec3 meadowTint(vec2 p, out float bare) {
      vec4 a = NOISE_AT(p / 263.), b = NOISE_AT(p.yx / 71. + .31), c = NOISE_AT(p / 19.);
      float lush = a.x * .46 + b.x * .36 + c.x * .18;
      bare = smoothstep(.60, .80, b.y * .50 + c.y * .36 + a.y * .14);
      vec3 tint = mix(vec3(1.14, 1.02, 1.05), vec3(.76, .92, .92), smoothstep(.28, .64, lush));
      return tint * (.84 + .32 * c.z) * mix(vec3(1.), vec3(.74, .84, .80), smoothstep(.60, .8, c.w));
    }
    #endif
`;
