import { registerStrings, t } from '../../i18n.js?v=__BUILD__';
import { SYMBOLS, symGeom, symParams } from './symbols.js?v=__BUILD__';
import { symLabel } from './strings.js?v=__BUILD__';

registerStrings({
  el: {
    'sld.chk.dup': 'Ο κωδικός {tag} υπάρχει σε {n} στοιχεία',
    'sld.chk.end': 'Σύνδεση χωρίς έγκυρο άκρο ({name})',
    'sld.chk.alone': '{name}: δεν συνδέεται πουθενά',
    'sld.chk.loose': '{name}: ακροδέκτης χωρίς σύνδεση',
    'sld.chk.noearth': '{name}: ο ακροδέκτης γείωσης δεν καταλήγει σε γείωση',
    'sld.chk.dcac': 'Κύκλωμα DC συνδεδεμένο απευθείας σε AC ({from} – {to})',
    'sld.chk.lvmv': 'Χαμηλή τάση συνδεδεμένη σε μέση ή υψηλή χωρίς μετασχηματιστή ({from} – {to})',
    'sld.chk.kind': 'Σύνδεση {from} – {to}: δηλωμένη ως {kind}, το κύκλωμα είναι {real}',
    'sld.chk.group': '{name}: αδύνατη ομάδα σύνδεσης {group}',
    'sld.chk.nogrid': '{name}: δεν υπάρχει διαδρομή προς το δίκτυο ή προς φορτία',
    'sld.chk.k.dc': 'DC', 'sld.chk.k.ac': 'AC χαμηλής τάσης', 'sld.chk.k.mv': 'AC μέσης ή υψηλής τάσης',
    'sld.chk.k.pe': 'γείωση', 'sld.chk.k.sig': 'σήμα',
  },
  en: {
    'sld.chk.dup': 'Designation {tag} is used on {n} elements',
    'sld.chk.end': 'Connection without a valid end ({name})',
    'sld.chk.alone': '{name}: not connected to anything',
    'sld.chk.loose': '{name}: terminal without a connection',
    'sld.chk.noearth': '{name}: the earth terminal does not reach an earth',
    'sld.chk.dcac': 'DC circuit connected directly to AC ({from} – {to})',
    'sld.chk.lvmv': 'Low voltage connected to medium or high voltage without a transformer ({from} – {to})',
    'sld.chk.kind': 'Connection {from} – {to}: set as {kind}, the circuit is {real}',
    'sld.chk.group': '{name}: impossible vector group {group}',
    'sld.chk.nogrid': '{name}: no path to the grid or to loads',
    'sld.chk.k.dc': 'DC', 'sld.chk.k.ac': 'low-voltage AC', 'sld.chk.k.mv': 'medium or high-voltage AC',
    'sld.chk.k.pe': 'earth', 'sld.chk.k.sig': 'signal',
  },
});

const BARS = new Set(['busbar', 'pe_bar', 'node']);
const EARTHS = new Set(['earth', 'pe', 'pe_bar', 'bonding', 'earth_fe', 'bonding_fe', 'earth_rod', 'earth_ring']);
const GRIDS = new Set(['grid', 'grid_mv', 'substation']);
const SOURCES = new Set(['pv_string', 'pv_gen', 'pv_module', 'microinverter']);
const SINKS = new Set(['load', 'motor', 'socket', 'battery', 'battery_rack', 'ev_charger', 'device', 'heat_pump', 'heater', 'luminaire', 'fan', 'socket3', 'ups', 'ripple_rx']);
const ONE_SIDE_ENOUGH = new Set(['voltmeter', 'ammeter', 'lamp', 'coil', 'connector', 'terminal', 'device', 'heater', 'ups', 'instrument', 'meter_int', 'n_link',
  'substation', 'pv_station', 'line_ohl', 'line_ug', 'line_transition', 'pv_module']);
const MARKS = new Set(['interlock', 'key_interlock']);
const SPARE_TYPES = new Set(['breaker', 'breaker_wd', 'mccb_motor', 'switch_disc', 'isolator', 'fuse', 'fuse_disc', 'fuse_sw_disc', 'mv_fuse_switch', 'three_pos', 'rcd', 'rcbo', 'contactor',
  'breaker_dis', 'breaker_release', 'recloser', 'sectionaliser', 'isolator_es', 'isolator_two', 'afdd', 'mpcb', 'plug_contacts']);
