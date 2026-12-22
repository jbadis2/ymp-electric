/**
 * Pitch Calculator — live SVG section.
 *
 * renderSection(): exact cross section of two consecutive rows in front, with
 *                  the rows, the roof and the shadow running back from it in
 *                  oblique projection, the design ray, dimensions and angles.
 *
 * World coordinates are metres with y pointing up; everything in the section
 * plane is converted to screen pixels by one uniform "fit" transform, so it is
 * always to scale. The depth is a picture only: it is a fixed screen vector, so
 * lengths and angles on the back edges equal those of the section.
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
class Canvas {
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

/* ── one row: its stand in the section plane ──────────────────────────── */
function drawStand(cv, S, u, { a, h, k, s, L }, flat) {
  const block = clamp(0.4 * k * s, 2, 11) / s;               // footing under each leg
  const w = clamp(0.035 * L * s, 4, 15) / s;
  const front = u + 0.03 * a, rear = u + 0.9 * a;
  if (flat) cv.line(S(u - 0.02 * a, block), S(u + 0.97 * a, block), 'd-rail');
  cv.line(S(front, 0), S(front, k + 0.03 * h), 'd-leg');
  cv.line(S(rear, 0), S(rear, k + 0.9 * h), 'd-leg');
  if (h * s > 46) cv.line(S(u + 0.6 * a, block), S(rear, k + 0.5 * h), 'd-brace');
  for (const x of [front, rear]) cv.poly([S(x - w, 0), S(x + w, 0), S(x + w, block), S(x - w, block)], 'd-foot');
}

