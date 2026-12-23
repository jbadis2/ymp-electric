/**
 * Pitch Calculator — flat technical section, as SVG.
 *
 * renderSection(): exact cross section of two consecutive rows with the design
 *                  ray, dimensions and angles. It is the drawing of the printed
 *                  sheet, and of the page where the 3D view (view.js) cannot run.
 *
 * World coordinates are metres with y pointing up; everything is converted to
 * screen pixels by one uniform "fit" transform, so it is always to scale.
 * Texts and strokes are in screen pixels (the SVG is rendered 1:1 in its box).
 */

const NS = 'http://www.w3.org/2000/svg';
const D2R = Math.PI / 180;
const GRID_STEPS = [0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];

/* ── small vector helpers ─────────────────────────────────────────────── */
const add = (p, q) => [p[0] + q[0], p[1] + q[1]];
const sub = (p, q) => [p[0] - q[0], p[1] - q[1]];
const mul = (p, k) => [p[0] * k, p[1] * k];
const mix = (p, q, f) => add(p, mul(sub(q, p), f));
const len = (p) => Math.hypot(p[0], p[1]);
const norm = (p) => { const l = len(p) || 1; return [p[0] / l, p[1] / l]; };
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
const r1 = (n) => Math.round(n * 10) / 10;
const pt = (p) => `${r1(p[0])},${r1(p[1])}`;

/** Uniform fit of a world bounding box into a W×H box with pixel padding. */
function fit(points, W, H, pad) {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  const ww = Math.max(maxX - minX, 1e-6), wh = Math.max(maxY - minY, 1e-6);
  const aw = W - pad.l - pad.r, ah = H - pad.t - pad.b;
  const s = Math.min(aw / ww, ah / wh);
  const ox = pad.l + (aw - ww * s) / 2;
  return { s, slack: ah - wh * s, toS: (p) => [ox + (p[0] - minX) * s, pad.t + (maxY - p[1]) * s] };
}

/* ── drawing primitives (screen space) ───────────────────────────────── */
export class Canvas {
  constructor(W, H) { this.W = W; this.H = H; this.small = W < 560; this.parts = []; this.defs = ''; }
  raw(s) { this.parts.push(s); }
  line(a, b, cls) { this.raw(`<line x1="${r1(a[0])}" y1="${r1(a[1])}" x2="${r1(b[0])}" y2="${r1(b[1])}" class="${cls}"/>`); }
  poly(points, cls, fill = '') { this.raw(`<polygon points="${points.map(pt).join(' ')}" class="${cls}"${fill && ` fill="url(#${fill})"`}/>`); }
  path(d, cls) { this.raw(`<path d="${d}" class="${cls}"/>`); }
  circle(c, r, cls) { this.raw(`<circle cx="${r1(c[0])}" cy="${r1(c[1])}" r="${r1(r)}" class="${cls}"/>`); }
  text(p, s, cls, rot = 0, anchor = 'middle') {
    const tr = rot ? ` transform="rotate(${r1(rot)} ${r1(p[0])} ${r1(p[1])})"` : '';
    this.raw(`<text x="${r1(p[0])}" y="${r1(p[1])}" text-anchor="${anchor}" dominant-baseline="central" class="${cls}"${tr}>${s}</text>`);
  }

  /** Everything drawn by fn belongs to one quantity (a, c, d, h, L, alpha…). */
  group(key, fn) { this.raw(`<g class="d-q" data-k="${key}">`); fn(); this.raw('</g>'); }

  /** Linear gradient from a to b; stops: [offset, class]… */
  gradient(id, a, b, ...stops) {
    this.defs += `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${r1(a[0])}" y1="${r1(a[1])}" x2="${r1(b[0])}" y2="${r1(b[1])}">${stops.map(([o, c]) => `<stop offset="${o}" class="${c}"/>`).join('')}</linearGradient>`;
  }
  glow(id, c, r, ...stops) {
    this.defs += `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${r1(c[0])}" cy="${r1(c[1])}" r="${r1(r)}">${stops.map(([o, k]) => `<stop offset="${o}" class="${k}"/>`).join('')}</radialGradient>`;
  }