const SERIES = new Set([
  'switch_disc', 'isolator', 'fuse_disc', 'fuse_sw_disc', 'breaker', 'rcd', 'rcbo', 'contactor', 'switch', 'nc', 'fuse',
  'meter', 'meter_bi', 'ammeter', 'smart_meter', 'analyser', 'ct', 'ct_ring', 'connector', 'terminal', 'changeover', 'device',
  'breaker_wd', 'three_pos', 'mv_fuse_switch', 'cable_term', 'reactor', 'mccb_motor', 'optimizer', 'combiner', 'node', 'busbar',
  'breaker_dis', 'breaker_release', 'plug_contacts', 'isolator_es', 'isolator_two', 'recloser', 'sectionaliser', 'fault_indicator', 'cable_joint',
  'ct_multi', 'ctvt', 'line_ohl', 'line_ug', 'line_transition', 'autotransformer', 'static_switch', 'ats', 'mpcb', 'thermal_ol', 'afdd', 'n_link',
  'time_switch', 'twilight', 'rapid_shutdown', 'instrument', 'meter_int', 'pv_module', 'substation', 'pv_station',
]);
const PASSIVE_IDS = new Set(['s', 'com', 'trip']);
const NEUTRAL_IDS = new Set(['n', 'nh', 'n1', 'n2']);
const SPARE = /εφεδρ|spare|reserve/i;
const LOOKALIKE = { Α: 'A', Β: 'B', Ε: 'E', Ζ: 'Z', Η: 'H', Ι: 'I', Κ: 'K', Μ: 'M', Ν: 'N', Ο: 'O', Ρ: 'P', Τ: 'T', Υ: 'Y', Χ: 'X' };

const BASE_KIND = {
  pv_string: () => 'dc',
  pv_gen: () => 'dc',
  battery: () => 'dc',
  dcdc: () => 'dc',
  inverter: (id) => (id === 'ac' ? 'ac' : 'dc'),
  hybrid: (id) => (id === 'ac' || id === 'eps' ? 'ac' : 'dc'),
  inverter_bi: (id) => (id === 'ac' ? 'ac' : 'dc'),
  rectifier: (id) => (id === 'a' ? 'ac' : 'dc'),
  rcd: () => 'ac',
  rcbo: () => 'ac',
  meter: () => 'ac',
  meter_bi: () => 'ac',
  grid: () => 'ac',
  socket: () => 'ac',
};
const ANY_AC = { motor: true, generator: true, transformer: true, transformer_vg: true, transformer3: true, trafo_earthing: true, vt: true, vt_cap: true };

function portKind(el, port) {
  if (port.k === 'sig' || port.k === 'pe') return port.k;
  if (el.type === 'node') return null;
  if (NEUTRAL_IDS.has(port.id)) return 'n';
  if (PASSIVE_IDS.has(port.id)) return 'sig';
  if (ANY_AC[el.type]) return 'anyac';
  if (port.k) return port.k;
  return BASE_KIND[el.type] ? BASE_KIND[el.type](port.id) : null;
}

const winding = (code) => String(code || '').replace(/n$/i, '').toUpperCase();
const shifts = (hv, lv) => (winding(hv) === winding(lv) || (winding(hv) + winding(lv)).match(/^(DZ|ZD)$/) ? 0 : 1);
function badGroup(el) {
  const p = symParams(el.type, el.params);
  const pairs = el.type === 'transformer_vg' ? [[p.lv, p.clock]] : el.type === 'transformer3' ? [[p.lv1, p.clock1], [p.lv2, p.clock2]] : [];
  return pairs.some(([lv, clock]) => +clock % 2 !== shifts(p.hv, lv)) ? p.hv + pairs.map(([lv, clock]) => lv + clock).join('') : '';
}

const plainTag = (tag) => String(tag || '').trim().toUpperCase().replace(/\s+/g, '').replace(/^[-–]+/, '').replace(/[Α-Ω]/g, (c) => LOOKALIKE[c] || c);

const nameOf = (el) => (el.tag && el.tag.trim() ? el.tag.trim() : symLabel(el.type));

class Sets {
  constructor() { this.up = new Map(); }
  find(k) {
    if (!this.up.has(k)) { this.up.set(k, k); return k; }
    let r = k;
    while (this.up.get(r) !== r) r = this.up.get(r);
    while (this.up.get(k) !== r) { const next = this.up.get(k); this.up.set(k, r); k = next; }
    return r;
  }
  join(a, b) { this.up.set(this.find(a), this.find(b)); }
}

