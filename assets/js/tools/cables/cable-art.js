const TAU = Math.PI * 2;
const SQ = 0.36;
const SIZES = [1.5, 2.5, 4, 6, 10, 16, 25, 35, 50, 70, 95, 120, 150, 185, 240, 300];
const T_PVC = [0.8, 0.8, 1, 1, 1, 1, 1.2, 1.2, 1.4, 1.4, 1.6, 1.6, 1.8, 2, 2.2, 2.4];
const T_XLPE = [0.7, 0.7, 0.7, 0.7, 0.7, 0.7, 0.9, 0.9, 1, 1.1, 1.1, 1.2, 1.4, 1.6, 1.7, 1.8];

const ALB = {
  brown: [126, 70, 38],
  black: [31, 33, 35],
  grey: [128, 133, 137],
  blue: [38, 122, 208],
  green: [38, 148, 62],
  yellow: [244, 206, 30],
  red: [206, 34, 30],
  sheath: [30, 32, 32],
  bedding: [150, 146, 137],
  natural: [214, 208, 192],
};

const SKIN = {
  pvc: { amb: 0.24, dif: 0.8, spec: 46, pow: 7, glow: 0 },
  xlpe: { amb: 0.28, dif: 0.78, spec: 98, pow: 34, spec2: 30, pow2: 7, glow: 0.3 },
  sheath: { amb: 0.34, dif: 0.9, spec: 50, pow: 9, spec2: 30, pow2: 70, glow: 0 },
  gloss: { amb: 0.24, dif: 0.84, spec: 84, pow: 26, glow: 0.05 },
  chalk: { amb: 0.24, dif: 0.78, spec: 12, pow: 5, glow: 0 },
};

const METAL = {
  cu: {
    body: ['#5a2610', '#a5542a', '#d8874f', '#b5622f', '#74350f', '#451b09', '#8a4c2a'],
    lite: ['#a86238', '#f0aa74', '#ffd8b2', '#eda36c', '#b0683a', '#683216', '#9a5934'],
    gap: '#260d04', end: ['#6f3012', '#c97540', '#f5b584'], flat: ['#8a431f', '#cf7c48', '#f4b688'],
  },
  al: {
    body: ['#3b4046', '#7c838a', '#b3bac0', '#8c9399', '#555b61', '#33383c', '#6d747a'],
    lite: ['#8b9298', '#d3d9dd', '#f7fafb', '#ccd2d7', '#8b9298', '#50565b', '#7f868c'],
    gap: '#14171a', end: ['#4d5358', '#a5acb2', '#e3e8eb'], flat: ['#646a70', '#a9b0b6', '#e4e9ec'],
  },
  tin: {
    body: ['#45403a', '#8f887d', '#c9c2b5', '#a19a8d', '#625b50', '#3a352e', '#7d766a'],
    lite: ['#989184', '#e6dfd2', '#fffaf0', '#dcd4c6', '#978f82', '#575046', '#8b8478'],
    gap: '#1a1612', end: ['#7d5a44', '#d39a70', '#ffdcc0'], flat: ['#8d6a52', '#d9a27a', '#ffe0c6'],
  },
};
const STOPS = [0, 0.14, 0.32, 0.5, 0.72, 0.9, 1];

const f = (n) => String(Math.round(n * 100) / 100);
const g = (n) => String(Math.round(n * 10) / 10);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const hex = (c) => '#' + c.map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
const mul = (c, k, add = 0) => c.map((v) => v * k + add);

function lookup(table, size) {
  for (let i = 0; i < SIZES.length; i++) if (size <= SIZES[i]) return table[i];
  return table[table.length - 1];
}

function norm(o) {
  const q = o || {};
  const kind = q.kind === 'dc' ? 'dc' : 'ac';
  let layout = ['pair', 'multi', 'trefoil'].includes(q.layout) ? q.layout : kind === 'dc' ? 'pair' : 'multi';
  if (kind === 'dc' && layout === 'trefoil') layout = 'pair';
  if (kind === 'ac' && layout === 'pair') layout = 'multi';
  const n = Number(q.size);
  return {
    kind,
    layout,
    cores: clamp(Math.round(Number(q.cores)) || (kind === 'dc' ? 2 : 4), 1, 5),
    material: q.material === 'al' ? 'al' : 'cu',
    insulation: q.insulation === 'pvc' ? 'pvc' : 'xlpe',
    size: clamp(Number.isFinite(n) && n > 0 ? n : 16, 1, 400),
    pe: q.pe !== false,
    neutral: q.neutral === true,
    uid: 'c' + String(q.uid == null ? 'x' : q.uid).replace(/[^\w-]/g, '_'),
  };
}

function coreColours(o) {
  if (o.kind === 'dc') return o.cores === 1 ? ['red'] : ['red', 'black'];
  const c = o.cores;
  if (c === 1) return [o.neutral ? 'blue' : 'brown'];
  if (c === 2) return ['brown', 'blue'];
  if (c === 3) return o.pe ? ['brown', 'blue', 'gy'] : ['brown', 'black', 'grey'];
  if (c === 4) return ['brown', 'black', 'grey', o.pe ? (o.neutral ? 'pen' : 'gy') : 'blue'];
  return ['brown', 'black', 'grey', 'blue', o.pe ? 'gy' : 'black'];
}

