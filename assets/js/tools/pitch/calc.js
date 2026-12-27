export const SOLSTICE_DECLINATION = -23.5;

export const MODES = ['flat', 'pitched'];

export const DEFAULTS = {
  flat: { latitude: 38, moduleDim: 2.278, stack: 1, beta: 15 },
  pitched: { latitude: 38, moduleDim: 1.134, stack: 1, beta: 20, gamma: 15 },
};

export const LIMITS = {
  latitude: { min: 0, max: 66 },
  gamma: { min: 0, max: 75 },
  moduleDim: { min: 0.1, max: 5 },
  stack: { min: 1, max: 10, integer: true },
  beta: { min: 0, max: 90 },
};

const radians = (degrees) => (degrees * Math.PI) / 180;

const noonElevation = (latitude, declination) => 90 - latitude + declination;

function problemWith(value, { min, max, integer }) {
  if (!Number.isFinite(value)) return { code: 'required' };
  if (value < min || value > max) return { code: 'range', params: { min, max } };
  if (integer && !Number.isInteger(value)) return { code: 'integer' };
  return null;
}

export function validate(mode, input) {
  return Object.entries(LIMITS)
    .filter(([field]) => field !== 'gamma' || mode === 'pitched')
    .map(([field, limits]) => ({ field, problem: problemWith(input[field], limits) }))
    .filter(({ problem }) => problem)
    .map(({ field, problem }) => ({ field, ...problem }));
}

export function calculate(mode, input) {
  if (!MODES.includes(mode)) throw new Error(`Unknown mode: ${mode}`);
  const surfaceSlope = mode === 'pitched' ? input.gamma : 0;
  const tilt = radians(input.beta);

  const slopeLength = input.moduleDim * input.stack;
  const footprint = slopeLength * Math.cos(tilt);
  const rise = slopeLength * Math.sin(tilt);

  const sunElevation = noonElevation(input.latitude, SOLSTICE_DECLINATION);
  const sunAboveSurface = sunElevation + surfaceSlope;
  const shadowFree = sunAboveSurface >= 90;
  const clearGap = shadowFree ? 0 : rise / Math.tan(radians(sunAboveSurface));

  const rowPitch = footprint + clearGap;
  return {
    mode, slopeLength, footprint, rise, sunElevation, shadowFree, clearGap, rowPitch,
    groundCoverage: slopeLength / rowPitch,
  };
}
