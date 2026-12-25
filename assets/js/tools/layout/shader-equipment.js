/** PV Layout 3D: Batteries, PCS, inverters and substations (surface types 10-19 and 30-34), GLSL joined into the fragment shader of terrain-render.js. */
export const EQUIPMENT_SURFACES = `
    // How well a pattern with this pitch (metres) shows: 0 when it would only flicker.
    float shows(float pitch) {
      return smoothstep(2.2, 6., pixelsPerMetre * pitch);
    }

    // Powder-coated steel under a clear coat: the colour, a sheen of the sun, the sky at a low angle.
    vec3 painted(vec3 base, vec3 n, float rough, float coat) {
      vec3 r = reflect(-eye, n);
      float rim = pow(1. - max(dot(n, eye), 0.), 5.), open = refined > .5 ? .3 + .7 * skylit : 1.;
      float spec = pow(max(dot(n, normalize(sun + eye)), 0.), mix(260., 24., rough)) * mix(1.6, .16, rough);
      return base * lighting(n) + (skyAt(r, 1.5 + rough * 5.) * (.035 + .5 * rim) * open + sunlight * sunlit * spec) * coat;
    }

    // Dirt that the rain leaves on a wall: streaks from the top, splashes at the foot. z: height over the foot (m).
    float weather(vec3 n) {
      vec2 p = vec2(world.x * n.y - world.y * n.x, world.z);
      float streak = field(vec2(p.x * 9., p.y * .7)) * .6 + field(vec2(p.x * 31., p.y * 1.6)) * .4;
      return 1. - .075 * smoothstep(.45, .95, streak) * (1. - abs(n.z));
    }

    float segment(vec2 p, float y, float half_) {
      return length(vec2(max(abs(p.x) - half_, 0.), p.y - y));
    }
    // An arc of the ring of the mark, on one side between two heights.
    float bow(vec2 p, float side, float y0, float y1) {
      float y = clamp(p.y, y0, y1);
      return length(p - vec2(side * sqrt(676. - y * y), y));
    }

    vec3 equipmentSurface(float kind, vec2 uv, vec3 n) {
      vec2 cell = uv * 127.5;
      if (kind < 10.5) return painted(tint * weather(n), n, .5, 1.);
      if (kind < 11.5) {
        // ribbed sheet: each rib has a lit and a shaded flank
        float t = fract(cell.x);
        float flank = smoothstep(.08, .16, t) * (1. - smoothstep(.24, .32, t)) - smoothstep(.58, .66, t) * (1. - smoothstep(.74, .82, t));
        return painted(tint * weather(n) * (1. + flank * .30 * shows(.22 * abs(dot(n, eye)))), n, .5, .9);
      }
      if (kind < 12.5) {
        // louvres: a slat catches the light on its upper edge, the gap under it is dark
        float t = fract(cell.y);
        float slat = mix(.10, 1.5, smoothstep(.22, .55, t)) * (1. - .75 * smoothstep(.90, 1., t));
        float seen = shows(.07 * sqrt(max(0., 1. - eye.z * eye.z)));
        return painted(tint * mix(.72, slat, seen), n, .55, mix(.5, .8 * smoothstep(.3, .6, t), seen));
      }
      if (kind < 13.5) {
        vec2 p = mod(vec2(world.x + world.y * .37, world.y - world.x * .21 + world.z * 1.7) + 1024., 2048.);
        float stain = (field(p * 2.3) - .5) * .16 + (field(p * 15.) - .5) * .12 * smoothstep(6., 24., pixelsPerMetre)
          + (grain(floor(p * 90.)) - .5) * .10 * smoothstep(30., 80., pixelsPerMetre);
        return tint * (1. + stain) * weather(n) * lighting(n);
      }
      if (kind < 14.5) return metal(tint, n, .38, .6);
      if (kind < 15.5) {
        // an axial fan behind its ring and guard
        vec2 p = uv * 2. - 1.;
        float r = length(p), soft = clamp(2.5 / (pixelsPerMetre * .8), .015, .2);
        float blade = .5 + .5 * sin(atan(p.y, p.x) * 5. + r * 3.2);
        vec3 inside = vec3(.007, .009, .010) * (1. + 4. * smoothstep(.45, .75, blade) * smoothstep(.2, .34, r));
        float guard = max(smoothstep(.80, .95, abs(fract(r * 7.) * 2. - 1.)), smoothstep(.985, 1., abs(cos(atan(p.y, p.x) * 4.))));
        inside = mix(inside, vec3(.20, .21, .22), .7 * guard * shows(.07));
        inside = mix(vec3(.05, .055, .06), inside, smoothstep(.17, .17 + soft, r));
        vec3 ring = mix(inside, vec3(.035, .038, .042), smoothstep(.86 - soft, .86, r));
        return painted(mix(ring, tint, smoothstep(.96 - soft, .96, r)), n, .5, .7);
      }
      if (kind < 16.5) {
        // a display: dark glass, lines of text, a small chart and a lime state light
        vec2 q = min(uv, 1. - uv);
        float frame = smoothstep(.04, .07, min(q.x, q.y));
        float text = step(.14, uv.x) * step(uv.x, .52) * step(.72, abs(fract(uv.y * 4.) * 2. - 1.)) * shows(.05);
        float bars = step(.60, uv.x) * step(uv.x, .88) * step(.18, uv.y) * step(uv.y, .22 + .36 * grain(vec2(floor(uv.x * 25.), 3.))) * step(.35, fract(uv.x * 25.)) * shows(.05);
        float lamp = smoothstep(.09, .06, length((uv - vec2(.82, .80)) * vec2(1., .8)));
        vec3 glassy = vec3(.006, .010, .012) + skyAt(reflect(-eye, n), 1.) * (.04 + .5 * pow(1. - max(dot(n, eye), 0.), 5.)) + vec3(.10, .42, .40) * text + vec3(.45, .85, .08) * bars;
        return mix(painted(tint, n, .4, 1.), mix(glassy, vec3(1.3, 2.4, .16), lamp), frame);
      }
      if (kind < 17.5) {
        // a warning triangle: yellow with a black edge and a bolt
        vec2 p = vec2(uv.x * 2. - 1., uv.y);
        float d = min(p.y - .06, (.94 - p.y - .88 * abs(p.x)) * .75);
        float lean = p.x + (p.y - .40) * .5 - .16 * step(p.y, .40);
        float bolt = step(abs(lean + .08), .065) * step(.17, p.y) * step(p.y, .64);
        cover = smoothstep(0., .02, d) * smoothstep(8., 22., pixelsPerMetre);
        if (cover < .01) discard;
        return painted(mix(vec3(.006), vec3(.86, .62, .012), smoothstep(.05, .07, d) * (1. - bolt)), n, .4, .8);
      }
      if (kind < 18.5) return stones(tint, world.xy) * lighting(n);
      if (kind < 19.5) {
        // a wall of doors from afar: joints and handles
        float t = fract(cell.x), joint = 1. - smoothstep(.0, max(.03, .9 / pixelsPerMetre), min(t, 1. - t));
        float handle = step(.82, t) * step(t, .87) * step(.36, cell.y) * step(cell.y, .60);
        return painted(tint * (1. - .75 * max(joint * shows(.4), handle * shows(.15))), n, .5, 1.);
      }
      if (kind < 30.5) {
        // the YMP mark, a string of modules on a ring
        vec2 p = (uv - .5) * vec2(64., -64.);
        p = mat2(.9397, .3420, -.3420, .9397) * p;
        float d = min(min(segment(p, -22.8, 12.5), segment(p, -11.4, 23.37)), min(segment(p, 0., 26.), min(segment(p, 11.4, 23.37), segment(p, 22.8, 12.5))));
        d = min(d, min(min(bow(p, 1., -22.8, -11.4), bow(p, -1., -11.4, 0.)), min(bow(p, 1., 0., 11.4), bow(p, -1., 11.4, 22.8))));
        float soft = 64. / max(pixelsPerMetre * .8, 8.);
        cover = 1. - smoothstep(3.5 - soft * .5, 3.5 + soft * .5, d);
        if (cover < .01) discard;
        float t = clamp((p.y + 26.) / 52., 0., 1.);
        vec3 colour = mix(mix(vec3(.48, .79, .027), vec3(.028, .52, .32), smoothstep(.25, .62, t)), vec3(.028, .138, .74), smoothstep(.62, 1., t));
        return painted(colour, n, .4, .8);
      }
      if (kind < 31.5) {
        // a strip of light in the colour of its type
        float along = smoothstep(.0, .5, uv.y) * smoothstep(1., .5, uv.y);
        return tint * (1.35 + 1.5 * along);
      }
      if (kind < 32.5) return painted(tint, n, .08, 2.6);     // gloss black front
      if (kind < 33.5) {
        // render on a concrete wall: fine grain, soft clouds, a joint between the slabs
        vec2 p = vec2(world.x * n.y - world.y * n.x, world.z);
        float t = fract(cell.x), joint = 1. - smoothstep(.0, max(.006, .5 / pixelsPerMetre), min(t, 1. - t));
        float rough = (field(p * 60.) - .5) * .16 * smoothstep(30., 110., pixelsPerMetre) + (field(p * 1.3) - .5) * .09;
        return tint * weather(n) * (1. + rough) * (1. - .55 * joint * step(.5, max(cell.x, cell.y)) * shows(.05)) * lighting(n);
      }
      // cooling fins: bright edges over deep gaps
      float t = fract(cell.x), seen = shows(.045);
      return metal(tint * mix(.7, mix(.06, 1.25, smoothstep(.30, .52, abs(t * 2. - 1.))), seen), n, .5, .35);
    }
`;