  /**
   * Dimension between a and b, off pixels along the normal. The line opens for
   * its label; a label that does not fit goes past the end (`over`: -1 start,
   * 1 end) or beside the line, along `beside` (a unit vector); without
   * room for that only its letter stays.
   */
  measure(a, b, off, label, cls = '', { over = 1, beside = null } = {}) {
    const v = sub(b, a);
    const l = len(v);
    if (l < 2) return;
    const t = norm(v);
    const n = [-t[1], t[0]];
    const sgn = Math.sign(off) || 1;
    const qa = add(a, mul(n, off)), qb = add(b, mul(n, off));
    this.line(add(a, mul(n, 6 * sgn)), add(qa, mul(n, 6 * sgn)), 'd-ext');
    this.line(add(b, mul(n, 6 * sgn)), add(qb, mul(n, 6 * sgn)), 'd-ext');

    const fs = cls.includes('strong') ? 16 : 13;
    const width = (s) => s.length * fs * 0.61 + 18;
    if (this.small && (beside || width(label) > l - 14)) label = label.split(' = ')[0];
    let tw = width(label);
    const beyond = (end) => add(end > 0 ? qb : qa, mul(t, end * (tw / 2 + 2)));
    let past = beyond(over);
    if (Math.abs(past[0] - this.W / 2) + Math.abs(t[0]) * tw / 2 > this.W / 2 - 4) past = beyond(-over);   // no room at this side
    if (!beside && tw > l - 14 && past[1] - Math.abs(t[1]) * tw / 2 < 10) {   // no room above: the letter, in the line
      label = label.split(' = ')[0];
      tw = width(label);
      past = beyond(over);
    }
    let ang = Math.atan2(t[1], t[0]) / D2R;
    if (ang > 90) ang -= 180;
    if (ang < -90) ang += 180;

    let mid = mix(qa, qb, 0.5);
    if (beside) {
      this.line(qa, qb, `d-dim ${cls}`);
      ang = Math.atan2(beside[1], beside[0]) / D2R;
      mid = add(mid, mul(beside, tw / 2 + 3));
    } else if (tw > l - 14) {
      this.line(qa, qb, `d-dim ${cls}`);
      mid = past;
    } else {
      this.line(qa, sub(mid, mul(t, tw / 2)), `d-dim ${cls}`);
      this.line(add(mid, mul(t, tw / 2)), qb, `d-dim ${cls}`);
    }
    const tk = mul(norm(add(t, n)), 5.5);
    for (const q of [qa, qb]) this.line(sub(q, tk), add(q, tk), `d-tick ${cls}`);
    this.text(mid, label, `d-dimtext ${cls}`, ang);
  }

  /**
   * Angle at c from world angle a0 to a1: a tinted sector and its letter, moved
   * out along the bisector until it fits between the two sides (room: half the
   * height the letter needs). When it does not fit within `reach`, the letter
   * stands at `aside`, an offset from c, and the arc has radius `out`.
   */
  angle(c, a0, a1, letter, cls, { reach = Infinity, room = 13, aside = [0, 0], out = 0 } = {}) {
    const open = Math.abs(a1 - a0);
    if (open < 0.5) { this.text(add(c, aside), letter, `d-greek ${cls}`); return; }
    const at = (deg, r) => [c[0] + r * Math.cos(deg * D2R), c[1] - r * Math.sin(deg * D2R)];
    const need = Math.max(this.small ? 24 : 34, open >= 150 ? 0 : room / Math.sin((open / 2) * D2R));
    const fits = need + 12 <= reach;
    const r = fits ? Math.min(need + 15, Math.max(reach - 4, need + 9)) : out || clamp(0.7 * reach, 18, 56);
    const arc = `${pt(at(a0, r))}A${r1(r)},${r1(r)} 0 0 ${a1 > a0 ? 0 : 1} ${pt(at(a1, r))}`;
    this.path(`M${pt(c)}L${arc}Z`, `d-sector ${cls}`);
    this.path(`M${arc}`, `d-arc ${cls}`);
    this.text(fits ? at((a0 + a1) / 2, need) : add(c, aside), letter, `d-greek ${cls}${fits ? ' in' : ''}`);
  }

  svg() {
    return `<svg xmlns="${NS}" viewBox="0 0 ${this.W} ${this.H}" width="${this.W}" height="${this.H}" aria-hidden="true" focusable="false"><defs>${this.defs}</defs>
${this.parts.join('\n')}
</svg>`;
  }
}

