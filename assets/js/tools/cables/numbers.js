import { parseNum } from '../../i18n.js?v=__BUILD__';

const LONG = new Set(['voltage', 'length']);

export function readNumber(raw, name, lang) {
  const text = String(raw ?? '').replace(/\s/g, ''), dot = text.lastIndexOf('.'), comma = text.lastIndexOf(',');
  if (dot >= 0 && comma >= 0) {
    const thousands = dot < comma ? '.' : ',';
    const whole = text.slice(0, Math.max(dot, comma));
    if (!/^[1-9]\d{0,2}([.,]\d{3})+$/.test(whole) || whole.includes(thousands === '.' ? ',' : '.')) return NaN;
    return parseNum(text.split(thousands).join(''));
  }
  const mark = lang === 'en' ? ',' : '.';
  if (/^[1-9]\d{0,2}([.,]\d{3}){2,}$/.test(text) && new Set(text.replace(/\d/g, '')).size === 1) return parseNum(text.replace(/[.,]/g, ''));
  if (LONG.has(name) && text.includes(mark) && /^[1-9]\d{0,2}[.,]\d{3}$/.test(text)) return parseNum(text.replace(mark, ''));
  return parseNum(text);
}
