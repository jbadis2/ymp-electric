/** PV Layout 3D: Batteries, PCS, inverters and substations (surface types 10-19), GLSL joined into the fragment shader of terrain-render.js. */
export const EQUIPMENT_SURFACES = `
    vec3 equipmentSurface(float kind, vec2 uv, vec3 n, vec3 light) {
      return rgb * light;
    }
`;
