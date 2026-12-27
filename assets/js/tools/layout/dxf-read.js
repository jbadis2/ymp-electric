import { arcPath, bulgedPath, chainEdges, ellipsePath, splinePath } from './dxf-curves.js?v=__BUILD__';
import { declaredSystem, readSystem } from './systems.js?v=__BUILD__';

const UNIT_M = { 1: 0.0254, 2: 0.3048, 3: 1609.344, 4: 0.001, 5: 0.01, 6: 1, 7: 1000, 8: 0.0000254, 9: 0.0000254, 10: 0.9144, 14: 0.1, 15: 10, 16: 100 };
const MAX_VERTICES = 3000000;
const MAX_ITEMS = 100000;
const CHORD = 0.001;
const DEG = Math.PI / 180;

const BINARY_SENTINEL = 'AutoCAD Binary DXF';
const DOS = {
  737: 'ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩαβγδεζηθικλμνξοπρσςτυφχψ░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀ωάέήϊίόύϋώΆΈΉΊΌΎΏ±≥≤ΪΫ÷≈°∙·√ⁿ²■\u00a0',
  869: '??????Ά?·¬¦‘’Έ―ΉΊΪΌ??ΎΫ©Ώ²³ά£έήίϊΐόύΑΒΓΔΕΖΗ½ΘΙ«»░▒▓│┤ΚΛΜΝ╣║╗╝ΞΟ┐└┴┬├─┼ΠΡ╚╔╩╦╠═╬ΣΤΥΦΧΨΩαβγ┘┌█▄δε▀ζηθικλμνξοπρσςτ΄\u00ad±υφχ§ψ΅°¨ωϋΰώ■\u00a0',
};

export function sniffDxf(bytes) {
  const head = String.fromCharCode(...bytes.subarray(0, 22));
  if (/^AC1\d{3}/.test(head)) return 'dwg';
  if (head.startsWith(BINARY_SENTINEL)) return 'binary';
  return null;
}

function headerValue(latin, name) {
  const i = latin.indexOf(name);
  if (i < 0) return null;
  const m = /^[^\n]*\n\s*\d+\s*\r?\n([^\r\n]*)/.exec(latin.slice(i, i + 200));
  return m ? m[1].trim() : null;
}

function makeDecoder(label) {
  try { return new TextDecoder(label); } catch { return null; }
}

export function decodeDxf(bytes) {
  const n = Math.min(bytes.length, 400000);
  let latin = '';
  for (let i = 0; i < n; i += 8192) latin += String.fromCharCode(...bytes.subarray(i, Math.min(n, i + 8192)));
  const ver = headerValue(latin, '$ACADVER') || '';
  const cp = (headerValue(latin, '$DWGCODEPAGE') || '').toUpperCase();
  const verN = Number(ver.slice(2)) || 0;
  if (verN >= 1021) return new TextDecoder('utf-8').decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { }
  const dos = DOS[/^(?:DOS|CP|IBM)?[-_ ]?(737|869)$/.exec(cp)?.[1]];
  if (dos) {
    const out = [];
    for (let i = 0; i < bytes.length; i += 8192) {
      out.push(String.fromCharCode(...bytes.subarray(i, i + 8192)).replace(/[\x80-\xff]/g, (ch) => dos[ch.charCodeAt(0) - 128]));
    }
    return out.join('');
  }
  const win = /^ANSI_(\d+)$/.exec(cp), iso = /^ISO[-_ ]?8859[-_ ]?(\d+)$/.exec(cp);
  const dec = (win && makeDecoder(`windows-${win[1]}`)) || (iso && makeDecoder(`iso-8859-${iso[1]}`)) || makeDecoder('windows-1253') || new TextDecoder('latin1');
  return dec.decode(bytes);
}

