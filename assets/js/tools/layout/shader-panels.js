/**
 * PV Layout 3D: the GLSL of each family of surfaces, joined into the fragment shader of
 * terrain-render.js. They read its shared names: rgb, tint (rgb in linear light), surface, world,
 * sun, sunlight, eye, pixelsPerMetre, sunlit, lighting(), skyAt(), grain(), field().
 */

/** Panels: `vec3 glass(uv, n)`; frames and racks: `vec3 rackSurface(kind, uv, n)`. */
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

    // Metal: it mirrors a blurred sky in its own colour. rough 0 (polished) .. 1.
    vec3 metal(vec3 base, vec3 n, float rough, float mirror) {
      vec3 r = reflect(-eye, n);
      float rim = pow(1. - max(dot(n, eye), 0.), 5.);
      float spec = pow(max(dot(n, normalize(sun + eye)), 0.), mix(220., 14., rough)) * mix(3.2, .30, rough);
      float open = refined > .5 ? .35 + .65 * skylit : 1.;
      return base * lighting(n) * (1. - mirror * .6) + (skyAt(r, 2. + rough * 5.) * open + sunlight * sunlit * spec) * mix(base, vec3(1.), rim) * mirror;
    }

    // Half-cut monocrystalline module of 6 x 24 cells under coated glass, in a slim anodised frame.
    vec3 glass(vec2 uv, vec3 n) {
      const vec2 SIZE = vec2(1.134, 2.278);
      const vec2 CELL = vec2(.182, .0915);
      vec2 p = (surface.z > 2.5 ? uv.yx : uv) * SIZE, px = pixelOf(p);
      vec2 border = min(p, SIZE - p);
      float mid = abs(p.y - SIZE.y * .5);
      vec2 q = vec2(p.x - .021, mid - .010);
      if (!gl_FrontFacing) {
        // Glass back: the cells show through, with three junction boxes, their leads and the frame's lower flange.
        float flange = max(line(border.x, .030, px.x), line(border.y, .030, px.y));
        float gaps = max(lines(q.x, CELL.x, .003, px.x), lines(q.y, CELL.y, .003, px.y));
        gaps = max(gaps, max(line(border.x, .036, px.x), line(mid, .014, px.y)));
        vec3 sheet = mix(vec3(.135, .150, .180), vec3(.46, .48, .50), gaps * .8);
        vec2 box = vec2(abs(abs(p.x - SIZE.x * .5) - .36 * step(.2, abs(p.x - SIZE.x * .5))), mid);
        float junction = line(box.x, .045, px.x) * line(box.y, .032, px.y);
        float cable = line(abs(p.y - SIZE.y * .5 - .055), .004, px.y) * step(.16, border.x);
        sheet = mix(sheet, vec3(.012), max(junction, cable * .8));
        vec3 light = lighting(n);
        light = mix(light, vec3(dot(light, vec3(.34))), .55) * 1.25;
        return mix(sheet, vec3(.40, .42, .44), flange) * light + skyAt(reflect(-eye, n), 4.) * .03;
      }
      float id = grain(floor(rgb.xy * 255. + .5) + floor(rgb.z * 255. + .5) * 17.);
      vec3 cell = tint * (.88 + .24 * id);
      float frame = max(line(border.x, .008, px.x), line(border.y, .008, px.y));
      vec2 column = floor(q / CELL);
      float close = smoothstep(18., 45., pixelsPerMetre);
      cell *= 1. + .16 * close * (grain(column + step(p.y, SIZE.y * .5) * 31. + id * 57.) - .5);
      float inside = step(0., q.y);
      float gap = max(lines(q.x, CELL.x, .0012, px.x), lines(q.y, CELL.y, .0009, px.y) * inside);
      gap = max(gap, line(mid, .0085, px.y));
      gap = max(gap, max(line(border.x, .019, px.x), line(border.y, .024, px.y)));
      // The cut corners of the wafers leave small diamonds, and fine wires cross every cell.
      vec2 corner = abs(fract(q / vec2(CELL.x, CELL.y * 2.) + .5) - .5) * vec2(CELL.x, CELL.y * 2.);
      gap = max(gap, clamp((.007 - corner.x - corner.y) / (px.x + px.y) + .5, 0., 1.) * (1. - smoothstep(.003, .008, px.x + px.y)));
      float wires = lines(q.x + .0091, .0182, .00045, px.x);
      cell += vec3(.052, .060, .070) * wires;
      cell = mix(cell, vec3(.085, .104, .138) + tint * .5, gap * .66);

      // Every module sits a hair off the plane of its table, so the sky breaks at the joints.
      vec3 m = normalize(n + .011 * vec3(id - .5, fract(id * 7.3) - .5, 0.));
      float rim = pow(1. - max(dot(m, eye), 0.), 5.), fresnel = .026 + .974 * rim;
      vec3 r = reflect(-eye, m), h = normalize(sun + eye);
      float open = refined > .5 ? .55 + .45 * skylit : 1.;
      // the coating lets the blue escape; dust gathers at the lower edge
      vec3 mirrored = skyAt(r, 1.5) * open;
      float gleam = max(dot(m, h), 0.);
      float dust = .008 + .030 * smoothstep(.16, 0., surface.z > 2.5 ? p.x : p.y);
      vec3 light = lighting(n);
      vec3 coated = (cell + vec3(.0010, .0032, .0100) + dust * .7 * vec3(.44, .46, .48)) * light
        + mirrored * (fresnel + vec3(.012, .021, .042)) + sunlight * sunlit * (pow(gleam, 1400.) * 26. + pow(gleam, 90.) * .10);
      return frame > .001 ? mix(coated, metal(vec3(.27, .29, .31), n, .45, .5), frame) : coated;
    }

    // kind 5 galvanised steel; 6 the sides of the module frames and 7 the gaps between them, which
    // take the colour of the glass (rgb) where they are finer than a pixel.
    vec3 rackSurface(float kind, vec2 uv, vec3 n) {
      if (kind > 6.5) {
        if (pixelsPerMetre > 32.) discard;
        if (gl_FrontFacing) return (tint + .02) * lighting(n) + .08 * skyAt(reflect(-eye, n), 2.);
        return vec3(.20, .21, .23) * lighting(n) * 1.25;
      }
      if (kind > 5.5) {
        float size = .035 * pixelsPerMetre;
        float groove = 1. - .30 * smoothstep(3., 6., size) * step(.14, uv.y) * step(uv.y, .86);
        return mix((tint + .03) * lighting(n), metal(vec3(.56, .58, .60), n, .4, .5) * groove, smoothstep(.1, 1.1, size));
      }
      // uv.y: how far up under the panels, out of the light of the sky.
      float spangle = field(vec2(world.x + world.y, world.z) * 22.) - .5;
      vec3 zinc = tint * (1. + .22 * spangle * smoothstep(25., 70., pixelsPerMetre));
      return metal(zinc, n, .55, .45) * (refined > .5 ? 1. - .15 * uv.y * uv.y : 1. - .42 * uv.y * uv.y);
    }
`;
