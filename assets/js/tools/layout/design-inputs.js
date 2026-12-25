/**
 * PV Layout — the layout inputs that belong to a fill. Undo brings a fill back
 * together with the values it was made with, so that it is not out of date at once.
 */
export const designOf = ({ inputs, orient, stack, tableMode, align, roadAlign, autoPitch, terrainPitch }) => ({ inputs: { ...inputs }, orient, stack, tableMode, align, roadAlign, autoPitch, terrainPitch });

/** The inputs that made the fill on the map; `format` writes a number as the fields show it. */
export function designOfFill(state, format) {
  const p = state.fill?.params, design = designOf(state);
  if (!p) return design;
  for (const field of Object.keys(design.inputs)) if (Number.isFinite(p[field])) design.inputs[field] = format(p[field]);
  if (p.tableSizes) design.inputs.tableSizes = p.tableSizes.join(', ');
  return {
    ...design, orient: p.orient, stack: p.stack, tableMode: p.tableMode, autoPitch: p.autoPitch, terrainPitch: p.terrainPitch,
    align: p.tableMode === 'row' ? state.align : p.align, roadAlign: p.roadAlign === true,
  };
}

/**
 * What the one field "Panels per table" means: "28" is the size of every table, kept as columns;
 * "28, 14", or a number that does not fill whole columns, is a list of allowed sizes.
 * @returns {{ cols: string } | { tableSizes: string }}
 */
export function tableSizeEntry(text, stack) {
  const typed = text.trim().replace(/[\s,;]+$/, '');
  if (typed === '') return { cols: '' };
  if (/^\d+$/.test(typed) && Number(typed) % stack === 0) return { cols: String(Number(typed) / stack) };
  return { tableSizes: text };
}
/** The panels of a full table, as the field shows them: "28". */
export const tableTotal = (cols, stack) => (Number.isFinite(cols) ? String(cols * stack) : '');
