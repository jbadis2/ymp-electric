/**
 * PV Layout — the layout inputs that belong to a fill. Undo brings a fill back
 * together with the values it was made with, so that it is not out of date at once.
 */
export const designOf = ({ inputs, orient, stack, tableMode, align, autoPitch }) => ({ inputs: { ...inputs }, orient, stack, tableMode, align, autoPitch });

/** The inputs that made the fill on the map; `format` writes a number as the fields show it. */
export function designOfFill(state, format) {
  const p = state.fill?.params, design = designOf(state);
  if (!p) return design;
  for (const field of Object.keys(design.inputs)) if (Number.isFinite(p[field])) design.inputs[field] = format(p[field]);
  if (p.tableSizes) design.inputs.tableSizes = p.tableSizes.join(', ');
  return {
    ...design, orient: p.orient, stack: p.stack, tableMode: p.tableMode, autoPitch: p.autoPitch,
    align: p.tableMode === 'row' ? state.align : p.align,
  };
}
