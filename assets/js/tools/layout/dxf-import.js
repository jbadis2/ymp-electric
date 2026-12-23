/**
 * PV Layout — DXF import of a topographic drawing (pure, no DOM).
 *
 * ASCII DXF R12 … R2018, CRLF or LF. One pass over the group codes; the
 * entities of ENTITIES and of INSERTed blocks (nested, any rotation / scale)
 * become plain polylines, points and texts:
 *   LWPOLYLINE, POLYLINE (2D / 3D, bulges as arcs; meshes skipped), LINE, ARC,
 *   CIRCLE, ELLIPSE, SPLINE (sampled), SOLID, POINT, TEXT, ATTRIB, MTEXT
 *   (formatting stripped), INSERT (arrays too), DIMENSION (its block).
 * Text: $DWGCODEPAGE (ANSI_1253 Greek…) before R2007, UTF-8 after; \U+XXXX
 * escapes and %%d / %%c / %%p codes. $INSUNITS scales to metres.
 *
 * Coordinates: ΕΓΣΑ87 (EPSG:2100) when in the Greek range, WGS84 when they are
 * degrees; local survey coordinates are refused. The result is a compact,
 * JSON-safe underlay in lon/lat (see importDxf).
 *
 * Errors (result.error): 'dwg' (a DWG file), 'binary' (binary DXF), 'invalid'
 * (not a DXF), 'empty' (nothing drawable), 'local' (not georeferenced).
 */
import { egsaToWgs, lonLatToMerc } from './geo.js?v=__BUILD__';

const UNIT_M = { 1: 0.0254, 2: 0.3048, 3: 1609.344, 4: 0.001, 5: 0.01, 6: 1, 7: 1000, 8: 0.0000254, 9: 0.0000254, 10: 0.9144, 14: 0.1, 15: 10, 16: 100 };
const MAX_VERTICES = 3000000;
const ARC_STEP = Math.PI / 18;          // at most 10° per segment
const ARC_ERROR = 0.001;                // a chord stays within 1 mm of its arc (drawing in metres)
const ARC_BUDGET = 1000000;             // vertices after which arcs are drawn coarsely
const DEG = Math.PI / 180;

/* ── bytes → text ──────────────────────────────────────────────────── */
const BINARY_SENTINEL = 'AutoCAD Binary DXF';

/** 'dwg' | 'binary' | null from the first bytes. */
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

/** Decodes DXF bytes: UTF-8 from R2007 (AC1021), else $DWGCODEPAGE. */
export function decodeDxf(bytes) {
  const n = Math.min(bytes.length, 400000);
  let latin = '';
  for (let i = 0; i < n; i += 8192) latin += String.fromCharCode(...bytes.subarray(i, Math.min(n, i + 8192)));
  const ver = headerValue(latin, '$ACADVER') || '';
  const cp = (headerValue(latin, '$DWGCODEPAGE') || '').toUpperCase();
  const verN = Number(ver.slice(2)) || 0;
  if (verN >= 1021) return new TextDecoder('utf-8').decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { /* a code page */ }
  const m = /^ANSI_(\d+)$/.exec(cp);
  const dec = (m && makeDecoder(`windows-${m[1]}`)) || makeDecoder('windows-1253') || new TextDecoder('latin1');
  return dec.decode(bytes);
}

