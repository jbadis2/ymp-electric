export const ROAD_SURFACES = `
    float thin(float width) {
      return clamp(pixelsPerMetre * width, 0., 1.);
    }

    vec3 roadSurface(float kind, vec2 uv, vec3 n) {
      vec2 p = world.xy;
      if (kind < 20.5 || (kind > 22.5 && kind < 23.5)) n = normalize(vec3(uv * 2. - 1., 1.));
      if (kind < 21.5) {
        #ifdef HDR
          vec4 worn = texture(noise, p / 37.), patch_ = texture(noise, p / 6.3);
          vec3 chips = texture(grit, p / .85).rgb;
          float close = smoothstep(14., 60., pixelsPerMetre);
          float crack = smoothstep(.020, .004, abs(patch_.w - .5 + (worn.y - .5) * .3)) * smoothstep(.55, .7, worn.z) * smoothstep(8., 26., pixelsPerMetre);
          vec3 colour = tint * (.80 + .42 * worn.x) * (.92 + .16 * patch_.x) * mix(vec3(1.), chips * 4.1, .42 * close) * (1. - .5 * crack);
          float rim = pow(1. - max(dot(n, eye), 0.), 5.);
          return colour * lighting(n) + skyAt(reflect(-eye, n), 5.) * (.012 + .16 * rim)
            + sunlight * sunlit * pow(max(dot(n, normalize(sun + eye)), 0.), 22.) * .018;
        #else
          return tint * (.86 + .28 * field(p * .3)) * lighting(n);
        #endif
      }
      if (kind < 22.5) {
        float reach = uv.y + (field(p * 3.1) - .5) * .55 + (field(p * .7) - .5) * .35;
        cover = (1. - smoothstep(.35, .95, reach)) * (1. - smoothstep(.85, 1., uv.y)) * mix(.6, 1., smoothstep(3., 12., pixelsPerMetre));
        return stones(vec3(.34, .29, .215), p) * lighting(normalize(vec3(rgb.xy * 2. - 1., 1.)));
      }
      if (kind < 23.5) {
        cover = thin(.13) * (.92 - .5 * smoothstep(.5, .85, field(p * 5.)) * smoothstep(8., 24., pixelsPerMetre));
        return tint * lighting(n);
      }
      if (kind < 24.5) {
        float off = abs(uv.y * 2. - 1.) * uv.x * 12.75, line_ = max(.05, .95 / pixelsPerMetre);
        cover = 1. - smoothstep(line_ - .5 / pixelsPerMetre, line_ + .5 / pixelsPerMetre, off);
        if (cover < .02) discard;
        return tint * 1.9;
      }
      float side = sqrt(max(0., 1. - eye.z * eye.z)), soft = .55 / pixelsPerMetre;
      vec3 steel = tint * (skylight * .62 + sunlight * .27);
      if (kind < 26.5) {
        float strand = uv.y * 3. - .5, off = abs(fract(strand) - .5) * .12, along = abs(fract(uv.x * 127.5) - .5) * .14;
        float half_ = max(.003, soft), barb = 1. - smoothstep(half_ * .6, half_ * 1.4, abs(along - off * .6));
        barb *= (1. - smoothstep(.016, .020, off)) * smoothstep(180., 420., pixelsPerMetre);
        cover = max((1. - smoothstep(half_ * .6, half_ * 1.4, off)) * mix(.42, .95, thin(.012)), barb * .9);
        if (cover < .02) discard;
        return steel * .70;
      }
      float z = uv.y * 1.95, half_ = max(.0026, soft), fold = abs(fract(z / .6 + .25) - .5) * .6;
      float upright = 1. - smoothstep(half_ * .6, half_ * 1.4, .025 - abs(fract(uv.x * 127.5) - .5) * .05);
      float folded_ = 1. - smoothstep(.045, .055, .3 - fold), level = min(.10 - abs(fract(z / .2) - .5) * .2, mix(1., abs(.3 - fold - .05), step(.2, fold)));
      level = 1. - smoothstep(half_ * .6, half_ * 1.4, level);
      float near_ = smoothstep(2.5, 7., pixelsPerMetre * .05 * side), middle = smoothstep(2., 6., pixelsPerMetre * .2);
      cover = max(mix(.13 + .06 * folded_, upright * .80, near_), level * mix(.0, mix(.34, .85, near_), middle));
      cover = max(cover, step(.985, uv.y) * thin(.03) * .8);
      if (cover < .02) discard;
      return steel * (1. + .22 * folded_ * (fract(z / .6 + .25) - .5 > 0. ? 1. : -1.));
    }
`;