function dims(o) {
  const fine = o.kind === 'dc' && o.material === 'cu';
  const dc = Math.sqrt((4 * o.size) / (Math.PI * (fine ? 0.68 : 0.88)));
  let ti = lookup(o.insulation === 'pvc' ? T_PVC : T_XLPE, o.size);
  const single = o.layout !== 'multi';
  const rc = dc / 2;
  const rk = rc + ti;
  if (single) {
    const ts = o.kind === 'dc' ? 0.75 + rk * 0.05 : Math.max(1.4, 0.07 * rk + 1);
    return { fine, rc, rk, ro: rk + ts };
  }
  const n = coreColours(o).length;
  const ring = [0, 0, 1, 1.1547, 1.4142, 1.7013][n];
  const rl = rk * (1 + ring);
  const tb = clamp(0.7 + rl * 0.035, 0.9, 1.8);
  const rb = rl + tb;
  return { fine, rc, rk, ring: ring * rk, rb, ro: rb + Math.max(1.8, 0.07 * rb + 1) };
}

function wires(size, fine) {
  if (fine) return clamp(Math.round(3.2 + Math.log2(size) * 0.45), 4, 7);
  return size < 50 ? 1 : size < 120 ? 2 : size < 300 ? 3 : 4;
}

function packing(rings, r) {
  const rw = r / (2 * rings + 1);
  const pts = [[0, 0]];
  for (let k = 1; k <= rings; k++) {
    const m = 6 * k;
    for (let i = 0; i < m; i++) {
      const a = (i / m) * TAU + k * 0.26;
      pts.push([Math.cos(a) * 2 * rw * k, Math.sin(a) * 2 * rw * k]);
    }
  }
  return { rw, pts };
}

const dots = (pts, dx = 0, dy = 0) => pts.map((p) => `M${g(p[0] + dx)} ${g(p[1] + dy)}h0`).join('');

const PEAK = -34;
const TOP = 124;
const rad = (v) => (v * Math.PI) / 180;

function shade(alb, skin, rim, d) {
  const s = SKIN[skin];
  const l = Math.max(0, Math.cos(rad(d)));
  let k = s.amb + s.dif * l * (0.55 + 0.45 * l);
  if (s.glow) k += s.glow * Math.pow(1 - l, 2);
  let sp = s.spec * Math.pow(l, s.pow);
  if (s.spec2) sp += s.spec2 * Math.pow(l, s.pow2);
  const e = d > 94 ? Math.pow((d - 94) / 30, 1.6) * rim : 0;
  return hex(mul(alb, k, sp).map((v, i) => v + e * [150, 168, 172][i]));
}

function levels(alb, skin, r, rim) {
  const n = clamp(Math.round(r * 1.1), 14, 46);
  const out = [];
  for (let i = 0; i < n; i++) {
    const d = TOP * (1 - i / n);
    const m = Math.max(0, d - TOP / n / 2);
    const a = Math.sin(rad(Math.max(-90, PEAK - d)));
    const b = Math.sin(rad(Math.min(90, PEAK + d)));
    out.push({ o: ((a + b) / 2) * r, w: i === 0 ? 2 * r : (b - a) * r, c: shade(alb, skin, rim, m) });
  }
  return out;
}

class Scene {
  constructor(o) {
    this.o = o;
    this.defs = [];
    this.n = 0;
    this.flows = [];
  }
  id(tag) {
    this.n += 1;
    return `${this.o.uid}-${tag}${this.n}`;
  }
  grad(stops, v = [0, 0, 0, 1], extra = '') {
    const id = this.id('g');
    this.defs.push(
      `<linearGradient id="${id}" x1="${v[0]}" y1="${v[1]}" x2="${v[2]}" y2="${v[3]}"${extra}>${stops
        .map((s) => `<stop offset="${s[0]}" stop-color="${s[1]}"${s[2] == null ? '' : ` stop-opacity="${s[2]}"`}/>`)
        .join('')}</linearGradient>`
    );
    return `url(#${id})`;
  }
  radial(stops, extra = '') {
    const id = this.id('r');
    this.defs.push(
      `<radialGradient id="${id}"${extra}>${stops
        .map((s) => `<stop offset="${s[0]}" stop-color="${s[1]}"${s[2] == null ? '' : ` stop-opacity="${s[2]}"`}/>`)
        .join('')}</radialGradient>`
    );
    return `url(#${id})`;
  }
  blur(sd) {
    const key = 'blur' + sd;
    if (!this[key]) {
      const id = this.id('b');
      this.defs.push(
        `<filter id="${id}" filterUnits="userSpaceOnUse" x="-60" y="-60" width="840" height="420"><feGaussianBlur stdDeviation="${sd}"/></filter>`
      );
      this[key] = `url(#${id})`;
    }
    return this[key];
  }
}

function curve(p) {
  const { x0, y0, x1, y1, lead = 16, tail = 20 } = p;
  const a = x0 + lead;
  const b = x1 - tail;
  const m = (b - a) * 0.5;
  return { from: a, c: `C${f(a + m)} ${f(y0)} ${f(b - m)} ${f(y1)} ${f(b)} ${f(y1)}H${f(x1)}` };
}

