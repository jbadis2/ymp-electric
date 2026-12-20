/**
 * PV Layout — one straight run of a cable, with every cable that shares it.
 * Moving it sideways moves them together; the ends stay on the terminal and the
 * inverter. Pure geometry in the local metric frame.
 */

const SAME = 0.08;   // metres: cables this close run on the same line
const PRECISION = 1e-4; // local metres; absorbs the lon/lat round trip without moving a drawn bend

/** Project a near-axis click onto the rows or their perpendicular, in local metres. */
export function alignCablePoint(from, point, angle, tolerance) {
  const c = Math.cos(angle), s = Math.sin(angle);
  const dx = point[0] - from[0], dy = point[1] - from[1];
  const along = dx * c + dy * s, across = dy * c - dx * s;
  if (Math.min(Math.abs(along), Math.abs(across)) > tolerance) return null;
  return Math.abs(across) <= Math.abs(along)
    ? [from[0] + along * c, from[1] + along * s]
    : [from[0] - across * s, from[1] + across * c];
}

/** Remove duplicates and forward collinear vertices while keeping deliberate turns and both endpoints. */
export function cleanCableLine(points) {
  const clean = [];
  for (const [i, point] of points.entries()) {
    const last = clean.at(-1);
    if (last && Math.hypot(point[0] - last[0], point[1] - last[1]) <= PRECISION) {
      if (i === points.length - 1) {
        if (clean.length > 1) clean[clean.length - 1] = point;
        else if (point[0] !== last[0] || point[1] !== last[1]) clean.push(point);
      }
      continue;
    }
    while (clean.length >= 2) {
      const a = clean.at(-2), b = clean.at(-1);
      const dx = point[0] - a[0], dy = point[1] - a[1];
      const bx = b[0] - a[0], by = b[1] - a[1];
      const length = Math.hypot(dx, dy), progress = bx * dx + by * dy;
      if (progress <= 0 || progress >= length * length || Math.abs(bx * dy - by * dx) > PRECISION * length) break;
      clean.pop();
    }
    clean.push(point);
  }
  return clean;
}

/** Avoid reversing a perpendicular approach when a shared run is dragged past its next elbow. */
export function limitRunShift(points, index, normal, shift) {
  for (const [edge, adjacent] of [[index - 1, index - 2], [index, index + 1]]) {
    if (!points[adjacent]) continue;
    const dx = points[adjacent][0] - points[edge][0], dy = points[adjacent][1] - points[edge][1];
    const along = dx * normal[0] + dy * normal[1];
    const across = dx * normal[1] - dy * normal[0];
    if (Math.abs(across) > PRECISION || along * shift <= 0) continue;
    if (Math.abs(shift) > Math.abs(along)) shift = along;
  }
  return shift;
}

/** Where the segment a → b lies on the line of the run: [from, to] along it, or null when it is not on it. */
function along(a, b, { origin, dir, normal }) {
  const at = ([x, y]) => [(x - origin[0]) * dir[0] + (y - origin[1]) * dir[1], (x - origin[0]) * normal[0] + (y - origin[1]) * normal[1]];
  const [ta, na] = at(a), [tb, nb] = at(b);
  if (Math.abs(na) > SAME || Math.abs(nb) > SAME || Math.abs(ta - tb) < 1e-6) return null;
  return [Math.min(ta, tb), Math.max(ta, tb)];
}

/**
 * The run under `point` on the segment `index` of `line`.
 * @param {Array<{key:string, string?:number, points:number[][]}>} lines every cable of the same kind
 * @param {{key:string, points:number[][]}} line the cable that was grabbed
 * @param {number} index its segment from points[index - 1] to points[index]
 * @param {boolean} [single] only the grabbed conductor
 * @returns {{a, b, normal, members:{key, string, index}[]} | null} the cables that pass there,
 *   and the other conductor of their strings where it runs on the same line
 */
export function sharedRun(lines, line, index, point, single = false) {
  const a = line.points[index - 1], b = line.points[index];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (len < 1e-6) return null;
  const dir = [(b[0] - a[0]) / len, (b[1] - a[1]) / len], axis = { origin: a, dir, normal: [-dir[1], dir[0]] };
  const run = { a, b, normal: axis.normal, members: [{ key: line.key, string: line.string, index }] };
  if (single) return run;
  const at = Math.max(0, Math.min(len, (point[0] - a[0]) * dir[0] + (point[1] - a[1]) * dir[1]));
  const spans = new Map([[line.string, [0, len]]]), later = [];
  const find = (points, fits) => {
    for (let i = 1; i < points.length; i++) { const span = along(points[i - 1], points[i], axis); if (span && fits(span)) return [i, span]; }
    return null;
  };
  for (const other of lines) {
    if (other.key === line.key) continue;
    const hit = find(other.points, ([from, to]) => from <= at + SAME && to >= at - SAME);
    if (!hit) { later.push(other); continue; }
    run.members.push({ key: other.key, string: other.string, index: hit[0] });
    if (!spans.has(other.string)) spans.set(other.string, hit[1]);
  }
  for (const other of later) {
    const span = other.string != null && spans.get(other.string);
    const hit = span && find(other.points, ([from, to]) => Math.min(to, span[1]) - Math.max(from, span[0]) > SAME);
    if (hit) run.members.push({ key: other.key, string: other.string, index: hit[0] });
  }
  return run;
}

/** A cable with its segment `index` moved by `shift` metres along `normal`: a jog at each fixed end keeps it square. */
export function shiftRun(points, index, normal, shift) {
  const move = ([x, y]) => [x + normal[0] * shift, y + normal[1] * shift];
  const last = points.length - 1, next = points.map((p) => [...p]);
  if (index === last) next.splice(last, 0, move(points[last]));
  else next[index] = move(points[index]);
  if (index === 1) next.splice(1, 0, move(points[0]));
  else next[index - 1] = move(points[index - 1]);
  return cleanCableLine(next);
}
