/** PV Layout 3D: Roads, gravel and markings (surface types 20-29), GLSL joined into the fragment shader of terrain-render.js. */
export const ROAD_SURFACES = `
    // A thin line of this width: full up close, never thinner than a pixel but fainter instead.
    float thin(float width) {
      return clamp(pixelsPerMetre * width, 0., 1.);
    }

    vec3 roadSurface(float kind, vec2 uv, vec3 n, vec3 light) {
      vec2 p = mod(world.xy + 1024., 2048.);
      // lying on the ground: lit by its soft slope, as the grass next to it
      if (kind < 20.5 || (kind > 22.5 && kind < 23.5)) light = lighting(normalize(vec3(uv * 2. - 1., 1.)));
      if (kind < 21.5) {
        // asphalt: broad worn patches, aggregate up close
        float worn = field(p * .11) - .5, patches = field(p * .9 + 7.) - .5;
        float chips = grain(floor(p * 45.)) - .5, grit = field(p * 17.) - .5;
        float tone = 1. + .13 * worn + .07 * patches * smoothstep(3., 9., pixelsPerMetre)
          + .10 * grit * smoothstep(8., 24., pixelsPerMetre) + .16 * chips * smoothstep(20., 55., pixelsPerMetre);
        return rgb * tone * light;
      }
      if (kind < 22.5) {
        // gravel that thins out into the grass; its colour carries the slope
        float reach = uv.y + (field(p * 3.1) - .5) * .55 + (field(p * .7) - .5) * .35;
        cover = (1. - smoothstep(.35, .95, reach)) * (1. - smoothstep(.85, 1., uv.y)) * mix(.55, 1., smoothstep(3., 12., pixelsPerMetre));
        return stones(vec3(.56, .53, .455), world.xy) * lighting(normalize(vec3(rgb.xy * 2. - 1., 1.)));
      }
      if (kind < 23.5) {
        // road paint, rubbed off a little
        cover = thin(.13) * (.90 - .35 * smoothstep(.45, .8, field(p * 5.)) * smoothstep(8., 24., pixelsPerMetre));
        return rgb * light;
      }
      if (kind < 24.5) {
        // the edge of a plot: at least two pixels wide; uv.x is half the band in steps of 5 cm
        float off = abs(uv.y * 2. - 1.) * uv.x * 12.75, line = max(.07, 1.1 / pixelsPerMetre);
        cover = 1. - smoothstep(line - .5 / pixelsPerMetre, line + .5 / pixelsPerMetre, off);
        if (cover < .02) discard;
        return rgb * mix(vec3(1.), light, .35);
      }
      if (kind < 27.5) {
        cover = clamp(pixelsPerMetre * .09, .3, 1.);
        return painted(rgb, n, light, .25);
      }
      // welded mesh; from afar only a faint veil
      float side = sqrt(max(0., 1. - eye.z * eye.z));
      vec2 wire = abs(fract(vec2(uv.x * 127.5, uv.y * 20.)) - .5) * vec2(.20, .10);
      float close = smoothstep(3., 9., pixelsPerMetre * .10 * side);
      float half_ = max(.004, .55 / pixelsPerMetre);
      float mesh = max(1. - smoothstep(half_ * .6, half_ * 1.4, .10 - wire.x), 1. - smoothstep(half_ * .6, half_ * 1.4, .05 - wire.y));
      float rail = step(.975, uv.y) * thin(.05);
      cover = max(mix(.10, mesh * .62, close), rail * .8);
      if (cover < .02) discard;
      return rgb * mix(vec3(1.), light, .5);
    }
`;
