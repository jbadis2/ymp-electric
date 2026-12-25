/** PV Layout 3D: the ground (surface type 1) and the cut side of its block (29), GLSL for terrain-render.js. */
export const GROUND_SURFACES = `
    // Loose stones of this mean colour.
    vec3 stones(vec3 base, vec2 p) {
      #ifdef HDR
        vec3 close = texture(grit, p / 1.7).rgb, wide = texture(grit, mat2(.8, .6, -.6, .8) * p / 5.9).rgb;
        return base * (close * .62 + wide * .38) * 3.6 * (.86 + .28 * texture(noise, p / 9.).x);
      #else
        return base * (.85 + .3 * field(p * 9.));
      #endif
    }

    #ifdef HDR
    vec3 grass(vec2 p, vec3 tint) {
      vec3 near = texture(meadow, p / 4.3).rgb, far = texture(meadow, mat2(.8, .6, -.6, .8) * p / 13.1).rgb;
      vec3 both = mix(near, far, .42 + .2 * smoothstep(40., 8., pixelsPerMetre));
      float deep = dot(both, vec3(.3, .6, .1));
      return mix(vec3(deep), both, .80) * vec3(1., 1., 1.25) * (.35 + .65 * smoothstep(.0, .16, deep)) * tint;     // a little more depth between the blades
    }

    vec3 soil(vec2 p) {
      return texture(grit, p / 2.7).rgb * mix(vec3(.62, .47, .30), vec3(.80, .66, .46), texture(noise, p / 33.).x);
    }

    vec3 meadowColour(vec2 p) {
      float bare;
      vec3 tint = meadowTint(p, bare), blades = grass(p, tint);
      // the earth shows first where the grass is thin
      float shown = smoothstep(.45, .85, bare * 1.1 - dot(blades, vec3(1.6)) + texture(noise, p / 3.1).z * .35);
      return mix(blades, soil(p), shown * .5);
    }

    #endif

    vec3 groundSurface(vec3 n) {
      vec2 p = world.xy;
      #ifdef HDR
        vec3 colour = meadowColour(p);
        // the blades lean every way: a soft glow against the sun
        float against = pow(max(dot(-eye, sun), 0.), 3.);
        return colour * (lighting(n) + sunlight * sunlit * .16 * against);
      #else
        float broad = field(p * .016) * .65 + field(p * .047) * .35, fine = field(p * 4.1) - .5;
        vec3 colour = mix(vec3(.105, .150, .045), vec3(.24, .21, .10), smoothstep(.4, .85, broad));
        return colour * (1. + .3 * fine * smoothstep(5., 14., pixelsPerMetre)) * lighting(n);
      #endif
    }

    // The cut side of the block: turf hanging over dark topsoil, then beds of clay, gravel and stone to the base.
    vec3 sectionSurface(float deep, vec3 n) {
      float along = abs(n.x) > abs(n.y) ? world.y : world.x + 500., foot = world.z - low;
      float thick = foot / max(1. - deep, .002), down = thick * deep, pixel_ = 1.4 / pixelsPerMetre;
      vec2 p = vec2(along, world.z);
      float wave = (field(vec2(along * .045, 3.)) - .5) * .16 + (field(vec2(along * .21, 9.)) - .5) * .05 + (field(p * vec2(1.3, 2.1)) - .5) * .03 * smoothstep(3., 9., pixelsPerMetre);
      float layer = deep + wave;
      vec3 colour = mix(vec3(.050, .036, .024), vec3(.135, .098, .064), smoothstep(.10, .20, layer));
      colour = mix(colour, vec3(.175, .138, .098), smoothstep(.36, .42, layer));
      colour = mix(colour, vec3(.120, .108, .092), smoothstep(.58, .62, layer));
      colour = mix(colour, vec3(.155, .150, .140), smoothstep(.78, .84, layer));
      float beds = field(vec2(along * .06 + 7., layer * 34.)) - .5;
      colour *= 1. + .34 * beds;
      #ifdef HDR
        float gravel = smoothstep(.56, .62, layer) * smoothstep(.86, .80, layer);
        vec3 fine = texture(grit, p * vec2(.42, .60)).rgb, coarse = texture(grit, p * vec2(.13, .19) + .37).rgb;
        colour *= mix(vec3(1.), mix(fine, coarse, .35 + .45 * gravel) * 3.7, .75);
      #else
        colour *= .8 + .4 * field(p * 3.);
      #endif
      // turf: its blades reach unevenly over the edge
      float hang = max(.16, thick * .018) * (.45 + .75 * field(vec2(along * 1.9, 1.)) + .55 * (field(vec2(along * 13., 5.)) - .5) * smoothstep(8., 26., pixelsPerMetre));
      float turf = 1. - smoothstep(hang - pixel_, hang + pixel_, down);
      colour = mix(colour, vec3(.075, .098, .030) * (.7 + .5 * field(vec2(along * 7., down * 5.))), turf);
      colour *= 1. - .55 * (1. - turf) * smoothstep(hang * 3.2, hang, down);
      return colour * lighting(n) * (.72 + .28 * smoothstep(0., .3, 1. - deep));
    }
`;
