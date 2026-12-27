export const designOf = ({ inputs, orient, stack, tableMode, align, roadAlign, autoPitch, terrainPitch }) => ({ inputs: { ...inputs }, orient, stack, tableMode, align, roadAlign, autoPitch, terrainPitch });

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

export function tableSizeEntry(text, stack) {
  const typed = text.trim().replace(/[\s,;]+$/, '');
  if (typed === '') return { cols: '' };
  if (/^\d+$/.test(typed) && Number(typed) % stack === 0) return { cols: String(Number(typed) / stack) };
  return { tableSizes: text };
}
export const tableTotal = (cols, stack) => (Number.isFinite(cols) ? String(cols * stack) : '');
