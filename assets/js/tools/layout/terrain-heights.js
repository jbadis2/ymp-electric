/**
 * PV Layout 3D: elevations on the ground. A probe under the pointer, a pinned point to compare
 * with, and a few fixed marks. All of it is drawn over the canvas, so it needs only the camera
 * and the heights of the ground, not the renderer.
 *
 * Points are metres from the origin of the scene (x east, y north, z up); `origin[2]` is the
 * elevation of z = 0.
 */
import { pointInPolygon } from './fill.js?v=__BUILD__';
import { pointOnCanvas, rayThrough } from './terrain-camera.js?v=__BUILD__';
import { boundsOf } from './terrain.js?v=__BUILD__';

const svgEl = (name, attributes, parent) => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, value);
  return parent.appendChild(el);
};

const STEPS = [0.25, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500];
const MOST_LINES = 14;

/** Metres between contour lines: a round step that gives about 6 to 14 lines. */
export const contourStep = (relief) => STEPS.find((step) => relief / step <= MOST_LINES) ?? STEPS.at(-1);

/** The part [t0, t1] of a ray inside the block of the scene, or null when it passes by. */
function across({ width, height, low, high }, from, ray) {
  let t0 = 0, t1 = Infinity;
  [[-width / 2, width / 2], [-height / 2, height / 2], [low, high]].forEach(([least, most], i) => {
    const [a, b] = [(least - from[i]) / ray[i], (most - from[i]) / ray[i]].sort((p, q) => p - q);
    if (ray[i]) { t0 = Math.max(t0, a); t1 = Math.min(t1, b); } else if (from[i] < least || from[i] > most) t1 = -1;
  });
  return t1 > t0 ? [t0, t1] : null;
}

/** Where a ray first meets the ground, or null: off the block, or on its cut side. */
export function groundHit(scene, from, ray, steps = 360) {
  const part = across(scene, from, ray);
  if (!part) return null;
  const at = (t) => from.map((value, i) => value + ray[i] * t);
  const over = (t) => { const [x, y, z] = at(t); return z - scene.groundAt(x, y); };
  let [above, end] = part;
  const stride = (end - above) / steps;
  if (over(above) < 0) return null;
  for (let i = 1; i <= steps; i++) {
    let below = i < steps ? above + stride : end;
    if (over(below) > 0) { above = below; continue; }
    for (let k = 0; k < 24; k++) { const t = (above + below) / 2; if (over(t) > 0) above = t; else below = t; }
    const [x, y] = at(below);
    return [x, y, scene.groundAt(x, y)];
  }
  return null;
}

/** Whether no ground stands between a point on the ground and the camera. */
export function inSight(scene, point, camera, steps = 140) {
  const ray = camera.map((value, i) => value - point[i]);
  const end = Math.min(1, across(scene, point, ray)?.[1] ?? 0);
  const slack = Math.max(scene.width, scene.height) * 0.002;
  for (let i = 1; i <= steps; i++) {
    const t = end * i / steps;
    if (scene.groundAt(point[0] + ray[0] * t, point[1] + ray[1] * t) > point[2] + ray[2] * t + slack) return false;
  }
  return true;
}

/**
 * The points worth a mark, best first: the highest and the lowest of the plots, then points each
 * as far as possible from all before it.
 */
export function heightMarks(plots, groundAt, count = 26) {
  const rings = plots.filter((ring) => ring.length > 2);
  if (!rings.length) return [];
  const [w, s, e, n] = boundsOf(rings), span = Math.max(e - w, n - s), cell = span / 56;
  const inside = (x, y) => rings.some((ring) => pointInPolygon(x, y, ring));
  const point = (x, y, kind = 'spot') => ({ kind, point: [x, y, groundAt(x, y)] });
  const samples = [];
  for (let y = s + cell / 2; y < n; y += cell) for (let x = w + cell / 2; x < e; x += cell) if (inside(x, y)) samples.push(point(x, y));
  const edge = rings.flatMap((ring) => ring.flatMap(([x, y], i) => {
    const [u, v] = ring[(i + 1) % ring.length], parts = Math.max(1, Math.ceil(Math.hypot(u - x, v - y) / cell));
    return Array.from({ length: parts }, (_, k) => point(x + (u - x) * k / parts, y + (v - y) * k / parts));
  }));
  const extreme = (kind, sign) => {
    let best = [...samples, ...edge].reduce((a, b) => (sign * (b.point[2] - a.point[2]) > 0 ? b : a)).point;
    // The samples are coarser than the ground: walk on to the top (or the bottom) nearby.
    for (let step = cell / 2; step > cell / 40; step /= 2) for (let k = 0; k < 8; k++) {
      const x = best[0] + step * Math.cos(k * Math.PI / 4), y = best[1] + step * Math.sin(k * Math.PI / 4);
      if (inside(x, y) && sign * (groundAt(x, y) - best[2]) > 0) best = point(x, y).point;
    }
    return { kind, point: best };
  };
  const marks = [extreme('high', 1), extreme('low', -1)];
  const reach = samples.map(() => Infinity);
  while (marks.length < count && samples.length) {
    const [x, y] = marks.at(-1).point, [u, v] = marks[0].point;
    let far = 0;
    samples.forEach(({ point: p }, i) => {
      reach[i] = Math.min(reach[i], Math.hypot(p[0] - x, p[1] - y), Math.hypot(p[0] - u, p[1] - v));
      if (reach[i] > reach[far]) far = i;
    });
    if (reach[far] < span * 0.05) break;
    marks.push(samples[far]);
  }
  return marks;
}

