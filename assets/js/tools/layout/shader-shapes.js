/**
 * PV Layout 3D: the site equipment (surface types 35-48), GLSL joined into the fragment shader of
 * terrain-render.js. 35-38 and, looking down, 45-48 carry their normal in the UV: round things look round.
 */
export const SHAPE_SURFACES = `
    bool isRound(float kind) { return (kind > 34.5 && kind < 38.5) || kind > 44.5; }

    vec3 roundNormal(float kind, vec2 uv) {
      vec2 p = uv * 2. - 1.;
      return normalize(vec3(p, max(0., 1. - abs(p.x) - abs(p.y)) * (kind > 44.5 ? -1. : 1.)));
    }

    // Hot-dip galvanised steel: a soft mirror with the flakes of the zinc.
    vec3 galvanised(vec3 base, vec3 n, float rough) {
      vec2 p = vec2(world.x * 1.3 + world.y, world.z + world.x * .3);
      float flakes = (field(p * 31.) - .5) * .20 * smoothstep(40., 110., pixelsPerMetre) + (field(p * 3.) - .5) * .05;
      return metal(base * (1. + flakes), n, rough, .55);
    }

    vec3 poured(vec3 base, vec3 n) {
      vec2 p = mod(vec2(world.x + world.y * .37, world.y - world.x * .21 + world.z * 1.7) + 1024., 2048.);
      float stain = (field(p * 2.3) - .5) * .16 + (field(p * 15.) - .5) * .12 * smoothstep(6., 24., pixelsPerMetre);
      return base * (1. + stain) * weather(n) * lighting(n);
    }

    // The wall of a tank: corrugated sheets lapped and bolted together. rgb holds the place on the sheet
    // (across, up) and its own shade.
    vec3 tankWall(vec3 n) {
      vec2 p = rgb.xy;
      float side = sqrt(max(0., 1. - eye.z * eye.z)), turn = p.y * 12. * 6.2832;
      float seen = shows(.092 * side);
      vec3 m = normalize(n + vec3(0., 0., .52 * sin(turn) * seen));
      vec3 zinc = vec3(.44, .47, .485) * (.80 + .40 * rgb.z) * (1. - .16 * seen * (.5 - .5 * cos(turn)));
      // the laps, a dark edge each, and the bolts along them
      vec2 off = vec2(min(p.x, 1. - p.x) * 2.4, min(p.y, 1. - p.y) * 1.1);
      float pixel_ = 1. / pixelsPerMetre, lap = 1. - smoothstep(.004, .010 + pixel_, off.y);
      zinc *= 1. - .45 * lap * shows(.05);
      vec2 grid = vec2(off.x - .035, fract(p.y * 12.) / 11. - .045);
      float bolt = 1. - smoothstep(.009, .009 + pixel_, length(grid));
      grid = vec2((fract(p.x * 16.) - .5) * .15, abs(p.y - .5) * 1.1 - .515);
      bolt = max(bolt, 1. - smoothstep(.009, .009 + pixel_, length(grid)));
      zinc = mix(zinc, vec3(.16, .17, .18), bolt * .8 * shows(.03));
      return galvanised(zinc * weather(n), m, mix(.62, .40, seen));
    }

    vec3 shapeSurface(float kind, vec2 uv, vec3 n) {
      if (isRound(kind)) {
        float k = kind > 44.5 ? kind - 10. : kind;
        if (k < 35.5) return painted(tint, n, .32, 1.1);
        if (k < 36.5) return galvanised(tint, n, .42);
        if (k < 37.5) return poured(tint, n);
        return tankWall(n);
      }
      if (kind < 39.5) {
        // the place of the extinguishers: a white flame on a red plate
        vec2 p = (uv - vec2(.5, .47)) * vec2(2., 2.);
        float edge = min(min(uv.x, 1. - uv.x), min(uv.y, 1. - uv.y)), soft = 3. / max(pixelsPerMetre * .24, 6.);
        // three leaves of flame: the large one, one beside it, and the red heart
        vec3 t = clamp((vec3(p.y) + vec3(.74, .74, .74)) / vec3(1.58, 1.02, .74), 0., 1.);
        vec3 wide = vec3(1.22, .86, .62) * sqrt(t) * (1. - t);
        vec3 off = abs(vec3(p.x - .10 - .17 * sin(t.x * 5.2 - 1.4), p.x + .24 + .10 * sin(t.y * 4.), p.x + .02 + .08 * sin(t.z * 5.)));
        vec3 leaves = smoothstep(-soft, soft, wide - off) * step(vec3(.001), t) * step(t, vec3(.999));
        float flame = max(leaves.x, leaves.y) * (1. - leaves.z);
        float line_ = smoothstep(.035, .035 + soft * .4, edge) * (1. - smoothstep(.060, .060 + soft * .4, edge));
        return painted(mix(vec3(.36, .020, .015), vec3(.82), max(flame, line_)), n, .35, 1.);
      }
      if (kind < 40.5) {
        // a floodlight: rows of bright lenses behind clear glass
        vec2 cell = fract(uv * 127.5) - .5;
        float lens_ = 1. - smoothstep(.20, .42, length(cell)), seen = shows(.05);
        vec3 lamps = tint * mix(.95, .42 + 1.9 * lens_, seen);
        return lamps + skyAt(reflect(-eye, n), 1.) * (.05 + .5 * pow(1. - max(dot(n, eye), 0.), 5.));
      }
      // the front of a camera: a deep lens in a black ring, small lamps for the night around it
      vec2 p = uv * 2. - 1.;
      float r = length(p), soft = clamp(3. / (pixelsPerMetre * .13), .02, .3);
      cover = 1. - smoothstep(1. - soft * .5, 1., r);
      if (cover < .01) discard;
      float turn = atan(p.y, p.x);
      vec2 lamp = vec2((fract(turn * 12. / 6.2832) - .5) * .42, r - .80);
      vec3 inside = mix(vec3(.004, .006, .012), vec3(.020, .012, .045), smoothstep(.1, .45, r));
      inside = mix(inside, vec3(.012), smoothstep(.46, .46 + soft, r));
      inside = mix(inside, vec3(.055), smoothstep(.50, .50 + soft, r) * (1. - smoothstep(.56, .56 + soft, r)));
      inside = mix(inside, vec3(.10, .035, .035), (1. - smoothstep(.06, .10, length(lamp))) * shows(.02));
      vec3 bowl = normalize(n + (r < .5 ? .7 : .0) * vec3(p.x * -n.y, p.x * n.x, p.y));
      return inside * lighting(n) + skyAt(reflect(-eye, bowl), .5) * (.05 + .6 * pow(1. - max(dot(n, eye), 0.), 5.))
        + sunlight * sunlit * pow(max(dot(bowl, normalize(sun + eye)), 0.), 300.) * 1.5;
    }
`;