/* ── text ──────────────────────────────────────────────────────────── */
const SPECIAL = { d: '°', c: '⌀', p: '±', '%': '%' };
/** \U+XXXX escapes and %% control codes of TEXT / ATTRIB values. */
export function decodeDxfText(s) {
  if (s.indexOf('\\') < 0 && s.indexOf('%%') < 0) return s;
  return s
    .replace(/\\U\+([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\M\+[0-9a-fA-F]{5}/g, '?')
    .replace(/%%(\d{3}|[dDcCpP%]|[uUoOkK])/g, (_, c) => (c.length === 3 ? String.fromCharCode(Number(c)) : SPECIAL[c.toLowerCase()] ?? ''));
}

/** MTEXT value → plain text with '\n' between paragraphs. */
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
    if (k === 'S') {                       // stacked fraction \Sa^b; → a/b
      const e = s.indexOf(';', i);
      if (e > 0) { out += s.slice(i + 2, e).replace(/[\^#]/, '/').replace(/^ /, ''); i = e; continue; }
    }
    if ('LlOoKkNn'.includes(k)) { i++; continue; }
    if ('fFHhCcTtQqWwAaPp'.includes(k)) {   // \f…; \H…; \C…; etc.
      const e = s.indexOf(';', i);
      i = e < 0 ? s.length : e;
      continue;
    }
    i++;
  }
  return decodeDxfText(out).replace(/[ \t]+\n/g, '\n').trim();
}

/* ── geometry helpers (flat [x, y, …] arrays) ──────────────────────── */
/** Segments of an arc: setbacks are measured from the chords, so they must follow the true line. */
function arcSegments(r, sweep, coarse) {
  const step = coarse || !(r > ARC_ERROR) ? ARC_STEP : Math.min(ARC_STEP, Math.max(DEG / 20, 2 * Math.acos(1 - ARC_ERROR / r)));
  return Math.max(2, Math.ceil(Math.abs(sweep) / step));
}
function pushArc(out, cx, cy, r, a0, sweep, first, coarse) {
  const n = arcSegments(r, sweep, coarse);
  for (let k = first ? 0 : 1; k <= n; k++) {
    const a = a0 + (sweep * k) / n;
    out.push(cx + r * Math.cos(a), cy + r * Math.sin(a));
  }
}

/** Points between A and B (B excluded) of a bulged segment; A is already in out. */
function pushBulge(out, ax, ay, bx, by, b, coarse) {
  const dx = bx - ax, dy = by - ay, d = Math.hypot(dx, dy);
  if (!d || Math.abs(b) < 1e-9) return;
  const theta = 4 * Math.atan(b);
  const h = (d / 2) * ((1 - b * b) / (2 * b));
  const cx = (ax + bx) / 2 - (dy / d) * h, cy = (ay + by) / 2 + (dx / d) * h;
  const r = Math.hypot(ax - cx, ay - cy), a0 = Math.atan2(ay - cy, ax - cx);
  const n = arcSegments(r, theta, coarse);
  for (let k = 1; k < n; k++) {
    const a = a0 + (theta * k) / n;
    out.push(cx + r * Math.cos(a), cy + r * Math.sin(a));
  }
}

/** Polyline from vertices [x, y, bulge] with the bulges as arcs. */
function bulgedPath(xs, ys, bs, closed, coarse) {
  const out = [];
  const n = xs.length;
  for (let i = 0; i < n; i++) {
    out.push(xs[i], ys[i]);
    if (bs[i] && (i < n - 1 || closed)) {
      const j = (i + 1) % n;
      pushBulge(out, xs[i], ys[i], xs[j], ys[j], bs[i], coarse);
    }
  }
  return out;
}

/** Samples a (rational) B-spline with de Boor's algorithm. */
function sampleSpline(deg, knots, cx, cy, w) {
  const n = cx.length;
  const t0 = knots[deg], t1 = knots[n];
  if (!(t1 > t0)) return null;
  const count = Math.min(2000, Math.max(64, n * 24));
  const out = [];
  const dx = new Float64Array(deg + 1), dy = new Float64Array(deg + 1), dw = new Float64Array(deg + 1);
  let k = deg;
  for (let s = 0; s <= count; s++) {
    const t = s === count ? t1 - 1e-12 * (t1 - t0) : t0 + ((t1 - t0) * s) / count;
    while (k < n - 1 && t >= knots[k + 1]) k++;
    for (let j = 0; j <= deg; j++) {
      const i = k - deg + j, wi = w ? w[i] || 1 : 1;
      dx[j] = cx[i] * wi; dy[j] = cy[i] * wi; dw[j] = wi;
    }
    for (let r = 1; r <= deg; r++) {
      for (let j = deg; j >= r; j--) {
        const i = k - deg + j;
        const den = knots[i + deg - r + 1] - knots[i];
        const a = den ? (t - knots[i]) / den : 0;
        dx[j] = (1 - a) * dx[j - 1] + a * dx[j];
        dy[j] = (1 - a) * dy[j - 1] + a * dy[j];
        dw[j] = (1 - a) * dw[j - 1] + a * dw[j];
      }
    }
    out.push(dx[deg] / dw[deg], dy[deg] / dw[deg]);
  }
  return out;
}

/* ── the parser ────────────────────────────────────────────────────── */
/**
 * Reads an ASCII DXF (string or bytes) into drawing-unit geometry.
 * @returns {{ error: string } | {
 *   lines: [{ layer, pts: number[], closed }], points: [{ layer, x, y }],
 *   texts: [{ layer, x, y, h, rot, s, hj, vj }], layers: [{ name, off }],
 *   insunits: number, version: string, truncated: boolean }}
 */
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

  // per-entity group codes, reused
  let codes = new Int32Array(1024), vals = new Array(1024), n = 0;
  let etype = null;
  let section = null, varName = null, tableName = null;
  const header = {};
  const layerInfo = new Map();
  const blocks = new Map();
  const top = [];
  let block = null;                 // block being read
  let poly = null;                  // open POLYLINE
  let vertices = 0, truncated = false;

  const target = () => (section === 'BLOCKS' ? (block ? block.ents : null) : section === 'ENTITIES' ? top : null);
  const str = (c, d = '') => { for (let i = 0; i < n; i++) if (codes[i] === c) return vals[i]; return d; };
  const num = (c, d = 0) => { for (let i = 0; i < n; i++) if (codes[i] === c) { const v = parseFloat(vals[i]); return Number.isFinite(v) ? v : d; } return d; };
  const has = (c) => { for (let i = 0; i < n; i++) if (codes[i] === c) return true; return false; };
  const layerOf = () => str(8, '0').trim() || '0';
  const mirror = () => num(230, 1) < 0;          // OCS with extrusion (0, 0, -1): x is mirrored

  function add(ent) {
    const out = target();
    if (!out) return;
    if (ent.pts) {
      if (vertices > MAX_VERTICES) { truncated = true; return; }
      vertices += ent.pts.length / 2;
    }
    out.push(ent);
  }
  function addPath(layer, pts, closed, mir) {
    if (pts.length < 4) return;
    if (mir) for (let i = 0; i < pts.length; i += 2) pts[i] = -pts[i];
    add({ layer, pts, closed });
  }
  function addText(layer, x, y, h, rot, s, hj, vj, mir) {
    if (!s || !s.trim()) return;
    if (mir) { x = -x; rot = 180 - rot; }
    add({ text: true, layer, x, y, h: h || 1, rot, s, hj, vj });
  }

  function finishPoly() {
    const p = poly;
    poly = null;
    if (!p || p.skip || p.xs.length < 2) return;
    const closed = !!(p.flags & 1);
    const pts = bulgedPath(p.xs, p.ys, p.bs, closed, vertices > ARC_BUDGET);
    addPath(p.layer, pts, closed, p.mir);
  }

  function entity() {
    const t = etype;
    if (t === null) return;
    if (str(67) === '1') { if (t === 'POLYLINE') poly = { skip: true, xs: [] }; return; }   // paper space
    if (t === 'VERTEX') {
      if (!poly || poly.skip) return;
      const f = num(70, 0);
      if (f & 128 || (f & 16 && poly.flags & 4)) return;
      poly.xs.push(num(10)); poly.ys.push(num(20)); poly.bs.push(poly.flags & 8 ? 0 : num(42, 0));
      return;
    }
    if (t === 'SEQEND') { finishPoly(); return; }
    if (poly) finishPoly();
    const layer = layerOf();
    switch (t) {
      case 'LINE':
        addPath(layer, [num(10), num(20), num(11), num(21)], false, false);
        break;
      case 'POINT':
        add({ point: true, layer, x: num(10), y: num(20) });
        break;
      case 'LWPOLYLINE': {
        const xs = [], ys = [], bs = [];
        for (let i = 0; i < n; i++) {
          const c = codes[i];
          if (c === 10) { xs.push(parseFloat(vals[i])); ys.push(0); bs.push(0); }
          else if (c === 20 && xs.length) ys[ys.length - 1] = parseFloat(vals[i]);
          else if (c === 42 && xs.length) bs[bs.length - 1] = parseFloat(vals[i]) || 0;
        }
        const closed = !!(num(70, 0) & 1);
        addPath(layer, bulgedPath(xs, ys, bs, closed, vertices > ARC_BUDGET), closed, mirror());
        break;
      }
      case 'POLYLINE': {
        const flags = num(70, 0);
        poly = { layer, flags, xs: [], ys: [], bs: [], mir: !(flags & 8) && mirror(), skip: !!(flags & (16 | 64)) };
        break;
      }
      case 'CIRCLE': {
        const out = [];
        pushArc(out, num(10), num(20), num(40), 0, 2 * Math.PI, true, vertices > ARC_BUDGET);
        out.length -= 2;
        addPath(layer, out, true, mirror());
        break;
      }
      case 'ARC': {
        const a0 = num(50) * DEG;
        let a1 = num(51) * DEG;
        while (a1 <= a0) a1 += 2 * Math.PI;
        const out = [];
        pushArc(out, num(10), num(20), num(40), a0, a1 - a0, true, vertices > ARC_BUDGET);
        addPath(layer, out, false, mirror());
        break;
      }
      case 'ELLIPSE': {
        const cx = num(10), cy = num(20), mx = num(11), my = num(21), ratio = num(40, 1);
        const neg = mirror();
        const ux = neg ? my : -my, uy = neg ? -mx : mx;          // minor axis direction
        let t0 = num(41, 0), t1 = num(42, 2 * Math.PI);
        while (t1 <= t0) t1 += 2 * Math.PI;
        const full = Math.abs(t1 - t0 - 2 * Math.PI) < 1e-6;
        const k = Math.max(4, arcSegments(Math.hypot(mx, my) * Math.max(1, ratio), t1 - t0, vertices > ARC_BUDGET));
        const out = [];
        for (let i = 0; i <= (full ? k - 1 : k); i++) {
          const a = t0 + ((t1 - t0) * i) / k, c = Math.cos(a), s = Math.sin(a);
          out.push(cx + mx * c + ratio * ux * s, cy + my * c + ratio * uy * s);
        }
        addPath(layer, out, full, false);
        break;
      }
      case 'SPLINE': {
        const deg = num(71, 3), flags = num(70, 0);
        const knots = [], w = [], cx = [], cy = [], fx = [], fy = [];
        for (let i = 0; i < n; i++) {
          const c = codes[i], v = parseFloat(vals[i]);
          if (c === 40) knots.push(v);
          else if (c === 41) w.push(v);
          else if (c === 10) { cx.push(v); cy.push(0); }
          else if (c === 20 && cy.length) cy[cy.length - 1] = v;
          else if (c === 11) { fx.push(v); fy.push(0); }
          else if (c === 21 && fy.length) fy[fy.length - 1] = v;
        }
        let pts = null;
        if (cx.length > deg && knots.length === cx.length + deg + 1) pts = sampleSpline(deg, knots, cx, cy, w.length === cx.length ? w : null);
        if (!pts && fx.length >= 2) { pts = []; for (let i = 0; i < fx.length; i++) pts.push(fx[i], fy[i]); }
        if (!pts && cx.length >= 2) { pts = []; for (let i = 0; i < cx.length; i++) pts.push(cx[i], cy[i]); }
        if (pts) addPath(layer, pts, !!(flags & 1), false);
        break;
      }
      case 'SOLID': case 'TRACE': {
        const pts = [num(10), num(20), num(11), num(21), num(13), num(23), num(12), num(22)];
        addPath(layer, pts, true, mirror());
        break;
      }
      case 'TEXT': case 'ATTRIB': {
        if (t === 'ATTRIB' && num(70, 0) & 1) break;           // invisible attribute
        const hj = num(72, 0), vj = t === 'ATTRIB' ? num(74, 0) : num(73, 0);
        let x = num(10), y = num(20), rot = num(50, 0), h = hj, v = vj;
        if ((hj === 3 || hj === 5) && has(11)) { rot = Math.atan2(num(21) - y, num(11) - x) / DEG; h = 0; v = 0; }
        else if ((hj || vj) && has(11)) { x = num(11); y = num(21); }
        if (hj === 4) { h = 1; v = 2; }
        addText(layer, x, y, num(40, 1), rot, decodeDxfText(str(1)), h, v, mirror());
        break;
      }
      case 'MTEXT': {
        let raw = '';
        for (let i = 0; i < n; i++) if (codes[i] === 3) raw += vals[i];
        raw += str(1);
        const att = num(71, 1);
        let rot = num(50, 0);
        if (has(11)) rot = Math.atan2(num(21), num(11)) / DEG;
        const hj = (att - 1) % 3, vj = 3 - Math.floor((att - 1) / 3);   // 3 top, 2 middle, 1 bottom
        const s = stripMtext(raw);
        if (s) add({ text: true, layer, x: num(10), y: num(20), h: num(40, 1) || 1, rot, s, hj, vj });
        break;
      }
      case 'INSERT':
        add({
          insert: str(2).trim(), layer, x: num(10), y: num(20), sx: num(41, 1), sy: num(42, 1), rot: num(50, 0),
          cols: Math.max(1, Math.min(100, num(70, 1))), rows: Math.max(1, Math.min(100, num(71, 1))),
          dc: num(44, 0), dr: num(45, 0), mir: mirror(),
        });
        break;
      case 'DIMENSION':
        if (str(2)) add({ insert: str(2).trim(), layer, x: 0, y: 0, sx: 1, sy: 1, rot: 0, cols: 1, rows: 1, dc: 0, dr: 0, mir: false, dim: true });
        break;
      default:
    }
  }

  for (;;) {
    if (pos >= len) break;
    const c = parseInt(line(), 10);
    const v = line();
    if (Number.isNaN(c)) continue;
    if (c === 0) {
      // close the entity being read
      if (section === 'ENTITIES' || (section === 'BLOCKS' && block)) entity();
      else if (section === 'TABLES' && tableName === 'LAYER' && etype === 'LAYER') {
        const name = str(2).trim();
        if (name) layerInfo.set(name, { off: num(62, 7) < 0 || !!(num(70, 0) & 1) });
      }
      n = 0;
      etype = v.trim();
      if (etype === 'SECTION') { section = null; continue; }
      if (etype === 'ENDSEC') { if (poly) finishPoly(); section = null; etype = null; continue; }
      if (etype === 'EOF') break;
      if (section === 'BLOCKS') {
        if (etype === 'BLOCK') { block = { name: '', bx: 0, by: 0, ents: [], reading: true }; continue; }
        if (etype === 'ENDBLK') { if (poly) finishPoly(); block = null; etype = null; continue; }
      }
      continue;
    }
    if (etype === 'SECTION' && c === 2) { section = v.trim(); etype = null; continue; }
    if (section === 'HEADER') {
      if (c === 9) varName = v.trim();
      else if (varName && !(varName in header)) header[varName] = v.trim();
      continue;
    }
    if (section === 'TABLES' && etype === 'TABLE' && c === 2) { tableName = v.trim(); continue; }
    if (block?.reading && etype === 'BLOCK') {
      if (c === 2) { block.name = v.trim(); blocks.set(block.name, block); }
      else if (c === 10) block.bx = parseFloat(v) || 0;
      else if (c === 20) block.by = parseFloat(v) || 0;
      else if (c === 67 && v.trim() === '1') block.paper = true;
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
  if (section === 'ENTITIES' || block) entity();
  if (poly) finishPoly();

  // expand the block references
  const lines = [], points = [], texts = [];
  const emit = (ents, m, inherit, depth) => {
    for (const e of ents) {
      const layer = inherit && e.layer === '0' ? inherit : e.layer;
      if (e.insert !== undefined) {
        const b = blocks.get(e.insert);
        if (!b || depth > 8 || b.paper) continue;
        const r = e.rot * DEG, cs = Math.cos(r), sn = Math.sin(r);
        for (let ci = 0; ci < e.cols; ci++) {
          for (let ri = 0; ri < e.rows; ri++) {
            // block → insert: translate by -base, scale, rotate, translate to the insertion point (+ array offset)
            const ox = ci * e.dc, oy = ri * e.dr;
            const tx = e.x + ox * cs - oy * sn, ty = e.y + ox * sn + oy * cs;
            let a = cs * e.sx, b2 = sn * e.sx, c = -sn * e.sy, d = cs * e.sy;
            let ex = tx - (a * b.bx + c * b.by), fy = ty - (b2 * b.bx + d * b.by);
            if (e.mir) { a = -a; c = -c; ex = -ex; }
            emit(b.ents, mul(m, [a, b2, c, d, ex, fy]), layer, depth + 1);
            if (vertices > MAX_VERTICES) { truncated = true; return; }
          }
        }
        continue;
      }
      if (e.pts) {
        let pts = e.pts;
        if (m) {
          if (depth) vertices += pts.length / 2;
          pts = new Array(pts.length);
          for (let i = 0; i < pts.length; i += 2) {
            const x = e.pts[i], y = e.pts[i + 1];
            pts[i] = m[0] * x + m[2] * y + m[4];
            pts[i + 1] = m[1] * x + m[3] * y + m[5];
          }
        }
        lines.push({ layer, pts, closed: e.closed });
      } else if (e.point) {
        const [x, y] = m ? [m[0] * e.x + m[2] * e.y + m[4], m[1] * e.x + m[3] * e.y + m[5]] : [e.x, e.y];
        points.push({ layer, x, y });
      } else if (e.text) {
        if (!m) { texts.push({ ...e, layer }); continue; }
        const r = e.rot * DEG;
        const x = m[0] * e.x + m[2] * e.y + m[4], y = m[1] * e.x + m[3] * e.y + m[5];
        const vx = m[0] * Math.cos(r) + m[2] * Math.sin(r), vy = m[1] * Math.cos(r) + m[3] * Math.sin(r);
        const scale = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
        texts.push({ ...e, layer, x, y, h: e.h * scale, rot: Math.atan2(vy, vx) / DEG });
      }
    }
  };
  emit(top, null, null, 0);

  const used = new Set([...lines, ...points, ...texts].map((e) => e.layer));
  const layers = [...used].sort((a, b) => a.localeCompare(b, 'el', { numeric: true }))
    .map((name) => ({ name, off: !!layerInfo.get(name)?.off }));
  return {
    lines, points, texts, layers,
    insunits: Number(header.$INSUNITS) || 0, version: header.$ACADVER || '', truncated,
  };
}

function mul(m, k) {
  if (!m) return k;
  // m ∘ k: first k, then m
  return [
    m[0] * k[0] + m[2] * k[1], m[1] * k[0] + m[3] * k[1],
    m[0] * k[2] + m[2] * k[3], m[1] * k[2] + m[3] * k[3],
    m[0] * k[4] + m[2] * k[5] + m[4], m[1] * k[4] + m[3] * k[5] + m[5],
  ];
}

/* ── coordinates ───────────────────────────────────────────────────── */
const inEgsa = (x, y) => x > 50000 && x < 1100000 && y > 3700000 && y < 4750000;
const inDeg = (x, y) => x >= -180 && x <= 180 && y >= -85 && y <= 85;

/**
 * ΕΓΣΑ87 → WGS84 over a box [x0, y0, x1, y1] (metres): a cubic fit of the
 * exact transform, ~5× faster, used only when it matches it to 0.2 mm on a
 * check grid; else the exact egsaToWgs.
 */
export function egsaTransform(box) {
  const [x0, y0, x1, y1] = box;
  const xc = (x0 + x1) / 2, yc = (y0 + y1) / 2, S = Math.max(x1 - x0, y1 - y0, 1) / 2;
  if (S > 40000) return egsaToWgs;
  const terms = (u, v) => [1, u, v, u * u, u * v, v * v, u * u * u, u * u * v, u * v * v, v * v * v];
  const K = 10, A = Array.from({ length: K }, () => new Float64Array(K + 2));
  for (let i = 0; i <= 6; i++) {
    for (let j = 0; j <= 6; j++) {
      const u = -1 + i / 3, v = -1 + j / 3;
      const [lon, lat] = egsaToWgs(xc + u * S, yc + v * S);
      const t = terms(u, v);
      for (let a = 0; a < K; a++) {
        for (let b = 0; b < K; b++) A[a][b] += t[a] * t[b];
        A[a][K] += t[a] * lon; A[a][K + 1] += t[a] * lat;
      }
    }
  }
  for (let c = 0; c < K; c++) {                 // Gauss–Jordan with partial pivoting
    let p = c;
    for (let r = c + 1; r < K; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    const d = A[c][c];
    if (!d) return egsaToWgs;
    for (let b = c; b < K + 2; b++) A[c][b] /= d;
    for (let r = 0; r < K; r++) {
      if (r === c || !A[r][c]) continue;
      const f = A[r][c];
      for (let b = c; b < K + 2; b++) A[r][b] -= f * A[c][b];
    }
  }
  const cl = A.map((row) => row[K]), ca = A.map((row) => row[K + 1]);
  const fn = (x, y) => {
    const u = (x - xc) / S, v = (y - yc) / S, uu = u * u, vv = v * v;
    return [
      cl[0] + cl[1] * u + cl[2] * v + cl[3] * uu + cl[4] * u * v + cl[5] * vv + cl[6] * uu * u + cl[7] * uu * v + cl[8] * u * vv + cl[9] * vv * v,
      ca[0] + ca[1] * u + ca[2] * v + ca[3] * uu + ca[4] * u * v + ca[5] * vv + ca[6] * uu * u + ca[7] * uu * v + ca[8] * u * vv + ca[9] * vv * v,
    ];
  };
  for (let i = 0; i < 6; i++) {
    for (let j = 0; j < 6; j++) {
      const x = xc + (-1 + (i + 0.37) / 3) * S, y = yc + (-1 + (j + 0.61) / 3) * S;
      const [a, b] = egsaToWgs(x, y), [c, d] = fn(x, y);
      if (Math.abs(a - c) > 2e-9 || Math.abs(b - d) > 2e-9) return egsaToWgs;
    }
  }
  return fn;
}

/** Douglas–Peucker on a flat [x, y, …] array (tolerance in its units). */
export function simplify(pts, tol) {
  const n = pts.length / 2;
  if (n <= 2) return pts;
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack = [0, n - 1];
  const t2 = tol * tol;
  while (stack.length) {
    const b = stack.pop(), a = stack.pop();
    const ax = pts[a * 2], ay = pts[a * 2 + 1], bx = pts[b * 2], by = pts[b * 2 + 1];
    const vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy;
    let worst = -1, wd = t2;
    for (let i = a + 1; i < b; i++) {
      const px = pts[i * 2] - ax, py = pts[i * 2 + 1] - ay;
      let d2;
      if (!l2) d2 = px * px + py * py;
      else {
        const k = Math.max(0, Math.min(1, (px * vx + py * vy) / l2));
        const qx = px - k * vx, qy = py - k * vy;
        d2 = qx * qx + qy * qy;
      }
      if (d2 > wd) { wd = d2; worst = i; }
    }
    if (worst > 0) { keep[worst] = 1; stack.push(a, worst, worst, b); }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(pts[i * 2], pts[i * 2 + 1]);
  return out;
}

const r9 = (v) => Math.round(v * 1e9) / 1e9;          // 0.1 mm
const r3 = (v) => Math.round(v * 1000) / 1000;

/**
 * Parsed drawing (drawing units) → the underlay in lon/lat.
 * @returns {{ error: 'local' | 'empty' } | { underlay }} where underlay =
 *   { v: 1, name, crs: 'egsa' | 'wgs', scale, layers: [{ name, off }],
 *     lines: [[layer, closed 0|1, [lon, lat, …]]], points: [[layer, lon, lat]],
 *     texts: [[layer, lon, lat, height m, rotation ° (from east, on the map), text, hj, vj]],
 *     bbox: [west, south, east, north], skipped, truncated }
 */
export function georeference(parsed, name = '') {
  const { lines, points, texts } = parsed;
  const total = lines.length + points.length + texts.length;
  if (!total) return { error: 'empty' };
  const reps = [];
  for (const l of lines) reps.push(l.pts[0], l.pts[1]);
  for (const p of points) reps.push(p.x, p.y);
  for (const tx of texts) reps.push(tx.x, tx.y);
  const unit = UNIT_M[parsed.insunits] || 1;
  let egsaScaled = 0, egsaRaw = 0, deg = 0;
  for (let i = 0; i < reps.length; i += 2) {
    const x = reps[i], y = reps[i + 1];
    if (inEgsa(x * unit, y * unit)) egsaScaled++;
    if (inEgsa(x, y)) egsaRaw++;
    if (inDeg(x, y)) deg++;
  }
  let crs, scale;
  if (Math.max(egsaScaled, egsaRaw) >= Math.max(1, total * 0.2)) {
    crs = 'egsa';
    scale = unit !== 1 && egsaScaled >= egsaRaw ? unit : 1;
  } else if (deg >= total * 0.5) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < reps.length; i += 2) {
      const x = reps[i], y = reps[i + 1];
      if (!inDeg(x, y)) continue;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    if (x1 - x0 > 2 || y1 - y0 > 2) return { error: 'local' };
    crs = 'wgs'; scale = 1;
  } else return { error: 'local' };

  const ok = crs === 'egsa' ? (x, y) => inEgsa(x * scale, y * scale) : inDeg;
  // ΕΓΣΑ87 → WGS84, closed lines (possible plots and zones) to 1 mm, open ones to 2 cm
  let toLL = (x, y) => [x, y];
  if (crs === 'egsa') {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const box = (x, y) => {
      if (!ok(x, y)) return;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    };
    for (const l of lines) for (let i = 0; i < l.pts.length; i += 2) box(l.pts[i], l.pts[i + 1]);
    for (let i = 0; i < reps.length; i += 2) box(reps[i], reps[i + 1]);
    const m = 50 / scale;
    const fit = egsaTransform([(x0 - m) * scale, (y0 - m) * scale, (x1 + m) * scale, (y1 + m) * scale]);
    toLL = (x, y) => fit(x * scale, y * scale);
  }
  const tol = (closed) => (crs === 'egsa' ? (closed ? 0.001 : 0.02) / scale : closed ? 1e-8 : 2e-7);
  const layerIndex = new Map(parsed.layers.map((l, i) => [l.name, i]));
  const out = { v: 1, name: String(name).slice(0, 200), crs, scale, layers: parsed.layers, lines: [], points: [], texts: [], bbox: null, skipped: 0, truncated: !!parsed.truncated };
  let w = Infinity, s = Infinity, e = -Infinity, nn = -Infinity;
  const grow = (lon, lat) => { if (lon < w) w = lon; if (lon > e) e = lon; if (lat < s) s = lat; if (lat > nn) nn = lat; };
  for (const l of lines) {
    if (!ok(l.pts[0], l.pts[1])) { out.skipped++; continue; }
    let pts = l.pts;
    // drop repeated vertices, then simplify
    const clean = [pts[0], pts[1]];
    for (let i = 2; i < pts.length; i += 2) {
      if (pts[i] !== clean[clean.length - 2] || pts[i + 1] !== clean[clean.length - 1]) clean.push(pts[i], pts[i + 1]);
    }
    let closed = l.closed;
    if (clean.length >= 8 && clean[0] === clean[clean.length - 2] && clean[1] === clean[clean.length - 1]) { clean.length -= 2; closed = true; }
    if (clean.length < 4) continue;
    pts = simplify(clean, tol(closed));
    const ll = new Array(pts.length);
    let bad = false;
    for (let i = 0; i < pts.length; i += 2) {
      if (!ok(pts[i], pts[i + 1])) { bad = true; break; }
      const [lon, lat] = toLL(pts[i], pts[i + 1]);
      ll[i] = r9(lon); ll[i + 1] = r9(lat);
      grow(lon, lat);
    }
    if (bad) { out.skipped++; continue; }
    out.lines.push([layerIndex.get(l.layer), closed ? 1 : 0, ll]);
  }
  for (const p of points) {
    if (!ok(p.x, p.y)) { out.skipped++; continue; }
    const [lon, lat] = toLL(p.x, p.y);
    grow(lon, lat);
    out.points.push([layerIndex.get(p.layer), r9(lon), r9(lat)]);
  }
  for (const tx of texts) {
    if (!ok(tx.x, tx.y)) { out.skipped++; continue; }
    const [lon, lat] = toLL(tx.x, tx.y);
    // height and rotation as on the (Mercator) map
    const r = tx.rot * DEG, k = crs === 'egsa' ? 1 : 1e-5;
    const [lon2, lat2] = toLL(tx.x + Math.cos(r) * k / scale * 10, tx.y + Math.sin(r) * k / scale * 10);
    const [ax, ay] = lonLatToMerc(lon, lat), [bx, by] = lonLatToMerc(lon2, lat2);
    const h = crs === 'egsa' ? tx.h * scale : tx.h * 111320;
    grow(lon, lat);
    out.texts.push([layerIndex.get(tx.layer), r9(lon), r9(lat), r3(h), r3(Math.atan2(by - ay, bx - ax) / DEG), tx.s.slice(0, 500), tx.hj | 0, tx.vj | 0]);
  }
  if (!out.lines.length && !out.points.length && !out.texts.length) return { error: 'local' };
  // keep only the layers that are used after the filter
  const usedLayers = new Set([...out.lines.map((l) => l[0]), ...out.points.map((p) => p[0]), ...out.texts.map((tx) => tx[0])]);
  const remap = new Map();
  out.layers = parsed.layers.filter((l, i) => usedLayers.has(i) && remap.set(i, remap.size));
  for (const list of [out.lines, out.points, out.texts]) for (const it of list) it[0] = remap.get(it[0]);
  out.bbox = [w, s, e, nn];
  return { underlay: out };
}

/** File bytes / text → { underlay } or { error }. */
export function importDxf(input, name = '') {
  const parsed = parseDxf(input);
  if (parsed.error) return parsed;
  return georeference(parsed, name);
}

/** Validates an underlay read back from storage or a project file (null when invalid). */
export function parseUnderlay(u) {
  if (!u || typeof u !== 'object' || u.v !== 1 || !Array.isArray(u.layers) || !Array.isArray(u.lines)) return null;
  const nl = u.layers.length;
  const okLayer = (i) => Number.isInteger(i) && i >= 0 && i < nl;
  const layers = u.layers.map((l) => ({ name: String(l?.name ?? '').slice(0, 255), off: !!l?.off }));
  const lines = u.lines.filter((l) => Array.isArray(l) && okLayer(l[0]) && Array.isArray(l[2]) && l[2].length >= 4
    && l[2].length % 2 === 0 && l[2].every(Number.isFinite)).map((l) => [l[0], l[1] ? 1 : 0, l[2]]);
  const points = (Array.isArray(u.points) ? u.points : []).filter((p) => Array.isArray(p) && okLayer(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2]));
  const texts = (Array.isArray(u.texts) ? u.texts : []).filter((tx) => Array.isArray(tx) && okLayer(tx[0]) && Number.isFinite(tx[1]) && Number.isFinite(tx[2]) && typeof tx[5] === 'string')
    .map((tx) => [tx[0], tx[1], tx[2], Number(tx[3]) || 1, Number(tx[4]) || 0, tx[5].slice(0, 500), tx[6] | 0, tx[7] | 0]);
  if (!lines.length && !points.length && !texts.length) return null;
  const bbox = Array.isArray(u.bbox) && u.bbox.length === 4 && u.bbox.every(Number.isFinite) ? [...u.bbox] : null;
  const hidden = Array.isArray(u.hidden) ? u.hidden.filter((h) => typeof h === 'string') : layers.filter((l) => l.off).map((l) => l.name);
  return {
    v: 1, name: String(u.name ?? '').slice(0, 200), crs: u.crs === 'wgs' ? 'wgs' : 'egsa', scale: Number(u.scale) || 1,
    layers, lines, points, texts, bbox, hidden, opacity: Number.isFinite(u.opacity) ? Math.min(1, Math.max(0.2, u.opacity)) : 0.8,
    skipped: u.skipped | 0, truncated: !!u.truncated,
  };
}