/* ── one row: modules with their frames, two purlins each, legs ────────── */
function drawRow(cv, S, u, { a, h, k, s, L }, count) {
  const low = S(u, k), top = S(u + a, k + h);
  const t = norm(sub(top, low)), n = [-t[1], t[0]];           // n: into the table, away from the sky
  const at = (f, off = 0) => add(mix(low, top, f), mul(n, off));
  const T = clamp(L * s * 0.022, 3, 6), px = L * s;
  const base = mul(norm(sub(S(1, 0), S(0, 0))), 5);
  for (const f of [0.1, 0.88]) {
    const foot = S(u + (f > 0.5 ? Math.max(f * a, 0.42 * h) : f * a), 0);
    cv.line(foot, at(f, T), 'd-leg');
    cv.line(sub(foot, base), add(foot, base), 'd-leg');
  }
  const gap = count > 1 ? 1.5 / px : 0;
  for (let i = 0; i < count; i++) {
    const f0 = i / count + (i ? gap : 0), f1 = (i + 1) / count - (i < count - 1 ? gap : 0);
    if (px / count > 26) for (const q of [0.22, 0.78]) {
      const f = (i + q) / count, w = 3 / px;
      cv.poly([at(f - w, T), at(f + w, T), at(f + w, T + 5), at(f - w, T + 5)], 'd-purlin');
    }
    cv.poly([at(f0), at(f1), at(f1, T), at(f0, T)], 'd-module');
  }
}

