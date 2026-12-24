/**
 * PV Layout 3D: the GLSL of each family of surfaces, joined into the fragment shader of
 * terrain-render.js. They read its shared names: rgb, surface, world, sun, eye, pixelsPerMetre,
 * SUNLIGHT, HORIZON, ZENITH, grain(), field().
 */

/** Panels: `vec3 glass(uv, n, light)`. */
export const PANEL_SURFACES = `
    // Dark glass over a faint cell grid in an aluminium frame, reflecting the sky.
    vec3 glass(vec2 uv, vec3 n, vec3 light) {
      vec2 edge = min(uv, 1. - uv);
      float frame = 1. - smoothstep(.016, .025, min(edge.x, edge.y));
      vec2 cells = surface.z > 2.5 ? vec2(12., 6.) : vec2(6., 12.);
      vec2 local = fract(uv * cells);
      vec2 gap = min(local, 1. - local);
      float seams = smoothstep(13., 31., pixelsPerMetre);
      float space = (1. - smoothstep(.012, .05, min(gap.x, gap.y))) * seams;
      float variation = grain(floor(uv * cells));
      vec3 cell = rgb * (.88 + .16 * uv.y) * (1. + seams * .12 * (variation - .5));
      cell = mix(cell, vec3(.42, .47, .52), space * .55);
      float spec = pow(max(dot(n, normalize(sun + eye)), 0.), 42.);
      if (!gl_FrontFacing) return mix(rgb * .5, vec3(.44, .47, .49), frame) * light;
      vec3 r = reflect(-eye, n);
      float fresnel = pow(1. - max(dot(n, eye), 0.), 4.);
      vec3 sky = mix(HORIZON, ZENITH, clamp(r.z, 0., 1.));
      vec3 coated = cell * light * .78 + sky * (.07 + .5 * fresnel) + SUNLIGHT * spec * .42;
      vec3 aluminium = vec3(.66, .70, .72) * light * (.86 + .14 * uv.y) + SUNLIGHT * spec * .3;
      return mix(coated, aluminium, frame);
    }
`;
