/**
 * PV Layout 3D: the GLSL of each family of surfaces, joined into the fragment shader of
 * terrain-render.js. They read its shared names: rgb, surface, world, sun, eye, pixelsPerMetre,
 * sunlit, SUNLIGHT, HORIZON, ZENITH, grain(), field(), skyAt().
 */

/** Panels: `vec3 glass(uv, n, light)`; frames and racks: `vec3 rackSurface(kind, uv, n, light)`. */
export const PANEL_SURFACES = `
    // Size of a pixel in the units of p.
    vec2 pixelOf(vec2 p) {
      #if __VERSION__ >= 300 || defined(GL_OES_standard_derivatives)
        return max(fwidth(p), vec2(1e-5));
      #else
        return vec2(1.4 / pixelsPerMetre);
      #endif
    }

    // Share of a pixel of size px covered by a line of half width w at distance d.
    float line(float d, float w, float px) {
      return clamp((w - d) / px + .5, 0., 1.) - clamp((-w - d) / px + .5, 0., 1.);
    }

    // The same for lines repeated every step: their mean once a pixel spans the pattern.
    float lines(float at, float period, float w, float px) {
      float d = abs(fract(at / period + .5) - .5) * period;
      return mix(line(d, w, px), 2. * w / period, smoothstep(.35, .8, px / period));
    }

    // Matt metal with a soft highlight.
    vec3 rackMetal(vec3 base, vec3 n, vec3 light, float polish, float shine) {
      float spec = pow(max(dot(n, normalize(sun + eye)), 0.), polish);
      return base * light + SUNLIGHT * spec * shine * sunlit;
    }

    // The bright backsheets light each other, so they stay near neutral in the shade.
    vec3 underside(vec3 light) {
      return mix(light, vec3(dot(light, vec3(.34))), .7) * 1.2;
    }

    // Half-cut monocrystalline module of 6 x 24 cells under coated glass, in a slim anodised frame.
    vec3 glass(vec2 uv, vec3 n, vec3 light) {
      const vec2 SIZE = vec2(1.134, 2.278);
      const vec2 CELL = vec2(.182, .0915);
      vec2 p = (surface.z > 2.5 ? uv.yx : uv) * SIZE, px = pixelOf(p);
      vec2 border = min(p, SIZE - p);
      float mid = abs(p.y - SIZE.y * .5);
      vec2 q = vec2(p.x - .021, mid - .010);
      if (!gl_FrontFacing) {
        // White backsheet with the cells showing faintly, three junction boxes and the frame's lower flange.
        float flange = max(line(border.x, .030, px.x), line(border.y, .030, px.y));
        float gaps = max(lines(q.x, CELL.x, .003, px.x), lines(q.y, CELL.y, .003, px.y));
        vec3 sheet = vec3(.70, .72, .73) + .06 * gaps;
        vec2 box = vec2(abs(abs(p.x - SIZE.x * .5) - .36 * step(.2, abs(p.x - SIZE.x * .5))), mid);
        float junction = line(box.x, .045, px.x) * line(box.y, .032, px.y);
        float cable = line(abs(p.y - SIZE.y * .5 - .055), .004, px.y) * step(.16, border.x);
        sheet = mix(sheet, vec3(.07), max(junction, cable * .8));
        return mix(sheet, vec3(.52, .54, .56), flange) * underside(light);
      }
      float id = grain(floor(rgb.xy * 255. + .5) + floor(rgb.z * 255. + .5) * 17.);
      vec3 cell = rgb * (.95 + .10 * id) + .012 * (id - .5);
      float frame = max(line(border.x, .011, px.x), line(border.y, .011, px.y));
      vec2 column = floor(q / CELL);
      float close = smoothstep(18., 45., pixelsPerMetre);
      cell *= 1. + .10 * close * (grain(column + step(p.y, SIZE.y * .5) * 31. + id * 57.) - .5);
      float inside = step(0., q.y);
      float gap = max(lines(q.x, CELL.x, .0014, px.x), lines(q.y, CELL.y, .0011, px.y) * inside);
      gap = max(gap, line(mid, .010, px.y));
      gap = max(gap, max(line(border.x, .021, px.x), line(border.y, .030, px.y)));
      // The cut corners of the wafers leave small diamonds, and fine wires cross every cell.
      vec2 corner = abs(fract(q / vec2(CELL.x, CELL.y * 2.) + .5) - .5) * vec2(CELL.x, CELL.y * 2.);
      gap = max(gap, clamp((.007 - corner.x - corner.y) / (px.x + px.y) + .5, 0., 1.) * (1. - smoothstep(.003, .008, px.x + px.y)));
      float wires = lines(q.x + .0091, .0182, .0005, px.x);
      cell += vec3(.10, .115, .13) * wires;
      cell = mix(cell, vec3(.27, .31, .37) + rgb * .3, gap * .62);

      // Every module sits a hair off the plane of its table, so the sky breaks at the joints.
      vec3 m = normalize(n + .010 * vec3(id - .5, fract(id * 7.3) - .5, 0.));
      float towards = max(dot(m, eye), 0.);
      float fresnel = .045 + .955 * pow(1. - towards, 4.);
      vec3 r = reflect(-eye, m);
      // Thin high cloud mirrored across the rows.
      vec2 drift = world.xy * .016 + r.xy * 5.;
      float cloud = smoothstep(.30, .95, field(drift));
      vec3 mirrored = mix(skyAt(r), vec3(.86, .90, .94), cloud * .5);
      vec3 h = normalize(sun + eye);
      float glint = pow(max(dot(m, h), 0.), 900.) * 2.2 + pow(max(dot(m, h), 0.), 60.) * .16;
      vec3 coated = cell * light * .92 + mirrored * (.10 + fresnel) + SUNLIGHT * glint * sunlit;
      vec3 aluminium = rackMetal(vec3(.45, .48, .51), n, light, 40., .25);
      return mix(coated, aluminium, frame);
    }

    // kind 5 galvanised steel; 6 the sides of the module frames and 7 the gaps between them, which
    // take the colour of the glass (rgb) where they are finer than a pixel.
    vec3 rackSurface(float kind, vec2 uv, vec3 n, vec3 light) {
      if (kind > 6.5) {
        if (pixelsPerMetre > 32.) discard;
        if (gl_FrontFacing) return rgb * (light + SUNLIGHT * max(dot(n, sun), 0.) * (1. - sunlit) * .8) + .10 * skyAt(reflect(-eye, n));
        return vec3(.66, .68, .69) * underside(light);
      }
      if (kind > 5.5) {
        float size = .035 * pixelsPerMetre;
        float groove = 1. - .22 * smoothstep(3., 6., size) * step(.14, uv.y) * step(uv.y, .86);
        vec3 metal = rackMetal(vec3(.62, .65, .67), n, light, 40., .25) * groove;
        return mix(rgb + .05, metal, smoothstep(.1, 1.1, size));
      }
      // uv.y: how far up under the panels, out of the light of the sky.
      float spangle = field(vec2(world.x + world.y, world.z) * 22.) - .5;
      vec3 zinc = rgb * (1. + .14 * spangle * smoothstep(25., 70., pixelsPerMetre));
      return rackMetal(zinc, n, light, 18., .16) * (1. - .42 * uv.y * uv.y);
    }
`;