export function checkDoc(doc) {
  const out = [];
  const report = (level, kind, id, key, vars = {}) => out.push({ level, kind, id, key: 'sld.chk.' + key, vars });
  const els = (doc.elements || []).filter((e) => SYMBOLS[e.type]);
  const byId = new Map(els.map((e) => [e.id, e]));
  const ports = new Map(els.map((e) => [e.id, symGeom(e.type, e.params).ports]));
  const portOf = (end) => (ports.get(end.el) || []).find((p) => p.id === end.port);
  const pk = (end) => `${end.el}\u0000${end.port}`;

  const tags = new Map();
  for (const e of els) {
    const tag = plainTag(e.tag);
    if (!tag || SYMBOLS[e.type].noLabel) continue;
    if (!tags.has(tag)) tags.set(tag, []);
    tags.get(tag).push(e);
  }
  for (const list of tags.values()) {
    if (list.length > 1) report('error', 'el', list[1].id, 'dup', { tag: list[1].tag.trim(), n: list.length });
  }

  for (const e of els) {
    const group = badGroup(e);
    if (group) report('error', 'el', e.id, 'group', { name: nameOf(e), group });
  }

  const wires = [];
  const used = new Map();
  for (const w of doc.wires || []) {
    if (!portOf(w.a) || !portOf(w.b)) {
      const el = byId.get(w.a.el) || byId.get(w.b.el);
      report('error', 'wire', w.id, 'end', { name: el ? nameOf(el) : w.id });
      continue;
    }
    wires.push(w);
    for (const end of [w.a, w.b]) {
      const k = pk(end);
      if (!used.has(k)) used.set(k, []);
      used.get(k).push(w);
    }
  }
  const wired = (el, id) => used.has(pk({ el: el.id, port: id }));
  const broken = new Set();

  for (const e of els) {
    const list = ports.get(e.id);
    if (!list.length || MARKS.has(e.type)) continue;
    const joined = list.filter((p) => wired(e, p.id));
    if (!joined.length) {
      report('warn', 'el', e.id, 'alone', { name: nameOf(e) });
      broken.add(e.id);
      continue;
    }
    if (e.type === 'node') {
      if (used.get(pk({ el: e.id, port: 'n' })).length < 2) { report('warn', 'el', e.id, 'loose', { name: nameOf(e) }); broken.add(e.id); }
      continue;
    }
    if (BARS.has(e.type) || ONE_SIDE_ENOUGH.has(e.type)) continue;
    const kinds = new Map(list.map((p) => [p.id, portKind(e, p)]));
    const viaSecondary = joined.every((p) => used.get(pk({ el: e.id, port: p.id })).every((w) => w.kind === 'sig'));
    if (viaSecondary) continue;
    if (SPARE_TYPES.has(e.type) && SPARE.test(`${e.tag || ''} ${e.desc || ''}`)) continue;
    const open = list.filter((p) => !wired(e, p.id) && !['sig', 'n', 'pe'].includes(kinds.get(p.id)) && p.id !== 'eps');
    let loose;
    if (/^(inverter|hybrid)$/.test(e.type)) {
      const inputs = list.filter((p) => kinds.get(p.id) === 'dc');
      loose = open.some((p) => p.id === 'ac') || inputs.every((p) => !wired(e, p.id));
    } else if (e.type === 'combiner') {
      loose = open.some((p) => !/^in\d+$/.test(p.id)) || list.filter((p) => /^in\d+$/.test(p.id)).every((p) => !wired(e, p.id));
    } else {
      loose = open.length > 0;
    }
    if (loose) { report('warn', 'el', e.id, 'loose', { name: nameOf(e) }); broken.add(e.id); }
  }

  const power = wires.filter((w) => w.kind !== 'sig' && w.kind !== 'pe');
  const nets = new Sets();
  const near = new Map();
  const link = (a, b, wire) => {
    if (!near.has(a)) near.set(a, []);
    if (!near.has(b)) near.set(b, []);
    near.get(a).push({ to: b, wire });
    near.get(b).push({ to: a, wire });
    nets.join(a, b);
  };
  for (const w of power) link(pk(w.a), pk(w.b), w);
  const domains = new Map();
  const kindAt = new Map();
  for (const e of els) {
    const list = ports.get(e.id);
    if (SERIES.has(e.type)) {
      const main = list.filter((p) => !['sig', 'pe', 'n'].includes(portKind(e, p)));
      for (let i = 1; i < main.length; i++) link(pk({ el: e.id, port: main[0].id }), pk({ el: e.id, port: main[i].id }), null);
    }
    if (EARTHS.has(e.type)) continue;
    for (const p of list) {
      const k = pk({ el: e.id, port: p.id });
      if (!used.has(k)) continue;
      const kind = portKind(e, p);
      if (kind) kindAt.set(k, { kind, el: e });
    }
  }
  for (const [k, v] of kindAt) {
    if (!['dc', 'ac', 'mv', 'anyac'].includes(v.kind)) continue;
    const root = nets.find(k);
    if (!domains.has(root)) domains.set(root, {});
    const d = domains.get(root);
    if (!d[v.kind]) d[v.kind] = k;
  }

  const between = (start, goal) => {
    const from = new Map([[start, null]]);
    const queue = [start];
    for (let i = 0; i < queue.length && !from.has(goal); i++) {
      for (const step of near.get(queue[i]) || []) {
        if (!from.has(step.to)) { from.set(step.to, { at: queue[i], wire: step.wire }); queue.push(step.to); }
      }
    }
    const path = [];
    for (let k = goal; from.get(k); k = from.get(k).at) if (from.get(k).wire) path.unshift(from.get(k).wire);
    return path;
  };
  const mixed = new Set();
  const conflict = (root, a, b, side, key) => {
    const path = between(a, b);
    if (!path.length) return;
    const wire = path.find((w) => (side === 'dc' ? w.kind !== 'dc' : w.kind === 'mv')) || path[path.length - 1];
    mixed.add(root);
    report('error', 'wire', wire.id, key, { from: nameOf(kindAt.get(a).el), to: nameOf(kindAt.get(b).el) });
  };
  for (const [root, d] of domains) {
    if (d.dc && (d.ac || d.mv || d.anyac)) conflict(root, d.dc, d.ac || d.mv || d.anyac, 'dc', 'dcac');
    if (d.ac && d.mv) conflict(root, d.ac, d.mv, 'lv', 'lvmv');
  }

  const says = (w, real) => report('warn', 'wire', w.id, 'kind', {
    from: nameOf(byId.get(w.a.el)), to: nameOf(byId.get(w.b.el)), kind: t('sld.chk.k.' + w.kind), real: t('sld.chk.k.' + real),
  });
  for (const w of wires) {
    const ends = [w.a, w.b].map((end) => kindAt.get(pk(end))?.kind);
    const types = [w.a, w.b].map((end) => byId.get(end.el).type);
    if (types.some((type) => EARTHS.has(type))) continue;
    if (w.kind === 'sig') {
      const hot = ends.find((k) => k === 'dc' || k === 'mv');
      if (hot && !ends.includes('sig')) says(w, hot);
      continue;
    }
    if (w.kind === 'pe') continue;
    if (ends.includes('sig')) { says(w, 'sig'); continue; }
    if (ends.includes('pe')) { says(w, 'pe'); continue; }
    if (ends.includes('n')) continue;
    const root = nets.find(pk(w.a));
    if (mixed.has(root)) continue;
    const d = domains.get(root);
    if (!d) continue;
    if (d.dc && w.kind !== 'dc') says(w, 'dc');
    else if (d.mv && w.kind !== 'mv') says(w, 'mv');
    else if (d.ac && w.kind !== 'ac') says(w, 'ac');
    else if (!d.dc && !d.mv && !d.ac && d.anyac && w.kind === 'dc') says(w, 'ac');
  }

  const groups = new Sets();
  for (const w of wires) if (w.kind !== 'sig') groups.join(w.a.el, w.b.el);
  const earthed = new Set(els.filter((e) => EARTHS.has(e.type)).map((e) => e.id));
  if (els.some((e) => ports.get(e.id).some((p) => portKind(e, p) === 'pe'))) {
    const paths = new Sets();
    for (const w of wires) if (w.kind !== 'sig') paths.join(pk(w.a), pk(w.b));
    for (const e of els) {
      const list = ports.get(e.id);
      if (BARS.has(e.type) || e.type === 'neutral_resistor') for (const p of list) paths.join(pk({ el: e.id, port: list[0].id }), pk({ el: e.id, port: p.id }));
    }
    const good = new Set(els.filter((e) => earthed.has(e.id)).flatMap((e) => ports.get(e.id).map((p) => paths.find(pk({ el: e.id, port: p.id })))));
    for (const e of els) {
      if (EARTHS.has(e.type) || broken.has(e.id)) continue;
      const pe = ports.get(e.id).filter((p) => portKind(e, p) === 'pe');
      if (pe.length && !pe.some((p) => good.has(paths.find(pk({ el: e.id, port: p.id }))))) report('warn', 'el', e.id, 'noearth', { name: nameOf(e) });
    }
  }

  if (els.some((e) => GRIDS.has(e.type))) {
    const served = new Set(els.filter((e) => GRIDS.has(e.type) || SINKS.has(e.type)).map((e) => groups.find(e.id)));
    const faulty = new Set([...broken].map((id) => groups.find(id)));
    const told = new Set();
    for (const e of els) {
      if (!SOURCES.has(e.type)) continue;
      const g = groups.find(e.id);
      if (served.has(g) || faulty.has(g) || told.has(g)) continue;
      told.add(g);
      report('warn', 'el', e.id, 'nogrid', { name: nameOf(e) });
    }
  }
  const rank = { error: 0, warn: 1 };
  return out.sort((a, b) => rank[a.level] - rank[b.level]);
}
