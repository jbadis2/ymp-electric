/** PV Layout 3D: Batteries, PCS, inverters and substations (surface types 10-19), GLSL joined into the fragment shader of terrain-render.js. */
export const EQUIPMENT_SURFACES = `
    // How well a pattern with this pitch (metres) shows: 0 when it would only flicker.
    float shows(float pitch) {
      return smoothstep(2.2, 6., pixelsPerMetre * pitch);
    }

    // Painted steel: a soft sheen of the sun and a little sky at a low angle.
    vec3 painted(vec3 base, vec3 n, vec3 light, float gloss) {
      vec3 r = reflect(-eye, n);
      float rim = pow(1. - clamp(dot(n, eye), 0., 1.), 4.);
      return base * light + SUNLIGHT * pow(max(dot(r, sun), 0.), 26.) * gloss * sunlit
        + skyAt(r) * (.10 + .44 * rim) * gloss;
    }

    vec3 stones(vec3 base, vec2 p) {
      p = mod(p + 1024., 2048.);
      float close = smoothstep(14., 45., pixelsPerMetre), mid = smoothstep(3., 9., pixelsPerMetre);
      float fine = grain(floor(p * 34.)) - .5, coarse = field(p * 11.) - .5;
      return base * (1. + .30 * fine * close + .26 * coarse * mid + .14 * (field(p * .9) - .5));
    }

    vec3 equipmentSurface(float kind, vec2 uv, vec3 n, vec3 light) {
      vec2 cell = uv * 127.5;
      if (kind < 10.5) return painted(rgb, n, light, .12);
      if (kind < 11.5) {
        // ribbed sheet: each rib has a lit and a shaded flank
        float t = fract(cell.x);
        float flank = smoothstep(.08, .16, t) * (1. - smoothstep(.24, .32, t)) - smoothstep(.58, .66, t) * (1. - smoothstep(.74, .82, t));
        return painted(rgb * (1. + flank * .16 * shows(.22 * abs(dot(n, eye)))), n, light, .10);
      }
      if (kind < 12.5) {
        // louvres: a slat catches the light on its upper edge, the gap under it is dark
        float t = fract(cell.y);
        float slat = mix(.42, 1.34, smoothstep(.18, .60, t)) * (1. - .55 * smoothstep(.90, 1., t));
        return rgb * mix(.86, slat, shows(.07 * sqrt(max(0., 1. - eye.z * eye.z)))) * light;
      }
      if (kind < 13.5) {
        vec2 p = mod(vec2(world.x + world.y * .37, world.y - world.x * .21 + world.z * 1.7) + 1024., 2048.);
        float stain = (field(p * 2.3) - .5) * .09 + (field(p * 15.) - .5) * .07 * smoothstep(6., 24., pixelsPerMetre)
          + (grain(floor(p * 90.)) - .5) * .06 * smoothstep(30., 80., pixelsPerMetre);
        return rgb * (1. + stain) * light;
      }
      if (kind < 14.5) return painted(rgb, n, light, .30);
      if (kind < 15.5) {
        // an axial fan behind its ring and guard
        vec2 p = uv * 2. - 1.;
        float r = length(p), soft = clamp(2.5 / (pixelsPerMetre * .8), .015, .2);
        float blade = .5 + .5 * sin(atan(p.y, p.x) * 5. + r * 3.2);
        vec3 inside = vec3(.10, .115, .12) * (1. + 1.5 * smoothstep(.45, .75, blade) * smoothstep(.2, .34, r));
        inside = mix(inside, vec3(.40, .42, .43), .55 * smoothstep(.80, .95, abs(fract(r * 7.) * 2. - 1.)) * shows(.07));
        inside = mix(vec3(.30, .32, .33), inside, smoothstep(.17, .17 + soft, r));
        vec3 ring = mix(inside, rgb * .74, smoothstep(.86 - soft, .86, r));
        return mix(ring, rgb, smoothstep(.96 - soft, .96, r)) * light;
      }
      if (kind < 16.5) {
        // a display: dark glass, two lines of text and a lime state light
        vec2 q = min(uv, 1. - uv);
        float frame = smoothstep(.05, .09, min(q.x, q.y));
        float text = step(.16, uv.x) * step(uv.x, .62) * step(.80, abs(fract(uv.y * 3.) * 2. - 1.)) * shows(.05);
        float lamp = step(.74, uv.x) * step(uv.x, .86) * step(.62, uv.y) * step(uv.y, .80);
        vec3 glassy = vec3(.05, .09, .10) + skyAt(reflect(-eye, n)) * .22 + vec3(.18, .25, .24) * text;
        return mix(rgb * light, mix(glassy, vec3(.78, .94, .24), lamp), frame);
      }
      if (kind < 17.5) {
        // a warning triangle: yellow with a black edge and a bolt
        vec2 p = vec2(uv.x * 2. - 1., uv.y);
        float d = min(p.y - .06, (.94 - p.y - .88 * abs(p.x)) * .75);
        float lean = p.x + (p.y - .40) * .5 - .16 * step(p.y, .40);
        float bolt = step(abs(lean + .08), .065) * step(.17, p.y) * step(p.y, .64);
        cover = smoothstep(0., .02, d) * smoothstep(8., 22., pixelsPerMetre);
        return mix(vec3(.07), vec3(.93, .84, .13), smoothstep(.05, .07, d) * (1. - bolt)) * light;
      }
      if (kind < 18.5) return stones(rgb, world.xy) * light;
      // a wall of doors from afar: joints and handles
      float t = fract(cell.x), joint = 1. - smoothstep(.0, max(.03, .9 / pixelsPerMetre), min(t, 1. - t));
      float handle = step(.82, t) * step(t, .87) * step(.36, cell.y) * step(cell.y, .60);
      return painted(rgb * (1. - .55 * max(joint * shows(.4), handle * shows(.15))), n, light, .12);
    }
`;
