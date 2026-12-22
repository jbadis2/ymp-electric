/**
 * Pitch Calculator — live SVG diagrams.
 *
 * renderSection(): to-scale cross section of two consecutive rows with the
 *                  design sun ray, shadow zone, dimensions and angles, either
 *                  as the scene on screen or as the drawing of the printed sheet.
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
    if (tw > len(v) - 6 && overflow === 'beside') {
      const outward = mul(n, sgn);
      ang = Math.atan2(outward[1], outward[0]) / D2R;
      mid = add(mid, mul(outward, tw / 2 + 6));
    } else if (tw > len(v) - 6) {
      // Label wider than the dimension → place it just past one end of the line.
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
  // (a label that does not fit stands beside it, clear of the ground)
  cv.dim(S(d + a, k + h), S(d + a, k), -26, `h = ${fmt.m(h)}`, '', 'beside');
  // module length along row 2
  cv.dim(S(d, k), S(d + a, k + h), -18, `L = ${fmt.m(L)}`, 'muted');

  // angles at row 2
  const c2 = S(d, k);
  const hrefEnd = add(c2, [-Math.max(60, 0.35 * len(sub(toS(top1), c2))), 0]);
  cv.line(c2, hrefEnd, 'd-ref');
  cv.arc(c2, 44, 180 - alpha, 180, 'α', 'sun');
  // β: as far out as its letter needs to stand clear of the table
  const rBeta = Math.max(30, 16 / Math.sin(Math.max(beta, 1) * D2R / 2) - 12);
  cv.arc(c2, rBeta < 0.85 * len(sub(S(d + a, k + h), c2)) ? rBeta : 30, gamma, gamma + beta, 'β');
  if (gamma) {
    const o = toS(roofA);
    cv.arc(o, 46, 0, gamma, 'γ');
  }

  return cv.svg();
}

/* ── stage: the same section as the full scene of the page ────────────────
   Same world geometry and scale rules as the sheet above. The ground runs from
   edge to edge, the grid is metric, and the light is drawn at the exact α. */
const GRID_STEPS = [0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];

class Stage extends Canvas {
  /** Everything drawn by fn belongs to one quantity (a, c, d, h, L, alpha…). */
  group(key, fn) { this.raw(`<g class="d-q" data-k="${key}">`); fn(); this.raw('</g>'); }

  gradient(id, a, b, stops) {
    this.defs += `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${r1(a[0])}" y1="${r1(a[1])}" x2="${r1(b[0])}" y2="${r1(b[1])}">${stops}</linearGradient>`;
  }

  /**
   * Dimension between a and b, off pixels along the normal. The line opens for
   * its label; a label that does not fit goes past the end (`over`: -1 start,
   * 1 end) or beside the line, along `beside` (a unit vector).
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
    if (this.W < 560 && (beside || width(label) > l - 8)) label = label.split(' = ')[0];
    const tw = width(label);
    let ang = Math.atan2(t[1], t[0]) / D2R;
    if (ang > 90) ang -= 180;
    if (ang < -90) ang += 180;

    let mid = mul(add(qa, qb), 0.5);
    if (beside) {
      this.line(qa, qb, `d-dim ${cls}`);
      ang = Math.atan2(beside[1], beside[0]) / D2R;
      mid = add(mid, mul(beside, tw / 2 + 3));
    } else if (tw > l - 14) {
      this.line(qa, qb, `d-dim ${cls}`);
      mid = add(over > 0 ? qb : qa, mul(t, over * (tw / 2 + 2)));
    } else {
      this.line(qa, sub(mid, mul(t, tw / 2)), `d-dim ${cls}`);
      this.line(add(mid, mul(t, tw / 2)), qb, `d-dim ${cls}`);
    }
    const tk = mul(norm(add(t, n)), 6);
    for (const q of [qa, qb]) this.line(sub(q, tk), add(q, tk), `d-tick ${cls}`);
    this.text(mid, label, `d-dimtext ${cls}`, ang);
  }

  /**
   * Angle at c from world angle a0 to a1: a tinted sector and its letter, moved
   * out along the bisector until it fits between the two sides. When it does
   * not fit within `reach`, it stands outside, next to side `out`.
   * room: half the height the letter needs, in pixels.
   */
  angle(c, a0, a1, letter, cls, { reach = Infinity, room = 13, out = a1, outSide = 1 } = {}) {
    const open = Math.abs(a1 - a0);
    if (open < 0.5) return;
    const at = (deg, r) => [c[0] + r * Math.cos(deg * D2R), c[1] - r * Math.sin(deg * D2R)];
    const need = Math.max(this.W < 560 ? 24 : 34, open >= 150 ? 0 : room / Math.sin((open / 2) * D2R));
    const fits = need + 12 <= reach;
    const lr = fits ? need : Math.min(reach * 0.55, 46);
    const r = fits ? Math.min(lr + 15, Math.max(reach - 6, lr + 8)) : lr + 10;
    const sweep = a1 > a0 ? 0 : 1;
    const big = open > 180 ? 1 : 0;
    const arc = `${pt(at(a0, r))}A${r1(r)},${r1(r)} 0 ${big} ${sweep} ${pt(at(a1, r))}`;
    this.path(`M${pt(c)}L${arc}Z`, `d-sector ${cls}`);
    this.path(`M${arc}`, `d-arc ${cls}`);
    const label = fits
      ? at((a0 + a1) / 2, lr)
      : add(at(out, lr), mul([-Math.sin(out * D2R), -Math.cos(out * D2R)], 17 * outSide));
    this.text(label, letter, `d-greek ${cls}`);
  }

