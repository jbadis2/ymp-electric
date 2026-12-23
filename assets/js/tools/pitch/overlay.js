/**
 * Pitch Calculator — the dimensions over the 3D view, as SVG at screen size.
 * Every line starts from points of the model: a, c, d and γ lie on the cut face
 * of the ground, α, β and h in the section plane, L along the far edge of a row.
 */
import { Canvas } from './diagrams.js?v=__BUILD__';
import { axes, homeView } from './scene.js?v=__BUILD__';

const D2R = Math.PI / 180;
const add = (p, q) => p.map((v, i) => v + q[i]);
const sub = (p, q) => p.map((v, i) => v - q[i]);
const mul = (p, k) => p.map((v) => v * k);
const len = (p) => Math.hypot(...p);
const unit = (p) => mul(p, 1 / (len(p) || 1));
const mid = (p, q) => mul(add(p, q), 0.5);
const r2 = (v) => Math.round(v * 1000) / 1000;

const GAP = 52;                                       // largest distance of the h line from the last row, px

/**
 * The points of the dimensions outside the model that the camera has to show too.
 * scale: pixels per metre so far, for the parts that keep their size on the screen.
 */
export function overlayPoints(m, scale, small) {
  const b = m.beta * D2R, o = 0.14 * m.L;
  const right = axes(homeView(m.gamma), m.gamma).right;
  const h = [0, m.last + m.a + GAP / scale, m.k + m.h];
  return [
    h, add(h, mul(right, (small ? 30 : 116) / scale)),
    [m.width + o, m.last, m.k], [m.width + o, m.last + m.L * Math.cos(b), m.k + m.L * Math.sin(b)],
    [0, m.last + m.a, m.k + m.h], [0, 0, m.k + m.h],
  ];
}

