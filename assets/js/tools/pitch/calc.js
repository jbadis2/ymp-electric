/**
 * Pitch Calculator — calculation engine.
 *
 * Port of the pitch part of the three sheets of the original shading workbook:
 *   flat    → "Ebene Dächer"         (horizontal surfaces)
 *   pitched → "Geneigte Dächer"      (inclined roofs, roof facing the sun)
 *   facade  → "Senkrechte Fassaden"  (vertical facades)
 *
 * The shading formulas are reproduced 1:1, including the 23.5° solar
 * declination constant. The workbook's area comparison (row length, number of
 * rows) is intentionally not part of this app: it does not affect the pitch.
 * Pure functions, no DOM access, so the module runs in the browser and in Node.
 */

/** Solar declination at the solstices, as used by the workbook. */
export const DECLINATION = 23.5;

export const MODES = /** @type {const} */ (['flat', 'pitched', 'facade']);

const rad = (deg) => (deg * Math.PI) / 180;

/**
 * Default inputs — identical to the values stored in the workbook,
 * so results can be compared side by side with the Excel file.
 * L (module dimension in the tilt direction) = moduleDim × stack.
 */
export const DEFAULTS = {
  flat:    { latitude: 38, moduleDim: 1.134, stack: 2, beta: 10 },
  pitched: { latitude: 48, moduleDim: 1.067, stack: 1, beta: 10, gamma: 25 },
  facade:  { latitude: 48, moduleDim: 1,     stack: 1, beta: 30 },
};

/** Allowed input ranges (inclusive). */
export const LIMITS = {
  latitude:  { min: 0,   max: 66 },
  moduleDim: { min: 0.1, max: 5 },
  stack:     { min: 1,   max: 10, integer: true },
  beta:      { min: 0,   max: 90 },
  gamma:     { min: 0,   max: 75 },
};

/**
 * Validate raw inputs for a mode. Language-neutral: the UI turns each
 * { field, code, params } into a message (codes: required, range, integer,
 * facadeLatitude).
 * @returns {{field: string, code: string, params?: object}[]} problems (empty = ok)
 */
export function validate(mode, input) {
  const errors = [];
  const fields = ['latitude', 'moduleDim', 'stack', 'beta'];
  if (mode === 'pitched') fields.push('gamma');

  for (const f of fields) {
    const v = input[f];
    const lim = LIMITS[f];
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      errors.push({ field: f, code: 'required' });
    } else if (v < lim.min || v > lim.max) {
      errors.push({ field: f, code: 'range', params: { min: lim.min, max: lim.max } });
    } else if (lim.integer && !Number.isInteger(v)) {
      errors.push({ field: f, code: 'integer' });
    }
  }

  // Physical limit of the method: the summer sun must stay below the zenith.
  if (mode === 'facade' && Number.isFinite(input.latitude) && input.latitude <= DECLINATION) {
    errors.push({ field: 'latitude', code: 'facadeLatitude', params: { min: DECLINATION } });
  }
  return errors;
}

/**
 * Run the calculation for a mode. Inputs must be valid (see validate()).
 *
 * Returned lengths are in metres, angles in degrees.
 *  alpha   shading angle (solar elevation at solar noon on the design day)
 *  L       module length in the tilt direction  (moduleDim × stack)
 *  base    a — horizontal projection            [pitched: along the roof]
 *  height  h / b — vertical projection          [pitched: normal to the roof]
 *  gap     c — minimum clear gap between rows
 *  pitch   d — row-to-row distance (front edge to front edge)
 *  gcr     L / d (roofs only), extra — not in the workbook
 */
export function calculate(mode, input) {
  const { latitude, moduleDim, stack, beta } = input;
  const L = moduleDim * stack;
  const b = rad(beta);

  let alpha, base, height, gap, pitch, designDay, noShade = false;

  if (mode === 'flat') {
    // α = 90 − φ − 23.5   (winter solstice, solar noon)
    alpha = 90 - latitude - DECLINATION;
    base = L * Math.cos(b);
    height = L * Math.sin(b);
    gap = (L * Math.sin(b)) / Math.tan(rad(alpha));
    pitch = base + gap;
    designDay = 'winter';
  } else if (mode === 'pitched') {
    // Same α, but measured against the roof plane: α + γ
    alpha = 90 - latitude - DECLINATION;
    const rel = alpha + input.gamma;
    base = L * Math.cos(b);
    height = L * Math.sin(b);
    if (rel >= 90) {
      // Sun ray hits the roof plane perpendicularly or steeper → no shadow behind the row.
      gap = 0;
      noShade = true;
    } else {
      gap = (L * Math.sin(b)) / Math.tan(rad(rel));
    }
    pitch = base + gap;
    designDay = 'winter';
  } else if (mode === 'facade') {
    // α = 90 − φ + 23.5   (summer solstice, solar noon — highest sun is the worst case)
    alpha = 90 - latitude + DECLINATION;
    base = L * Math.cos(b);                       // projection out of the wall
    height = L * Math.sin(b);                     // vertical drop of the row
    gap = (L * Math.cos(b)) / Math.tan(rad(90 - alpha));
    pitch = height + gap;                         // vertical distance between rows
    designDay = 'summer';
  } else {
    throw new Error(`Unknown mode: ${mode}`);
  }

  return {
    mode,
    L,
    alpha,
    base,
    height,
    gap,
    pitch,
    gcr: mode === 'facade' ? null : L / pitch,
    designDay,
    noShade,
  };
}
