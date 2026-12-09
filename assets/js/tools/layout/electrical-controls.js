import { parseNum, t } from '../../i18n.js?v=__BUILD__';
import { snapInverterToAxis } from './electrical.js?v=__BUILD__';

const samePoint = (a, b) => a && b && a[0] === b[0] && a[1] === b[1];
const stringKey = (inverter, string) => `${inverter}:${string}`;
const option = (value, label) => new Option(label, value);

export function createElectricalControls({ root, map, context, commit, begin, end, status, redraw, format, length, toast }) {
  const $ = (name) => root.querySelector(`#ly-el-${name}`);
  const panel = root.querySelector('#ly-electrical');
  const fields = {
    inverter: $('inverter'), string: $('string'), method: $('method'), pin: $('pin'), move: $('move'),
    spacing: $('spacing'), lead: $('lead'), trenches: $('trench-list'), remove: $('remove-trench'), entry: $('ac-entry'),
    finish: $('finish'), cancel: $('cancel'), issue: $('issue'), result: $('result'), csv: $('csv'), coverage: $('coverage'),
  };
  const layers = [...panel.querySelectorAll('[data-electrical-layer]')];
  let action = null;
  let points = [];
  let selected = -1;
  let string = -1;
  let previousPlan;

  function setOptions(select, values, current) {
    const key = JSON.stringify(values);
    if (select.dataset.options !== key) {
      select.replaceChildren(...values.map(([value, name]) => option(value, name)));
      select.dataset.options = key;
    }
    select.value = String(current);
  }

  function refresh() {
    const { project, plan, solution, stale } = context();
    if (plan !== previousPlan) {
      selected = -1;
      string = -1;
      previousPlan = plan;
    }
    if (!plan) return;
    const placed = solution.inverters.filter(({ point }) => point).length;
    const active = plan.inverters[selected];
    const located = solution.inverters[selected]?.point;
    const pinned = Object.hasOwn(project.placements, selected);
    const strings = active?.strings || [];
    if (string >= strings.length) string = -1;
    const dcRoutes = solution.dc.filter((route) => route.inverter === selected);
    const byString = new Map(dcRoutes.map((route) => [route.string, route]));
    const stringLabel = (index, expected) => {
      const count = byString.get(index)?.placed;
      return count === undefined ? `S${index + 1} · ${expected}` : `S${index + 1} · ${count}/${expected}`;
    };
    setOptions(fields.inverter, [[-1, t('ly.el.none')], ...plan.inverters.map((_, i) => [i, `INV-${i + 1}`])], selected);
    setOptions(fields.string, [[-1, t('ly.el.allStrings')], ...strings.map((expected, i) => [i, stringLabel(i, expected)])], string);
    fields.method.value = string < 0 ? '' : project.dcModes[stringKey(selected, string)] || 'chain';
    fields.string.disabled = !active;
    fields.method.disabled = !active || string < 0;
    fields.coverage.hidden = !dcRoutes.length;
    fields.coverage.textContent = dcRoutes.map(({ string, expected }) => stringLabel(string, expected)).join('  ·  ');
    fields.move.disabled = !active;
    fields.pin.disabled = !active || (!located && !pinned);
    fields.pin.textContent = t(pinned ? 'ly.el.unpin' : 'ly.el.pin');
    fields.pin.setAttribute('aria-pressed', String(pinned));
    if (document.activeElement !== fields.spacing) fields.spacing.value = format(project.spacing);
    if (document.activeElement !== fields.lead) fields.lead.value = project.moduleLead == null ? '' : format(project.moduleLead);
    fields.trenches.hidden = fields.remove.hidden = !project.trenches.length;
    const trench = Math.min(Number(fields.trenches.value), project.trenches.length - 1);
    const trenchOptions = project.trenches.map((_, i) => [i, t('ly.el.trench.n', { n: i + 1 })]);
    setOptions(fields.trenches, trenchOptions, Math.max(0, trench));
    setOptions(fields.entry, [[-1, t('ly.el.autoTrench')], ...trenchOptions], project.acTrenches[selected] ?? -1);
    fields.entry.disabled = !active || !trenchOptions.length;
    fields.csv.disabled = !solution.dc.length && !solution.ac.some(({ issue }) => !issue);
    for (const layer of layers) layer.checked = project.visible[layer.dataset.electricalLayer];
    for (const name of ['axis', 'move', 'trench', 'outlet']) $(name).setAttribute('aria-pressed', String(action === name));
    fields.finish.hidden = action !== 'trench';
    fields.finish.disabled = points.length < 2;
    fields.cancel.hidden = !action;
    const dc = byString.get(string);
    const ac = solution.ac.find((route) => route.inverter === selected);
    const summary = [t('ly.el.placed', { placed, total: plan.inverters.length })];
    if (dc?.lengths.positive != null && !dc.issues.includes('no-inverter') && !dc.issues.includes('incomplete')) {
      summary.push(t('ly.el.dcLength', { id: `S${string + 1}`, length: length(dc.metres) }));
    } else if (string < 0 && dcRoutes.length && dcRoutes.every(({ issues }) => !issues.includes('no-inverter') && !issues.includes('incomplete'))) {
      summary.push(t('ly.el.dcTotal', { length: length(dcRoutes.reduce((sum, { metres }) => sum + metres, 0)) }));
    }
    if (ac && !ac.issue) summary.push(t('ly.el.acLength', { length: length(ac.metres) }));
    fields.result.textContent = summary.join(' · ');
    const issues = [];
    if (project.axis && placed < plan.inverters.length) issues.push(t('ly.el.fitAxis'));
    if (stale && project.axis) issues.push(t('ly.el.stale'));
    const incomplete = solution.dc.filter((r) => r.issues.includes('incomplete')).length;
    if (incomplete) issues.push(t('ly.el.incomplete', { n: incomplete }));
    const overlong = solution.dc.filter((r) => r.issues.includes('lead-too-short')).length;
    if (overlong) issues.push(t('ly.el.leadsShort', { n: overlong }));
    if (dc?.issues.includes('lead-too-short')) issues.push(t('ly.el.leadShort'));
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

  function setSelection(inverter) {
    selected = inverter;
    string = -1;
    if (inverter >= 0) panel.open = true;
    refresh();
    redraw();
  }

  function lockPosition(point, inverter = selected) {
    const { project } = context();
    commit({ ...project, placements: { ...project.placements, [inverter]: point } });
  }

  for (const name of ['axis', 'move', 'trench', 'outlet']) $(name).addEventListener('click', () => start(name));
  fields.cancel.addEventListener('click', end);
  fields.finish.addEventListener('click', finishTrench);
  fields.inverter.addEventListener('change', () => {
    if (action === 'move') end();
    setSelection(Number(fields.inverter.value));
  });
  fields.string.addEventListener('change', () => { string = Number(fields.string.value); refresh(); redraw(); });
  fields.method.addEventListener('change', () => {
    if (selected < 0 || string < 0) return;
    const { project } = context();
    const dcModes = { ...project.dcModes };
    const key = stringKey(selected, string);
    if (fields.method.value === 'leapfrog') dcModes[key] = 'leapfrog';
    else delete dcModes[key];
    commit({ ...project, dcModes });
  });
  fields.pin.addEventListener('click', () => {
    const { project, solution } = context();
    if (Object.hasOwn(project.placements, selected)) {
      const placements = { ...project.placements };
      delete placements[selected];
      commit({ ...project, placements });
    } else if (solution.inverters[selected]?.point) lockPosition(solution.inverters[selected].point);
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
    if (selected < 0) return;
    const { project } = context();
    const acTrenches = { ...project.acTrenches };
    const trench = Number(fields.entry.value);
    if (trench < 0) delete acTrenches[selected];
    else acTrenches[selected] = trench;
    commit({ ...project, acTrenches });
  });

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

  function finishTrench() {
    if (action !== 'trench' || points.length < 2) return;
    const { project } = context();
    commit({ ...project, trenches: [...project.trenches, points] });
    end();
  }

  function click(pt, inside) {
    if (!action) return;
    const point = pick(pt);
    if (!point || !inside(...point)) return;
    const { project, frame } = context();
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
    if (action === 'axis' && points.length) {
      const axis = [points[0], point];
      if (samePoint(...axis) || !snapInverterToAxis(point, axis, frame)) { toast(t('ly.el.badAxis')); return; }
      commit({ ...project, axis });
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
    refresh, reset, click, back, finishTrench, hitInverter, setSelection, lockPosition,
    focus: () => ({ inverter: selected, string }),
    draft: (hover, inside) => {
      if (!action) return null;
      const point = hover && pick(hover);
      return { action, points, point: point && inside(...point) ? point : null };
    },
  };
}
