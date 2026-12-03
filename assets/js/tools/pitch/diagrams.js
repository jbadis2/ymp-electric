/**
 * Pitch Calculator — live SVG diagrams.
 *
 * renderSection(): to-scale cross section of two consecutive rows with the
 *                  design sun ray, shadow zone, dimensions and angles.
 *
 * World coordinates are metres with y pointing up; everything is converted to
 * screen pixels by a uniform "fit" transform, so the drawing is always to scale.
 * Texts and strokes are in screen pixels (the SVG is rendered 1:1 in its box).
 */

const NS = 'http://www.w3.org/2000/svg';
const D2R = Math.PI / 180;

/* ── small vector helpers ─────────────────────────────────────────────── */
const add = (p, q) => [p[0] + q[0], p[1] + q[1]];
const sub = (p, q) => [p[0] - q[0], p[1] - q[1]];
const mul = (p, k) => [p[0] * k, p[1] * k];
const len = (p) => Math.hypot(p[0], p[1]);
const norm = (p) => { const l = len(p) || 1; return [p[0] / l, p[1] / l]; };
const r1 = (n) => Math.round(n * 10) / 10;
const pt = (p) => `${r1(p[0])},${r1(p[1])}`;

/** Height (px) that makes the world bbox fill width W, clamped to [minH, maxH]. */
function autoHeight(points, W, pad, minH, maxH) {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const ww = Math.max(Math.max(...xs) - Math.min(...xs), 1e-6);
  const wh = Math.max(Math.max(...ys) - Math.min(...ys), 1e-6);
  const h = ((W - pad.l - pad.r) * wh) / ww + pad.t + pad.b;
  return Math.round(Math.min(Math.max(h, minH), maxH));
}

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
  const oy = pad.t + (ah - wh * s) / 2;
  const toS = (p) => [ox + (p[0] - minX) * s, oy + (maxY - p[1]) * s];
  return { s, toS };
}

/* ── drawing primitives (screen space) ───────────────────────────────── */
class Canvas {
  constructor(W, H) { this.W = W; this.H = H; this.parts = []; this.defs = ''; }
  raw(s) { this.parts.push(s); }
  line(a, b, cls) { this.raw(`<line x1="${r1(a[0])}" y1="${r1(a[1])}" x2="${r1(b[0])}" y2="${r1(b[1])}" class="${cls}"/>`); }
  poly(points, cls) { this.raw(`<polygon points="${points.map(pt).join(' ')}" class="${cls}"/>`); }
  path(d, cls) { this.raw(`<path d="${d}" class="${cls}"/>`); }
  circle(c, r, cls) { this.raw(`<circle cx="${r1(c[0])}" cy="${r1(c[1])}" r="${r1(r)}" class="${cls}"/>`); }
  text(p, s, cls, rot = 0, anchor = 'middle') {
    const tr = rot ? ` transform="rotate(${r1(rot)} ${r1(p[0])} ${r1(p[1])})"` : '';
    this.raw(`<text x="${r1(p[0])}" y="${r1(p[1])}" text-anchor="${anchor}" dominant-baseline="central" class="${cls}"${tr}>${s}</text>`);
  }

  /** Hatched ground / wall along a→b; side = +1 hatches on the screen-normal side. */
  hatch(a, b, side = 1, step = 13, size = 9) {
    const t = norm(sub(b, a));
    const n = mul([-t[1], t[0]], side);
    const L = len(sub(b, a));
    const diag = norm(add(n, mul(t, -0.9)));
    this.line(a, b, 'd-ground');
    let d = '';
    for (let x = step / 2; x < L; x += step) {
      const p = add(a, mul(t, x));
      const q = add(p, mul(diag, size));
      d += `M${pt(p)}L${pt(q)}`;
    }
    this.path(d, 'd-hatch');
  }

