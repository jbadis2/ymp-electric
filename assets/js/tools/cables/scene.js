import { crossSection, sectionBox } from './cable-art.js?v=__BUILD__';

const W = 240, H = 210;
const n2 = (v) => String(Math.round(v * 100) / 100);
const mix = (a, b, k) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * k)).join(' ')})`;

function symbol(options, id) {
  return crossSection({ ...options, uid: id }).replace(/^<svg[^>]*>/, `<symbol id="${id}" viewBox="0 0 200 200">`).replace(/<\/svg>$/, '</symbol>');
}
const put = (id, x, y, scale) => `<use href="#${id}" x="${n2(x - 100 * scale)}" y="${n2(y - 99 * scale)}" width="${n2(200 * scale)}" height="${n2(200 * scale)}"/>`;

function cluster(n, box) {
  const dx = box.w * 2, dy = box.w === box.h ? box.h * 1.732 : box.h * 2, spots = [];
  for (let row = -5; row <= 5; row++) for (let col = -5; col <= 5; col++) {
    const x = (col + (box.w === box.h && row % 2 ? 0.5 : 0)) * dx, y = row * dy;
    spots.push([x, y, Math.hypot(x, y * 1.02) + (y < 0 ? 0.01 : 0) + (x < 0 ? 0.005 : 0)]);
  }
  const chosen = spots.sort((a, b) => a[2] - b[2]).slice(0, n);
  const mx = chosen.reduce((s, [x]) => s + x, 0) / n, my = chosen.reduce((s, [, y]) => s + y, 0) / n;
  const at = chosen.map(([x, y]) => [x - mx, y - my]);
  return { at, r: Math.max(...at.map(([x, y]) => Math.hypot(Math.abs(x) + box.w * 0.9, Math.abs(y) + box.h * 0.9))), w: Math.max(...at.map(([x]) => Math.abs(x))) + box.w, h: Math.max(...at.map(([, y]) => Math.abs(y))) + box.h };
}

function stack(n, box) {
  const cols = Math.ceil(Math.sqrt(n * box.h / box.w * 1.5)), rows = Math.ceil(n / cols), at = [];
  for (let i = 0; i < n; i++) {
    const row = Math.floor(i / cols), wide = Math.min(cols, n - row * cols);
    at.push([(i % cols - (wide - 1) / 2) * box.w * 2, ((rows - 1) / 2 - row) * box.h * 2]);
  }
  return { at, w: cols * box.w, h: rows * box.h };
}

function speckles(count, top, tone) {
  let seed = 11, out = '';
  const next = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < count; i++) out += `M${n2(next() * W)} ${n2(top + 8 + next() * (H - top - 12))}h0`;
  return `<path d="${out}" stroke="${tone}" stroke-width="2.2" stroke-linecap="round"/><path d="${out}" stroke="${tone}" stroke-width="4" stroke-linecap="round" stroke-opacity=".35" transform="translate(13 9)"/>`;
}

const sun = (id) => `<g class="cb-sun"><circle cx="200" cy="34" r="46" fill="url(#${id}-sun)"/><g class="cb-rays" stroke="#ffe14a" stroke-width="2.4" stroke-linecap="round">${Array.from({ length: 10 }, (_, i) => {
  const a = i * Math.PI / 5, c = Math.cos(a), s = Math.sin(a);
  return `<path d="M${n2(200 + c * 19)} ${n2(34 + s * 19)}L${n2(200 + c * 26)} ${n2(34 + s * 26)}"/>`;
}).join('')}</g><circle cx="200" cy="34" r="13" fill="#ffe14a"/></g>`;

const brick = (x, w) => {
  let lines = '';
  for (let y = 0, k = 0; y < H; y += 21, k++) lines += `M${x} ${y}h${w}M${x + w * (k % 2 ? 0.35 : 0.75)} ${y}v21`;
  return `<path d="M${x} 0h${w}v${H}h${-w}z" fill="#2b302c"/><path d="${lines}" stroke="#0f120f" stroke-width="2"/><path d="M${x + w} 0v${H}" stroke="#59615a" stroke-width="1.5"/>`;
};

function ground(id, options, place) {
  const box = sectionBox(options), { count, gap, laying, soil } = place, duct = laying === 'duct';
  const top = 46, dry = Math.min(1, Math.max(0, (soil - 0.7) / 2.3)), space = { 0: duct ? 0.04 : 0, 0.25: 0.55, 0.5: 1.1 }[gap] ?? 0;
  const size = Math.min(count === 1 ? 124 : 100, 216 / (count + (count - 1) * space)), cable = duct ? size * 0.66 : size;
  const scale = cable / 2 / Math.max(box.w, box.h), step = size * (1 + space), cy = 128;
  let body = `<path d="M0 ${top}H${W}V${H}H0Z" fill="url(#${id}-soil)"/>${speckles(46, top, mix([92, 84, 74], [168, 142, 104], dry))}<path d="M0 ${top}H${W}" stroke="${mix([92, 128, 62], [150, 142, 84], dry)}" stroke-width="3"/>`;
  for (let x = 8; x < W; x += 13) body += `<path d="M${x} ${top - 1}l${x % 2 ? -2 : 2} -${5 + x % 5}" stroke="${mix([110, 158, 66], [160, 150, 84], dry)}" stroke-width="1.6" stroke-linecap="round"/>`;
  for (let i = 0; i < count; i++) {
    const x = W / 2 + (i - (count - 1) / 2) * step;
    if (duct) {
      const r = size / 2, t = size * 0.07;
      body += `<circle cx="${n2(x)}" cy="${n2(cy)}" r="${n2(r - t / 2)}" fill="#080908" stroke="#9aa59c" stroke-width="${n2(t)}"/><path d="M${n2(x - r * 0.68)} ${n2(cy - r * 0.62)}A${n2(r * 0.92)} ${n2(r * 0.92)} 0 0 1 ${n2(x + r * 0.2)} ${n2(cy - r * 0.9)}" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="${n2(Math.max(0.6, t * 0.25))}" stroke-linecap="round"/>`;
      body += put(id, x, cy + (r - t) - box.h * scale - 0.5, scale);
    } else body += put(id, x, cy, scale);
  }
  return body;
}

function tray(id, options, place) {
  const box = sectionBox(options), { count } = place;
  const size = Math.min(104, 188 / count), scale = size / 2 / box.w, floor = 164;
  let body = place.sun ? sun(id) : '';
  let holes = '';
  for (let x = 24; x < 214; x += 18) holes += `M${x} ${floor + 5}h9`;
  body += `<path d="M14 ${floor + 10}V${floor - 46}h6V${floor}H${W - 20}v-46h6v56Z" fill="url(#${id}-steel)"/><path d="${holes}" stroke="#0a0b0a" stroke-width="3.4" stroke-linecap="round"/><path d="M52 ${floor + 10}v36M188 ${floor + 10}v36" stroke="#4a524b" stroke-width="7"/>`;
  for (let i = 0; i < count; i++) body += put(id, W / 2 + (i - (count - 1) / 2) * size, floor - box.h * scale, scale);
  return body;
}

function bunch(id, options, place) {
  const box = sectionBox(options), { count, laying } = place, pipe = laying === 'conduit', pack = cluster(count, box);
  const wall = 44, room = W - wall;
  let body = place.sun ? sun(id) : '';
  body += brick(0, wall);
  if (pipe) {
    const R = 62, scale = Math.min((R - 8) * (count === 1 ? 0.78 : 0.96) / pack.r, 0.9), x = wall + R + 8, y = 120;
    body += `<path d="M${wall} ${y - 9}h14v18h-14z" fill="#59615a"/><circle cx="${x}" cy="${y}" r="${R - 3}" fill="#080908" stroke="url(#${id}-steel)" stroke-width="7"/><path d="M${x - 42} ${y - 40}A58 58 0 0 1 ${x + 8} ${y - 57}" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="1.6" stroke-linecap="round"/>`;
    const drop = Math.max(0, R - 7 - pack.r * scale);
    for (const [dx, dy] of pack.at) body += put(id, x + dx * scale, y + drop * 0.9 + dy * scale, scale);
    return body;
  }
  const scale = Math.min(room * 0.36 / pack.w, 68 / pack.h, 0.66), x = wall + pack.w * scale + 2, y = 116, h = pack.h * scale, w = pack.w * scale * 2;
  for (const [dx, dy] of pack.at) body += put(id, x + dx * scale, y + dy * scale, scale);
  const k = Math.min(h, w / 2);
  body += `<path d="M${wall} ${n2(y - h - 4)}H${n2(wall + w - k + 4)}q${n2(k)} 0 ${n2(k)} ${n2(k)}V${n2(y + h + 4 - k)}q0 ${n2(k)} ${n2(-k)} ${n2(k)}H${wall}" fill="none" stroke="url(#${id}-steel)" stroke-width="5"/><path d="M${wall - 1} ${n2(y - h - 15)}h7v22h-7zM${wall - 1} ${n2(y + h - 7)}h7v22h-7z" fill="#8b958c"/>`;
  return body;
}

function frame(id, options, place) {
  const pairs = place.laying === 'surface' || place.count > 1, box = sectionBox({ ...options, ...(!pairs && { only: 'red' }) });
  let cells = '';
  for (let i = 1; i < 6; i++) cells += `M${12 + i * 35} ${n2(86 - i * 9.33)}l4 13`;
  let body = `${sun(id)}<path d="M12 86L222 30l4 13L16 99Z" fill="url(#${id}-cell)" stroke="#c6ced0" stroke-width="2.4" stroke-linejoin="round"/><path d="${cells}" stroke="#7fa6f5" stroke-opacity=".55" stroke-width="1.200"/><path d="M64 88v118M182 57v149" stroke="url(#${id}-steel)" stroke-width="8"/>`;
  if (!pairs) {
    const scale = 22 / box.w;
    body += `<path d="M60 128H186" stroke="#59615a" stroke-width="4"/>${[[92, 'r'], [154, 'b']].map(([x, k]) => `<path d="M${x} 128v22" stroke="#8b958c" stroke-width="3"/>${put(`${id}${k}`, x, 158, scale)}`).join('')}`;
    return body;
  }
  const pack = stack(place.count, box), scale = Math.min(50 / pack.w, 38 / pack.h, 0.56), x = 123, y = 124 + pack.h * scale;
  body += `<path d="M56 117H190v7H56z" fill="url(#${id}-steel)"/>`;
  for (const [dx, dy] of pack.at) body += put(id, x + dx * scale, y + dy * scale, scale);
  return `${body}<path d="M${n2(x - pack.w * scale - 4)} 122v${n2(pack.h * scale * 2)}q0 7 7 7H${n2(x + pack.w * scale - 3)}q7 0 7 -7V122" fill="none" stroke="#8b958c" stroke-width="2.6"/>`;
}

export function layingScene(options, place, uid) {
  const id = `s${uid}`, count = Math.min(20, Math.max(1, Math.round(place.count) || 1)), at = { ...place, count };
  const draw = { ground, duct: ground, tray, wall: bunch, conduit: bunch, surface: frame, air: frame }[place.laying] || ground;
  const apart = place.laying === 'air' && count === 1, dry = Math.min(1, Math.max(0, (place.soil - 0.7) / 2.3));
  const defs = `<linearGradient id="${id}-soil" x2="0" y2="1"><stop offset="0" stop-color="${mix([58, 46, 36], [112, 88, 58], dry)}"/><stop offset="1" stop-color="${mix([24, 20, 17], [52, 41, 28], dry)}"/></linearGradient>`
    + `<linearGradient id="${id}-steel" x2="0" y2="1"><stop offset="0" stop-color="#b9c2ba"/><stop offset=".5" stop-color="#747d75"/><stop offset="1" stop-color="#4a524b"/></linearGradient>`
    + `<linearGradient id="${id}-cell" x2="1" y2="1"><stop offset="0" stop-color="#1f3f86"/><stop offset="1" stop-color="#0d1c40"/></linearGradient>`
    + `<radialGradient id="${id}-sun"><stop offset="0" stop-color="#ffe14a" stop-opacity=".55"/><stop offset="1" stop-color="#ffe14a" stop-opacity="0"/></radialGradient>`
    + (apart ? symbol({ ...options, only: 'red' }, `${id}r`) + symbol({ ...options, only: 'black' }, `${id}b`) : symbol(options, id));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" aria-hidden="true" focusable="false"><defs>${defs}</defs>${draw(id, options, at)}</svg>`;
}