/* ── the section (flat + pitched) ─────────────────────────────────────── */
function section(W, H, mode, input, r, fmt, sheet) {
  const gamma = mode === 'pitched' ? input.gamma : 0;
  const { beta, stack } = input;
  const g = gamma * D2R;
  const { base: a, height: h, gap: c, pitch: d, alpha, L, noShade } = r;
  const al = alpha * D2R;
  const k = Math.max(0.05, 0.07 * L);              // stand clearance above the roof (visual only)
  const cv = new Canvas(W, H);
  const { small } = cv;

  // roof frame (u along roof, v normal) → world
  const P = (u, w) => [u * Math.cos(g) - w * Math.sin(g), u * Math.sin(g) + w * Math.cos(g)];
  const toSun = [-Math.cos(al), Math.sin(al)];
  const top1 = P(a, k + h);

  /* fit: both rows, a ray of a readable length and the labels */
  const pad = small ? { l: 30, r: 14, t: 56, b: gamma ? 96 : 112 } : { l: 84, r: 24, t: sheet ? 26 : 48, b: gamma && !sheet ? 108 : 122 };
  const rows = [P(0, 0), P(0, k), top1, P(d, 0), P(d + a, 0), P(d + a, k + h)];
  /* β sits between table and roof line, clear of the rear leg; where that is too narrow, past the top end */
  const betaRoom = small ? 11 : 17;
  const betaFits = (scale) => betaRoom / Math.sin(Math.max(beta, 0.5) * D2R / 2) + 15 <= 0.6 * L * scale;
  const boxFor = (hOff, px) => [
    ...rows,
    [P(d, -(small ? 84 : 100) / px)[0], P(d, 0)[1]],                          // the dimensions stand off a steep roof sideways
    add(top1, mul(toSun, (small ? 90 : 130) / px)),
    P(d + a + (hOff + (small ? 14 : 104)) / px, k + h / 2),                   // end of the h label
    add(P(d + a, k + h), mul([-Math.sin(g + beta * D2R), Math.cos(g + beta * D2R)], 34 / px)),
  ];
  const wide = beta > 60 ? 62 : 46;
  const settle = (hOff) => {                        // labels are in pixels, the box in metres
    let q = fit(rows, W, H, pad);
    for (let i = 0; i < 4; i++) q = fit(boxFor(hOff, q.s), W, H, pad);
    return q;
  };
  const inside = betaFits(settle(wide).s);
  const hOff = inside && beta <= 60 ? 28 : wide;
  const f = settle(hOff);
  const s = f.s;
  const drop = f.slack * 0.5;
  const toS = (p) => add(f.toS(p), [0, drop]);
  const S = (u, w) => toS(P(u, w));
  const row = { a, h, k, s, L };
  const along = [Math.cos(g), -Math.sin(g)];        // roof direction on screen
  const o = S(0, 0);
  const roofY = (x) => o[1] - (x - o[0]) * Math.tan(g);
  const edgeL = [0, roofY(0)], edgeR = [W, roofY(W)];

  const hi1 = S(a, k + h), low2 = S(d, k);
  const dir = [toSun[0], -toSun[1]];
  const room = Math.min(
    (hi1[0] - 24) / Math.max(-dir[0], 1e-6),
    (hi1[1] - (sheet ? 20 : 64)) / Math.max(-dir[1], 1e-6),
  );
  const sun = add(hi1, mul(dir, Math.max(room, 40)));

  /* the shadow behind row 1, the roof with its hatching */
  if (!noShade) cv.poly([hi1, low2, S(d, 0), S(a, 0)], 'd-shade');
  let hatch = '';
  const size = 9, lean = add(mul(along, -size), [size * Math.sin(g), size * Math.cos(g)]);
  for (let q = 0; q <= W / along[0]; q += 12) { const p = add(edgeL, mul(along, q)); hatch += `M${pt(p)}L${pt(add(p, lean))}`; }
  cv.path(hatch, 'd-hatch');
  cv.line(edgeL, edgeR, 'd-ground');
  drawRow(cv, S, 0, row, stack);
  drawRow(cv, S, d, row, stack);

  /* angles */
  const span = len(sub(hi1, low2));
  const px = L * s;
  cv.group('beta', () => {
    cv.line(low2, add(low2, mul(along, inside ? clamp(0.62 * px, 30, 260) : px + 26)), 'd-ref');
    cv.angle(low2, gamma, gamma + beta, 'β', '', {
      reach: inside ? Infinity : 0, room: betaRoom, out: Math.max(20, 0.93 * px),
      aside: mul([Math.cos(g + beta * D2R / 2), -Math.sin(g + beta * D2R / 2)], px + 17),
    });
  });
  cv.group('alpha', () => {
    cv.line(low2, add(low2, [-clamp(span, 40, 130), 0]), 'd-ref');
    cv.angle(low2, 180 - alpha, 180, 'α', 'sun', {
      reach: Math.max(span, small ? 50 : 84), room: small ? 6 : 8,
      aside: add(mul(dir, Math.min(0.6 * span, 44)), [2, -15]),
    });
  });
  if (gamma) {
    const x = Math.max(12, o[0] - 150, o[0] - (H - 26 - o[1]) / Math.tan(g));   // on the free roof before row 1
    const reach = clamp(o[0] - x, 58, 130);
    const at = [x, roofY(x)];
    cv.group('gamma', () => {
      cv.line(at, add(at, [reach, 0]), 'd-ref');
      cv.angle(at, 0, gamma, 'γ', '', { reach, room: small ? 13 : 17, aside: [34, 14] });
    });
  }

  /* the design ray: from the sun, past the top of row 1, to the foot of row 2 */
  const end = noShade ? hi1 : low2;
  cv.line(sun, end, 'd-raycore');
  cv.circle(sun, 9, 'd-sun');
  for (const p of noShade ? [hi1] : [hi1, low2]) cv.circle(p, 3.5, 'd-node');

  /* dimensions: along the roof below it; length and height on the free side */
  const [near, second] = small ? [38, 70] : [48, 88];
  cv.group('a', () => cv.measure(S(0, 0), S(a, 0), near, `a = ${fmt.m(a)}`, '', { over: -1 }));
  cv.group('c', () => cv.measure(S(a, 0), S(d, 0), near, `c = ${fmt.m(c)}`, 'accent'));
  cv.group('d', () => cv.measure(S(0, 0), S(d, 0), second, `d = ${fmt.m(d)}`, 'strong'));
  cv.group('L', () => cv.measure(low2, S(d + a, k + h), -20, `L = ${fmt.m(L)}`));
  cv.group('h', () => cv.measure(S(d + a, k + h), S(d + a, k), -hOff, `h = ${fmt.m(h)}`, '', { beside: along }));

  const step = GRID_STEPS.find((q) => q * s >= (small ? 34 : 52)) ?? 1000;
  const bar = step * s;
  const x0 = gamma ? W - 16 - bar : 16;             // on the free side of the roof
  const y0 = H - (gamma && !small && !sheet ? 60 : 22);                        // on the page the title stands in that corner
  cv.path(`M${r1(x0)},${r1(y0)}v6h${r1(bar)}v-6`, 'd-scale');
  cv.text([gamma ? x0 - 9 : x0 + bar + 9, y0 + 4], fmt.len(step), 'd-scaletext', 0, gamma ? 'end' : 'start');
  return cv.svg();
}

/** Draw the section into el. On screen it fills the box of el; the printed sheet has its own fixed box. */
export function renderSection(el, mode, input, result, fmt, { sheet = false } = {}) {
  const [W, H] = sheet
    ? [790, mode === 'pitched' ? 420 : 312]          // flat: the report stays on one page with its drawing
    : [Math.max(el.clientWidth, 280), Math.max(el.clientHeight, 260)];
  el.innerHTML = section(W, H, mode, input, result, fmt, sheet);
}