const SPECIAL = { d: '°', c: '⌀', p: '±', '%': '%' };
export function decodeDxfText(s) {
  if (s.indexOf('\\') < 0 && s.indexOf('%%') < 0) return s;
  return s
    .replace(/\\U\+([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\M\+[0-9a-fA-F]{5}/g, '?')
    .replace(/%%(\d{3}|[dDcCpP%]|[uUoOkK])/g, (_, c) => (c.length === 3 ? String.fromCharCode(Number(c)) : SPECIAL[c.toLowerCase()] ?? ''));
}

export function stripMtext(s) {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '{' || c === '}') continue;
    if (c !== '\\') { out += c; continue; }
    const k = s[i + 1];
    if (k === undefined) break;
    if (k === 'P' || k === 'X') { out += '\n'; i++; continue; }
    if (k === '~') { out += ' '; i++; continue; }
    if (k === '\\' || k === '{' || k === '}') { out += k; i++; continue; }
    if (k === 'U' && s[i + 2] === '+') {
      const h = s.slice(i + 3, i + 7);
      if (/^[0-9a-fA-F]{4}$/.test(h)) { out += String.fromCharCode(parseInt(h, 16)); i += 6; continue; }
    }
    if (k === 'S') {
      const e = s.indexOf(';', i);
      if (e > 0) { out += s.slice(i + 2, e).replace(/[\^#]/, '/').replace(/^ /, ''); i = e; continue; }
    }
    if ('LlOoKkNn'.includes(k)) { i++; continue; }
    if ('fFHhCcTtQqWwAaPp'.includes(k)) {
      const e = s.indexOf(';', i);
      i = e < 0 ? s.length : e;
      continue;
    }
    i++;
  }
  return decodeDxfText(out).replace(/[ \t]+\n/g, '\n').trim();
}

const SILENT = new Set(['BLOCK', 'VERTEX', 'SEQEND', 'VIEWPORT']);

const mul = (m, k) => (m ? [
  m[0] * k[0] + m[2] * k[1], m[1] * k[0] + m[3] * k[1],
  m[0] * k[2] + m[2] * k[3], m[1] * k[2] + m[3] * k[3],
  m[0] * k[4] + m[2] * k[5] + m[4], m[1] * k[4] + m[3] * k[5] + m[5],
] : k);
const apply = (m, x, y) => (m ? [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]] : [x, y]);
const stretch = (m) => {
  if (!m) return 1;
  const s = m[0] ** 2 + m[1] ** 2 + m[2] ** 2 + m[3] ** 2, d = m[0] * m[3] - m[1] * m[2];
  return Math.sqrt((s + Math.sqrt(Math.max(0, s * s - 4 * d * d))) / 2) || 1;
};

export function parseDxf(input) {
  let text = input;
  if (typeof input !== 'string') {
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    const kind = sniffDxf(bytes);
    if (kind) return { error: kind };
    text = decodeDxf(bytes);
  } else {
    if (/^AC1\d{3}/.test(text)) return { error: 'dwg' };
    if (text.startsWith(BINARY_SENTINEL)) return { error: 'binary' };
  }
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  if (text.indexOf('\n') < 0 && text.indexOf('\r') >= 0) text = text.replace(/\r/g, '\n');
  if (!/SECTION/.test(text.slice(0, 4096)) && text.indexOf('ENTITIES') < 0) return { error: 'invalid' };

  const len = text.length;
  let pos = 0;
  const line = () => {
    let e = text.indexOf('\n', pos);
    if (e < 0) e = len;
    let s = pos;
    pos = e + 1;
    let end = e;
    if (end > s && text.charCodeAt(end - 1) === 13) end--;
    return text.slice(s, end);
  };

  let codes = new Int32Array(1024), vals = new Array(1024), n = 0;
  let etype = null;
  let section = null, varName = null, tableName = null;
  const header = {};
  const layerInfo = new Map(), blocks = new Map();
  const top = [];
  let block = null;
  let poly = null;
  let vertices = 0;
  let ended = false, damaged = false;
  const missing = {};
  let broken = 0, dropped = 0;
  let stated = '', noted = '';

  const target = () => (section === 'BLOCKS' ? (block ? block.ents : null) : section === 'ENTITIES' ? top : null);
  const str = (c, d = '') => { for (let i = 0; i < n; i++) if (codes[i] === c) return vals[i]; return d; };
  const num = (c, d = 0) => { for (let i = 0; i < n; i++) if (codes[i] === c) { const v = parseFloat(vals[i]); return Number.isFinite(v) ? v : d; } return d; };
  const has = (c) => { for (let i = 0; i < n; i++) if (codes[i] === c) return true; return false; };
  const layerNamed = (raw) => {
    const name = raw.trim() || '0', key = name.toUpperCase();
    let info = layerInfo.get(key);
    if (!info) { info = { name, off: false, frozen: false }; layerInfo.set(key, info); }
    return info.name;
  };
  const layerOf = () => layerNamed(str(8, '0'));
  const plane = (elevation = 30) => {
    const nx = num(210), ny = num(220), nz = num(230, 1), l = Math.hypot(nx, ny, nz);
    if (!l || (Math.abs(nx) < 1e-12 && Math.abs(ny) < 1e-12)) return nz < 0 ? [-1, 0, 0, 1, 0, 0] : null;
    const [a, b, c] = [nx / l, ny / l, nz / l], z = num(elevation);
    let ax = Math.abs(a) < 1 / 64 && Math.abs(b) < 1 / 64 ? [c, 0, -a] : [-b, a, 0];
    const al = Math.hypot(...ax);
    ax = ax.map((v) => v / al);
    const ay = [b * ax[2] - c * ax[1], c * ax[0] - a * ax[2]];
    return [ax[0], ax[1], ay[0], ay[1], a * z, b * z];
  };

  const room = (used, closed) => used < (closed ? 2 * MAX_VERTICES : MAX_VERTICES);
  const miss = (type) => target()?.push({ miss: type });
  function add(ent) {
    const out = target();
    if (!out) return;
    if (ent.pts || ent.path) {
      if (!room(vertices, ent.closed)) { dropped++; return; }
      vertices += (ent.pts || ent.raw).length / 2;
    }
    out.push(ent);
  }
  const finite = (list) => list.every(Number.isFinite);
  function addPath(layer, pts, closed, o = null) {
    if (pts.length < 4) return;
    if (!finite(pts)) { broken++; return; }
    add({ layer, pts, closed, o });
  }
  function addCurve(layer, raw, path, closed, o = null) {
    if (!finite(raw)) { broken++; return; }
    add({ layer, path, raw, closed, o, type: etype });
  }
  function addVertices(layer, xs, ys, bs, closed, o) {
    const raw = xs.flatMap((x, i) => [x, ys[i]]);
    if (xs.length < 2) return;
    if (bs.some((b, i) => b && (closed || i < xs.length - 1))) addCurve(layer, raw, (tol) => bulgedPath(xs, ys, bs, closed, tol), closed, o);
    else addPath(layer, raw, closed, o);
  }
  function addText(layer, x, y, h, rot, s, hj, vj, o) {
    if (!s || !s.trim()) return;
    add({ text: true, layer, x, y, h: h || 1, rot, s, hj, vj, o });
  }

  function finishPoly() {
    const p = poly;
    poly = null;
    if (p && !p.skip) addVertices(p.layer, p.xs, p.ys, p.bs, p.flags & 1, p.o);
  }

  function hatch(layer) {
    let i = 0;
    const at = (c) => { while (i < n && codes[i] !== c) i++; return i < n ? parseFloat(vals[i++]) : NaN; };
    const loops = at(91), o = plane();
    for (let l = 0; l < loops; l++) {
      const flags = at(92);
      if (!Number.isFinite(flags)) { miss('HATCH'); return; }
      const count = at(93);
      if (flags & 2) {
        const xs = [], ys = [], bs = [];
        for (; i < n && [10, 20, 42].includes(codes[i]); i++) {
          const v = parseFloat(vals[i]);
          if (codes[i] === 10) { xs.push(v); ys.push(NaN); bs.push(0); } else (codes[i] === 20 ? ys : bs)[xs.length - 1] = v;
        }
        if (xs.length < count) broken++;
        else addVertices(layer, xs, ys, bs, 1, o);
        continue;
      }
      const edges = [], raw = [];
      while (i < n && ![92, 75, 98].includes(codes[i])) {
        if (codes[i] !== 72) { i++; continue; }
        const kind = parseInt(vals[i++], 10), from = i;
        while (i < n && ![72, 92, 75, 98].includes(codes[i])) i++;
        const all = (c) => { const out = []; for (let k = from; k < i; k++) if (codes[k] === c) out.push(parseFloat(vals[k])); return out; };
        const one = (c, d = NaN) => all(c)[0] ?? d;
        const [x, y] = [one(10), one(20)];
        const dir = one(73, 1) ? 1 : -1, a0 = one(50, 0) * DEG, sweep = dir * (one(51, 360) - one(50, 0)) * DEG;
        raw.push(x, y);
        if (kind === 1) { const end = [one(11), one(21)]; raw.push(...end); edges.push(() => [x, y, ...end]); }
        else if (kind === 2) { const r = one(40); edges.push((tol) => arcPath(x, y, r, dir * a0, sweep, tol)); }
        else if (kind === 3) {
          const [mx, my, q] = [one(11), one(21), one(40, 1)];
          edges.push((tol) => ellipsePath(x, y, mx, my, -my * q, mx * q, dir * a0, sweep, tol));
        } else if (kind === 4) {
          const [deg, knots, cx, cy, w] = [one(94, 3), all(40), all(10), all(20), all(42)];
          edges.push((tol) => splinePath(deg, knots, cx, cy, w, tol));
        }
      }
      if (flags & 8) continue;
      if (!edges.length || edges.length < count) { miss('HATCH'); continue; }
      addCurve(layer, raw, (tol) => {
        const paths = edges.map((edge) => edge(tol));
        return paths.every(Boolean) ? chainEdges(paths, tol) : null;
      }, 1, o);
    }
  }

  function mline(layer) {
    const spots = [];
    for (let i = 0; i < n; i++) {
      const v = parseFloat(vals[i]), spot = spots[spots.length - 1];
      if (codes[i] === 11) spots.push({ x: v, y: NaN, mx: 0, my: 0, at: [] });
      else if (!spot) continue;
      else if (codes[i] === 21) spot.y = v;
      else if (codes[i] === 13) spot.mx = v;
      else if (codes[i] === 23) spot.my = v;
      else if (codes[i] === 74) spot.at.push(v > 0 && codes[i + 1] === 41 ? parseFloat(vals[i + 1]) : 0);
    }
    const count = spots[0]?.at.length;
    if (spots.length < num(72) || !count || spots.some((s) => s.at.length !== count)) { miss('MLINE'); return; }
    for (let e = 0; e < count; e++) addPath(layer, spots.flatMap((s) => [s.x + s.mx * s.at[e], s.y + s.my * s.at[e]]), num(71) & 2 ? 1 : 0);
  }

  function multileader(layer) {
    let i = 0;
    while (i < n && vals[i].trim() !== 'CONTEXT_DATA{') i++;
    const all = { x: NaN, y: NaN, h: 1, s: '', dx: 1, dy: 0, block: false, read: false };
    let leader = null, path = null;
    for (i++; i < n; i++) {
      const c = codes[i], raw = vals[i], v = parseFloat(raw);
      if (c === 301 && raw.trim() === '}') break;
      if (path) {
        if (c === 10) path.push(v, NaN);
        else if (c === 20) path[path.length - 1] = v;
        else if (c === 305) { leader.paths.push(path); path = null; }
      } else if (leader) {
        if (c === 10) leader.x = v; else if (c === 20) leader.y = v;
        else if (c === 11) leader.dx = v; else if (c === 21) leader.dy = v;
        else if (c === 40) leader.d = v; else if (c === 291) leader.dog = v;
        else if (c === 304) path = [];
        else if (c === 303) {
          const end = [leader.x, leader.y, ...(leader.dog && leader.d ? [leader.x + leader.dx * leader.d, leader.y + leader.dy * leader.d] : [])];
          for (const p of leader.paths) { addPath(layer, [...p, ...end], 0); all.read = true; }
          leader = null;
        }
      } else if (c === 302) leader = { paths: [], x: NaN, y: NaN, dx: 1, dy: 0, d: 0, dog: 0 };
      else if (c === 304) all.s = raw;
      else if (c === 12) all.x = v; else if (c === 22) all.y = v;
      else if (c === 13) all.dx = v; else if (c === 23) all.dy = v;
      else if (c === 41) all.h = v; else if (c === 296) all.block = v === 1;
    }
    const s = stripMtext(all.s);
    if (s && Number.isFinite(all.x)) { addText(layer, all.x, all.y, all.h, Math.atan2(all.dy, all.dx) / DEG, s, 0, 3); all.read = true; }
    if (all.block || !all.read) miss('MULTILEADER');
  }

  function entity() {
    const t = etype;
    if (t === null) return;
    if (str(67).trim() === '1' || num(60) === 1) { if (t === 'POLYLINE') poly = { skip: true, xs: [] }; return; }
    if (t === 'VERTEX') {
      if (!poly || poly.skip) return;
      const f = num(70, 0);
      if (f & 128 || (f & 16 && poly.flags & 4)) return;
      poly.xs.push(num(10, NaN)); poly.ys.push(num(20, NaN)); poly.bs.push(poly.flags & 8 ? 0 : num(42, 0));
      return;
    }
    if (t === 'SEQEND') { finishPoly(); return; }
    if (poly) finishPoly();
    const layer = layerOf();
    switch (t) {
      case 'LINE':
        addPath(layer, [num(10), num(20), num(11), num(21)], 0);
        break;
      case 'POINT':
        add({ point: true, layer, x: num(10), y: num(20) });
        break;
      case 'LWPOLYLINE': {
        const xs = [], ys = [], bs = [];
        for (let i = 0; i < n; i++) {
          const c = codes[i];
          if (c === 10) { xs.push(parseFloat(vals[i])); ys.push(NaN); bs.push(0); }
          else if (c === 20 && xs.length) ys[ys.length - 1] = parseFloat(vals[i]);
          else if (c === 42 && xs.length) bs[bs.length - 1] = parseFloat(vals[i]) || 0;
        }
        if (xs.length < num(90)) broken++;
        else addVertices(layer, xs, ys, bs, num(70, 0) & 1, plane(38));
        break;
      }
      case 'POLYLINE': {
        const flags = num(70, 0), mesh = flags & (16 | 64);
        poly = { layer, flags, xs: [], ys: [], bs: [], o: flags & 8 ? null : plane(), skip: !!mesh };
        if (mesh) miss('MESH');
        break;
      }
      case 'CIRCLE': case 'ARC': {
        const cx = num(10), cy = num(20), r = num(40), a0 = t === 'ARC' ? num(50) * DEG : 0;
        let sweep = t === 'ARC' ? (num(51) - num(50)) * DEG : 2 * Math.PI;
        while (sweep <= 0) sweep += 2 * Math.PI;
        addCurve(layer, [cx + r * Math.cos(a0), cy + r * Math.sin(a0)], (tol) => {
          const out = arcPath(cx, cy, r, a0, sweep, tol);
          if (t === 'CIRCLE') out.length -= 2;
          return out;
        }, t === 'CIRCLE' ? 1 : 0, plane());
        break;
      }
      case 'ELLIPSE': {
        const cx = num(10), cy = num(20), m = [num(11), num(21), num(31)], ratio = num(40, 1);
        const N = [num(210), num(220), num(230, 1)], l = (Math.hypot(...N) || 1) / ratio;
        const bx = (N[1] * m[2] - N[2] * m[1]) / l, by = (N[2] * m[0] - N[0] * m[2]) / l;
        const t0 = num(41, 0);
        let sweep = num(42, 2 * Math.PI) - t0;
        while (sweep <= 0) sweep += 2 * Math.PI;
        const full = Math.abs(sweep - 2 * Math.PI) < 1e-6;
        addCurve(layer, [cx + m[0] * Math.cos(t0) + bx * Math.sin(t0), cy + m[1] * Math.cos(t0) + by * Math.sin(t0)], (tol) => {
          const out = ellipsePath(cx, cy, m[0], m[1], bx, by, t0, sweep, tol);
          if (full) out.length -= 2;
          return out;
        }, full ? 1 : 0);
        break;
      }
      case 'SPLINE': {
        const deg = num(71, 3), knots = [], w = [], cx = [], cy = [];
        for (let i = 0; i < n; i++) {
          const c = codes[i], v = parseFloat(vals[i]);
          if (c === 40) knots.push(v);
          else if (c === 41) w.push(v);
          else if (c === 10) { cx.push(v); cy.push(NaN); }
          else if (c === 20 && cy.length) cy[cy.length - 1] = v;
        }
        if (!cx.length) { miss('SPLINE'); break; }
        addCurve(layer, cx.flatMap((x, i) => [x, cy[i]]), (tol) => splinePath(deg, knots, cx, cy, w, tol), num(70, 0) & 1);
        break;
      }
      case 'SOLID': case 'TRACE':
        addPath(layer, [num(10), num(20), num(11), num(21), num(13, num(12)), num(23, num(22)), num(12), num(22)], 1, plane());
        break;
      case '3DFACE':
        addPath(layer, [num(10), num(20), num(11), num(21), num(12), num(22), num(13, num(12)), num(23, num(22))], 2);
        break;
      case 'HATCH': hatch(layer); break;
      case 'MLINE': mline(layer); break;
      case 'MULTILEADER': case 'MLEADER': multileader(layer); break;
      case 'LEADER': {
        const pts = [];
        for (let i = 0; i < n; i++) if (codes[i] === 10) pts.push(parseFloat(vals[i]), NaN); else if (codes[i] === 20 && pts.length) pts[pts.length - 1] = parseFloat(vals[i]);
        addPath(layer, pts, 0);
        break;
      }
      case 'TEXT': case 'ATTRIB': case 'ATTDEF': {
        const flags = t === 'TEXT' ? 0 : num(70, 0);
        if (flags & 1) break;
        if (t === 'ATTDEF' && section === 'BLOCKS' && !(flags & 2)) break;
        const value = str(t === 'ATTDEF' && section !== 'BLOCKS' ? 2 : 1);
        const hj = num(72, 0), vj = t === 'TEXT' ? num(73, 0) : num(74, 0);
        let x = num(10), y = num(20), rot = num(50, 0), h = hj, v = vj;
        if ((hj === 3 || hj === 5) && has(11)) { rot = Math.atan2(num(21) - y, num(11) - x) / DEG; h = 0; v = 0; }
        else if ((hj || vj) && has(11)) { x = num(11); y = num(21); }
        if (hj === 4) { h = 1; v = 2; }
        addText(layer, x, y, num(40, 1), rot, decodeDxfText(value), h, v, plane());
        break;
      }
      case 'MTEXT': {
        let raw = '';
        for (let i = 0; i < n; i++) if (codes[i] === 3) raw += vals[i];
        raw += str(1);
        const att = num(71, 1);
        let rot = num(50, 0);
        if (has(11)) rot = Math.atan2(num(21), num(11)) / DEG;
        const hj = (att - 1) % 3, vj = 3 - Math.floor((att - 1) / 3);
        addText(layer, num(10), num(20), num(40, 1), rot, stripMtext(raw), hj, vj);
        break;
      }
      case 'INSERT':
        add({
          insert: str(2).trim().toUpperCase(), type: 'BLOCK', layer, x: num(10), y: num(20), sx: num(41, 1), sy: num(42, 1), rot: num(50, 0),
          cols: Math.max(1, num(70, 1)), rows: Math.max(1, num(71, 1)), dc: num(44, 0), dr: num(45, 0), o: plane(),
        });
        break;
      case 'ACAD_TABLE':
        add({
          insert: str(2).trim().toUpperCase(), type: t, layer, x: num(10), y: num(20), sx: 1, sy: 1, rot: Math.atan2(num(21), num(11, 1)) / DEG,
          cols: 1, rows: 1, dc: 0, dr: 0, o: null,
        });
        break;
      case 'DIMENSION': case 'ARC_DIMENSION': case 'LARGE_RADIAL_DIMENSION':
        add({ insert: str(2).trim().toUpperCase(), type: 'DIMENSION', layer, x: 0, y: 0, sx: 1, sy: 1, rot: 0, cols: 1, rows: 1, dc: 0, dr: 0, o: null });
        break;
      default:
        if (!SILENT.has(t)) miss(t);
    }
  }

  for (;;) {
    if (pos >= len) break;
    const code = line();
    const c = parseInt(code, 10);
    if (!(c >= -5 && c <= 1071)) {
      if (code.trim()) damaged = true;
      continue;
    }
    if (pos > len) break;
    const v = line();
    if (c === 0) {
      if (section === 'ENTITIES' || (section === 'BLOCKS' && block)) entity();
      else if (section === 'TABLES' && tableName === 'LAYER' && etype === 'LAYER') {
        const name = str(2).trim();
        if (name) {
          layerNamed(name);
          Object.assign(layerInfo.get(name.toUpperCase()), { off: num(62, 7) < 0 || !!(num(70, 0) & 1), frozen: !!(num(70, 0) & 1) });
        }
      } else if (section === 'OBJECTS' && etype === 'GEODATA') {
        for (let i = 0; i < n; i++) if (codes[i] === 1 || codes[i] === 3 || (codes[i] >= 300 && codes[i] < 310)) stated += vals[i];
      }
      n = 0;
      etype = v.trim();
      if (etype === 'SECTION') { section = null; continue; }
      if (etype === 'ENDSEC') { if (poly) finishPoly(); section = null; etype = null; continue; }
      if (etype === 'EOF') { ended = true; if (poly) finishPoly(); break; }
      if (section === 'BLOCKS') {
        if (etype === 'BLOCK') { block = { name: '', bx: 0, by: 0, ents: [], reading: true }; continue; }
        if (etype === 'ENDBLK') { if (poly) finishPoly(); block = null; etype = null; continue; }
      }
      continue;
    }
    if (etype === 'SECTION' && c === 2) { section = v.trim(); etype = null; continue; }
    if (section === 'HEADER') {
      if (c === 9) varName = v.trim();
      else if (varName) {
        if (!(varName in header)) header[varName] = v.trim();
        if (varName.startsWith('$CUSTOMPROPERTY') || varName === '$PROJECTNAME') noted += `${v}\n`;
      }
      continue;
    }
    if (section === 'TABLES' && etype === 'TABLE' && c === 2) { tableName = v.trim(); continue; }
    if (block?.reading && etype === 'BLOCK') {
      if (c === 2) { block.name = v.trim(); blocks.set(block.name.toUpperCase(), block); }
      else if (c === 10) block.bx = parseFloat(v) || 0;
      else if (c === 20) block.by = parseFloat(v) || 0;
      else if (c === 67 && v.trim() === '1') block.paper = true;
      else if (c === 70 && parseInt(v, 10) & (4 | 8)) block.xref = true;
      continue;
    }
    if (n === codes.length) {
      const grow = new Int32Array(n * 2);
      grow.set(codes);
      codes = grow;
      vals.length = n * 2;
    }
    codes[n] = c; vals[n] = v; n++;
  }
  const cut = !ended || damaged;

  const lines = [], points = [], texts = [];
  let used = 0;
  const count = (type, k = 1) => { missing[type] = (missing[type] || 0) + k; };
  const emit = (ents, m, inherit, hiddenBy, depth) => {
    for (const e of ents) {
      if (e.miss) { count(e.miss); continue; }
      const own = inherit && e.layer === '0' ? inherit : e.layer, layer = hiddenBy || own;
      if (e.insert !== undefined) {
        const b = blocks.get(e.insert);
        if (!b || b.busy || depth > 60) { count(e.type); continue; }
        if (!b.ents.length) { if (b.xref) count('XREF'); continue; }
        if (b.paper) continue;
        const r = e.rot * DEG, cs = Math.cos(r), sn = Math.sin(r);
        const o = e.o ? mul(m, e.o) : m;
        const a = cs * e.sx, b2 = sn * e.sx, c = -sn * e.sy, d = cs * e.sy;
        const items = Math.min(MAX_ITEMS, e.cols * e.rows);
        if (items < e.cols * e.rows) count(e.type, e.cols * e.rows - items);
        b.busy = true;
        for (let k = 0; k < items; k++) {
          const ox = Math.floor(k / e.rows) * e.dc, oy = (k % e.rows) * e.dr;
          const tx = e.x + ox * cs - oy * sn, ty = e.y + ox * sn + oy * cs;
          emit(b.ents, mul(o, [a, b2, c, d, tx - (a * b.bx + c * b.by), ty - (b2 * b.bx + d * b.by)]), layer,
            hiddenBy || (layerInfo.get(own.toUpperCase())?.frozen ? own : null), depth + 1);
        }
        b.busy = false;
        continue;
      }
      const M = e.o ? mul(m, e.o) : m;
      if (e.pts || e.path) {
        if (!room(used, e.closed)) { dropped++; continue; }
        let { pts } = e;
        if (!pts) {
          lines.push({ layer, closed: e.closed, path: e.path, m: M, type: e.type, raw: M ? place(e.raw, M) : e.raw });
          used += e.raw.length / 2;
          continue;
        }
        if (M) pts = place(pts, M);
        used += pts.length / 2;
        lines.push({ layer, pts, closed: e.closed });
      } else if (used >= 2 * MAX_VERTICES) dropped++;
      else if (e.point) {
        const [x, y] = apply(M, e.x, e.y);
        points.push({ layer, x, y });
        used++;
      } else {
        used++;
        const { s, hj, vj } = e, [x, y] = apply(M, e.x, e.y);
        if (!M) { texts.push({ layer, x, y, h: e.h, rot: e.rot, s, hj, vj }); continue; }
        const r = e.rot * DEG;
        const vx = M[0] * Math.cos(r) + M[2] * Math.sin(r), vy = M[1] * Math.cos(r) + M[3] * Math.sin(r);
        const scale = Math.sqrt(Math.abs(M[0] * M[3] - M[1] * M[2])) || 1;
        texts.push({ layer, x, y, h: e.h * scale, rot: Math.atan2(vy, vx) / DEG, s, hj, vj });
      }
    }
  };
  const place = (pts, m) => {
    const out = new Array(pts.length);
    for (let i = 0; i < pts.length; i += 2) {
      out[i] = m[0] * pts[i] + m[2] * pts[i + 1] + m[4];
      out[i + 1] = m[1] * pts[i] + m[3] * pts[i + 1] + m[5];
    }
    return out;
  };
  emit(top, null, null, null, 0);

  const insunits = Number(header.$INSUNITS) || 0;
  const xy = [];
  for (const l of lines) { const p = l.raw || l.pts; xy.push(p[0], p[1]); }
  for (const p of points) xy.push(p.x, p.y);
  for (const tx of texts) xy.push(tx.x, tx.y);
  for (const tx of texts) if (noted.length < 1e6) noted += `${tx.s}\n`;
  const stating = declaredSystem(stated);
  const where = readSystem({ xy, unit: UNIT_M[insunits] || 1, sure: stating.sys, text: `${stating.also.join(' ')}\n${noted}` });
  const tol = where.sys === 'wgs' ? CHORD / 111320 : CHORD / (where.scale || 1);
  const drawn = [];
  for (const l of lines) {
    if (l.pts) { drawn.push(l); continue; }
    if (!room(used, l.closed)) { dropped++; continue; }
    const pts = l.path(tol / stretch(l.m));
    if (!pts?.every(Number.isFinite)) { count(l.type); continue; }
    used += (pts.length - l.raw.length) / 2;
    drawn.push({ layer: l.layer, pts: l.m ? place(pts, l.m) : pts, closed: l.closed });
  }

  const inUse = new Set([...drawn, ...points, ...texts].map((e) => e.layer));
  const layers = [...inUse].sort((a, b) => a.localeCompare(b, 'el', { numeric: true }))
    .map((name) => ({ name, off: !!layerInfo.get(name.toUpperCase())?.off }));
  return { lines: drawn, points, texts, layers, insunits, version: header.$ACADVER || '', place: where, missing, broken, dropped, cut };
}