const run = (p, more) => {
  const c = curve(p);
  return `M${f(p.x0)} ${f(p.y0)}H${f(c.from)}${c.c}H${f(p.x1 + more)}`;
};

function band(p, r, s0, s1, e0, e1) {
  const { x0, y0, x1, y1, lead = 16, tail = 20 } = p;
  const a = x0 + lead;
  const b = x1 - tail;
  const m = (b - a) * 0.5;
  const q = (t) => f(y0 + t * r);
  const z = (t) => f(y1 + t * r);
  const xs = f(x0 - r);
  return `M${xs} ${q(s0)}H${f(a)}C${f(a + m)} ${q(s0)} ${f(b - m)} ${z(e0)} ${f(b)} ${z(e0)}H${f(x1)}V${z(e1)}H${f(b)}C${f(b - m)} ${z(e1)} ${f(a + m)} ${q(s1)} ${f(a)} ${q(s1)}H${xs}Z`;
}

function tube(sc, t) {
  const { p, r, skin, name } = t;
  const striped = name === 'gy' || name === 'pen';
  const alb = ALB[striped ? 'yellow' : name];
  const c = curve(p);
  const path = sc.id('p');
  const d = `M${f(p.x0 - r * SQ - 1)} ${f(p.y0)}H${f(c.from)}${c.c}`;
  sc.defs.push(`<path id="${path}" d="${d}" fill="none"/>`);
  const rim = t.rim == null ? 0.12 : t.rim;
  const flat = Math.abs(p.y0 - p.y1) < 0.01;
  const stack = (al, tag) => {
    if (flat) {
      const key = `flat-${tag}-${skin}-${f(r)}`;
      if (!sc[key]) {
        const st = [];
        for (let a = -90; a <= 90; a += a > -58 && a < -12 ? 4 : 9) st.push([f((Math.sin(rad(a)) + 1) / 2), shade(al, skin, rim, Math.abs(a - PEAK))]);
        st.push(['1', shade(al, skin, rim, 90 - PEAK)]);
        sc[key] = sc.grad(st);
      }
      const e = f(r * SQ);
      return `<path d="M${f(p.x0)} ${f(p.y0 - r)}A${e} ${f(r)} 0 0 0 ${f(p.x0)} ${f(p.y0 + r)}H${f(p.x1)}V${f(p.y0 - r)}Z" fill="${sc[key]}"/>`;
    }
    return levels(al, skin, r, rim)
      .map((l) => `<use href="#${path}" stroke="${l.c}" stroke-width="${f(l.w)}"${Math.abs(l.o) < 0.005 ? '' : ` y="${f(l.o)}"`}/>`)
      .join('');
  };
  let out = '';
  if (t.shadow) out += `<use href="#${path}" stroke="#000" stroke-opacity="${t.shadow}" stroke-width="${f(r * 2.1)}" x="2" y="${f(4 + r * 0.16)}" filter="${sc.blur(5)}"/>`;
  let inner = stack(alb, name);
  if (striped) {
    const cp = sc.id('k');
    sc.defs.push(`<mask id="${cp}" maskUnits="userSpaceOnUse" x="-60" y="-60" width="840" height="420"><path fill="#fff" d="${band(p, r, -0.62, 0.1, -0.3, 0.46)}${band(p, r, 0.72, 1.1, 0.93, 1.1)}"/></mask>`);
    inner += `<g mask="url(#${cp})">${stack(ALB.green, 'green')}</g>`;
  }
  if (name === 'pen') {
    const w = clamp(r * 0.9, 12, 26);
    inner += `<g>${levels(ALB.blue, skin, r, rim)
      .map((l) => `<path d="M${f(p.x1 - w - 4)} ${f(p.y1 + l.o)}h${f(w)}" stroke="${l.c}" stroke-width="${f(l.w)}"/>`)
      .join('')}</g>`;
  }
  inner += `<use href="#${path}" stroke="#fff" stroke-opacity="${f(rim * 0.5)}" stroke-width="${f(r * 0.07)}" y="${f(-r * 0.965)}"/>`;
  if (t.emerge) {
    const k = sc.id('k');
    const x = p.x0;
    const y = p.y0;
    sc.defs.push(
      `<clipPath id="${k}"><path d="M${f(x)} ${f(y - r)}A${f(r * SQ)} ${f(r)} 0 0 0 ${f(x)} ${f(y + r)}h8V500H900V-300H${f(x + 8)}V${f(y - r)}Z"/></clipPath>`
    );
    const w = clamp(r * 0.9, 12, 34);
    if (!sc.ao) sc.ao = sc.grad([[0, '#000', 0.72], [0.45, '#000', 0.26], [1, '#000', 0]], [0, 0, 1, 0]);
    inner += `<path d="M${f(x)} ${f(y - r)}A${f(r * SQ)} ${f(r)} 0 0 0 ${f(x)} ${f(y + r)}h${f(w)}V${f(y - r)}Z" fill="${sc.ao}"/>`;
    inner = `<g clip-path="url(#${k})">${inner}</g>`;
  }
  out += inner;
  out += face(sc, { x: p.x1, y: p.y1, r, ri: t.ri, alb, name, skin });
  return out;
}

