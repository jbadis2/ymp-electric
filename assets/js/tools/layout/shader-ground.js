/** PV Layout 3D: the ground of the plant (surface type 1) and the country around it (29), GLSL for terrain-render.js. */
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
      return both * both / (both + .03) * 1.32 * tint;     // a little more depth between the blades
    }

    vec3 soil(vec2 p) {
      return texture(grit, p / 2.7).rgb * mix(vec3(.62, .47, .30), vec3(.80, .66, .46), texture(noise, p / 33.).x);
    }

    vec3 meadowColour(vec2 p) {
      float bare;
      vec3 tint = meadowTint(p, bare), blades = grass(p, tint);
      // the earth shows first where the grass is thin
      float shown = smoothstep(.35, .75, bare * 1.1 - dot(blades, vec3(1.6)) + texture(noise, p / 3.1).z * .35);
      return mix(blades, soil(p), shown * .62);
    }

    // Fields, fallow land and scrub around the plant; \`out_\` runs from 0 at its edge to 1.
    vec3 countryside(vec2 p, vec3 n, float out_, float far) {
      vec3 base = meadowColour(p);
      vec2 q = mat2(.94, .34, -.34, .94) * p + (texture(noise, p / 900.).xy - .5) * 46.;
      vec2 size = vec2(118., 74.), id = floor(q / size);
      id.x = floor(q.x / size.x + .5 * mod(id.y, 2.));
      vec2 in_ = vec2(fract(q.x / size.x + .5 * mod(id.y, 2.)), fract(q.y / size.y));
      float kind = grain(id + 3.7), shade_ = grain(id.yx + 11.3);
      float along = shade_ > .5 ? q.x : q.y;
      float rows = .5 + .5 * cos(along * 6.2831853 / 1.6), seen = smoothstep(2., 7., pixelsPerMetre);
      vec3 crop = kind < .22 ? vec3(.345, .262, .112) : kind < .40 ? vec3(.175, .118, .070) : kind < .64 ? vec3(.066, .112, .026) : base;
      if (kind < .64) crop *= (1. - .42 * rows * seen + .21 * seen) * (.82 + .36 * texture(noise, q / 23.).y) * (.8 + .4 * shade_);
      vec2 rim = min(in_, 1. - in_) * size;
      float hedge = smoothstep(3.6, 1.2, min(rim.x, rim.y) + (texture(noise, p / 14.).x - .5) * 4.);
      crop = mix(crop, vec3(.040, .062, .020), hedge * .72);
      vec4 broad = texture(noise, p / 1900.);
      vec3 scrub = mix(vec3(.068, .084, .034), vec3(.150, .135, .070), broad.x) * (.7 + .6 * texture(noise, p / 160.).y);
      float wild = clamp(smoothstep(.10, .32, 1. - n.z) + smoothstep(.25, .8, far) + smoothstep(.62, .78, broad.w), 0., 1.);
      vec3 land = mix(crop, scrub, wild);
      return mix(base, land, out_) * mix(1., .74 + .36 * texture(noise, p / 520.).w, out_);
    }
    #endif

    vec3 groundSurface(float kind, vec3 n) {
      vec2 p = world.xy;
      #ifdef HDR
        vec3 colour;
        float tone = 0.;
        if (kind > 28.5) {
          float off = length(max(abs(p) - block.xy, 0.)) / block.z;
          colour = countryside(p, n, smoothstep(.02, .16, off), smoothstep(5., 13., off));
        } else colour = meadowColour(p);
        // the blades lean every way: a soft glow against the sun
        float against = pow(max(dot(-eye, sun), 0.), 3.);
        return colour * (lighting(n) + sunlight * sunlit * .22 * against);
      #else
        float broad = field(p * .016) * .65 + field(p * .047) * .35, fine = field(p * 4.1) - .5;
        vec3 colour = mix(vec3(.105, .150, .045), vec3(.24, .21, .10), smoothstep(.4, .85, broad));
        return colour * (1. + .3 * fine * smoothstep(5., 14., pixelsPerMetre)) * lighting(n);
      #endif
    }
`;