const apart = (a, b, gap = 0) => a[0] >= b[2] + gap || b[0] >= a[2] + gap || a[1] >= b[3] + gap || b[1] >= a[3] + gap;

/** Which boxes [left, top, right, bottom] to show, in order, so that none is near another or on a `taken` one. */
export function thinned(boxes, { gap = 0, taken = [], most = Infinity } = {}) {
  const kept = [];
  boxes.forEach((box, i) => {
    if (kept.length < most && taken.every((other) => apart(box, other, 6)) && kept.every((k) => apart(box, boxes[k], gap))) kept.push(i);
  });
  return kept;
}

/** The corner of a label beside a point: up and right of it, or on the first side that is free. */
export function besidePoint([x, y], [w, h], [width, height], taken = [], off = 16) {
  const sides = [[x + off, y - off - h], [x - off - w, y - off - h], [x + off, y + off], [x - off - w, y + off]];
  const fits = ([left, top], others) => left >= 6 && top >= 6 && left + w <= width - 6 && top + h <= height - 6
    && others.every((other) => apart([left, top, left + w, top + h], other, 4));
  const free = sides.find((side) => fits(side, taken)) || sides.find((side) => fits(side, []));
  return free || [Math.max(6, Math.min(width - w - 6, x + off)), Math.max(6, Math.min(height - h - 6, y - off - h))];
}

/** From one point to another: metres up, metres across and slope in %. The rise is that of the shown (rounded) elevations. */
export function comparison(from, to, base = 0) {
  const shown = (z) => Math.round((base + z) * 10) / 10;
  const across = Math.hypot(to[0] - from[0], to[1] - from[1]);
  return { rise: Math.round((shown(to[2]) - shown(from[2])) * 10) / 10, across, slope: across ? Math.abs(to[2] - from[2]) / across * 100 : 0 };
}

const STEM = 20, SPOT_GAP = 34, MOST_MARKS = 10, CLICK = 4;

