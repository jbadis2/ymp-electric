import { registerStrings, getLang, t } from '../../i18n.js?v=__BUILD__';
import { SYMBOLS, symParams } from './symbols.js?v=__BUILD__';
import { symLabel, symName } from './strings.js?v=__BUILD__';

registerStrings({
  el: {
    'sld.lst.no': 'Α/Α', 'sld.lst.tags': 'Κωδικοί', 'sld.lst.type': 'Είδος', 'sld.lst.desc': 'Περιγραφή', 'sld.lst.poles': 'Πόλοι', 'sld.lst.qty': 'Ποσότητα',
    'sld.lst.from': 'Από', 'sld.lst.to': 'Προς', 'sld.lst.kind': 'Κύκλωμα', 'sld.lst.cable': 'Τύπος καλωδίου',
    'sld.lst.cores': 'Αγωγοί', 'sld.lst.size': 'Διατομή (mm²)', 'sld.lst.length': 'Μήκος (m)', 'sld.lst.note': 'Σημείωση',
    'sld.lst.k.dc': 'DC', 'sld.lst.k.ac': 'AC ΧΤ', 'sld.lst.k.mv': 'AC ΜΤ/ΥΤ', 'sld.lst.k.pe': 'PE / γείωση', 'sld.lst.k.sig': 'Σήμα',
  },
  en: {
    'sld.lst.no': 'No.', 'sld.lst.tags': 'Designations', 'sld.lst.type': 'Type', 'sld.lst.desc': 'Description', 'sld.lst.poles': 'Poles', 'sld.lst.qty': 'Quantity',
    'sld.lst.from': 'From', 'sld.lst.to': 'To', 'sld.lst.kind': 'Circuit', 'sld.lst.cable': 'Cable type',
    'sld.lst.cores': 'Cores', 'sld.lst.size': 'Size (mm²)', 'sld.lst.length': 'Length (m)', 'sld.lst.note': 'Note',
    'sld.lst.k.dc': 'DC', 'sld.lst.k.ac': 'AC LV', 'sld.lst.k.mv': 'AC MV/HV', 'sld.lst.k.pe': 'PE / earth', 'sld.lst.k.sig': 'Signal',
  },
});

const NOT_EQUIPMENT = new Set(['node', 'grid', 'grid_mv', 'load', 'earth', 'pe', 'bonding', 'earth_fe', 'bonding_fe']);

const text = (v) => String(v ?? '').trim();

export function naturalCompare(a, b) {
  return String(a).localeCompare(String(b), getLang(), { numeric: true, sensitivity: 'base' });
}

function descOf(el) {
  const lines = text(el.desc).split('\n').map((s) => s.trim()).filter(Boolean);
  if (lines[0] === symName(el.type) || lines[0] === symLabel(el.type)) lines.shift();
  return lines.join(', ');
}

export function equipmentRows(doc) {
  const groups = new Map();
  for (const el of doc.elements || []) {
    const sym = SYMBOLS[el.type];
    if (!sym || sym.noLabel || NOT_EQUIPMENT.has(el.type)) continue;
    const desc = descOf(el);
    const poles = symParams(el.type, el.params)?.poles || '';
    const key = `${el.type}\u0000${poles}\u0000${desc}`;
    if (!groups.has(key)) groups.set(key, { type: el.type, name: symName(el.type), poles, desc, tags: [], qty: 0 });
    const row = groups.get(key);
    row.qty++;
    if (text(el.tag)) row.tags.push(text(el.tag));
  }
  const rows = [...groups.values()];
  for (const row of rows) row.tags.sort(naturalCompare);
  rows.sort((a, b) => (!a.tags.length - !b.tags.length) || naturalCompare(a.tags[0] ?? a.name, b.tags[0] ?? b.name));
  return rows.map((row, i) => ({ no: i + 1, ...row }));
}

function endNames(doc) {
  const byId = new Map((doc.elements || []).map((e) => [e.id, e]));
  const touching = new Map();
  for (const w of doc.wires || []) {
    for (const id of [w.a.el, w.b.el]) {
      if (!touching.has(id)) touching.set(id, []);
      touching.get(id).push(w);
    }
  }
  const own = (el) => text(el.tag) || (SYMBOLS[el.type] ? symLabel(el.type) : '');
  return (id, wire) => {
    const el = byId.get(id);
    if (!el) return '';
    if (el.type !== 'node') return own(el);
    const seen = new Set([id]), names = new Set(), queue = [id];
    for (let i = 0; i < queue.length; i++) {
      for (const w of touching.get(queue[i]) || []) {
        if (w === wire) continue;
        const other = byId.get(w.a.el === queue[i] ? w.b.el : w.a.el);
        if (!other || seen.has(other.id)) continue;
        seen.add(other.id);
        if (other.type === 'node') queue.push(other.id);
        else if (own(other)) names.add(own(other));
      }
    }
    return [...names].sort(naturalCompare).join(', ');
  };
}

export function cableRows(doc) {
  const nameAt = endNames(doc);
  const rows = (doc.wires || [])
    .filter((w) => [w.tag, w.cable, w.cores, w.size, w.length].some((v) => text(v)))
    .map((w) => ({
      id: w.id, tag: text(w.tag), from: nameAt(w.a.el, w), to: nameAt(w.b.el, w), kind: w.kind, kindName: t('sld.lst.k.' + w.kind),
      cable: text(w.cable), cores: text(w.cores), size: text(w.size), length: text(w.length), note: text(w.label),
    }));
  rows.sort((a, b) => (!a.tag - !b.tag) || naturalCompare(a.tag, b.tag) || naturalCompare(a.from, b.from) || naturalCompare(a.to, b.to));
  return rows.map((row, i) => ({ no: row.tag || i + 1, ...row }));
}

const decimal = (v) => (/^\d+[.,]\d+$/.test(v) ? v.replace(/[.,]/, getLang() === 'el' ? ',' : '.') : v);

function cell(value) {
  let s = String(value ?? '');
  if (/^[\s\u0000-\u001f]*[=+\-@\uff1d\uff0b\uff0d\uff20]/.test(s) || /^[\t\r\n]/.test(s)) s = `'${s}`;
  return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const toCSV = (rows) => '\ufeff' + rows.map((row) => row.map(cell).join(';')).join('\r\n') + '\r\n';

export function equipmentCSV(doc) {
  return toCSV([
    ['no', 'tags', 'type', 'poles', 'desc', 'qty'].map((k) => t('sld.lst.' + k)),
    ...equipmentRows(doc).map((r) => [r.no, r.tags.join(', '), r.name, r.poles, r.desc, r.qty]),
  ]);
}

export function cableCSV(doc) {
  return toCSV([
    ['no', 'from', 'to', 'kind', 'cable', 'cores', 'size', 'length', 'note'].map((k) => t('sld.lst.' + k)),
    ...cableRows(doc).map((r) => [r.no, r.from, r.to, r.kindName, r.cable, r.cores, decimal(r.size), decimal(r.length), r.note]),
  ]);
}