  /**
   * Dimension line between screen points a, b, offset (px) along the normal
   * n = rotate90(t). Text sits on the line with a halo.
   */
  dim(a, b, off, label, cls = '', overflow = 'end') {
    const v = sub(b, a);
    if (len(v) < 2) return;
    const t = norm(v);
    const n = [-t[1], t[0]];
    const qa = add(a, mul(n, off));
    const qb = add(b, mul(n, off));
    const sgn = Math.sign(off) || 1;
    // extension lines
    this.line(add(a, mul(n, 3 * sgn)), add(qa, mul(n, 5 * sgn)), 'd-ext');
    this.line(add(b, mul(n, 3 * sgn)), add(qb, mul(n, 5 * sgn)), 'd-ext');
    // dimension line + architectural ticks
    this.line(qa, qb, `d-dim ${cls}`);
    const tk = mul(norm(add(t, n)), 5);
    this.line(sub(qa, tk), add(qa, tk), `d-tick ${cls}`);
    this.line(sub(qb, tk), add(qb, tk), `d-tick ${cls}`);
    // label, kept upright
    let ang = Math.atan2(t[1], t[0]) / D2R;
    if (ang > 90) ang -= 180;
    if (ang < -90) ang += 180;
    const fs = cls.includes('strong') ? 13.5 : 12;
    const width = (s) => s.length * fs * 0.62 + 10;
    // On narrow screens (or when asked) fall back to the bare symbol, e.g. "c".
    if ((overflow === 'short' || this.W < 520) && width(label) > len(v) - 6) label = label.split(' = ')[0];
    const tw = width(label), th = fs + 6;
    let mid = mul(add(qa, qb), 0.5);
    // Label wider than the dimension → place it just past one end of the line.
    if (tw > len(v) - 6) {
      const dir = overflow === 'start' ? -1 : 1;
      const end = dir > 0 ? qb : qa;
      mid = add(end, mul(t, dir * (tw / 2 + 4)));
      this.line(qa, add(end, mul(t, dir * 4)), `d-dim ${cls}`);
    }
    this.raw(`<rect x="${r1(mid[0] - tw / 2)}" y="${r1(mid[1] - th / 2)}" width="${r1(tw)}" height="${r1(th)}" rx="4" class="d-label-bg" transform="rotate(${r1(ang)} ${r1(mid[0])} ${r1(mid[1])})"/>`);
    this.text(mid, label, `d-dimtext ${cls}`, ang);
  }

  /**
   * Angle arc around screen centre c from world angle a0 to a1 (degrees,
   * counter-clockwise, 0 = +x). Label placed at the bisector.
   */
  arc(c, r, a0, a1, label, cls = '') {
    if (Math.abs(a1 - a0) < 0.5) return;
    const P = (a) => [c[0] + r * Math.cos(a * D2R), c[1] - r * Math.sin(a * D2R)];
    const large = Math.abs(a1 - a0) > 180 ? 1 : 0;
    const sweep = a1 > a0 ? 0 : 1;
    this.path(`M${pt(P(a0))}A${r1(r)},${r1(r)} 0 ${large} ${sweep} ${pt(P(a1))}`, `d-arc ${cls}`);
    const m = (a0 + a1) / 2;
    const lr = r + 12;
    this.text([c[0] + lr * Math.cos(m * D2R), c[1] - lr * Math.sin(m * D2R)], label, `d-greek ${cls}`);
  }

  /** Sun ray from a (sun) to b: yellow at the sun, fading into the lime accent. */
  ray(a, b) {
    this.defs += `<linearGradient id="rayGrad" gradientUnits="userSpaceOnUse" x1="${r1(a[0])}" y1="${r1(a[1])}" x2="${r1(b[0])}" y2="${r1(b[1])}"><stop offset="0" class="d-ray-a"/><stop offset="1" class="d-ray-b"/></linearGradient>`;
    this.line(a, b, 'd-ray');
  }

  sun(c) {
    this.circle(c, 34, 'd-sun-glow');
    let d = '';
    for (let i = 0; i < 12; i++) {
      const a = (i * 30) * D2R;
      const p = [c[0] + 17 * Math.cos(a), c[1] + 17 * Math.sin(a)];
      const q = [c[0] + 24 * Math.cos(a), c[1] + 24 * Math.sin(a)];
      d += `M${pt(p)}L${pt(q)}`;
    }
    this.path(d, 'd-sun-rays');
    this.circle(c, 12, 'd-sun');
  }

