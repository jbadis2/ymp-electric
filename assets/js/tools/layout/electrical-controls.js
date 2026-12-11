import { parseNum, t } from '../../i18n.js?v=__BUILD__';
import { snapInverterToAxis, axisGeometry } from './electrical.js?v=__BUILD__';
import {
  stringKey, keyString, planKeys, updateSelection, selectionFocus, commonValue, dcModeOf, applyDcMode, applyAcTrench,
  segmentDistance, shiftAlongAxis, DC_SIDES, dcEndsOf, dcSwapOf, applyDcSide, applyDcPoint, toggleDcSwap, resetDcEnds,
} from './electrical-selection.js?v=__BUILD__';

const samePoint = (a, b) => a && b && a[0] === b[0] && a[1] === b[1];
const option = (value, label, disabled = false) => {
  const item = new Option(label, value);
  item.disabled = disabled;
  return item;
};
const ACTIONS = ['axis', 'move', 'trench', 'outlet', 'pick', 'end'];
const TOOLS = ['pick', 'end'];             // selection tools: the map clicks pick modules, they draw nothing

export function createElectricalControls({ root, map, context, commit, begin, end, status, redraw, format, length, toast }) {
  const $ = (name) => root.querySelector(`#ly-el-${name}`);
  const panel = root.querySelector('#ly-electrical');
  const fields = {
    inverter: $('inverter'), string: $('string'), method: $('method'), ends: $('ends'), swap: $('swap'), pin: $('pin'), move: $('move'),
    spacing: $('spacing'), lead: $('lead'), trenches: $('trench-list'), remove: $('remove-trench'), entry: $('ac-entry'),
    finish: $('finish'), cancel: $('cancel'), issue: $('issue'), result: $('result'), csv: $('csv'), coverage: $('coverage'),
  };
  const layers = [...panel.querySelectorAll('[data-electrical-layer]')];
  let action = null;
  let points = [];
  let keys = new Set();               // the selected strings, `inverter:string`
  let focus = selectionFocus(keys);
  let previousPlan;

  /** values: [value, label, disabled?] */
  function setOptions(select, values, current) {
    const key = JSON.stringify(values);
    if (select.dataset.options !== key) {
      select.replaceChildren(...values.map(([value, name, disabled]) => option(value, name, disabled)));
      select.dataset.options = key;
    }
    select.value = String(current);
  }

  const single = () => (focus.inverters.length === 1 ? focus.inverters[0] : -1);
  const pinned = (project, inverter) => Object.hasOwn(project.placements, inverter);
  const routed = ({ issues }) => !issues.includes('no-inverter') && !issues.includes('incomplete');

  function refresh() {
    const { project, plan, solution, stale } = context();
    if (plan !== previousPlan) {
      keys = new Set();
      focus = selectionFocus(keys);
      previousPlan = plan;
    }
    if (!plan) return;
    const { inverters } = focus;
    const one = single();
    const selectedKeys = [...keys];
    const placed = solution.inverters.filter(({ point }) => point).length;
    const allPinned = inverters.length > 0 && inverters.every((inverter) => pinned(project, inverter));
    const ownRoutes = solution.dc.filter((route) => route.inverter === one);
    const byString = new Map(ownRoutes.map((route) => [route.string, route]));
    const stringLabel = (index, expected) => {
      const count = byString.get(index)?.placed;
      return count === undefined ? `S${index + 1} · ${expected}` : `S${index + 1} · ${count}/${expected}`;
    };

    // inverter: none, all, a single one or a count of several
    const inverterValue = !inverters.length ? -1 : one >= 0 ? one : inverters.length === plan.inverters.length ? 'all' : 'multi';
    setOptions(fields.inverter, [
      [-1, t('ly.el.none')], ['all', t('ly.el.allInverters')],
      ...(inverterValue === 'multi' ? [['multi', t('ly.el.nInverters', { n: inverters.length }), true]] : []),
      ...plan.inverters.map((_, i) => [i, `INV-${i + 1}`]),
    ], inverterValue);

    // string: all strings of the selected inverters, string k of each of them, or a count of a mixed set
    const indexes = new Set(selectedKeys.map(keyString));
    const stringValue = keys.size === planKeys(plan, inverters).length ? -1 : indexes.size === 1 ? [...indexes][0] : 'mixed';
    const strings = one >= 0 ? plan.inverters[one].strings.map((expected, i) => [i, stringLabel(i, expected)])
      : Array.from({ length: Math.max(0, ...inverters.map((i) => plan.inverters[i].strings.length)) }, (_, i) => [i, `S${i + 1}`]);
    setOptions(fields.string, [
      [-1, t('ly.el.allStrings')],
      ...(stringValue === 'mixed' ? [['mixed', t('ly.el.nStrings', { n: keys.size }), true]] : []),
      ...strings,
    ], stringValue);
    fields.method.value = dcModeOf(project.dcModes, selectedKeys);
    fields.string.disabled = fields.method.disabled = fields.ends.disabled = fields.swap.disabled = !keys.size;
    const dcEnds = project.dcEnds || {};
    const end = dcEndsOf(dcEnds, selectedKeys);
    setOptions(fields.ends, [
      ['auto', t('ly.el.side.auto')], ...DC_SIDES.map((side) => [side, t(`ly.el.side.${side}`)]),
      ...(end === 'point' ? [['point', t('ly.el.side.point'), true]] : []),
      ...(end === 'mixed' ? [['mixed', t('ly.el.mixed'), true]] : []),
      ['reset', t('ly.el.side.reset'), !selectedKeys.some((key) => dcEnds[key])],
    ], end || 'auto');
    const swap = dcSwapOf(dcEnds, selectedKeys);
    fields.swap.setAttribute('aria-pressed', swap === 'mixed' ? 'mixed' : String(swap === true));
    fields.coverage.hidden = !ownRoutes.length;
    fields.coverage.textContent = ownRoutes.map(({ string, expected }) => stringLabel(string, expected)).join('  ·  ');
    fields.move.disabled = one < 0;
    fields.pin.disabled = !inverters.length || (!allPinned && !inverters.some((i) => solution.inverters[i]?.point));
    fields.pin.textContent = t(allPinned ? 'ly.el.unpin' : 'ly.el.pin');
    fields.pin.setAttribute('aria-pressed', String(allPinned));
    if (document.activeElement !== fields.spacing) fields.spacing.value = format(project.spacing);
    if (document.activeElement !== fields.lead) fields.lead.value = project.moduleLead == null ? '' : format(project.moduleLead);
    fields.trenches.hidden = fields.remove.hidden = !project.trenches.length;
    const trench = Math.min(Number(fields.trenches.value), project.trenches.length - 1);
    const trenchOptions = project.trenches.map((_, i) => [i, t('ly.el.trench.n', { n: i + 1 })]);
    setOptions(fields.trenches, trenchOptions, Math.max(0, trench));
    const entry = commonValue(inverters, (inverter) => project.acTrenches[inverter] ?? -1);
    setOptions(fields.entry, [
      [-1, t('ly.el.autoTrench')], ...(entry === 'mixed' ? [['mixed', t('ly.el.mixed'), true]] : []), ...trenchOptions,
    ], entry === '' ? -1 : entry);
    fields.entry.disabled = !inverters.length || !trenchOptions.length;
    fields.csv.disabled = !solution.dc.length && !solution.ac.some(({ issue }) => !issue);
    for (const layer of layers) layer.checked = project.visible[layer.dataset.electricalLayer];
    for (const name of ACTIONS) $(name).setAttribute('aria-pressed', String(action === name));
    fields.finish.hidden = action !== 'trench' && action !== 'axis';
    fields.finish.disabled = points.length < 2;
    fields.cancel.hidden = !action || TOOLS.includes(action);

    const dcRoutes = solution.dc.filter(({ inverter, string }) => keys.has(stringKey(inverter, string)));
    const acRoutes = solution.ac.filter(({ inverter }) => focus.has(inverter));
    const summary = [t('ly.el.placed', { placed, total: plan.inverters.length })];
    if (inverters.length > 1) summary.push(t('ly.el.selected', { inverters: inverters.length, strings: keys.size }));
    if (keys.size === 1 && dcRoutes[0]?.lengths.positive != null && routed(dcRoutes[0])) {
      summary.push(t('ly.el.dcLength', { id: `S${dcRoutes[0].string + 1}`, length: length(dcRoutes[0].metres) }));
    } else if (keys.size > 1 && dcRoutes.length && dcRoutes.every(routed)) {
      summary.push(t('ly.el.dcTotal', { length: length(dcRoutes.reduce((sum, { metres }) => sum + metres, 0)) }));
    }
    if (acRoutes.length && acRoutes.every(({ issue }) => !issue)) {
      const metres = acRoutes.reduce((sum, route) => sum + route.metres, 0);
      summary.push(t(acRoutes.length === 1 ? 'ly.el.acLength' : 'ly.el.acTotal', { length: length(metres) }));
    }
    fields.result.textContent = summary.join(' · ');

    const issues = [];
    if (project.axis && (placed < plan.inverters.length || solution.inverters.some(({ tight }) => tight))) issues.push(t('ly.el.fitAxis'));
    if (stale && project.axis) issues.push(t('ly.el.stale'));
    const incomplete = solution.dc.filter((r) => r.issues.includes('incomplete')).length;
    if (incomplete) issues.push(t('ly.el.incomplete', { n: incomplete }));
    const overlong = solution.dc.filter((r) => r.issues.includes('lead-too-short')).length;
    if (overlong) issues.push(t('ly.el.leadsShort', { n: overlong }));
    if (keys.size === 1 && dcRoutes[0]?.issues.includes('lead-too-short')) issues.push(t('ly.el.leadShort'));
    if (solution.dc.some((r) => r.issues.includes('end-reset'))) issues.push(t('ly.el.endReset'));
    if (project.trenches.length && project.acPoint) {
      const blocked = solution.ac.filter((r) => r.issue && r.issue !== 'unplaced');
      if (blocked.length) {
        const ids = blocked.slice(0, 3).map(({ inverter }) => `INV-${inverter + 1}`).join(', ');
        const more = blocked.length > 3 ? ` +${blocked.length - 3}` : '';
        issues.push(t('ly.el.noRoute', { ids: ids + more }), t('ly.el.junctionHint'));
      }
    }
    fields.issue.hidden = !issues.length;
    fields.issue.textContent = issues.join(' · ');
    if (action) status(t(`ly.el.hint.${action}`));
  }

  function reset() {
    action = null;
    points = [];
  }

  function start(next) {
    if (action === next) { end(); return; }
    action = next;
    points = [];
    begin();
    refresh();
  }

  /* ── selection ───────────────────────────────────────────────────── */
  /** how: 'replace' | 'add' | 'toggle' (see updateSelection). */
  function select(changed, how = 'replace') {
    keys = updateSelection(keys, [...changed], how);
    focus = selectionFocus(keys);
    if (keys.size) panel.open = true;
    refresh();
    redraw();
  }
  /** Every string of the given inverters; null selects the whole plan. */
  const selectInverters = (inverters, how) => select(planKeys(context().plan, inverters), how);
  const setSelection = (inverter) => selectInverters(inverter >= 0 ? [inverter] : []);
  function clearSelection() {
    if (!keys.size) return false;
    select([]);
    return true;
  }

  function lockPosition(point, inverter = single()) {
    if (inverter < 0) return;
    const { project } = context();
    commit({ ...project, placements: { ...project.placements, [inverter]: point } });
  }
  /** Pin several inverters in one step: entries [[inverter, point]]. */
  function lockPositions(entries) {
    if (!entries?.length) return;
    const { project } = context();
    commit({ ...project, placements: { ...project.placements, ...Object.fromEntries(entries) } });
  }

  /**
   * Where a group of inverters goes when the pointer moves from → to: along the inverter line,
   * keeping the spacing from the other pinned inverters; without a line, a plain translation.
   * Returns [[inverter, point]] or null.
   */
  function moveGroup(inverters, from, to) {
    const { project, plan, solution, frame } = context();
    const moving = inverters.filter((inverter) => solution.inverters[inverter]?.point);
    if (!moving.length) return null;
    const local = (point) => frame.toLocal(...point);
    const current = moving.map((inverter) => local(solution.inverters[inverter].point));
    if (!project.axis) {
      const [fx, fy] = local(from), [tx, ty] = local(to);
      return moving.map((inverter, i) => [inverter, frame.toLonLat(current[i][0] + tx - fx, current[i][1] + ty - fy)]);
    }
    const group = new Set(moving);
    const fixed = Object.entries(project.placements)
      .filter(([inverter]) => Number(inverter) < plan.inverters.length && !group.has(Number(inverter)))
      .map(([, point]) => local(point));
    const shifted = shiftAlongAxis({
      axis: project.axis.map(local), points: current, fixed, spacing: project.spacing, from: local(from), to: local(to),
    });
    return shifted && moving.map((inverter, i) => [inverter, frame.toLonLat(...shifted[i])]);
  }

  /**
   * The inverter line under the pointer: { vertex } on a corner (or end), { vertex: -1, segment }
   * on a segment (the segment after vertex `segment`).
   */
  function hitAxis(pt) {
    const { project } = context();
    if (!project.axis) return null;
    const corners = project.axis.map((point) => map.lonLatToScreen(...point));
    const vertex = corners.findIndex(([x, y]) => Math.hypot(x - pt.sx, y - pt.sy) < 9);
    if (vertex >= 0) return { vertex };
    for (let i = 1; i < corners.length; i++) {
      if (segmentDistance([pt.sx, pt.sy], corners[i - 1], corners[i]) < 6) return { vertex: -1, segment: i - 1 };
    }
    return null;
  }

  /**
   * The inverter line while it is dragged from `from` to `point`: one vertex, or the whole line;
   * then `ghosts` are the automatic inverters carried along.
   */
  function movedAxis(vertex, from, point) {
    const { project, solution, frame } = context();
    if (!project.axis) return null;
    if (vertex >= 0) return { axis: project.axis.map((p, i) => (i === vertex ? point : p)), ghosts: [] };
    const [fx, fy] = frame.toLocal(...from), [tx, ty] = frame.toLocal(...point);
    const shift = (p) => {
      const [x, y] = frame.toLocal(...p);
      return frame.toLonLat(x + tx - fx, y + ty - fy);
    };
    const ghosts = solution.inverters.filter(({ inverter, point: at }) => at && !pinned(project, inverter)).map(({ point: at }) => shift(at));
    return { axis: project.axis.map(shift), ghosts };
  }

  /** Save the inverter line (two points or more) after a check; false when it has no length. */
  function setAxis(axis) {
    const { project, frame } = context();
    const line = axis.filter((point, i) => !i || !samePoint(point, axis[i - 1]));
    if (line.length < 2 || !axisGeometry(line, frame)) { toast(t('ly.el.badAxis')); return false; }
    commit({ ...project, axis: line });
    return true;
  }
  /** A new corner on segment `segment` of the inverter line, at the point of it nearest to `point`. */
  function insertAxisVertex(segment, point) {
    const { project, frame } = context();
    const a = project.axis[segment], b = project.axis[segment + 1];
    const on = a && b && snapInverterToAxis(point, [a, b], frame);
    if (!on || samePoint(on, a) || samePoint(on, b)) return false;
    return setAxis([...project.axis.slice(0, segment + 1), on, ...project.axis.slice(segment + 1)]);
  }
  /** Remove a corner of the inverter line, keeping two points at least. */
  function removeAxisVertex(vertex) {
    const { project } = context();
    if (!project.axis || project.axis.length <= 2) return false;
    return setAxis(project.axis.filter((_, i) => i !== vertex));
  }

  /* ── panel ───────────────────────────────────────────────────────── */
  for (const name of ACTIONS) $(name).addEventListener('click', () => start(name));
  fields.cancel.addEventListener('click', end);
  fields.finish.addEventListener('click', finishLine);
  fields.inverter.addEventListener('change', () => {
    if (action === 'move') end();
    const value = fields.inverter.value;
    selectInverters(value === 'all' ? null : Number(value) >= 0 ? [Number(value)] : []);
  });
  fields.string.addEventListener('change', () => {
    const { plan } = context();
    const value = Number(fields.string.value);
    if (!Number.isInteger(value)) return;
    select(value < 0 ? planKeys(plan, focus.inverters)
      : focus.inverters.filter((inverter) => value < plan.inverters[inverter].strings.length).map((inverter) => stringKey(inverter, value)));
  });
  fields.method.addEventListener('change', () => {
    const mode = fields.method.value;
    if (!keys.size || (mode !== 'chain' && mode !== 'leapfrog')) return;
    const { project } = context();
    commit({ ...project, dcModes: applyDcMode(project.dcModes, keys, mode) });
  });
  const commitEnds = (dcEnds) => { const { project } = context(); commit({ ...project, dcEnds }); };
  fields.ends.addEventListener('change', () => {
    const value = fields.ends.value;
    const { dcEnds = {} } = context().project;
    if (!keys.size) return;
    if (value === 'reset') commitEnds(resetDcEnds(dcEnds, keys));
    else if (value === 'auto' || DC_SIDES.includes(value)) commitEnds(applyDcSide(dcEnds, keys, value));
  });
  fields.swap.addEventListener('click', () => {
    if (keys.size) commitEnds(toggleDcSwap(context().project.dcEnds || {}, keys));
  });
  /** The connection point of one string, picked on the map: the string joins the selection. */
  function setConnection(key, at, add = false) {
    if (!keys.has(key)) select([key], add ? 'add' : 'replace');
    commitEnds(applyDcPoint(context().project.dcEnds || {}, key, at));
  }
  fields.pin.addEventListener('click', () => {
    const { project, solution } = context();
    const placements = { ...project.placements };
    if (focus.inverters.every((inverter) => pinned(project, inverter))) {
      for (const inverter of focus.inverters) delete placements[inverter];
    } else {
      for (const inverter of focus.inverters) {
        const point = solution.inverters[inverter]?.point;
        if (!pinned(project, inverter) && point) placements[inverter] = point;
      }
    }
    commit({ ...project, placements });
  });
  for (const [field, key] of [[fields.spacing, 'spacing'], [fields.lead, 'moduleLead']]) {
    const accept = () => {
      const { project } = context();
      const value = key === 'moduleLead' && !field.value.trim() ? null : parseNum(field.value);
      if (value !== null && !(Number.isFinite(value) && value > 0)) {
        toast(t('ly.el.badValue'));
        field.value = project[key] == null ? '' : format(project[key]);
        return;
      }
      if (value !== project[key]) commit({ ...project, [key]: value });
    };
    field.addEventListener('blur', accept);
    field.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') { event.preventDefault(); field.blur(); }
    });
  }
  for (const layer of layers) layer.addEventListener('change', () => {
    const { project } = context();
    commit({ ...project, visible: { ...project.visible, [layer.dataset.electricalLayer]: layer.checked } }, false);
  });
  fields.remove.addEventListener('click', () => {
    const { project } = context();
    const index = Number(fields.trenches.value);
    const acTrenches = Object.fromEntries(Object.entries(project.acTrenches)
      .filter(([, trench]) => trench !== index)
      .map(([inverter, trench]) => [inverter, trench > index ? trench - 1 : trench]));
    commit({ ...project, acTrenches, trenches: project.trenches.filter((_, i) => i !== index) });
  });
  fields.entry.addEventListener('change', () => {
    const trench = Number(fields.entry.value);
    if (!focus.inverters.length || !Number.isInteger(trench)) return;
    const { project } = context();
    commit({ ...project, acTrenches: applyAcTrench(project.acTrenches, focus.inverters, trench) });
  });

  /* ── map ─────────────────────────────────────────────────────────── */
  function hitInverter(pt) {
    const { project, solution } = context();
    if (!project.visible.inverters) return -1;
    let best = -1, distance = 12;
    for (const { inverter, point } of solution.inverters) {
      if (!point) continue;
      const [x, y] = map.lonLatToScreen(...point);
      const d = Math.hypot(x - pt.sx, y - pt.sy);
      if (d < distance) { best = inverter; distance = d; }
    }
    return best;
  }

  function pick(pt) {
    const { project, solution, frame } = context();
    const point = [pt.lon, pt.lat];
    if (action !== 'trench') return point;
    const markers = [...solution.inverters.map((inv) => inv.point), project.acPoint];
    let closest = null, distance = 10;
    const consider = (candidate, tolerance) => {
      const [x, y] = map.lonLatToScreen(...candidate);
      const d = Math.hypot(x - pt.sx, y - pt.sy);
      if (d < tolerance && d < distance) { closest = candidate; distance = d; }
    };
    for (const marker of markers) if (marker) consider(marker, 10);
    for (const line of project.trenches) for (const vertex of line) consider(vertex, 8);
    if (closest) return closest;
    for (const line of project.trenches) for (let i = 1; i < line.length; i++) {
      const projected = snapInverterToAxis(point, [line[i - 1], line[i]], frame);
      if (projected) consider(projected, 10);
    }
    return closest || point;
  }

  /** Enter, double click or the Finish button: the trench or the inverter line being drawn. */
  function finishLine() {
    if (points.length < 2) return;
    const { project } = context();
    if (action === 'trench') commit({ ...project, trenches: [...project.trenches, points] });
    else if (action !== 'axis' || !setAxis(points)) return;
    end();
  }

  function click(pt, inside) {
    if (!action || TOOLS.includes(action)) return;
    const point = pick(pt);
    if (!point || !inside(...point)) return;
    const { project } = context();
    if (action === 'move') {
      lockPosition(point);
      end();
      return;
    }
    if (action === 'outlet') {
      commit({ ...project, acPoint: point });
      end();
      return;
    }
    if (!samePoint(points.at(-1), point)) points.push(point);
    refresh();
    redraw();
  }

  function back() {
    if (points.length) { points.pop(); refresh(); redraw(); }
    else end();
  }

  return {
    refresh, reset, click, back, finishLine, hitInverter, hitAxis, insertAxisVertex, removeAxisVertex, setSelection, lockPosition, lockPositions,
    select, selectInverters, clearSelection, moveGroup, movedAxis, setAxis, setConnection,
    picking: () => action === 'pick',
    tool: () => action,
    drawing: () => !!action && !TOOLS.includes(action),
    focus: () => focus,
    draft: (hover, inside) => {
      if (!action || TOOLS.includes(action)) return null;
      const point = hover && pick(hover);
      return { action, points, point: point && inside(...point) ? point : null };
    },
  };
}