function face(sc, t) {
  const { x, y, r, ri, alb, name, skin } = t;
  const key = `face-${name}-${skin}-${f(r)}`;
  if (!sc[key]) {
    const dark = name === 'sheath' || name === 'black';
    const k = dark ? 1.5 : 0.86;
    const ad = dark ? 8 : 10;
    sc[key] = sc.grad([[0, hex(mul(alb, k * 1.16, ad + 10))], [0.5, hex(mul(alb, k * 0.92, ad))], [1, hex(mul(alb, k * 0.55, ad * 0.6))]], [0.2, 0, 0.7, 1]);
  }
  const rx = r * SQ;
  let s = `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(rx)}" ry="${f(r)}" fill="${sc[key]}"/>`;
  if (name === 'gy' || name === 'pen') {
    const gr = (sc.gf = sc.gf || sc.grad([[0, '#2f9a48'], [1, '#14592a']]));
    s += `<path d="M${f(x - rx)} ${f(y - r * 0.02)}A${f(rx)} ${f(r)} 0 0 0 ${f(x - rx * 0.7)} ${f(y + r * 0.71)}L${f(x)} ${f(y)}ZM${f(x + rx * 0.5)} ${f(y - r * 0.866)}A${f(rx)} ${f(r)} 0 0 1 ${f(x + rx * 0.97)} ${f(y + r * 0.22)}L${f(x)} ${f(y)}Z" fill="${gr}"/>`;
  }
  const w = clamp(r * 0.035, 0.7, 1.6);
  const lip = (sc.lip = sc.lip || sc.grad([[0, '#fff', 0.75], [0.4, '#fff', 0.22], [0.75, '#fff', 0.04], [1, '#fff', 0.22]]));
  s += `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(rx - w / 2)}" ry="${f(r - w / 2)}" fill="none" stroke="${lip}" stroke-width="${f(w)}"/>`;
  if (ri) {
    const ro = ri + (r - ri) * 0.62;
    const a = (sc.soft = sc.soft || sc.radial([[0, '#000', 0.85], [0.72, '#000', 0.7], [1, '#000', 0]]));
    s += `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(ro * SQ)}" ry="${f(ro)}" fill="${a}"/>`;
  }
  return s;
}

function conductor(sc, rc, len, metal, fine, size) {
  const key = `cond-${f(len)}`;
  if (sc[key]) return sc[key];
  const m = METAL[metal];
  const rings = wires(size, fine);
  const { rw, pts } = packing(rings, rc);
  const r0 = rc - rw;
  const n = 6 * rings;
  const u = ` gradientUnits="userSpaceOnUse"`;
  const v = [0, f(-rc), 0, f(rc)];
  const gb = (sc.mb = sc.mb || sc.grad(STOPS.map((s, i) => [s, m.body[i]]), v, u));
  const gl = (sc.ml = sc.ml || sc.grad(STOPS.map((s, i) => [s, m.lite[i], i === 0 || i === 6 ? 0 : 1]), [0, f(-r0 - rw * 0.3), 0, f(r0 - rw * 0.3)], u));
  const k = TAU / (rc * (fine ? 15 : 13));
  let main = '';
  let lite = '';
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < n; i++) {
    const ph = (i / n) * TAU;
    const wob = fine ? (rnd() - 0.5) * 0.12 : 0;
    const extra = fine ? (rnd() - 0.5) * rc * 0.16 : 0;
    let a = '';
    let b = '';
    let oa = false;
    let ob = false;
    const steps = 12;
    for (let j = 0; j <= steps; j++) {
      const x = ((len + extra) * j) / steps;
      const t = ph + k * x + wob * Math.sin(j);
      const cs = Math.cos(t);
      const X = x + r0 * cs * SQ;
      const Y = -r0 * Math.sin(t);
      if (cs < 0.55 && X <= len + extra) {
        a += `${oa ? 'L' : 'M'}${g(X)} ${g(Y)}`;
        oa = true;
      } else oa = false;
      if (cs < 0.02) {
        b += `${ob ? 'L' : 'M'}${g(X)} ${g(Y - rw * 0.3)}`;
        ob = true;
      } else ob = false;
    }
    main += a;
    lite += b;
  }
  const e = rc * SQ;
  const fd = (sc.fd = sc.fd || sc.grad([[0, m.body[4]], [1, m.gap]]));
  const jit = fine ? pts.map((p) => [p[0] + (rnd() - 0.5) * rw * 1.6, p[1] + (rnd() - 0.5) * rw * 0.3]) : pts;
  const body =
    `<path d="M0 ${f(-rc)}A${f(e)} ${f(rc)} 0 0 0 0 ${f(rc)}H${f(len)}V${f(-rc)}Z" fill="${gb}"/>` +
    `<path d="M0 ${f(-rc)}A${f(e)} ${f(rc)} 0 0 0 0 ${f(rc)}H${f(len)}V${f(-rc)}Z" fill="${m.gap}" fill-opacity=".62"/>` +
    `<g fill="none" stroke-linejoin="round"><path d="${main}" stroke="${gb}" stroke-width="${f(rw * (fine ? 1.84 : 1.94))}"/>` +
    `<path d="${lite}" stroke="${gl}" stroke-opacity=".55" stroke-width="${f(rw * 0.95)}"/>` +
    `<path d="${lite}" stroke="${gl}" stroke-width="${f(rw * 0.42)}"/></g>` +
    `<path d="M0 ${f(-rc)}A${f(e)} ${f(rc)} 0 0 0 0 ${f(rc)}h${f(rc * 0.8)}V${f(-rc)}Z" fill="${sc.ao}"/>` +
    `<ellipse cx="${f(len)}" cy="0" rx="${f(e)}" ry="${f(rc)}" fill="${fd}"/>` +
    `<g transform="translate(${f(len)} 0) scale(${SQ} 1)" fill="none" stroke-linecap="round">` +
    `<path d="${dots(jit)}" stroke="${fine ? m.body[2] : m.end[0]}" stroke-width="${f(rw * 1.94)}"/>` +
    `<path d="${dots(jit, 0, -rw * 0.06)}" stroke="${m.end[1]}" stroke-width="${f(rw * (fine ? 1.3 : 1.62))}"/>` +
    `<path d="${dots(jit, rw * 0.2, -rw * 0.32)}" stroke="${m.end[2]}" stroke-opacity=".8" stroke-width="${f(rw * 0.8)}"/></g>`;
  const id = sc.id('w');
  sc.defs.push(`<g id="${id}">${body}</g>`);
  sc[key] = id;
  return id;
}