/* ── the table of modules, running back along v from its cut edge ─────── */
function drawTable(cv, low, top, count, v, id) {
  const t = norm(sub(top, low));
  const n = [t[1], -t[0]];                                   // towards the sky
  const L = len(sub(top, low));
  const T = clamp(L * 0.02, 3.5, 8);                          // thickness of the frame
  const at = (f, z = 0, off = 0) => add(add(mix(low, top, f), mul(n, off)), mul(v, z));
  /* the glass, running back: modules, cells and the light on it */
  cv.gradient(`${id}g`, at(0), at(1, 1), [0, 'd-glass-a'], [0.55, 'd-glass-b'], [1, 'd-glass-c']);
  cv.poly([at(0), at(1), at(1, 1), at(0, 1)], 'd-glass', `${id}g`);
  const across = 3;
  if (L / count > 34) {
    let cells = '';
    const rows = count > 2 ? 4 : 6, cols = 4;
    for (let i = 0; i < count; i++) for (let q = 1; q < rows; q++) cells += `M${pt(at((i + q / rows) / count))}L${pt(at((i + q / rows) / count, 1))}`;
    for (let j = 0; j < across; j++) for (let q = 1; q < cols; q++) cells += `M${pt(at(0, (j + q / cols) / across))}L${pt(at(1, (j + q / cols) / across))}`;
    cv.path(cells, 'd-cells');
  }
  cv.gradient(`${id}s`, at(0.35, 0.5), at(0.75, 0.6), [0, 'd-shine-0'], [0.5, 'd-shine-1'], [1, 'd-shine-0']);
  cv.poly([at(0.42), at(0.62), at(0.78, 1), at(0.58, 1)], 'd-shine', `${id}s`);
  let frames = '';
  for (let i = 1; i < count; i++) frames += `M${pt(at(i / count))}L${pt(at(i / count, 1))}`;
  for (let j = 1; j < across; j++) frames += `M${pt(at(0, j / across))}L${pt(at(1, j / across))}`;
  cv.path(frames, 'd-frames');
  cv.poly([at(0), at(1), at(1, 1), at(0, 1)], 'd-outline');
  /* the cut: purlins, frame and glass of each module */
  const gap = count > 1 ? 1.6 / L : 0;
  for (let i = 0; i < count; i++) {
    const f0 = i / count + (i ? gap : 0), f1 = (i + 1) / count - (i < count - 1 ? gap : 0);
    if (L / count > 26) {
      for (const q of [0.22, 0.78]) {
        const f = (i + q) / count, w = 3.4 / L;
        cv.poly([at(f - w, 0, -T), at(f + w, 0, -T), at(f + w, 0, -T - 6), at(f - w, 0, -T - 6)], 'd-purlin');
      }
    }
    cv.poly([at(f0, 0, -T), at(f1, 0, -T), at(f1), at(f0)], 'd-frame');
    cv.line(at(f0, 0, 0.6), at(f1, 0, 0.6), 'd-edge');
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

  /* fit: both rows, a ray of a readable length, the depth and the labels */
  const pad = small ? { l: 30, r: 14, t: gamma ? 56 : 78, b: gamma ? 96 : 112 } : { l: 84, r: 24, t: gamma ? 40 : 84, b: gamma ? 108 : 146 };
  if (sheet) { pad.t = 26; pad.b = 122; }           // the title stands above the drawing there
  const rows = [P(0, 0), P(0, k), top1, P(d, 0), P(d + a, 0), P(d + a, k + h)];
  const s0 = fit(rows, W, H, pad).s;
  const depthAngle = clamp(gamma + beta + 34, 64, 140) * D2R;
  const depthLen = clamp(0.36 * L * s0, 14, small ? 56 : Math.min(150, (gamma ? 0.2 : 0.26) * H));
  const back = mul([Math.cos(depthAngle), Math.sin(depthAngle)], depthLen);   // y up
  /* β sits between table and roof line, clear of the brace and the rear leg; where that is too narrow, past the top end */
  const betaRoom = small ? 11 : 17;
  const betaFits = (scale) => betaRoom / Math.sin(Math.max(beta, 0.5) * D2R / 2) + 15 <= 0.6 * L * scale;
  const boxFor = (hOff, px) => [
    ...rows,
    [P(d, -(small ? 84 : 100) / px)[0], P(d, 0)[1]],                          // the dimensions stand off a steep roof sideways
    add(top1, mul(toSun, (small ? 120 : 200) / px)),
    P(d + a + (hOff + (small ? 14 : 104)) / px, k + h / 2),                   // end of the h label
    add(add(P(d + a, k + h), mul(back, 1 / px)), mul([-Math.sin(g + beta * D2R), Math.cos(g + beta * D2R)], 34 / px)),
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
  const drop = f.slack * (gamma ? 0.55 : 1);        // the roof stands low, the sky takes the rest
  const toS = (p) => add(f.toS(p), [0, drop]);
  const S = (u, w) => toS(P(u, w));
  const v = [back[0], -back[1]];
  const row = { a, h, k, s, L };

  const along = [Math.cos(g), -Math.sin(g)];        // roof direction on screen
  const down = [Math.sin(g), Math.cos(g)];          // into the roof
  const o = S(0, 0);
  const roofY = (x) => o[1] - (x - o[0]) * Math.tan(g);
  const edgeL = [0, roofY(0)], edgeR = [W, roofY(W)];

  const hi1 = S(a, k + h), low2 = S(d, k);
  const dir = [toSun[0], -toSun[1]];
  const room = Math.min(
    (hi1[0] - (small ? 30 : 64)) / Math.max(-dir[0], 1e-6),
    (hi1[1] - (sheet ? 40 : small ? 74 : 84)) / Math.max(-dir[1], 1e-6),
  );
  const sun = add(hi1, mul(dir, Math.max(room, 60)));

  /* sky: tone, then the light around the sun */
  cv.gradient('pcSky', [0, 0], [0, H], [0, 'd-sky-a'], [1, 'd-sky-b']);
  cv.poly([[0, 0], [W, 0], [W, H], [0, H]], 'd-sky', 'pcSky');
  cv.glow('pcAir', sun, Math.max(0.62 * W, 260), [0, 'd-air-a'], [0.35, 'd-air-b'], [1, 'd-air-c']);
  cv.poly([[0, 0], [W, 0], [W, H], [0, H]], 'd-air', 'pcAir');

  /* light that reaches row 2, bounded below by the design ray */
  const far = W + H;
  const lit = [low2, S(d + a, k + h)];
  const m = mix(...lit, 0.5);
  cv.gradient('pcBeam', m, add(m, mul(dir, Math.min(0.8 * W, 900))), [0, 'd-beam-a'], [1, 'd-beam-b']);
  cv.poly([lit[0], lit[1], add(lit[1], mul(dir, far)), add(lit[0], mul(dir, far))], 'd-beam', 'pcBeam');

  /* roof: the surface running back, the shadows on it, the cut body */
  const reach = mul(v, 1.28);
  cv.gradient('pcTop', o, add(o, mul(down, reach[0] * down[0] + reach[1] * down[1])), [0, 'd-top-a'], [1, 'd-top-b']);
  const shift = mul(along, W);                    // wide enough for any depth vector
  cv.poly([sub(edgeL, shift), add(edgeR, shift), add(add(edgeR, shift), reach), add(sub(edgeL, shift), reach)], 'd-top', 'pcTop');
  const step = GRID_STEPS.find((q) => q * s >= (small ? 34 : 52)) ?? 1000;      // metric joints, as on the scale bar
  const joint = mul(along, step * s);
  const first = -Math.ceil((o[0] + W) / joint[0]), last = Math.ceil((2 * W - o[0]) / joint[0]);
  let joints = '';
  if (last - first < 400) for (let i = first; i <= last; i++) joints += `M${pt(add(o, mul(joint, i)))}L${pt(add(add(o, mul(joint, i)), reach))}`;
  for (const z of [0.33, 0.66]) joints += `M${pt(add(sub(edgeL, shift), mul(reach, z)))}L${pt(add(add(edgeR, shift), mul(reach, z)))}`;
  cv.path(joints, 'd-joints');
  cv.line(add(sub(edgeL, shift), reach), add(add(edgeR, shift), reach), 'd-far');
  const strip = (u0, u1, cls, fill) => cv.poly([S(u0, 0), S(u1, 0), add(S(u1, 0), v), add(S(u0, 0), v)], cls, fill);
  strip(0, a, 'd-under');
  cv.gradient('pcNext', S(d + a, 0), S(d + a, 0).map((q, i) => q + along[i] * Math.min(0.9 * c * s + 20, 240)), [0, 'd-next-a'], [1, 'd-next-b']);
  strip(d, d + a + c, 'd-next', 'pcNext');
  if (!noShade) strip(a, d, 'd-shadow');
  const slab = small ? 7 : 11;
  const deep = Math.max(H, edgeL[1], edgeR[1]) + 40;
  cv.gradient('pcBody', o, add(o, mul(down, small ? 150 : 260)), [0, 'd-body-a'], [1, 'd-body-b']);
  cv.poly([edgeL, edgeR, [W, deep], [0, deep]], 'd-body', 'pcBody');
  const lower = mul([0, 1], slab / Math.cos(g));
  cv.poly([edgeL, edgeR, add(edgeR, lower), add(edgeL, lower)], 'd-slab');
  cv.line(add(edgeL, lower), add(edgeR, lower), 'd-slabline');

  /* row 1, then the shadow volume it leaves, then row 2 */
  drawStand(cv, S, 0, row, !gamma);
  drawTable(cv, S(0, k), hi1, stack, v, 'pcA');
  if (!noShade) {
    cv.gradient('pcShade', hi1, S(a, 0), [0, 'd-shade-a'], [1, 'd-shade-b']);
    cv.poly([hi1, low2, add(low2, v), add(hi1, v)], 'd-plane');
    cv.line(add(hi1, v), add(low2, v), 'd-planeline');
    cv.poly([hi1, low2, S(d, 0), S(a, 0)], 'd-shade', 'pcShade');
  }
  drawStand(cv, S, d, row, !gamma);
  drawTable(cv, low2, S(d + a, k + h), stack, v, 'pcB');
  cv.line(edgeL, edgeR, 'd-ground');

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
  cv.gradient('pcRay', sun, end, [0, 'd-ray-a'], [0.3, 'd-ray-b'], [1, 'd-ray-b']);
  cv.line(sun, end, 'd-raycase');
  cv.raw(`<line x1="${r1(sun[0])}" y1="${r1(sun[1])}" x2="${r1(end[0])}" y2="${r1(end[1])}" class="d-raycore" stroke="url(#pcRay)"/>`);
  cv.glow('pcSun', sun, small ? 46 : 78, [0, 'd-sun-a'], [0.16, 'd-sun-a'], [0.24, 'd-sun-b'], [1, 'd-sun-c']);
  cv.raw(`<circle cx="${r1(sun[0])}" cy="${r1(sun[1])}" r="${small ? 46 : 78}" fill="url(#pcSun)"/>`);
  for (const p of noShade ? [hi1] : [hi1, low2]) cv.circle(p, 4, 'd-node');

  /* dimensions: along the roof below it; length and height on the free side */
  const [near, second] = small ? [38, 70] : [48, 88];
  cv.group('a', () => cv.measure(S(0, 0), S(a, 0), near, `a = ${fmt.m(a)}`, '', { over: -1 }));
  cv.group('c', () => cv.measure(S(a, 0), S(d, 0), near, `c = ${fmt.m(c)}`, 'accent'));
  cv.group('d', () => cv.measure(S(0, 0), S(d, 0), second, `d = ${fmt.m(d)}`, 'strong'));
  cv.group('L', () => cv.measure(add(low2, v), add(S(d + a, k + h), v), -20, `L = ${fmt.m(L)}`));
  cv.group('h', () => cv.measure(S(d + a, k + h), S(d + a, k), -hOff, `h = ${fmt.m(h)}`, '', { beside: along }));

  /* scale bar, as on the map of PV Layout */
  const bar = step * s;
  const x0 = gamma ? W - 16 - bar : 16;             // on the free side of the roof
  cv.path(`M${r1(x0)},${H - 22}v6h${r1(bar)}v-6`, 'd-scale');
  cv.text([gamma ? x0 - 9 : x0 + bar + 9, H - 18], fmt.len(step), 'd-scaletext', 0, gamma ? 'end' : 'start');

  return cv.svg();
}

/** Draw the section into el. On screen it fills the box of el; the printed sheet has its own fixed box. */
export function renderSection(el, mode, input, result, fmt, { sheet = false } = {}) {
  const [W, H] = sheet
    ? [790, mode === 'pitched' ? 420 : 312]          // flat: the report stays on one page with its drawing
    : [Math.max(el.clientWidth, 280), Math.max(el.clientHeight, 260)];
  el.innerHTML = section(W, H, mode, input, result, fmt, sheet);
}
