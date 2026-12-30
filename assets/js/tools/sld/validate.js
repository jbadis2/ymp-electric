import { SYMBOLS, symGeom } from './symbols.js?v=__BUILD__';

export const KINDS = ['dc', 'ac', 'mv', 'pe', 'sig'];
const ID = /^[\w-]{1,64}$/;
const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v) => (v === undefined || v === null || typeof v === 'object' ? '' : String(v));
const offset = (o) => (isObject(o) && Number.isFinite(o.dx) && Number.isFinite(o.dy) ? { dx: o.dx, dy: o.dy } : null);
const known = (type, version) => ['box', 'text'].includes(type) || Object.hasOwn(SYMBOLS, type) || (type === 'inverter2' && version < 2);

export function readDoc(raw) {
  if (!isObject(raw) || !isObject(raw.sheet) || !Array.isArray(raw.elements) || !Array.isArray(raw.wires)) return null;
  const d = JSON.parse(JSON.stringify(raw));
  const version = Number(d.version) || 1;
  const ids = new Set();
  for (const e of d.elements) {
    if (!isObject(e) || !known(e.type, version) || !ID.test(e.id) || ids.has(e.id)) return null;
    ids.add(e.id);
    if (!Number.isFinite(e.x) || !Number.isFinite(e.y)) return null;
    e.rot = [0, 90, 180, 270].includes(e.rot) ? e.rot : 0;
    if (e.flip) e.flip = true; else delete e.flip;
    if (e.type === 'box' || e.type === 'text') {
      e.text = text(e.text);
      if (e.type === 'box' && !(e.w > 0 && e.h > 0 && Number.isFinite(e.w + e.h))) return null;
      if (e.type === 'text' && !(e.h > 0 && e.h < 100)) e.h = 2.5;
      continue;
    }
    e.tag = text(e.tag);
    e.desc = text(e.desc);
    e.labelOffset = offset(e.labelOffset);
    if (e.params !== undefined && !isObject(e.params)) delete e.params;
  }
  const wireIds = new Set();
  d.wires = d.wires.filter((w) => {
    if (!isObject(w) || !isObject(w.a) || !isObject(w.b) || !ID.test(w.id) || wireIds.has(w.id)) return false;
    if (!ids.has(w.a.el) || !ids.has(w.b.el)) return false;
    wireIds.add(w.id);
    if (!KINDS.includes(w.kind)) w.kind = 'ac';
    for (const key of ['label', 'cores', 'size', 'cable', 'length', 'tag']) if (w[key] !== undefined) w[key] = text(w[key]);
    w.labelOffset = offset(w.labelOffset);
    return true;
  });
  const block = isObject(d.sheet.titleBlock) ? d.sheet.titleBlock : {};
  d.sheet.titleBlock = Object.fromEntries(Object.entries(block).map(([key, v]) => [key, text(v)]));
  return d;
}

export function dropLooseWires(d) {
  const byId = new Map(d.elements.map((e) => [e.id, e]));
  const has = ({ el, port }) => { const e = byId.get(el); return !!symGeom(e.type, e.params)?.ports.some((p) => p.id === port); };
  d.wires = d.wires.filter((w) => has(w.a) && has(w.b));
  return d;
}
