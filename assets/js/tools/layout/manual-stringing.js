/**
 * Stringing from two chosen modules: the first and the last of the string.
 * The modules in between follow the wiring the user picked, as in PVcase:
 *  - daisy:    one module line, in order from the first module to the last.
 *  - leapfrog: one module line, out on every other module and back on the
 *              rest, so + and − finish on neighbouring modules.
 *  - first and last on two module lines of one table: a U through the table.
 * Pure geometry in the local metric frame.
 */

const centre = (corners) => [
  corners.reduce((s, p) => s + p[0], 0) / corners.length,
  corners.reduce((s, p) => s + p[1], 0) / corners.length,
];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];

/** Row direction of a table: fill.js builds corners from (u1,v1) to (u2,v1) first. */
function tableAxes(corners) {
  const e = [corners[1][0] - corners[0][0], corners[1][1] - corners[0][1]];
  const len = Math.hypot(...e) || 1;
  const d = [e[0] / len, e[1] / len];
  return { d, n: [-d[1], d[0]] };
}

/**
 * @param {object} o
 * @param {Array<{id:string, corners:number[][], modules:{corners:number[][]}[]}>} o.tables local frame
 * @param {{tableId:string, slot:number}} o.start first module (+)
 * @param {{tableId:string, slot:number}} o.end   last module
 * @param {'daisy'|'leapfrog'} o.mode
 * @param {(tableId:string, slot:number) => boolean} [o.skip] modules that do not exist (erased)
 * @returns {{modules: {tableId:string, slot:number}[]} | {error:string}}
 */
export function autoStringModules({ tables, start, end, mode = 'daisy', skip = () => false }) {
  const startTable = tables.find(({ id }) => id === start.tableId);
  const endTable = tables.find(({ id }) => id === end.tableId);
  if (!startTable?.modules[start.slot] || !endTable?.modules[end.slot]) return { error: 'missing' };
  if (start.tableId === end.tableId && start.slot === end.slot) return { modules: [{ ...start }] };

  const { d, n } = tableAxes(startTable.corners);
  const probe = startTable.modules[start.slot].corners;
  const across = Math.max(...probe.map((p) => dot(p, n))) - Math.min(...probe.map((p) => dot(p, n)));
  const along = Math.max(...probe.map((p) => dot(p, d))) - Math.min(...probe.map((p) => dot(p, d)));
  const tolV = across * 0.45, tolU = along * 0.45;

  const all = [];
  for (const tb of tables) {
    tb.modules.forEach((md, slot) => {
      if (skip(tb.id, slot)) return;
      const c = centre(md.corners);
      all.push({ tableId: tb.id, slot, u: dot(c, d), v: dot(c, n) });
    });
  }
  const find = (ref) => all.find((m) => m.tableId === ref.tableId && m.slot === ref.slot);
  const s = find(start), e = find(end);
  if (!s || !e) return { error: 'missing' };
  const strip = ({ tableId, slot }) => ({ tableId, slot });

  if (Math.abs(e.v - s.v) < tolV) {
    // One module line: every module between the two, across tables of the same row.
    const lo = Math.min(s.u, e.u) - tolU, hi = Math.max(s.u, e.u) + tolU;
    const sign = e.u >= s.u ? 1 : -1;
    const run = all.filter((m) => Math.abs(m.v - s.v) < tolV && m.u >= lo && m.u <= hi)
      .sort((a, b) => sign * (a.u - b.u));
    if (mode !== 'leapfrog' || run.length < 3) return { modules: run.map(strip) };
    const out = run.filter((_, i) => i % 2 === 0);
    const back = run.filter((_, i) => i % 2 === 1).reverse();
    return { modules: [...out, ...back].map(strip) };
  }

  // Two module lines: a U through the table of the first module.
  if (start.tableId !== end.tableId) return { error: 'lines' };
  const own = all.filter((m) => m.tableId === start.tableId);
  const lineOf = (ref) => own.filter((m) => Math.abs(m.v - ref.v) < tolV);
  const first = lineOf(s), last = lineOf(e);
  const us = own.map((m) => m.u);
  const min = Math.min(...us), max = Math.max(...us);
  const mid = (s.u + e.u) / 2;
  const far = mid - min <= max - mid ? max : min;
  const toward = far >= s.u ? 1 : -1;
  const leg1 = first.filter((m) => toward * (m.u - s.u) >= -tolU).sort((a, b) => toward * (a.u - b.u));
  const leg2 = last.filter((m) => toward * (m.u - e.u) >= -tolU).sort((a, b) => toward * (b.u - a.u));
  return { modules: [...leg1, ...leg2].map(strip) };
}