export function drawOverlay(m, camera, fmt, turned) {
  const { W, H, project } = camera;
  const cv = new Canvas(W, H);
  const small = cv.small;
  const b = m.beta * D2R, cos = Math.cos(b), sin = Math.sin(b);
  const S = (u, v, x = 0) => project([x, u, v]);
  const scale = camera.scaleAt([0, m.d, m.k]);

  /** Text lying in the plane of the drawing: `along` and `down` are its two directions on the screen. */
  const text = (p, s, cls, along = [1, 0], down = [0, 1]) => {
    const a = unit(along), d = unit(down);
    cv.raw(`<text transform="matrix(${[...a, ...d, ...p].map(r2).join(' ')})" text-anchor="middle" dominant-baseline="central" class="${cls}">${s}</text>`);
  };
  const widthOf = (s, size) => s.length * size * 0.61;
  /** A label off the model, on a small plate of the background. */
  const plates = [];
  const plate = (p, s, cls, w, h) => {
    plates.push([p, w, h]);
    cv.raw(`<rect x="${r2(p[0] - w / 2)}" y="${r2(p[1] - h / 2)}" width="${r2(w)}" height="${h}" rx="6" class="v-tag"/>`);
    text(p, s, cls);
  };
  /** Beside p, right of it, or left where another plate is already there. */
  const tag = (p, s, dy = 0) => {
    const w = widthOf(s, 13) + 12;
    const at = (side) => [p[0] + side * (w / 2 + 9), Math.min(Math.max(p[1] + dy, 14), H - 14)];
    const free = ([x, y]) => plates.every(([q, qw, qh]) => Math.abs(q[0] - x) > (qw + w) / 2 + 3 || Math.abs(q[1] - y) > (qh + 20) / 2 + 3);
    plate(free(at(1)) ? at(1) : at(-1), s, 'v-text out', w, 20);
  };

  /* the design ray: over the top edge of row 1 to the lower edge of row 2 */
  const top = S(m.a, m.k + m.h), foot = S(m.d, m.k);
  const end = m.noShade ? top : foot;                 // no shadow: the ray only touches the edge of row 1
  const from = m.noShade ? [m.a, m.k + m.h] : [m.d, m.k];
  const ray = unit(sub(S(from[0] + 0.2 * m.L * m.sun[1], from[1] + 0.2 * m.L * m.sun[2]), end));
  const edge = small ? 26 : 44, head = small ? 84 : 44;
  const reach = Math.min(ray[0] < 0 ? (top[0] - edge) / -ray[0] : ray[0] > 0 ? (W - edge - top[0]) / ray[0] : Infinity,
    ray[1] < 0 ? (top[1] - head) / -ray[1] : Infinity);
  const sun = add(top, mul(ray, Math.max(reach, 30)));
  cv.glow('pcSun', sun, small ? 44 : 74, [0, 'v-sun-a'], [0.16, 'v-sun-a'], [0.2, 'v-sun-b'], [1, 'v-sun-c']);
  cv.gradient('pcRay', sun, end, [0, 'v-ray-a'], [0.45, 'v-ray-b'], [1, 'v-ray-b']);
  cv.raw(`<circle cx="${sun[0]}" cy="${sun[1]}" r="${small ? 44 : 74}" fill="url(#pcSun)"/>`);
  cv.line(sub(sun, mul(ray, 16)), end, 'v-case');
  cv.raw(`<line x1="${r2(sun[0])}" y1="${r2(sun[1])}" x2="${r2(end[0])}" y2="${r2(end[1])}" class="v-ray" stroke="url(#pcRay)"/>`);
  const nodes = () => { for (const p of m.noShade ? [top] : [top, foot]) cv.circle(p, small ? 3.2 : 4, 'v-node'); };
  if (turned) { nodes(); return cv.svg(); }

  /* a, c, d on the cut face */
  const row = small ? 21 : 27;
  const face = camera.scaleAt([m.near, m.length / 2, 0]);
  const onCut = (u, px) => S(u, -m.skin - px / face, m.near);
  const cut = (key, u0, u1, line, label, cls, over = 1) => cv.group(key, () => {
    const px = line * row - (small ? 3 : 4);
    const p = onCut(u0, px), q = onCut(u1, px), l = len(sub(q, p));
    if (l < 2) return;
    const along = unit(sub(q, p)), down = sub(onCut(u0, px + 40), p);
    const size = cls.includes('strong') ? 16 : 13;
    let w = widthOf(label, size) + 14;
    if (small && w > l) { label = label.split(' = ')[0]; w = widthOf(label, size) + 12; }
    if (w < l - 8) {
      const c = mid(p, q);
      cv.line(p, sub(c, mul(along, w / 2)), `v-dim ${cls}`);
      cv.line(add(c, mul(along, w / 2)), q, `v-dim ${cls}`);
      text(c, label, `v-text ${cls}`, along, down);
    } else {
      cv.line(p, q, `v-dim ${cls}`);
      if (over > 0 && q[0] + along[0] * w > W) over = -1;
      const c = add(over > 0 ? q : p, mul(along, over * (w / 2 + 2)));
      if (over > 0 && q[0] + along[0] * w > S(m.u1, -m.skin, m.near)[0]) {      // past the end of the ground: on a dark plate
        cv.raw(`<rect transform="matrix(${[...along, ...unit(down), ...c].map(r2).join(' ')})" x="${r2(-w / 2 + 3)}" y="-11" width="${r2(w - 6)}" height="22" rx="6" class="v-tag cut"/>`);
      }
      text(c, label, `v-text ${cls}`, along, down);
    }
    const tick = mul(unit(add(along, unit(down))), 5);
    for (const e of [p, q]) cv.line(sub(e, tick), add(e, tick), `v-tick ${cls}`);
  });
  const lead = (u, line) => {
    cv.line(S(u, m.k), S(u, 0), 'v-lead');
    cv.line(S(u, 0), S(u, 0, m.near), 'v-lead');
    cv.line(S(u, 0, m.near), onCut(u, line * row + 2), 'v-lead');
  };
  lead(0, 2); lead(m.d, 2);
  if (m.a > 0.02 * m.L) {
    cv.line(top, S(m.a, 0), 'v-lead');
    cv.line(S(m.a, 0), S(m.a, 0, m.near), 'v-lead');
    cv.line(S(m.a, 0, m.near), onCut(m.a, row + 2), 'v-lead');
  }
  cut('a', 0, m.a, 1, `a = ${fmt.m(m.a)}`, '', -1);
  cut('c', m.a, m.d, 1, `c = ${fmt.m(m.c)}`, 'accent');
  cut('d', 0, m.d, 2, `d = ${fmt.m(m.d)}`, 'strong');

  /* an angle in the section plane, from direction a0 to a1 (degrees from the roof) */
  const sector = (c, x, a0, a1, r) => {
    const n = Math.max(2, Math.ceil(Math.abs(a1 - a0) / 6));
    return Array.from({ length: n + 1 }, (_, i) => {
      const t = (a0 + (a1 - a0) * i / n) * D2R;
      return S(c[0] + r * Math.cos(t), c[1] + r * Math.sin(t), x);
    });
  };
  const angle = (c, x, a0, a1, r, letter, cls, at) => {
    const arc = sector(c, x, a0, a1, r);
    cv.poly([S(c[0], c[1], x), ...arc], `v-sector ${cls}`);
    cv.raw(`<polyline points="${arc.map((p) => p.map(r2).join(',')).join(' ')}" class="v-arc ${cls}"/>`);
    const t = (a0 + a1) / 2 * D2R;
    const p = at ?? S(c[0] + r * 0.68 * Math.cos(t), c[1] + r * 0.68 * Math.sin(t), x);
    if (cls.includes('out')) plate(p, letter, `v-greek ${cls}`, small ? 16 : 19, small ? 18 : 22);
    else text(p, letter, `v-greek ${cls}`);
  };

  /* β at the last row, past its top end when the wedge is too narrow for the letter */
  const o = m.last, room = (small ? 11 : 13) / Math.sin(Math.max(m.beta, 1) * D2R / 2) / scale;
  const wedge = room * 1.5 < 0.62 * m.L;
  let clear = small ? 16 : 24;
  cv.group('beta', () => {
    const r = wedge ? Math.max(room * 1.5, 30 / scale) : m.L * 1.04;
    cv.line(S(o, m.k), S(o + Math.max(r, wedge ? 0 : m.a) + 10 / scale, m.k), 'v-ref');
    const t = m.beta / 2 * D2R, out = r + 13 / scale;
    angle([o, m.k], 0, 0, m.beta, r, 'β', 'out', wedge ? undefined : S(o + out * Math.cos(t), m.k + out * Math.sin(t)));
    if (!wedge) clear += 28;
  });

  /* h behind the last row */
  cv.group('h', () => {
    const u = o + m.a + clear / scale;
    const p = S(u, m.k + m.h), q = S(u, m.k);
    if (len(sub(p, q)) < 2) return;
    cv.line(S(o + m.a + 5 / scale, m.k + m.h), add(p, unit(sub(p, S(u - 0.1, m.k + m.h))).map((v) => v * 5)), 'v-ext');
    cv.line(p, q, 'v-dim out');
    const across = unit(sub(S(u + 0.1, m.k), q)), tick = mul(unit(add(across, unit(sub(q, p)))), 5);
    for (const e of [p, q]) cv.line(sub(e, tick), add(e, tick), 'v-tick out');
    const label = small ? 'h' : `h = ${fmt.m(m.h)}`;
    tag(mid(p, q), label);
  });

  /* L along the far edge of the last row */
  cv.group('L', () => {
    const x = m.width + 0.14 * m.L;
    const p = S(o, m.k, x), q = S(o + m.L * cos, m.k + m.L * sin, x);
    for (const [s, e] of [[0, p], [m.L, q]]) cv.line(S(o + s * cos, m.k + s * sin, m.width + 0.02 * m.L), e, 'v-ext');
    cv.line(p, q, 'v-dim out');
    const along = unit(sub(q, p)), tick = mul(unit(add(along, unit(sub(S(o, m.k, m.width), p)))), 5);
    for (const e of [p, q]) cv.line(sub(e, tick), add(e, tick), 'v-tick out');
    const label = small ? 'L' : `L = ${fmt.m(m.L)}`;
    tag(q, label, -8);
  });

  /* α at row 2, measured from the horizontal */
  cv.group('alpha', () => {
    const g = m.gamma, long = Math.max(len(sub(top, foot)), small ? 90 : 120);
    const need = Math.max((small ? 9 : 11) / Math.sin(Math.max(m.alpha, 0.5) * D2R / 2), small ? 26 : 34) / 0.68;
    const thin = need > long;                             // a very low sun: no room for the letter in the wedge
    const r = (thin ? 0.8 * long : need) / scale, ref = r + 14 / scale;
    cv.line(end, S(from[0] - ref * Math.cos(g * D2R), from[1] + ref * Math.sin(g * D2R)), 'v-ref');
    angle(from, 0, 180 - g, 180 - g - m.alpha, r, 'α', thin ? 'sun out' : 'sun', thin ? add(mid(top, end), [0, -18]) : undefined);
  });

  /* γ on the cut face */
  if (m.gamma) cv.group('gamma', () => {
    const c = [m.d + (small ? 34 : m.c * face < 104 ? 116 : 22) / face, -m.skin], r = (small ? 34 : 46) / face;   // right of the dimensions
    cv.line(S(c[0], c[1], m.near), S(c[0] + 1.3 * r * Math.cos(m.gamma * D2R), c[1] - 1.3 * r * Math.sin(m.gamma * D2R), m.near), 'v-ref cut');
    angle(c, m.near, -m.gamma, 0, r, 'γ', 'cut');
  });
  nodes();
  return cv.svg();
}