/** The tool of the 3D dialog: `button` turns it on, `changed(contours)` hears of it. */
export function createHeights({ F }, { canvas, button, changed }) {
  const stage = canvas.parentElement;
  const layer = document.createElement('div');
  layer.className = 'ly-3d-heights';
  layer.setAttribute('aria-hidden', 'true');
  layer.hidden = true;
  const drawing = svgEl('svg', { width: '100%', height: '100%' }, layer);
  // Each line is drawn twice, a dark one under it, so that it reads on light and dark ground.
  const line = (name) => {
    const group = svgEl('g', { class: name }, drawing), paths = [svgEl('path', {}, group), svgEl('path', {}, group)];
    return {
      hide() { group.style.display = 'none'; },
      fade(behind) { group.classList.toggle('is-behind', behind); },
      draw(d) { group.style.display = ''; for (const el of paths) el.setAttribute('d', d); },
    };
  };
  const stems = line('ly-3d-stems'), link = line('ly-3d-link'), pinned = line('ly-3d-pin'), ring = line('ly-3d-ring');
  const plate = (name) => {
    const el = document.createElement('div');
    el.className = `ly-3d-plate ${name}`;
    layer.append(el);
    let size = [0, 0], shown = '';
    return {
      el,
      text(...rows) {
        if (rows.join('\n') === shown) return size;
        shown = rows.join('\n');
        el.replaceChildren(...rows.map((row, i) => Object.assign(document.createElement(i ? 'span' : 'b'), { textContent: row })));
        size = [el.offsetWidth, el.offsetHeight];
        return size;
      },
      show(at) { el.classList.toggle('is-on', !!at); if (at) el.style.transform = `translate(${Math.round(at[0])}px, ${Math.round(at[1])}px)`; },
    };
  };
  const pinPlate = plate('is-pin'), probePlate = plate('is-probe');
  canvas.after(layer);

  let on = false, scene = null, frame = null, marks = [], taken = [], pin = null, probe = null;
  let pointer = null, press = null;       // where the mouse is; the press that may become a click
  const metres = (value) => `${F.m1.format(value)}\u00a0m`;
  const signed = (value) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${metres(Math.abs(value))}`;
  const elevation = ([, , z]) => metres(scene.origin[2] + z);

  // A point on the canvas in pixels, or null behind the camera.
  const seen = (point) => (point && point.reduce((sum, value, i) => sum + (frame.camera[i] - value) * frame.eye[i], 0) > frame.near ? pointOnCanvas(frame, point) : null);
  const path = (points, closed) => {
    const spots = points.map(seen);
    return spots.map((spot, i) => (spot ? `${i && spots[i - 1] ? 'L' : 'M'}${spot[0].toFixed(1)} ${spot[1].toFixed(1)}` : '')).join('') + (closed ? 'Z' : '');
  };
  const onGround = (x, y) => [x, y, scene.groundAt(x, y)];
  // Metres of so many pixels at a point: rings and crosses keep their size on the screen but lie on the ground.
  const reach = (point, pixels) => {
    const [a, b] = [seen(point), seen(point.map((value, i) => value + frame.right[i]))];
    return a && b ? pixels / Math.max(1e-6, Math.hypot(a[0] - b[0], a[1] - b[1])) : 0;
  };
  const circle = ([x, y], r) => path(Array.from({ length: 33 }, (_, i) => onGround(x + r * Math.cos(i * Math.PI / 16), y + r * Math.sin(i * Math.PI / 16))), true);
  const cross = ([x, y], from, to) => [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([u, v]) => path([onGround(x + u * from, y + v * from), onGround(x + u * to, y + v * to)])).join('');
  const dot = ([x, y]) => `M${(x - 2.5).toFixed(1)} ${y.toFixed(1)}a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0`;
  const nearPin = (at, within) => { const spot = pin && seen(pin); return !!spot && Math.hypot(spot[0] - at[0], spot[1] - at[1]) < within; };
  const groundUnder = (at) => groundHit(scene, frame.camera, rayThrough(frame, at));

  function drawMarks() {
    for (const mark of marks) {
      const at = seen(mark.point), [w, h] = mark.size;
      mark.at = at;
      mark.box = at && [at[0] - w / 2, at[1] - STEM - h, at[0] + w / 2, at[1] + 4];
    }
    const inside = (box) => box && box[0] >= 4 && box[1] >= 4 && box[2] <= frame.width - 4 && box[3] <= frame.height - 4;
    // The marks on show keep their place while the view turns, so they do not flicker.
    const order = marks.filter(({ point, box }) => inside(box) && inSight(scene, point, frame.camera)).sort((a, b) => (a.kind === 'spot') - (b.kind === 'spot') || b.shown - a.shown);
    const kept = new Set(thinned(order.map(({ box }) => box), { gap: SPOT_GAP, taken, most: MOST_MARKS }).map((i) => order[i]));
    for (const mark of marks) mark.shown = kept.has(mark);
  }
  function drawProbe() {
    if (pointer && !press?.moved) probe = nearPin(pointer, 12) ? null : groundUnder(pointer);
    canvas.classList.toggle('is-on-pin', !!pointer && nearPin(pointer, 12));
    const pinAt = pin && seen(pin), at = probe && !(pointer && press?.moved) && seen(probe);
    let pinBox = null, probeBox = null;
    if (pinAt) {
      const [w, h] = pinPlate.text(elevation(pin)), top = [pinAt[0] - w / 2, pinAt[1] - STEM - h];
      pinBox = [...top, top[0] + w, pinAt[1]];
      pinPlate.show(top);
      const r = reach(pin, 7);
      const behind = !inSight(scene, pin, frame.camera);
      pinPlate.el.classList.toggle('is-behind', behind);
      pinned.fade(behind);
      pinned.draw(`${circle(pin, r)}${circle(pin, r * 0.3)}M${pinAt[0]} ${pinAt[1]}V${pinAt[1] - STEM}`);
    } else { pinPlate.show(null); pinned.hide(); }
    if (at) {
      const rows = [elevation(probe)];
      if (pin) {
        const { rise, across: far, slope } = comparison(pin, probe, scene.origin[2]);
        rows.push(signed(rise), `${far < 10 ? F.m1.format(far) : F.m0.format(far)}\u00a0m · ${F.m1.format(slope)}%`);
      }
      const size = probePlate.text(...rows);
      const corner = besidePoint(at, size, [frame.width, frame.height], [...taken, ...(pinBox ? [pinBox] : [])]);
      probeBox = [...corner, corner[0] + size[0], corner[1] + size[1]];
      probePlate.show(corner);
      const r = reach(probe, 9);
      ring.draw(circle(probe, r) + cross(probe, r, r * 1.8) + dot(at));
    } else { probePlate.show(null); ring.hide(); }
    if (at && pin) {
      // Along the ground, without the parts behind a hill.
      const points = Array.from({ length: 61 }, (_, i) => onGround(...[0, 1].map((k) => pin[k] + (probe[k] - pin[k]) * i / 60)));
      link.draw(path(points.map((point) => (inSight(scene, point, frame.camera) ? point : null))));
    }
    else link.hide();
    // What the pointer asks for comes before the fixed marks.
    let d = '';
    for (const { plate: tag, box, at: foot, shown, size } of marks) {
      const free = shown && [pinBox, probeBox].every((other) => !other || apart(box, other, 4));
      tag.show(free ? [box[0], box[1]] : null);
      if (free) d += `M${foot[0].toFixed(1)} ${foot[1].toFixed(1)}V${(box[1] + size[1]).toFixed(1)}${dot(foot)}`;
    }
    if (d) stems.draw(d); else stems.hide();
  }

  // The instruments on the canvas, which no label may cover.
  function findTaken() {
    const box = stage.getBoundingClientRect();
    taken = [...stage.querySelectorAll('.ly-3d-controls, .ly-3d-compass')].map((el) => el.getBoundingClientRect())
      .map((r) => [r.left - box.left, r.top - box.top, r.right - box.left, r.bottom - box.top]);
  }

  /** Redraw for a new camera (`renderer.frameOf`). */
  function update(next) {
    const resized = next?.width !== frame?.width || next?.height !== frame?.height;
    frame = next;
    if (!on || !frame) return;
    if (resized) findTaken();
    drawMarks();
    drawProbe();
  }
  const refresh = () => { if (on && frame) drawProbe(); };
  function unpin() {
    if (!pin) return false;
    pin = probe = null;
    refresh();
    return true;
  }
  function turn(value) {
    on = value && !!scene;
    pin = probe = press = null;
    button.setAttribute('aria-pressed', String(on));
    stage.classList.toggle('is-heights', on);
    canvas.classList.remove('is-on-pin');
    layer.hidden = !on;
    if (on) {
      findTaken();
      const lowest = marks.find(({ kind }) => kind === 'low')?.point;
      for (const mark of marks) {
        const { rise } = comparison(lowest, mark.point, scene.origin[2]);
        const sign = { high: '▲\u00a0', low: '▼\u00a0', spot: '' }[mark.kind];
        mark.size = mark.plate.text(sign + elevation(mark.point), ...(rise > 0 ? [signed(rise)] : []));
        mark.shown = false;
      }
    }
    changed(on ? { step: contourStep(scene.relief), base: scene.origin[2] } : null);
  }
  /** The ground with its real elevations and the plots on it (metres on the map); null when there is none. */
  function setGround(next, plots = []) {
    for (const mark of marks) mark.plate.el.remove();
    scene = next;
    frame = null;
    marks = !next ? [] : heightMarks(plots.map((corners) => corners.map(([x, y]) => [x - next.origin[0], y - next.origin[1]])), next.groundAt)
      .map((mark) => ({ ...mark, plate: plate(`is-${mark.kind}`) }));
    button.disabled = !next;
    if (on || !next) turn(false);
  }

  button.addEventListener('click', () => turn(!on));
  const spotOf = (event) => { const box = canvas.getBoundingClientRect(); return [event.clientX - box.left, event.clientY - box.top]; };
  canvas.addEventListener('pointerdown', (event) => {
    if (!on) return;
    // A second finger, another button or Shift moves the view: no click.
    press = { id: event.pointerId, at: spotOf(event), moved: (!!press && press.id !== event.pointerId) || event.button > 0 || event.shiftKey };
    if (press.moved) refresh();
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!on) return;
    const at = spotOf(event);
    if (event.pointerType !== 'touch') pointer = at;
    if (press?.id === event.pointerId && Math.hypot(at[0] - press.at[0], at[1] - press.at[1]) >= CLICK) press.moved = true;
    refresh();
  });
  canvas.addEventListener('pointerup', (event) => {
    if (!on || !press) return;
    const at = spotOf(event), touch = event.pointerType === 'touch', click = frame && press.id === event.pointerId && !press.moved;
    press = null;
    if (click) {
      const point = groundUnder(at);
      if (nearPin(at, touch ? 22 : 12)) pin = probe = null;
      // A finger does not hover: once there is a pin, the next taps are compared with it.
      else if (point && touch && pin) probe = point;
      else if (point) pin = point;
    }
    refresh();
  });
  canvas.addEventListener('pointercancel', () => { press = null; refresh(); });
  canvas.addEventListener('pointerleave', (event) => {
    if (event.pointerType === 'touch') return;
    pointer = probe = null;
    refresh();
  });
  setGround(null);
  return { update, setGround, unpin, isOn: () => on };
}