function wrap(sc, body, floor) {
  const o = sc.o;
  const fade = sc.grad([[0, '#000'], [0.05, '#4a4a4a'], [0.11, '#a8a8a8'], [0.18, '#e8e8e8'], [0.26, '#fff']], [0, 0, 1, 0]);
  const mask = sc.id('m');
  sc.defs.push(`<mask id="${mask}" maskUnits="userSpaceOnUse" x="0" y="0" width="720" height="300"><rect width="720" height="300" fill="${fade}"/></mask>`);
  const glow = sc.radial([[0, '#dfe8df', 0.13], [0.55, '#dfe8df', 0.045], [1, '#dfe8df', 0]]);
  const pool = sc.radial([[0, '#000', 0.8], [0.5, '#000', 0.55], [0.8, '#000', 0.16], [1, '#000', 0]]);
  const back =
    `<ellipse cx="370" cy="${f(floor)}" rx="350" ry="46" fill="${glow}"/>` +
    `<ellipse cx="290" cy="${f(floor - 2)}" rx="370" ry="19" fill="${pool}" transform="rotate(-1.5 290 ${f(floor)})"/>`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 300" role="img" aria-hidden="true" focusable="false">` +
    `<defs>${sc.defs.join('')}</defs><g mask="url(#${mask})">${back}<g transform="rotate(-6 360 150)">${body}</g></g></svg>`
  );
}

function place(n, r, turn) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = turn + (i / n) * TAU;
    pts.push({ u: Math.cos(a) * r, v: Math.sin(a) * r, i });
  }
  return pts;
}

function multiArt(sc, o, d) {
  const names = coreColours(o);
  const n = names.length;
  const ro = clamp(47 * Math.pow(d.ro / 5.5, 0.32), 42, 88);
  const s = ro / d.ro;
  const rb = d.rb * s;
  const rk = d.rk * s;
  const rc = d.rc * s;
  const cy = 156;
  const xs = 262;
  const xb = xs + 34 + ro * 0.2;
  const turn = [0, 0, 1.2, 0, 0.3927, 0][n];
  const pts = place(n, d.ring * s, turn);
  const order = pts.slice().sort((a, b) => b.v - a.v);
  const lim = 112 - rk;
  const want = ((n - 1) / 2) * rk * 2.24;
  const H = n === 1 ? 0 : Math.min(lim, Math.max(want, d.ring * s));
  const len = 52 + rc * 1.25;
  order.forEach((p, k) => {
    const t = n === 1 ? 0 : (k / (n - 1)) * 2 - 1;
    p.ye = cy + 4 + t * H;
    p.xe = 548 - Math.abs(t) * 30 - t * 14 - Math.max(0, rc - 14);
  });
  const metal = o.material === 'al' ? 'al' : o.kind === 'dc' ? 'tin' : 'cu';
  let out = tube(sc, { p: { x0: -60, y0: cy, x1: xs, y1: cy }, r: ro, skin: 'sheath', name: 'sheath', ri: rb, rim: 0.34 });
  out += tube(sc, { p: { x0: xs, y0: cy, x1: xb, y1: cy, lead: 4, tail: 4 }, r: rb, skin: 'chalk', name: 'bedding', emerge: true, rim: 0.08 });
  pts.forEach((p) => {
    p.x0 = xb + p.u * SQ;
    p.y0 = cy - p.v;
    out += `<ellipse cx="${f(p.x0)}" cy="${f(p.y0)}" rx="${f(rk * 1.16 * SQ)}" ry="${f(rk * 1.16)}" fill="${sc.soft}"/>`;
  });
  pts
    .slice()
    .sort((a, b) => b.u - a.u)
    .forEach((p) => {
      out += tube(sc, {
        p: { x0: p.x0, y0: p.y0, x1: p.xe, y1: p.ye, lead: 10, tail: 46 },
        r: rk, skin: o.insulation, name: names[p.i], ri: rc, emerge: true, shadow: 0.55,
      });
      out += `<use href="#${conductor(sc, rc, len, metal, d.fine, o.size)}" x="${f(p.xe)}" y="${f(p.ye)}"/>`;
      sc.flows.push({ name: names[p.i], rc, d: run({ x0: p.x0, y0: p.y0, x1: p.xe, y1: p.ye, lead: 10, tail: 46 }, len) });
    });
  return wrap(sc, out, Math.min(276, cy + ro + 40));
}

