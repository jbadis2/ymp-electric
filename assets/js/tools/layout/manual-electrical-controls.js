import { t } from '../../i18n.js?v=__BUILD__';
import { manualModuleKey, manualRouteAnchors, manualRouteKey } from './manual-electrical.js?v=__BUILD__';
import { applyStringPattern, autoHomeRuns, stringFromTerminals } from './manual-stringing.js?v=__BUILD__';

const stringName = (id) => `S${id + 1}`;
const inverterName = ({ id, name }) => name || `INV-${id + 1}`;
const selectedId = (value) => value === '' ? null : Number(value);
const samePoint = (a, b) => a && b && Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-10;

/** Selection and drafts belong to the drawing session. Only an explicit edit changes the project. */
export function createManualElectricalControls(app, { commit, begin, end, status }) {
  const { $, root, state, map, toast } = app;
  const el = (name) => $(`#ly-el-${name}`);
  const panel = $('#ly-electrical');
  const layers = [...panel.querySelectorAll('[data-electrical-layer]')];
  const optionsCache = new WeakMap();
  let action = null;
  let selectedStrings = new Set(), selectedInverter = null;
  let routeSelection = '';
  // modules per string, kept between sessions
  const STRINGING_KEY = 'ymp:ly-stringing';
  const stringing = (() => {
    try { return JSON.parse(localStorage.getItem(STRINGING_KEY)) || {}; } catch { return {}; }
  })();

  const project = () => state.manualElectrical;
  const solution = () => app.electricalSolution;
  const liveLayout = () => Boolean(app.layout && !app.stale);
  const inverter = () => project().inverters.find(({ id }) => id === selectedInverter);
  const oneString = () => selectedStrings.size === 1
    ? project().strings.find(({ id }) => selectedStrings.has(id)) : null;
  const picked = () => project().strings.filter(({ id }) => selectedStrings.has(id));
  const routeRecord = (route) => project().routes.find((saved) => manualRouteKey(saved) === manualRouteKey(route));
  const refreshMap = () => { refresh(); map.redraw(); };

  function setOptions(select, options, value) {
    const key = JSON.stringify(options);
    if (optionsCache.get(select) !== key) {
      select.replaceChildren(...options.map(([id, label]) => {
        const option = document.createElement('option');
        option.value = id;
        option.textContent = label;
        return option;
      }));
      optionsCache.set(select, key);
    }
    select.value = String(value ?? '');
  }

  function routeChoices() {
    const routes = [], string = oneString(), target = inverter();
    if (string?.inverter != null) {
      for (const kind of ['positive', 'negative']) {
        routes.push({ kind, string: string.id, inverter: string.inverter });
      }
    }
    if (target && project().acPoint) routes.push({ kind: 'ac', inverter: target.id });
    return routes;
  }

  function routeLabel(route) {
    const target = project().inverters.find(({ id }) => id === route.inverter);
    const name = t(`ly.manual.route.${route.kind}`, {
      string: stringName(route.string),
      inverter: target ? inverterName(target) : '',
    });
    if (!routeRecord(route)) return name;
    return t(manualRouteAnchors(solution(), route) ? 'ly.manual.route.saved' : 'ly.manual.route.pending', { route: name });
  }

  function stringSize() {
    const saved = Number(stringing.size);
    if (Number.isInteger(saved) && saved >= 1) return saved;
    return app.layout?.result?.tables?.[0]?.cols || 14;
  }

  const freeModule = (tableId, slot) => {
    const mod = findModule(tableId, slot);
    return Boolean(mod) && !state.removed.has(mod.key) && ownerOf(mod) == null;
  };

  /** The string from the clicked + to the hovered or clicked −. */
  function fromTerminals(minus) {
    return stringFromTerminals({ tables: app.layout.result.tables, plus: action.first, minus, size: stringSize(), free: freeModule });
  }

  /** The next string number: after the highest one in use, so S1 again on an empty plan. */
  const freeId = (data) => data.strings.reduce((top, { id }) => Math.max(top, id + 1), 0);

  const freeCount = () => (liveLayout() ? app.layout.mods.filter((mod) => !state.removed.has(mod.key) && !app.layout.manualAssignments?.has(mod.key)).length : 0);

  /** The table of the selected strings, when they all lie on one. */
  function patternTable() {
    const strings = picked();
    if (!strings.length) return null;
    const ids = new Set(strings.flatMap(({ modules }) => modules.map(({ tableId }) => tableId)));
    return ids.size === 1 ? [...ids][0] : null;
  }
  /** Every string that lies wholly on the table: the template to copy. */
  const tableStrings = (tableId) => project().strings.filter(({ modules }) => modules.every((ref) => ref.tableId === tableId));

  /** Strings to cable automatically: the selected ones on an inverter, or all of the selected inverter. */
  function autoRouteTargets() {
    const sol = solution();
    const strings = picked().length ? picked() : selectedInverter != null
      ? project().strings.filter(({ inverter: id }) => id === selectedInverter) : [];
    return strings.filter(({ id, inverter: owner }) => owner != null && sol.stringById.get(id)?.terminals);
  }

  function autoRoute() {
    const targets = autoRouteTargets();
    if (!targets.length || !liveLayout()) return;
    const sol = solution(), frame = app.layout.frame, data = project();
    const local = (p) => frame.toLocal(...p);
    const routes = [];
    for (const inverterId of new Set(targets.map(({ inverter: id }) => id))) {
      const device = sol.inverterById.get(inverterId);
      if (!device) continue;
      const ends = [];
      for (const string of targets.filter(({ inverter: id }) => id === inverterId)) {
        const solved = sol.stringById.get(string.id);
        for (const kind of ['positive', 'negative']) {
          const ref = (kind === 'positive') !== string.reversed ? string.modules[0] : string.modules.at(-1);
          ends.push({ key: `${kind}:${string.id}`, kind, string: string.id, tableId: ref.tableId, point: local(solved.terminals[kind]) });
        }
      }
      const runs = autoHomeRuns({ tables: app.layout.result.tables, ends, inverter: local(device.point) });
      for (const { key, kind, string } of ends) {
        routes.push({ kind, string, inverter: inverterId, waypoints: (runs.get(key) || []).map((p) => frame.toLonLat(...p)) });
      }
    }
    const replaced = new Set(routes.map(manualRouteKey));
    commit({ ...data, routes: [...data.routes.filter((route) => !replaced.has(manualRouteKey(route))), ...routes] });
    toast(t('ly.manual.autoRouted', { n: routes.length }));
  }

  function applyPattern() {
    const source = patternTable();
    if (!liveLayout()) return;
    if (!source) { toast(t('ly.manual.patternPick')); return; }
    const data = project();
    const owners = app.layout.manualAssignments;
    const busy = (tableId, slot) => {
      const mod = findModule(tableId, slot);
      return !mod || owners?.has(mod.key);
    };
    const copies = applyStringPattern({
      tables: app.layout.result.tables, source, strings: tableStrings(source).map(({ modules }) => modules),
      mirror: el('mirror').checked, taken: busy,
      skip: (tableId, slot) => { const mod = findModule(tableId, slot); return !mod || state.removed.has(mod.key); },
    });
    if (!copies.length) { toast(t('ly.manual.patternNone')); return; }
    let next = freeId(data);
    const added = copies.map((cells) => ({
      id: next++, inverter: null, reversed: false,
      modules: cells.map(({ tableId, slot }) => findModule(tableId, slot).ref),
    }));
    selectedStrings = new Set([...selectedStrings, ...added.map(({ id }) => id)]);
    commit({ ...data, nextString: next, strings: [...data.strings, ...added] });
    toast(t('ly.manual.patternDone', { n: added.length }));
  }

  /** Box selection on screen: every string with a module centre inside. */
  function pickBox(x0, y0, x1, y1, add) {
    if (!liveLayout()) return;
    const [lx, hx, ly, hy] = [Math.min(x0, x1), Math.max(x0, x1), Math.min(y0, y1), Math.max(y0, y1)];
    if (!add) { selectedStrings = new Set(); }
    for (const mod of app.layout.mods) {
      const owner = app.layout.manualAssignments?.get(mod.key);
      if (owner == null || selectedStrings.has(owner.string)) continue;
      const [x, y] = map.lonLatToScreen(...mod.center);
      if (x >= lx && x <= hx && y >= ly && y <= hy) selectedStrings.add(owner.string);
    }
    for (const { id, point } of project().inverters) {
      const [x, y] = map.lonLatToScreen(...point);
      if (x >= lx && x <= hx && y >= ly && y <= hy) { selectedInverter = id; break; }
    }
    refreshMap();
  }

  function refresh() {
    const data = project(), active = drawing(), strings = picked(), one = oneString(), target = inverter();
    if (strings.length !== selectedStrings.size) selectedStrings = new Set(strings.map(({ id }) => id));
    if (!target) selectedInverter = null;
    const hasItems = data.strings.length > 0 || data.inverters.length > 0;
    el('add-string').disabled = (active && !autoWiring()) || !liveLayout();
    el('add-string').setAttribute('aria-pressed', String(autoWiring()));
    el('add-string').title = liveLayout() ? '' : t('ly.manual.hint.fill');
    el('add-inverter').disabled = active || !liveLayout();
    el('add-inverter').title = liveLayout() ? '' : t('ly.manual.hint.fill');
    el('pick').hidden = !hasItems;
    el('pick').disabled = active;
    el('pick').setAttribute('aria-pressed', String(picking()));
    el('selection').hidden = active || !hasItems;
    el('string-field').hidden = !data.strings.length;
    el('inverter-field').hidden = !data.inverters.length;
    const stringOptions = [['', t('ly.manual.chooseStrings')]];
    if (data.strings.length > 1) stringOptions.push(['all', t('ly.manual.allStrings')]);
    if (strings.length > 1 && strings.length < data.strings.length) stringOptions.push(['multiple', t('ly.manual.manyStrings', { n: strings.length })]);
    for (const item of data.strings) stringOptions.push([item.id, stringName(item.id)]);
    setOptions(el('string'), stringOptions, strings.length > 1 ? (strings.length === data.strings.length ? 'all' : 'multiple') : one?.id);
    setOptions(el('inverter'), [['', t('ly.manual.chooseInverter')], ...data.inverters.map((item) => [item.id, inverterName(item)])], target?.id);

    const info = [];
    if (one) {
      const owner = data.inverters.find(({ id }) => id === one.inverter);
      const pending = solution().strings.find(({ id }) => id === one.id)?.pending;
      info.push(t('ly.manual.selectedPanels', { n: one.modules.length }));
      info.push(owner ? inverterName(owner) : t('ly.manual.unassigned'));
      if (pending) info.push(t('ly.manual.missingPanels', { n: pending }));
    } else if (target && !strings.length) {
      info.push(t('ly.manual.inverterStrings', { n: data.strings.filter(({ inverter: id }) => id === target.id).length }));
    }
    el('selection-info').textContent = info.join(' · ');
    el('selection-info').hidden = !info.length;
    el('assign').hidden = !target || !strings.some(({ inverter: id }) => id !== target.id);
    el('detach').hidden = !strings.some(({ inverter: id }) => id != null);
    el('auto-route').hidden = !autoRouteTargets().length;
    el('pattern').disabled = (active && !autoWiring()) || !data.strings.length || !liveLayout();
    el('mirror-field').hidden = !data.strings.length;
    const size = el('size');
    if (size !== document.activeElement) size.value = String(stringSize());
    const free = data.strings.length ? freeCount() : 0;
    el('free').hidden = !free;
    el('free').textContent = free ? t('ly.manual.freePanels', { n: free }) : '';
    el('delete-strings').hidden = strings.length < 2;

    el('object-tools').hidden = !one && !target;
    el('string-tools').hidden = !one;
    el('edit-string').disabled = !liveLayout();
    el('inverter-tools').hidden = !target;
    const name = el('inverter-name');
    name.placeholder = target ? `INV-${target.id + 1}` : '';
    if (name !== document.activeElement || name.dataset.inverter !== String(target?.id)) name.value = target?.name || '';
    name.dataset.inverter = String(target?.id);

    const routes = routeChoices();
    const current = routes.find((route) => manualRouteKey(route) === routeSelection) || routes[0];
    routeSelection = current ? manualRouteKey(current) : '';
    el('routes').hidden = !current;
    setOptions(el('route'), routes.map((route) => [manualRouteKey(route), routeLabel(route)]), routeSelection);
    const existing = current && routeRecord(current);
    el('draw-route').textContent = t(existing ? 'ly.manual.redrawRoute' : 'ly.manual.drawRoute');
    el('draw-route').disabled = !current || !manualRouteAnchors(solution(), current);
    el('draw-route').title = current && el('draw-route').disabled ? t('ly.manual.routeUnavailable') : '';
    el('delete-route').hidden = !existing;
    el('delete-route').setAttribute('aria-label', t('ly.manual.removeRoute'));
    el('ac-tools').hidden = active || (!liveLayout() && !data.acPoint && !data.trenches.length);
    const trench = el('trench-list');
    const trenchIndex = Math.min(Number(trench.value) || 0, data.trenches.length - 1);
    trench.hidden = el('remove-trench').hidden = !data.trenches.length;
    setOptions(trench, data.trenches.map((_, i) => [i, t('ly.el.trench.n', { n: i + 1 })]), trenchIndex);
    el('display').hidden = active || (!hasItems && !data.acPoint);
    for (const layer of layers) layer.checked = data.visible[layer.dataset.electricalLayer];
    el('csv').disabled = !solution().dc.some(({ metres }) => metres > 0) && !solution().ac.some(({ metres }) => metres > 0);

    refreshDraft();
  }

  function refreshDraft() {
    const active = drawing();
    el('draft').hidden = !active;
    el('finish').hidden = !action || !['string', 'route', 'trench'].includes(action.type);
    el('finish').disabled = !canFinish();
    const auto = autoWiring();
    if (auto) el('finish').hidden = true;
    el('clear-draft').hidden = action?.type !== 'string' || auto || !action.modules.length;
    const autoHint = auto && t(action.first ? 'ly.manual.hint.endsLast' : 'ly.manual.hint.ends');
    el('draft-info').textContent = !active ? '' : auto ? autoHint : action.type === 'string'
      ? `${t('ly.manual.hint.string')} ${t('ly.manual.selectedPanels', { n: action.modules.length })}`
      : t(hint(action.type));
    if (action) status(auto ? autoHint : t(hint(action.type)));
  }

  const hint = (type) => ({
    string: 'ly.manual.hint.string', inverter: 'ly.manual.hint.inverter', move: 'ly.el.hint.move',
    outlet: 'ly.el.hint.outlet', trench: 'ly.el.hint.trench', route: 'ly.manual.hint.route', pick: 'ly.manual.hint.pick',
  })[type];
  const picking = () => action?.type === 'pick';
  /** A new string from its first and last module, wired by the chosen method. */
  const autoWiring = () => action?.type === 'string' && action.id == null;
  const drawing = () => Boolean(action && !picking());
  const reset = () => { action = null; };
  const clearSelection = () => { selectedStrings = new Set(); selectedInverter = null; routeSelection = ''; };

  function start(next) {
    action = next;
    begin();
    refreshMap();
  }

  function stop(next) {
    reset();
    if (next) commit(next);
    end();
  }

  function startString(item = null) {
    if (!liveLayout()) return;
    const modules = [...(item?.modules || [])];
    start({ type: 'string', id: item?.id, modules, keys: new Set(modules.map(manualModuleKey)) });
  }

  function ownerOf(module) {
    const owner = app.layout.manualAssignments?.get(module.key);
    return owner && owner.string !== action.id ? owner.string : null;
  }

  function autoEnd(module) {
    if (!module?.ref) return;
    const taken = ownerOf(module);
    if (taken != null) { toast(t('ly.manual.panelTaken', { string: stringName(taken) })); return; }
    if (!action.first) {
      action.first = module.ref;
      refreshDraft();
      map.redraw();
      return;
    }
    const result = fromTerminals(module.ref);
    if (result.error) {
      if (result.error === 'same') return;
      const key = { long: 'ly.manual.err.long', shape: 'ly.manual.err.shape', odd: 'ly.manual.err.odd', row: 'ly.manual.err.row' }[result.error];
      toast(key ? t(key, { n: stringSize() }) : t('ly.manual.routeUnavailable'));
      return;
    }
    const mods = result.modules.map(({ tableId, slot }) => findModule(tableId, slot)).filter(Boolean);
    const busy = mods.map(ownerOf).find((owner) => owner != null);
    if (busy != null) { toast(t('ly.manual.panelTaken', { string: stringName(busy) })); return; }
    const data = project(), id = freeId(data);
    selectedStrings = new Set([id]);
    action.first = null;
    commit({ ...data, nextString: Math.max(data.nextString, id + 1), strings: [...data.strings, { id, modules: mods.map(({ ref }) => ref), inverter: null, reversed: false }] });
    toast(result.short ? t('ly.manual.shortString', { string: stringName(id), n: mods.length, size: stringSize() })
      : t('ly.manual.autoSaved', { string: stringName(id), n: mods.length }));
    refreshDraft();
  }

  const slotIndex = new WeakMap();
  function findModule(tableId, slot) {
    let index = slotIndex.get(app.layout);
    if (!index) {
      index = new Map(app.layout.mods.map((mod) => [`${mod.ref.tableId}|${mod.ref.slot}`, mod]));
      slotIndex.set(app.layout, index);
    }
    return index.get(`${tableId}|${slot}`) || null;
  }

  function addModules(modules) {
    if (action?.type !== 'string' || !liveLayout()) return;
    if (autoWiring()) { if (modules.length === 1) autoEnd(modules[0]); return; }
    let updated = false;
    for (const module of modules) {
      if (!module?.ref) continue;
      const ref = manualModuleKey(module.ref);
      if (action.keys.has(ref)) continue;
      const owner = app.layout.manualAssignments?.get(module.key);
      if (owner && owner.string !== action.id) {
        if (action.lastRejected !== owner.string) toast(t('ly.manual.panelTaken', { string: stringName(owner.string) }));
        action.lastRejected = owner.string;
        continue;
      }
      action.lastRejected = null;
      action.keys.add(ref);
      action.modules.push(module.ref);
      updated = true;
    }
    if (updated) { refreshDraft(); map.redraw(); }
  }

  function hitInverter(pt) {
    if (!project().visible.inverters) return null;
    let best = null, distance = 12;
    for (const { id, point } of project().inverters) {
      const [x, y] = map.lonLatToScreen(...point);
      const d = Math.hypot(x - pt.sx, y - pt.sy);
      if (d >= distance) continue;
      best = id;
      distance = d;
    }
    return best;
  }

  function pick(pt, module) {
    const id = hitInverter(pt);
    const toggle = pt.e.shiftKey || pt.e.ctrlKey || pt.e.metaKey;
    if (id != null) selectedInverter = id;
    else {
      const string = module && app.layout?.manualAssignments?.get(module.key)?.string;
      if (!toggle) selectedStrings.clear();
      if (string != null) {
        if (toggle && selectedStrings.has(string)) selectedStrings.delete(string);
        else selectedStrings.add(string);
      } else if (!toggle) selectedInverter = null;
    }
    refreshMap();
  }

  function registerPoint(point) {
    if (!action) return;
    const data = project();
    if (action.type === 'inverter') {
      selectedInverter = data.nextInverter;
      // PVcase semi-auto: the strings selected beforehand go to the new inverter.
      const taking = new Set(picked().map(({ id }) => id));
      stop({
        ...data, nextInverter: data.nextInverter + 1, inverters: [...data.inverters, { id: selectedInverter, point }],
        strings: data.strings.map((string) => (taking.has(string.id) ? { ...string, inverter: selectedInverter } : string)),
        routes: taking.size ? withoutRoutes(taking) : data.routes,
      });
    } else if (action.type === 'move') {
      stop({ ...data, inverters: data.inverters.map((item) => (item.id === action.id ? { ...item, point } : item)) });
    } else if (action.type === 'outlet') {
      stop({ ...data, acPoint: point });
    } else if (action.type === 'route' || action.type === 'trench') {
      const anchors = action.type === 'route' && manualRouteAnchors(solution(), action.route);
      if (samePoint(point, action.points.at(-1)) || samePoint(point, anchors?.start) || samePoint(point, anchors?.end)) return;
      action.points.push(point);
      refreshDraft();
      map.redraw();
    }
  }

  const withoutRoutes = (changed) => project().routes.filter(({ kind, string }) => kind === 'ac' || !changed.has(string));

  function canFinish() {
    if (action?.type === 'string') return action.modules.length > 0 && liveLayout();
    if (action?.type === 'trench') return action.points.length >= 2 && action.points.some((point) => !samePoint(point, action.points[0]));
    if (action?.type === 'route') {
      const anchors = manualRouteAnchors(solution(), action.route);
      return anchors && (!samePoint(anchors.start, anchors.end) || action.points.length > 0);
    }
    return false;
  }

  function finish() {
    if (!canFinish()) {
      if (action?.type === 'route') toast(t('ly.manual.routeEmpty'));
      return;
    }
    const data = project();
    if (action.type === 'string') {
      const old = data.strings.find(({ id }) => id === action.id);
      const id = old?.id ?? data.nextString;
      const modules = action.modules;
      const item = { id, modules, inverter: old?.inverter ?? null, reversed: old?.reversed ?? false };
      const movedEnds = old && (manualModuleKey(old.modules[0]) !== manualModuleKey(modules[0])
        || manualModuleKey(old.modules.at(-1)) !== manualModuleKey(modules.at(-1)));
      selectedStrings = new Set([id]);
      stop({
        ...data,
        nextString: old ? data.nextString : id + 1,
        strings: old ? data.strings.map((string) => (string.id === id ? item : string)) : [...data.strings, item],
        routes: movedEnds ? withoutRoutes(new Set([id])) : data.routes,
      });
    } else if (action.type === 'trench') {
      stop({ ...data, trenches: [...data.trenches, action.points] });
    } else {
      const route = { ...action.route, waypoints: action.points };
      routeSelection = manualRouteKey(route);
      stop({ ...data, routes: [...data.routes.filter((saved) => manualRouteKey(saved) !== routeSelection), route] });
    }
  }

  function back() {
    if (autoWiring()) {
      if (!action.first) return false;
      action.first = null;
    } else if (action?.type === 'string') {
      const removed = action.modules.pop();
      if (removed) action.keys.delete(manualModuleKey(removed));
    }
    else if (action?.points) action.points.pop();
    else return false;
    refreshDraft();
    map.redraw();
    return true;
  }

  function assign(id) {
    const data = project();
    const changed = new Set(picked().filter(({ inverter: owner }) => owner !== id).map((string) => string.id));
    if (!changed.size) return;
    commit({ ...data, strings: data.strings.map((string) => (changed.has(string.id) ? { ...string, inverter: id } : string)), routes: withoutRoutes(changed) });
  }

  function focus() {
    const ids = new Set(picked().flatMap(({ inverter: id }) => id == null ? [] : [id]));
    if (selectedInverter != null) ids.add(selectedInverter);
    if (!ids.size && !selectedStrings.size) return null;
    return {
      size: selectedStrings.size || ids.size,
      has: (id, string = -1) => string < 0 ? ids.has(id)
        : selectedStrings.size ? selectedStrings.has(string) : id === selectedInverter,
    };
  }

  function preview(pt, insideAoi) {
    if (!drawing()) return null;
    const point = pt && insideAoi(pt.lon, pt.lat) ? [pt.lon, pt.lat] : null;
    if (autoWiring()) {
      const first = action.first && app.layout?.moduleByRef?.get(manualModuleKey(action.first));
      if (!first) return { action: 'string', points: [], modules: [] };
      const hover = pt && app.moduleAt?.(pt);
      const result = hover?.ref ? fromTerminals(hover.ref) : null;
      const modules = result?.modules ? result.modules.map(({ tableId, slot }) => findModule(tableId, slot)).filter(Boolean) : [first];
      return { action: 'string', points: modules.map(({ center }) => center), modules };
    }
    if (action.type === 'string') {
      const modules = action.modules.map((ref) => app.layout?.moduleByRef?.get(manualModuleKey(ref)))
        .filter((module) => module && !state.removed.has(module.key));
      return { action: 'string', points: modules.map(({ center }) => center), modules };
    }
    if (action.type === 'route') {
      const anchors = manualRouteAnchors(solution(), action.route);
      if (!anchors) return null;
      const points = [anchors.start, ...action.points];
      if (point && !samePoint(point, points.at(-1)) && !samePoint(point, anchors.end)) points.push(point);
      points.push(anchors.end);
      return { action: 'route', points };
    }
    return { action: action.type, points: action.points || [], point };
  }

  el('add-string').addEventListener('click', () => { if (autoWiring()) stop(); else startString(); });
  el('edit-string').addEventListener('click', () => {
    const item = oneString();
    if (item) startString(item);
  });
  el('add-inverter').addEventListener('click', () => { if (liveLayout()) start({ type: 'inverter' }); });
  el('move').addEventListener('click', () => { if (inverter()) start({ type: 'move', id: selectedInverter }); });
  el('outlet').addEventListener('click', () => start({ type: 'outlet' }));
  el('trench').addEventListener('click', () => start({ type: 'trench', points: [] }));
  el('pick').addEventListener('click', () => { if (picking()) stop(); else start({ type: 'pick' }); });
  el('finish').addEventListener('click', finish);
  el('cancel').addEventListener('click', () => stop());
  el('clear-draft').addEventListener('click', () => {
    if (action?.type === 'string') {
      action.modules = [];
      action.keys.clear();
      refreshDraft();
      map.redraw();
    }
  });
  el('string').addEventListener('change', ({ target }) => {
    if (target.value === 'multiple') return;
    if (target.value === 'all') { selectedStrings = new Set(project().strings.map(({ id }) => id)); refreshMap(); return; }
    const id = selectedId(target.value);
    selectedStrings = new Set(id == null ? [] : [id]);
    refreshMap();
  });
  el('inverter').addEventListener('change', ({ target }) => { selectedInverter = selectedId(target.value); refreshMap(); });
  el('assign').addEventListener('click', () => { if (inverter()) assign(selectedInverter); });
  el('detach').addEventListener('click', () => assign(null));
  el('inverter-name').addEventListener('change', ({ target }) => {
    const item = inverter(), data = project(), name = target.value.trim();
    if (item && name !== (item.name || '')) {
      commit({ ...data, inverters: data.inverters.map((entry) => (entry.id === item.id ? { ...entry, name } : entry)) });
    }
  });
  el('swap').addEventListener('click', () => {
    const item = oneString(), data = project();
    if (item) commit({ ...data, strings: data.strings.map((entry) => (entry.id === item.id ? { ...entry, reversed: !entry.reversed } : entry)),
      routes: withoutRoutes(new Set([item.id])) });
  });
  el('auto-route').addEventListener('click', autoRoute);
  const saveStringing = () => localStorage.setItem(STRINGING_KEY, JSON.stringify(stringing));
  el('size').addEventListener('change', ({ target }) => {
    const value = Math.round(Number(target.value));
    if (value >= 2 && value <= 200) { stringing.size = value; saveStringing(); }
    target.value = String(stringSize());
  });
  el('pattern').addEventListener('click', () => { if (autoWiring()) stop(); applyPattern(); });
  el('delete-strings').addEventListener('click', () => {
    const gone = new Set(picked().map(({ id }) => id)), data = project();
    if (!gone.size) return;
    selectedStrings = new Set();
    commit({ ...data, strings: data.strings.filter(({ id }) => !gone.has(id)), routes: withoutRoutes(gone) });
  });
  el('delete-string').addEventListener('click', () => {
    const item = oneString(), data = project();
    if (item) commit({ ...data, strings: data.strings.filter(({ id }) => id !== item.id), routes: withoutRoutes(new Set([item.id])) });
  });
  el('delete-inverter').addEventListener('click', () => {
    const item = inverter(), data = project();
    if (!item) return;
    commit({
      ...data,
      inverters: data.inverters.filter(({ id }) => id !== item.id),
      strings: data.strings.map((entry) => (entry.inverter === item.id ? { ...entry, inverter: null } : entry)),
      routes: data.routes.filter(({ inverter: id }) => id !== item.id),
    });
  });
  el('remove-trench').addEventListener('click', () => {
    const index = selectedId(el('trench-list').value), data = project();
    if (index != null) commit({ ...data, trenches: data.trenches.filter((_, i) => i !== index) });
  });
  el('route').addEventListener('change', ({ target }) => { routeSelection = target.value; refreshMap(); });
  el('draw-route').addEventListener('click', () => {
    const route = routeChoices().find((item) => manualRouteKey(item) === routeSelection);
    if (route && manualRouteAnchors(solution(), route)) start({ type: 'route', route, points: [] });
  });
  el('delete-route').addEventListener('click', () => {
    const data = project();
    commit({ ...data, routes: data.routes.filter((item) => manualRouteKey(item) !== routeSelection) });
  });
  for (const layer of layers) layer.addEventListener('change', () => {
    const data = project();
    commit({ ...data, visible: { ...data.visible, [layer.dataset.electricalLayer]: layer.checked } }, false);
  });
  panel.addEventListener('toggle', () => {
    if (panel.open) return;
    clearSelection();
    if (action) stop();
    else refreshMap();
  });
  el('ac-tools').addEventListener('toggle', () => map.redraw());

  return {
    refresh, reset, clearSelection, picking, drawing, focus, preview, pick, hitInverter, addModules, registerPoint, finish, back,
    cancel: () => stop(),
    type: () => action?.type,
    snapRoute: () => action?.type === 'route' || action?.type === 'trench',
    showTrenches: () => panel.open && (el('ac-tools').open || action?.type === 'route' || action?.type === 'trench'),
    selectedModules: () => picked().flatMap(({ modules }) => modules),
    autoWiring, pickBox,
    open: () => panel.open && liveLayout(),
  };
}
