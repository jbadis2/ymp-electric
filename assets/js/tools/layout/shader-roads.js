/** PV Layout 3D: Roads, gravel and markings (surface types 20-29), GLSL joined into the fragment shader of terrain-render.js. */
export const ROAD_SURFACES = `
    vec3 roadSurface(float kind, vec2 uv, vec3 n, vec3 light) {
      return rgb * light;
    }
`;