function singles(sc, o, d, list, scale, cy) {
  const metal = o.material === 'al' ? 'al' : o.kind === 'dc' ? 'tin' : 'cu';
  const ro = d.ro * scale;
  const rk = d.rk * scale;
  const rc = d.rc * scale;
  const len = 54 + rc * 1.2;
  const step = 40 + rk * 0.5;
  let out = '';
  list.forEach((c) => {
    out += tube(sc, { p: c.p, r: ro, skin: c.skin, name: c.sheath, ri: rk, shadow: 0.6, rim: c.sheath === 'red' ? 0.14 : 0.34 });
    const x = c.p.x1;
    const y = c.p.y1;
    out += tube(sc, { p: { x0: x, y0: y, x1: x + step, y1: y, lead: 4, tail: 4 }, r: rk, skin: o.insulation, name: c.core, ri: rc, emerge: true });
    out += `<use href="#${conductor(sc, rc, len, metal, d.fine, o.size)}" x="${f(x + step)}" y="${f(y)}"/>`;
    sc.flows.push({ name: c.sheath === 'sheath' ? c.core : c.sheath, rc, d: run(c.p, step + len) });
  });
  return wrap(sc, out, cy);
}

function trefoilArt(sc, o, d) {
  const ro = clamp(30 * Math.pow(d.ro / 5, 0.36), 27, 52);
  const scale = ro / d.ro;
  const cy = 158;
  const names = ['brown', 'black', 'grey'];
  const pts = place(3, ro * 1.1547, 1.92);
  const ends = [-1, 1, 0];
  const H = Math.min(112 - ro, ro * 2.08);
  const list = pts
    .map((p, i) => ({
      u: p.u,
      sheath: 'sheath', skin: 'sheath', core: names[i],
      p: { x0: -60 + p.u * SQ, y0: cy - p.v, x1: 462 + [-16, -44, 26][i] - ro * 0.5, y1: cy + 2 + ends[i] * H, lead: 250, tail: 40 },
    }))
    .sort((a, b) => b.u - a.u);
  return singles(sc, o, d, list, scale, Math.min(276, cy + ro * 2 + 34));
}

function pairArt(sc, o, d) {
  const ro = clamp(33 * Math.pow(d.ro / 3, 0.33), 27, 52);
  const scale = ro / d.ro;
  const cy = 152;
  const gap = Math.min(ro * 1.22, 112 - ro);
  const list = [
    { sheath: 'black', skin: 'gloss', core: 'natural', p: { x0: -60, y0: cy - ro * 0.72, x1: 522 - ro * 0.75, y1: cy - gap, lead: 130, tail: 60 } },
    { sheath: 'red', skin: 'gloss', core: 'natural', p: { x0: -60, y0: cy + ro * 1.06, x1: 458 - ro * 0.75, y1: cy + gap, lead: 110, tail: 60 } },
  ];
  return singles(sc, o, d, list, scale, Math.min(276, cy + ro * 2 + 40));
}

function build(o) {
  const sc = new Scene(o);
  const d = dims(o);
  const draw = { multi: multiArt, trefoil: trefoilArt, pair: pairArt }[o.layout];
  sc.ao = sc.grad([[0, '#000', 0.72], [0.45, '#000', 0.26], [1, '#000', 0]], [0, 0, 1, 0]);
  sc.soft = sc.radial([[0, '#000', 0.85], [0.72, '#000', 0.7], [1, '#000', 0]]);
  return { svg: draw(sc, o, d), flows: sc.flows };
}

const PHASE = { brown: 0, black: 1, grey: 2 };

