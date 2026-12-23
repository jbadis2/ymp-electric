/**
 * PV Layout — the battery storage as the outputs show it (3D, PVsyst, KML, DXF, sheet, Excel):
 * the name of each item, its footprint, how many of each type and size there are. No DOM.
 */
import { STORAGE_TYPES, storageCorners, storageNumber } from './storage.js?v=__BUILD__';
import { t } from '../../i18n.js?v=__BUILD__';

/** The name the user sees: the item's own, else its type and number, "Battery 2". */
export const storageName = (items, item) => item.name || t('ly.st.n', { type: t(`ly.st.${item.type}`), n: storageNumber(items, item) });

/** The items with their shown name and footprint corners (lon/lat), as every output takes them. */
export const storageObjects = (items = []) => items.map((item) => ({ ...item, name: storageName(items, item), corners: storageCorners(item) }));

const MAX_SIZES = 2;       // sizes of one type listed one by one, so a legend stays short
/**
 * How many of each type, with their dimensions, for a legend or an info block:
 * [{ type, label: 'Battery', value: '4 · 6.06 × 2.44 × 2.9 m' }], one line per size of a type,
 * or a single line "12 · 5 sizes". fmt: { int(v), plain(v) }.
 */
export function storageLines(items = [], { int, plain }) {
  return STORAGE_TYPES.flatMap((type) => {
    const sizes = new Map(), own = items.filter((item) => item.type === type);
    for (const { length, width, height } of own) {
      const size = `${[length, width, height].map(plain).join(' × ')} m`;
      sizes.set(size, (sizes.get(size) || 0) + 1);
    }
    const line = (value) => ({ type, label: t(`ly.st.${type}`), value });
    return sizes.size > MAX_SIZES ? [line(`${int(own.length)} · ${t('ly.st.x.sizes', { n: int(sizes.size) })}`)]
      : [...sizes].map(([size, n]) => line(`${int(n)} · ${size}`));
  });
}

const C = { lime: 'C8F03C', limeEdge: 'A9CF1F', ink: '141814', line: 'C9CEC3', zebra: 'F4F5F2' };
const box = { border: 'thin', borderColor: C.line, v: 'center' };
const head = { ...box, bold: true, color: C.ink, fill: C.lime, borderColor: C.limeEdge, h: 'center', wrap: true };

/** The "Storage" sheet of the cable report: each item with its type and dimensions; null without items. */
export function storageSheet(objects, footer = '') {
  if (!objects?.length) return null;
  const heads = ['ly.st.x.name', 'ly.el.xlsx.col.kind', 'ly.ss.xlsx.col.length', 'ly.ss.xlsx.col.width', 'ly.st.x.height'];
  return {
    name: t('ly.st.section'), footer, fitWidth: true, freeze: { rows: 2 }, printTitles: [0, 1],
    columns: [28, 16, 12, 12, 12].map((width) => ({ width })), merges: ['A1:E1'],
    rows: [
      { cells: [{ v: t('ly.st.section'), s: { bold: true, size: 16, color: C.ink, v: 'center' } }], height: 28 },
      { cells: heads.map((key) => ({ v: t(key), s: head })), height: 32 },
      ...objects.map(({ name, type, length, width, height }, i) => {
        const s = { ...box, ...(i % 2 ? { fill: C.zebra } : {}) };
        return [{ v: name, s: { ...s, bold: true } }, { v: t(`ly.st.${type}`), s },
          ...[length, width, height].map((v) => ({ v, s: { ...s, numFmt: '0.0##' } }))];
      }),
    ],
  };
}