  svg() {
    return `<svg xmlns="${NS}" viewBox="0 0 ${this.W} ${this.H}" width="${this.W}" height="${this.H}" aria-hidden="true" focusable="false">
<defs><radialGradient id="sunGlow"><stop offset="0" class="d-glow-in"/><stop offset="1" class="d-glow-out"/></radialGradient><radialGradient id="sunDisk" cx="0.38" cy="0.35" r="0.75"><stop offset="0" class="d-disk-in"/><stop offset="1" class="d-disk-out"/></radialGradient>${this.defs}</defs>
${this.parts.join('\n')}
</svg>`;
  }
}

/* ── panel row (screen) ───────────────────────────────────────────────── */
function drawPanel(cv, low, top) {
  cv.line(low, top, 'd-panel-back');
  cv.line(low, top, 'd-panel');
}

/* ── roof section (flat + pitched) ────────────────────────────────────── */
function sectionRoof(W, mode, input, r, fmt) {
  const gamma = mode === 'pitched' ? input.gamma : 0;
  const g = gamma * D2R;
  const { base: a, height: h, gap: c, pitch: d, alpha, L } = r;
  const beta = input.beta;
  const k = Math.max(0.05, 0.07 * L);              // stand clearance above the roof (visual only)

  // roof frame (u along roof, v normal) → world
  const P = (u, v) => [u * Math.cos(g) - v * Math.sin(g), u * Math.sin(g) + v * Math.cos(g)];

  const low1 = P(0, k), top1 = P(a, k + h);
  const low2 = P(d, k), top2 = P(d + a, k + h);
  const roofA = P(-0.25 * L - 0.15 * d, 0), roofB = P(d + a + 0.35 * L + 0.1 * d, 0);

  // sun along the ray beyond the top edge of row 1
  const al = alpha * D2R;
  const tSun = Math.max(0.55 * d, 0.9 * L);
  const sunW = add(top1, mul([-Math.cos(al), Math.sin(al)], tSun));

  const worldPts = [low1, top1, low2, top2, roofA, roofB, sunW, P(0, 0), P(d + a, 0)];
  if (gamma) worldPts.push([roofA[0], roofA[1]], [roofB[0], roofA[1]]);
  const pad = { l: 46, r: 64, t: 46, b: 92 };
  const H = autoHeight(worldPts, W, pad, Math.max(260, W * 0.36), W * 0.75);
  const { toS } = fit(worldPts, W, H, pad);
  const S = (u, v) => toS(P(u, v));

  const cv = new Canvas(W, H);

  // horizontal reference + γ for pitched roofs
  if (gamma) {
    const hA = toS(roofA), hB = toS([roofB[0], roofA[1]]);
    cv.line(hA, hB, 'd-ref');
    cv.hatch(hA, hB, 1, 15, 7);
  }

  // shadow zone on the roof behind row 1
  cv.poly([S(a, k + h), S(d, k), S(d, 0), S(a, 0)], 'd-shade');

  // roof / ground
  cv.hatch(toS(roofA), toS(roofB), 1);

  // stands + panels
  for (const u0 of [0, d]) {
    cv.line(S(u0 - 0.04 * L, 0), S(u0 + a + 0.04 * L, 0), 'd-rail');
    cv.line(S(u0, 0), S(u0, k), 'd-struct');
    cv.line(S(u0 + a * 0.92, 0), S(u0 + a * 0.92, k + h * 0.92), 'd-struct');
    drawPanel(cv, S(u0, k), S(u0 + a, k + h));
  }

  // sun ray
  const sunS = toS(sunW);
  cv.ray(sunS, S(d, k));
  cv.circle(S(a, k + h), 3.5, 'd-node');
  cv.circle(S(d, k), 3.5, 'd-node');
  cv.sun(sunS);

  // dimensions along the roof (below)
  cv.dim(S(0, 0), S(a, 0), 30, `a = ${fmt.m(a)}`, '', 'start');
  cv.dim(S(a, 0), S(d, 0), 30, `c = ${fmt.m(c)}`, 'accent');
  cv.dim(S(0, 0), S(d, 0), 62, `d = ${fmt.m(d)}`, 'strong');
  // height of row 2 (normal to the roof), on its right
  cv.dim(S(d + a, k + h), S(d + a, k), -26, `h = ${fmt.m(h)}`);
  // module length along row 2
  cv.dim(S(d, k), S(d + a, k + h), -18, `L = ${fmt.m(L)}`, 'muted');

  // angles at row 2
  const c2 = S(d, k);
  const hrefEnd = add(c2, [-Math.max(60, 0.35 * len(sub(toS(top1), c2))), 0]);
  cv.line(c2, hrefEnd, 'd-ref');
  cv.arc(c2, 44, 180 - alpha, 180, 'α', 'sun');
  cv.arc(c2, 30, gamma, gamma + beta, 'β');
  if (gamma) {
    const o = toS(roofA);
    cv.arc(o, 46, 0, gamma, 'γ');
  }

  return cv.svg();
}

