import { STORAGE_TYPES, storageCorners, storageNumber } from './storage.js?v=__BUILD__';
import { OBJECT_TYPES, isObject } from './site-objects.js?v=__BUILD__';
import { t } from '../../i18n.js?v=__BUILD__';

export const storageName = (items, item) => item.name || t('ly.st.n', { type: t(`ly.st.${item.type}`), n: storageNumber(items, item) });

export function objectNote({ type, length, width, height }, plain = String) {
  if (type === 'fire') return '';
  if (type === 'control') return `${[length, width, height].map(plain).join(' × ')} m`;
  if (type === 'gate') return `${[length, height].map(plain).join(' × ')} m`;
  return `${type === 'tank' ? `R=${plain(length / 2)} ` : ''}H=${plain(height)} m`;
}
const objectChoice = ({ type, option }) => (type === 'gate' ? t(`ly.ob.gate.${option}`)
  : type === 'camera' ? `${t('ly.ob.cameras')}: ${option}` : type === 'light' ? `${t('ly.ob.lamps')}: ${option}` : '');

export const storageObjects = (items = [], plain = String) => items.map((item) => ({
  ...item, name: storageName(items, item), named: Boolean(item.name), corners: storageCorners(item),
  ...(isObject(item) && { details: objectDetails(item, plain) }),
}));
function objectDetails(item, plain) {
  const { type, length, width, height, option } = item, H = [t('ly.ob.height'), plain(height)];
  switch (type) {
    case 'fire': return [];
    case 'tank': return [[t('ly.ob.radius'), plain(length / 2)], H];
    case 'gate': return [[t('ly.ob.opening'), plain(length)], H, [t('ly.ob.gate.kind'), objectChoice(item)]];
    case 'control': return [[t('ly.ss.xlsx.col.length'), plain(length)], [t('ly.ss.xlsx.col.width'), plain(width)], H];
    default: return [H, ...(option ? [[t(type === 'camera' ? 'ly.ob.cameras' : 'ly.ob.lamps'), String(option)]] : [])];
  }
}

const MAX_SIZES = 2;
export function storageLines(items = [], { int, plain }) {
  return [...STORAGE_TYPES, ...OBJECT_TYPES].flatMap((type) => {
    const sizes = new Map(), own = items.filter((item) => item.type === type), object = isObject({ type });
    for (const item of own) {
      const { length, width, height } = item;
      const size = !object ? `${[length, width, height].map(plain).join(' × ')} m`
        : [objectNote(item, plain), type === 'gate' && objectChoice(item)].filter(Boolean).join(' · ');
      sizes.set(size, [...(sizes.get(size) || []), item]);
    }
    const line = (value, sample = own[0]) => ({ type, label: t(`ly.st.${type}`), value, ...(object && { section: t('ly.ob.section'), sample }) });
    return sizes.size > MAX_SIZES ? [line(`${int(own.length)} · ${t('ly.st.x.sizes', { n: int(sizes.size) })}`)]
      : [...sizes].map(([size, same]) => line([int(same.length), size].filter(Boolean).join(' · '), same[0]));
  });
}

const C = { lime: 'C8F03C', limeEdge: 'A9CF1F', ink: '141814', line: 'C9CEC3', zebra: 'F4F5F2' };
const box = { border: 'thin', borderColor: C.line, v: 'center' };
const head = { ...box, bold: true, color: C.ink, fill: C.lime, borderColor: C.limeEdge, h: 'center', wrap: true };

export function storageSheet(all, footer = '') {
  const objects = (all || []).filter((item) => !isObject(item));
  if (!objects.length) return null;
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

export function objectSheet(all, footer = '') {
  const objects = OBJECT_TYPES.flatMap((type) => (all || []).filter((item) => item.type === type));
  if (!objects.length) return null;
  const heads = ['ly.st.x.name', 'ly.el.xlsx.col.kind', 'ly.ss.xlsx.col.length', 'ly.ss.xlsx.col.width', 'ly.ob.radius', 'ly.ob.opening', 'ly.ob.height', 'ly.ob.choice'];
  return {
    name: t('ly.ob.section'), footer, fitWidth: true, freeze: { rows: 2 }, printTitles: [0, 1],
    columns: [28, 25, 11, 11, 11, 11, 11, 20].map((width) => ({ width })), merges: ['A1:H1'],
    rows: [
      { cells: [{ v: t('ly.ob.section'), s: { bold: true, size: 16, color: C.ink, v: 'center' } }], height: 28 },
      { cells: heads.map((key) => ({ v: t(key), s: head })), height: 32 },
      ...objects.map((item, i) => {
        const { name, type, length, width, height } = item, s = { ...box, ...(i % 2 ? { fill: C.zebra } : {}) };
        const house = type === 'control', sizes = [house && length, house && width, type === 'tank' && length / 2, type === 'gate' && length, type !== 'fire' && height];
        return [{ v: name, s: { ...s, bold: true } }, { v: t(`ly.st.${type}`), s },
          ...sizes.map((v) => ({ v: v || '', s: { ...s, numFmt: '0.0##' } })), { v: objectChoice(item), s }];
      }),
    ],
  };
}