export function cableLayers(opts) {
  const o = norm(opts);
  const { svg, flows } = build(o);
  const poly = o.kind === 'ac' && !(o.layout === 'multi' && o.cores === 3);
  const live = flows
    .map(({ name, rc, d }) => {
      if (name === 'gy' || name === 'pen' || (poly && name === 'blue')) return '';
      const back = name === 'blue' || (o.kind === 'dc' && name === 'black');
      const kind = `cb-f${poly ? PHASE[name] ?? 0 : 0}${back ? ' cb-back' : ''}`;
      const w = clamp(rc * 0.34, 2.4, 6);
      return `<g class="${kind}"><path pathLength="100" d="${d}" stroke-width="${f(w * 2.6)}" stroke-opacity=".2"/><path pathLength="100" d="${d}" stroke-width="${f(w)}"/></g>`;
    })
    .join('');
  return { art: svg, flow: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 300" class="cb-flow" aria-hidden="true" focusable="false"><g transform="rotate(-6 360 150)" fill="none" stroke-linecap="round">${live}</g></svg>` };
}

export const cableArt = (opts) => build(norm(opts)).svg;

export function sectionBox(opts) {
  const o = norm(opts);
  const d = dims(o);
  if (o.layout === 'multi') {
    const r = clamp(64 * Math.pow(d.ro / 5.5, 0.2), 58, 94);
    return { w: r, h: r };
  }
  const tre = o.layout === 'trefoil';
  const r = clamp((tre ? 31 : 33) * Math.pow(d.ro / (tre ? 5 : 3), 0.2), 27, 94 / (tre ? 2.1547 : 2));
  if (tre) return { w: r * 2.1547, h: r * 2.1547 };
  return opts.only ? { w: r, h: r } : { w: r * 2, h: r };
}

function disc(sc, x, y, r, alb, k, ad, tag) {
  const key = `disc-${tag}`;
  sc[key] = sc[key] || sc.grad([[0, hex(mul(alb, k * 1.25, ad + 12))], [0.55, hex(mul(alb, k, ad))], [1, hex(mul(alb, k * 0.68, ad * 0.6))]], [0.25, 0, 0.75, 1]);
  return `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${sc[key]}"/>`;
}

function rimRing(sc, x, y, r, w, op = 1) {
  sc.rr = sc.rr || sc.grad([[0, '#fff', 0.7], [0.35, '#fff', 0.2], [0.7, '#fff', 0.05], [1, '#fff', 0.2]], [0.25, 0, 0.75, 1]);
  return `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r - w / 2)}" fill="none" stroke="${sc.rr}" stroke-opacity="${op}" stroke-width="${f(w)}"/>`;
}

function coreCut(sc, o, x, y, rk, rc, name) {
  const striped = name === 'gy' || name === 'pen';
  const xl = o.insulation === 'xlpe';
  const base = striped ? 'yellow' : name;
  const dark = name === 'black';
  let s = `<circle cx="${f(x)}" cy="${f(y + rk * 0.05)}" r="${f(rk * 1.05)}" fill="#000" fill-opacity=".4"/>`;
  s += disc(sc, x, y, rk, ALB[base], dark ? 1.25 : xl ? 1.02 : 0.86, dark ? 8 : 4, 'c' + base);
  const t = rk - rc;
  if (striped) {
    const rm = rc + t / 2;
    const c = TAU * rm;
    s += `<circle cx="${f(x)}" cy="${f(y)}" r="${f(rm)}" fill="none" stroke="#24914a" stroke-width="${f(t)}" stroke-dasharray="${f(c * 0.25)} ${f(c * 0.25)}" transform="rotate(-20 ${f(x)} ${f(y)})"/>`;
    if (name === 'pen') s += `<circle cx="${f(x)}" cy="${f(y)}" r="${f(rk - t * 0.18)}" fill="none" stroke="#3a92e0" stroke-width="${f(t * 0.36)}"/>`;
  }
  if (xl) {
    s += `<circle cx="${f(x)}" cy="${f(y)}" r="${f(rc + t * 0.62)}" fill="none" stroke="#fff" stroke-opacity=".17" stroke-width="${f(t * 0.5)}"/>`;
    s += `<path d="M${f(x - rk * 0.78)} ${f(y - rk * 0.44)}A${f(rk * 0.9)} ${f(rk * 0.9)} 0 0 1 ${f(x + rk * 0.1)} ${f(y - rk * 0.89)}" fill="none" stroke="#fff" stroke-opacity=".6" stroke-linecap="round" stroke-width="${f(clamp(t * 0.2, 0.5, 1.6))}"/>`;
  }
  s += rimRing(sc, x, y, rk, clamp(rk * 0.03, 0.4, 1.1), xl ? 1 : 0.55);
  return s + `<use href="#${sc.cut}" x="${f(x)}" y="${f(y)}"/>`;
}

function conductorCut(sc, o, rc, fine) {
  const m = METAL[o.material === 'al' ? 'al' : o.kind === 'dc' ? 'tin' : 'cu'];
  const { rw, pts } = packing(wires(o.size, fine), rc * 0.985);
  const id = sc.id('w');
  sc.defs.push(
    `<g id="${id}" fill="none" stroke-linecap="round"><circle r="${f(rc * 1.03)}" fill="${m.gap}"/>` +
      `<path d="${dots(pts)}" stroke="${fine ? m.body[2] : m.flat[0]}" stroke-width="${f(rw * 1.96)}"/>` +
      `<path d="${dots(pts, -rw * 0.05, -rw * 0.08)}" stroke="${m.flat[1]}" stroke-width="${f(rw * (fine ? 1.45 : 1.62))}"/>` +
      `<path d="${dots(pts, -rw * 0.24, -rw * 0.3)}" stroke="${m.flat[2]}" stroke-opacity=".7" stroke-width="${f(rw * 0.8)}"/></g>`
  );
  sc.cut = id;
}

export function crossSection(opts) {
  const o = norm(opts);
  const sc = new Scene({ uid: o.uid + 's' });
  const d = dims(o);
  let body = '';
  const shadow = (x, y, r) => `<ellipse cx="${f(x)}" cy="${f(y + r * 0.08)}" rx="${f(r * 1.03)}" ry="${f(r * 1.02)}" fill="#000" fill-opacity=".45"/>`;
  if (o.layout === 'multi') {
    const names = coreColours(o);
    const n = names.length;
    const R = clamp(64 * Math.pow(d.ro / 5.5, 0.2), 58, 94);
    const s = R / d.ro;
    conductorCut(sc, o, d.rc * s, d.fine);
    body += shadow(100, 99, R) + disc(sc, 100, 99, R, ALB.sheath, 1.25, 6, 'sh') + rimRing(sc, 100, 99, R, 1.3);
    body += `<circle cx="100" cy="99" r="${f(d.rb * s + 0.8)}" fill="#050605"/>` + disc(sc, 100, 99, d.rb * s, ALB.bedding, 0.66, 0, 'bd');
    place(n, d.ring * s, n === 4 ? Math.PI / 4 : n === 2 ? 0 : Math.PI / 2).forEach((p) => {
      body += coreCut(sc, o, 100 + p.u, 99 - p.v, d.rk * s, d.rc * s, names[p.i]);
    });
  } else {
    const tre = o.layout === 'trefoil';
    const ext = tre ? 2.1547 : 2;
    const R = clamp((tre ? 31 : 33) * Math.pow(d.ro / (tre ? 5 : 3), 0.2), 27, 94 / ext);
    const s = R / d.ro;
    conductorCut(sc, o, d.rc * s, d.fine);
    const spots = tre
      ? place(3, R * 1.1547, Math.PI / 2).map((p, i) => [100 + p.u, 99 - p.v + R * 0.29, 'sheath', ['brown', 'black', 'grey'][i]])
      : opts?.only
        ? [[100, 99, opts.only, 'natural']]
        : [[100 - R, 99, 'red', 'natural'], [100 + R, 99, 'black', 'natural']];
    spots.forEach((p) => (body += shadow(p[0], p[1], R)));
    spots.forEach((p) => {
      const dk = p[2] !== 'red';
      body += disc(sc, p[0], p[1], R, ALB[p[2]], dk ? 1.25 : 0.85, 6, 'o' + p[2]) + rimRing(sc, p[0], p[1], R, 1.2);
      body += coreCut(sc, o, p[0], p[1], d.rk * s, d.rc * s, p[3]);
    });
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" role="img" aria-hidden="true" focusable="false"><defs>${sc.defs.join('')}</defs>${body}</svg>`;
}

const P = 'var(--pop, #c8f03c)';
const cab = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${P}" fill-opacity=".22" stroke="${P}"/><circle cx="${x}" cy="${y}" r="${f(r * 0.34)}" fill="${P}" stroke="none"/>`;
const soil = '<path d="M4 9.5H60"/><path d="M4 9.5H60V36H4Z" fill="currentColor" fill-opacity=".09" stroke="none"/><path d="M9 9.5l-3 3.6M17 9.5l-3 3.6M25 9.5l-3 3.6M41 9.5l-3 3.6M49 9.5l-3 3.6M57 9.5l-3 3.6" stroke-opacity=".5"/>';
const wall = '<path d="M7 4H15V36H7Z" fill="currentColor" fill-opacity=".12" stroke="none"/><path d="M15 4V36"/><path d="M15 8l-7 7M15 16l-7 7M15 24l-7 7" stroke-opacity=".5"/>';
const ICONS = {
  air:
    '<path d="M8 17V29H56V17" /><path d="M5 17H8M56 17H59"/><path d="M8 29H56V32H8Z" fill="currentColor" fill-opacity=".14" stroke="none"/><path d="M13 32H18M23 32H28M36 32H41M46 32H51"/><path d="M20 12c-2-2 2-3.5 0-5.500M32 12c-2-2 2-3.5 0-5.500M44 12c-2-2 2-3.5 0-5.5" stroke-opacity=".5"/>' +
    cab(20, 22.5, 5.8) + cab(44, 22.5, 5.8),
  wall: wall + cab(25.5, 20, 9) + '<path d="M15 7.500H21C31 7.5 37.5 12 37.5 20S31 32.5 21 32.500H15"/><path d="M15 7.500H19M15 32.500H19" stroke-width="2.6"/>',
  conduit: wall + '<circle cx="31" cy="20" r="14" fill="currentColor" fill-opacity=".08"/><circle cx="31" cy="20" r="11.6" stroke-opacity=".5"/><path d="M15 20H17"/>' + cab(31, 24.5, 6.6),
  duct: soil + '<circle cx="32" cy="23" r="11" fill="currentColor" fill-opacity=".1"/><circle cx="32" cy="23" r="8.9" stroke-opacity=".5"/>' + cab(32, 26.3, 5.2),
  ground: soil + '<path d="M14 30h.01M21 19h.01M47 18h.01M52 29h.01M43 32h.01M12 20h.01M21 33h.01M54 21h.01" stroke-width="2" stroke-opacity=".6"/>' + cab(32, 23.5, 7.4),
  surface:
    '<path d="M10 5H60L54 22H4Z" fill="currentColor" fill-opacity=".1"/><path d="M26.7 5L20.7 22M43.3 5L37.3 22M7 13.500H57" stroke-opacity=".5"/><path d="M4 22V25.500H54L60 8.500V5M54 22V25.5"/>' +
    `<path d="M4 30.500H52" stroke="${P}" stroke-width="2.6"/><path d="M4 35.500H52" stroke="${P}" stroke-opacity=".55" stroke-width="2.6"/><path d="M16 25.500V37.500M42 25.500V37.5"/>`,
};

export function layingIcon(id) {
  const k = Object.prototype.hasOwnProperty.call(ICONS, id) ? id : 'air';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 40" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICONS[k]}</svg>`;
}