/* ── facade section ───────────────────────────────────────────────────── */
function sectionFacade(W, input, r, fmt) {
  const { base: a, height: b, gap: c, pitch: d, alpha, L } = r;
  const beta = input.beta;
  const Y1 = d + b + Math.max(0.35 * d, 0.4 * L);   // top of row 1 on the wall
  const Y2 = Y1 - d;

  const out1 = [-a, Y1 - b], top1 = [0, Y1];
  const out2 = [-a, Y2 - b], top2 = [0, Y2];
  const al = alpha * D2R;
  const tSun = Math.max(0.45 * d, 0.8 * L);
  const sunW = add(out1, mul([-Math.cos(al), Math.sin(al)], tSun));
  const wallTop = [0, Math.max(Y1 + 0.2 * L, sunW[1] - 0.2 * L)];
  const groundL = [Math.min(-a - 0.4 * L, sunW[0] - 0.3 * L), 0];
  const groundR = [0.35 * L, 0];

  const pts = [out1, top1, out2, top2, sunW, wallTop, groundL, groundR];
  const pad = { l: 46, r: 120, t: 46, b: 56 };
  const H = autoHeight(pts, W, pad, Math.max(320, W * 0.5), Math.max(480, W * 0.8));
  const { toS } = fit(pts, W, H, pad);

  const cv = new Canvas(W, H);

  // shadow zone on the wall below row 1
  cv.poly([toS(out1), toS(top2), toS([0, Y1 - b])], 'd-shade');

  // ground + wall
  cv.hatch(toS(groundL), toS(groundR), 1);
  cv.hatch(toS([0, 0]), toS(wallTop), 1);

  // brackets + panels
  for (const [o, t] of [[out1, top1], [out2, top2]]) {
    cv.line(toS(t), toS([0, t[1] - b - 0.08 * L]), 'd-rail');
    cv.line(toS([o[0] * 0.82, t[1] - b * 0.82]), toS([0, t[1] - b - 0.08 * L]), 'd-struct');
    drawPanel(cv, toS(o), toS(t));
  }

  // sun ray
  const sunS = toS(sunW);
  cv.ray(sunS, toS(top2));
  cv.circle(toS(out1), 3.5, 'd-node');
  cv.circle(toS(top2), 3.5, 'd-node');
  cv.sun(sunS);

  // vertical dimensions right of the wall (downwards → negative offset = right)
  cv.dim(toS(top1), toS([0, Y1 - b]), -30, `b = ${fmt.m(b)}`, '', 'short');
  cv.dim(toS([0, Y1 - b]), toS(top2), -30, `c = ${fmt.m(c)}`, 'accent');
  cv.dim(toS(top1), toS(top2), -66, `d = ${fmt.m(d)}`, 'strong');
  // horizontal projection under row 2
  cv.dim(toS([-a, Y2 - b]), toS([0, Y2 - b]), 26, `a = ${fmt.m(a)}`);
  // angles at row 2's wall point
  const c2 = toS(top2);
  cv.line(c2, add(c2, [-70, 0]), 'd-ref');
  cv.arc(c2, 46, 180 - alpha, 180, 'α', 'sun');
  cv.arc(c2, 30, 180, 180 + beta, 'β');

  return cv.svg();
}

export function renderSection(el, mode, input, result, fmt) {
  const W = Math.round(Math.min(Math.max(el.clientWidth || 720, 320), 1100));
  el.innerHTML = mode === 'facade'
    ? sectionFacade(W, input, result, fmt)
    : sectionRoof(W, mode, input, result, fmt);
}