  /** Module table from low to top: frame, glass and the joints between modules. */
  table(low, top, count) {
    const t = norm(sub(top, low));
    const n = [t[1], -t[0]];                         // towards the sky
    const at = (f, off) => add(add(low, mul(sub(top, low), f)), mul(n, off));
    this.poly([at(0, -3.5), at(1, -3.5), at(1, 3.5), at(0, 3.5)], 'd-module');
    this.line(at(0, 3.5), at(1, 3.5), 'd-glass');
    for (let i = 1; i < count; i++) this.line(at(i / count, -4), at(i / count, 4.5), 'd-joint');
  }
}

function sectionStage(W, H, mode, input, r, fmt) {
  const gamma = mode === 'pitched' ? input.gamma : 0;
  const g = gamma * D2R;
  const { base: a, height: h, gap: c, pitch: d, alpha, L, noShade } = r;
  const al = alpha * D2R;
  const k = Math.max(0.05, 0.07 * L);              // stand clearance (visual only, as on the sheet)
  const small = W < 560;

  const P = (u, v) => [u * Math.cos(g) - v * Math.sin(g), u * Math.sin(g) + v * Math.cos(g)];
  const toSun = [-Math.cos(al), Math.sin(al)];
  const top1 = P(a, k + h);

  /* fit: both rows fill the stage, with room for the ray and for the h label */
  const pad = small ? { l: 34, r: 16, t: 84, b: 118 } : { l: 84, r: 24, t: 92, b: 150 };
  const rows = [P(0, 0), P(0, k), top1, P(d, 0), P(d + a, 0), P(d + a, k + h)];
  const s0 = fit(rows, W, H, pad).s;
  const sun0 = add(top1, mul(toSun, (small ? 120 : 200) / s0));
  const upright = input.beta > 60;                  // steep tables: α and β need the space beside them
  const hOff = upright ? 62 : 28;
  const hEnd = P(d + a + (hOff + (small ? 14 : 104)) / s0, k + h / 2);   // end of the h label
  const box = [...rows, sun0, hEnd];
  const f = fit(box, W, H, pad);
  const drawn = Math.max(...box.map((p) => f.toS(p)[1]));
  const drop = (H - pad.b - drawn) * (gamma ? 0.6 : 1);   // the ground stands low, the sky takes the rest
  const toS = (p) => add(f.toS(p), [0, drop]);
  const S = (u, v) => toS(P(u, v));
  const s = f.s;

  const cv = new Stage(W, H);
  const along = [Math.cos(g), -Math.sin(g)];        // roof direction on screen
  const down = [Math.sin(g), Math.cos(g)];          // into the roof
  const o = S(0, 0);
  const roofY = (x) => o[1] - (x - o[0]) * Math.tan(g);

  /* metric grid */
  const step = GRID_STEPS.find((m) => m * s >= (small ? 34 : 52)) ?? 1000;
  let grid = '';
  for (let x = o[0] % (step * s); x < W; x += step * s) grid += `M${r1(x)},0V${H}`;
  for (let y = o[1] % (step * s); y < H; y += step * s) grid += `M0,${r1(y)}H${W}`;
  cv.path(grid, 'd-grid');

  /* light that reaches each row, bounded by rays at the exact angle α */
  const dir = [toSun[0], -toSun[1]];
  const far = W + H;
  [0, d].forEach((u, i) => {
    const lo = S(u, k), hi = S(u + a, k + h);
    const m = mul(add(lo, hi), 0.5);
    cv.gradient(`pcBeam${i}`, m, add(m, mul(dir, Math.min(0.75 * W, 900))), '<stop offset="0" class="d-beam-a"/><stop offset="1" class="d-beam-b"/>');
    cv.raw(`<polygon points="${[lo, hi, add(hi, mul(dir, far)), add(lo, mul(dir, far))].map(pt).join(' ')}" fill="url(#pcBeam${i})"/>`);
  });

  /* shadow behind row 1 */
  cv.poly([S(a, k + h), S(d, k), S(d, 0), S(a, 0)], 'd-shade');

  /* roof: solid body, hatch under the surface, heavy cut line */
  const y0 = roofY(0), y1 = roofY(W);
  const deep = Math.max(H, y0, y1) + 20;
  cv.poly([[0, y0], [W, y1], [W, deep], [0, deep]], 'd-body');
  let hatch = '';
  const run = W / Math.cos(g);
  for (let q = -4; q < run + 8; q += 9) {
    const p = add([0, y0], mul(along, q));
    hatch += `M${pt(p)}L${pt(add(p, add(mul(along, -8), mul(down, 9))))}`;
  }
  cv.path(hatch, 'd-hatch');
  cv.line([0, y0], [W, y1], 'd-ground');

  /* stands and module tables */
  for (const u of [0, d]) {
    cv.line(S(u - 0.04 * L, 0), S(u + a + 0.04 * L, 0), 'd-rail');
    cv.line(S(u, 0), S(u, k), 'd-struct');
    cv.line(S(u + a * 0.92, 0), S(u + a * 0.92, k + h * 0.92), 'd-struct');
  }

  /* angles, under the tables and the ray */
  const low2 = S(d, k), hi1 = S(a, k + h);
  const span = len(sub(hi1, low2));
  const side = Math.max(56, Math.min(130, 0.5 * L * s));
  cv.group('beta', () => {
    cv.line(low2, add(low2, mul(along, side)), 'd-ref');
    cv.angle(low2, gamma, gamma + input.beta, 'β', '', { reach: (small ? 0.95 : 0.8) * L * s, room: small ? 7 : 13 });
  });
  cv.group('alpha', () => {
    cv.line(low2, add(low2, [-Math.max(56, Math.min(130, span)), 0]), 'd-ref');
    cv.angle(low2, 180 - alpha, 180, 'α', 'sun', { reach: noShade ? 60 : span, room: small ? 6 : 8, out: 180 - alpha, outSide: -1 });
  });
  if (gamma) {
    const x = Math.max(12, o[0] - 150);              // on the free roof before row 1
    const reach = Math.max(58, Math.min(130, o[0] - x));
    const at = [x, roofY(x)];
    cv.group('gamma', () => {
      cv.line(at, add(at, [reach, 0]), 'd-ref');
      cv.angle(at, 0, gamma, 'γ', '', { reach, room: 15, out: 0, outSide: -1 });
    });
  }

  for (const u of [0, d]) cv.table(S(u, k), S(u + a, k + h), input.stack);

  /* the design ray: from the sun, past the top of row 1, to the foot of row 2 */
  const room = Math.min(
    (hi1[0] - (small ? 34 : 64)) / Math.max(-dir[0], 1e-6),
    (hi1[1] - (small ? 78 : 88)) / Math.max(-dir[1], 1e-6),
  );
  const sun = add(hi1, mul(dir, Math.max(room, 60)));
  const end = noShade ? hi1 : low2;
  cv.gradient('rayGrad', sun, end, '<stop offset="0" class="d-ray-a"/><stop offset="1" class="d-ray-b"/>');
  cv.line(add(sun, mul(dir, -26)), end, 'd-ray');
  for (const p of noShade ? [hi1] : [hi1, low2]) cv.circle(p, 4, 'd-node');
  cv.circle(sun, small ? 60 : 96, 'd-sun-glow');
  cv.circle(sun, 22, 'd-sun-ring');
  cv.circle(sun, 13, 'd-sun');

  /* dimensions: along the roof below it, module length and height above it */
  const [near, deepRow] = small ? [36, 68] : [44, 84];
  cv.group('a', () => cv.measure(S(0, 0), S(a, 0), near, `a = ${fmt.m(a)}`, '', { over: -1 }));
  cv.group('c', () => cv.measure(S(a, 0), S(d, 0), near, `c = ${fmt.m(c)}`, 'accent'));
  cv.group('d', () => cv.measure(S(0, 0), S(d, 0), deepRow, `d = ${fmt.m(d)}`, 'strong'));
  cv.group('L', () => cv.measure(S(d, k), S(d + a, k + h), upright ? -58 : -30, `L = ${fmt.m(L)}`));
  cv.group('h', () => cv.measure(S(d + a, k + h), S(d + a, k), -hOff, `h = ${fmt.m(h)}`, '', { beside: along }));

  /* scale bar, as on the map of PV Layout */
  const bar = step * s;
  cv.path(`M16,${H - 22}v6h${r1(bar)}v-6`, 'd-scale');
  cv.text([16 + bar + 9, H - 18], fmt.len(step), 'd-scaletext', 0, 'start');

  return cv.svg();
}

/**
 * Draw the section into el. On screen it fills the box of el; for the printed
 * sheet it keeps the sheet drawing, at the width it has always had on a desktop.
 */
const SHEET_W = 790;
export function renderSection(el, mode, input, result, fmt, { sheet = false } = {}) {
  el.innerHTML = sheet
    ? sectionRoof(SHEET_W, mode, input, result, fmt)
    : sectionStage(Math.max(el.clientWidth, 280), Math.max(el.clientHeight, 260), mode, input, result, fmt);
}
