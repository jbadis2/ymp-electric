import { t } from '../../i18n.js?v=__BUILD__';
import { availableStringIds, manualModuleKey, manualRouteAnchors, manualRouteKey } from './manual-electrical.js?v=__BUILD__';
import { applyStringPattern, groupTables, stringFromTables, stringFromTerminals } from './manual-stringing.js?v=__BUILD__';
import { routeStringCables } from './cable-router.js?v=__BUILD__';

const stringName = (id) => `STR ${id + 1}`;
const inverterName = ({ id, name }) => name || `INV-${id + 1}`;
const selectedId = (value) => value === '' ? null : Number(value);
const samePoint = (a, b) => a && b && Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-10;
const DC_SIDES = ['positive', 'negative'];

/** Selection and drafts belong to the drawing session. Only an explicit edit changes the project. */
export function createManualElectricalControls(app, { commit, begin, end, status }) {
  const { $, root, state, map, toast } = app;
  const el = (name) => $(`#ly-el-${name}`);
  const panel = $('#ly-electrical');
  const layers = [...panel.querySelectorAll('[data-electrical-layer]')];
  const wiringButtons = [...panel.querySelectorAll('[data-join-wiring]')];
  const optionsCache = new WeakMap();
  let action = null;
  let inverterDrag = null;
  let selectedStrings = new Set(), selectedInverter = null;
  let routeSelection = '';
  let leftover = null;   // small tables the automatic joining found no partner for
  // modules per string and the wiring of joined tables, kept between sessions
  const STRINGING_KEY = 'ymp:ly-stringing';
  const stringing = (() => {
    try { return JSON.parse(localStorage.getItem(STRINGING_KEY)) || {}; } catch { return {}; }
  })();

  const project = () => state.manualElectrical;
  const solution = () => app.electricalSolution;
  const liveLayout = () => Boolean(app.layout && !app.stale);
  const open = () => panel.open && liveLayout();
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
      for (const kind of DC_SIDES) {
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
    const saved = routeRecord(route);
    if (!saved) return name;
    if (saved.pending || !manualRouteAnchors(solution(), route)) return t('ly.manual.route.pending', { route: name });
    const run = solution().dc.find(({ string }) => string === route.string)?.drawing.find(({ kind }) => kind === route.kind);
    if (run?.issue === 'outside-site') return t('ly.manual.route.outside', { route: name });
    return t(saved.automatic ? 'ly.manual.route.automatic' : 'ly.manual.route.saved', { route: name });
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

  /** Strings on an inverter whose + and − are on the plan: the ones to cable. */
  function autoRouteTargets() {
    const sol = solution();
    return project().strings.filter(({ id, inverter: owner }) => owner != null && sol.stringById.get(id)?.terminals);
  }

  /** Route the requested DC conductors through the aisles and shared crossings. */
  function automaticRoutes(data, targets) {
    if (!targets.length || !liveLayout()) return new Map();
    const sol = solution(), frame = app.layout.frame;
    const local = (p) => frame.toLocal(...p);
    const terminal = (string, kind) => {
      const ref = (kind === 'positive') !== string.reversed ? string.modules[0] : string.modules.at(-1);
      return { tableId: ref.tableId, point: local(sol.stringById.get(string.id).terminals[kind]) };
    };
    const owners = new Set(targets.map(({ inverter: id }) => id));
    const runs = routeStringCables({
      tables: app.layout.result.tables,
      sites: state.sites.map((ring) => ring.map(local)),
      roads: state.roads?.map(({ points, width }) => ({ points: points.map(local), width })),
      strings: targets.map((string) => ({
        key: String(string.id), inverter: string.inverter, sides: string.sides,
        positive: terminal(string, 'positive'), negative: terminal(string, 'negative'),
      })),
      inverters: new Map(data.inverters.filter(({ id }) => owners.has(id)).map(({ id, point }) => [id, local(point)])),
    });
    const routes = new Map();
    for (const { id: string, inverter: owner, sides = DC_SIDES } of targets) {
      const run = runs.get(String(string));
      for (const kind of sides) {
        const path = run?.[kind];
        const route = {
          kind, string, inverter: owner, automatic: true,
          waypoints: path ? path.map((p) => frame.toLonLat(...p)) : [],
          ...(!path && { pending: true }),
        };
        routes.set(manualRouteKey(route), route);
      }
    }
    return routes;
  }

  function autoRoute() {
    const data = project(), routes = automaticRoutes(data, autoRouteTargets());
    if (!routes.size) return;
    let replacedManual = 0;
    for (const saved of data.routes) {
      const key = manualRouteKey(saved), next = routes.get(key);
      if (!next || saved.automatic) continue;
      if (next.pending) routes.delete(key);
      else replacedManual++;
    }
    if (replacedManual && !window.confirm(t('ly.manual.replaceWithAutomatic', { n: replacedManual }))) return;
    if (!routes.size) return;
    commit({ ...data, routes: [...data.routes.filter((route) => !routes.has(manualRouteKey(route))), ...routes.values()] });
    const routed = [...routes.values()].filter(({ pending }) => !pending).length;
    toast(t('ly.manual.autoRouted', { n: routed }));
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
    const ids = availableStringIds(new Set(data.strings.map(({ id }) => id)));
    const added = copies.map((cells) => ({
      id: ids.next().value, inverter: null, reversed: false,
      modules: cells.map(({ tableId, slot }) => findModule(tableId, slot).ref),
    }));
    selectedStrings = new Set([...selectedStrings, ...added.map(({ id }) => id)]);
    commit({ ...data, strings: [...data.strings, ...added] });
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
    const free = !active || autoWiring() || joining();   // the string tools follow one another directly
    el('add-string').disabled = !free || !liveLayout();
    el('add-string').setAttribute('aria-pressed', String(autoWiring()));
    el('add-string').title = liveLayout() ? '' : t('ly.manual.hint.fill');
    el('add-inverter').disabled = active || !liveLayout();
    el('add-inverter').title = liveLayout() ? '' : t('ly.manual.hint.fill');
    el('join').disabled = el('auto-join').disabled = !free || !liveLayout();
    el('join').setAttribute('aria-pressed', String(joining()));
    for (const button of wiringButtons) button.setAttribute('aria-pressed', String(button.dataset.joinWiring === joinWiring()));
    el('pick').hidden = !hasItems;
    el('pick').disabled = active;
    el('pick').setAttribute('aria-pressed', String(picking()));
    el('selection').hidden = active || !hasItems;
    el('string-field').hidden = !data.strings.length;
    el('inverter-field').hidden = !data.inverters.length;
    const stringOptions = [['', t('ly.manual.chooseStrings')]];
    if (data.strings.length > 1) stringOptions.push(['all', t('ly.manual.allStrings')]);
    if (strings.length > 1 && strings.length < data.strings.length) stringOptions.push(['multiple', t('ly.manual.manyStrings', { n: strings.length })]);
    for (const item of [...data.strings].sort((a, b) => a.id - b.id)) stringOptions.push([item.id, stringName(item.id)]);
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
    const warnings = [];
    const outside = solution().dc.reduce((n, { drawing }) => n + drawing.filter(({ issue }) => issue === 'outside-site').length, 0);
    const unrouted = data.routes.filter(({ pending }) => pending).length;
    if (outside) warnings.push(t('ly.manual.outsideRoutes', { n: outside }));
    if (unrouted) warnings.push(t('ly.manual.unroutedConductors', { n: unrouted }));
    el('route-warning').textContent = warnings.join(' · ');
    el('route-warning').hidden = !warnings.length;
    el('pattern').disabled = !free || !data.strings.length || !liveLayout();
    el('mirror-field').hidden = !data.strings.length;
    const size = el('size');
    if (size !== document.activeElement) size.value = String(stringSize());
    const unwired = data.strings.length ? freeCount() : 0;
    el('free').hidden = !unwired;
    el('free').textContent = unwired ? t('ly.manual.freePanels', { n: unwired }) : '';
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
    const autoHint = auto ? t(action.first ? 'ly.manual.hint.endsLast' : 'ly.manual.hint.ends') : joining() && joinHint();
    el('draft-info').textContent = !active ? '' : autoHint ? autoHint : action.type === 'string'
      ? `${t('ly.manual.hint.string')} ${t('ly.manual.selectedPanels', { n: action.modules.length })}`
      : t(hint(action.type));
    if (action) status(autoHint || t(hint(action.type)));
  }

  const hint = (type) => ({
    string: 'ly.manual.hint.string', inverter: 'ly.manual.hint.inverter', move: 'ly.el.hint.move',
    outlet: 'ly.el.hint.outlet', trench: 'ly.el.hint.trench', route: 'ly.manual.hint.route', pick: 'ly.manual.hint.pick',
  })[type];
  const picking = () => action?.type === 'pick';
  /** A new string from its first and last module, wired by the chosen method. */
  const autoWiring = () => action?.type === 'string' && action.id == null;
  /** Joining tables into strings, by clicks on the tables. */
  const joining = () => action?.type === 'join';
  const drawing = () => Boolean(action && !picking());
  const reset = () => { action = null; inverterDrag = null; };
  const clearSelection = () => { selectedStrings = new Set(); selectedInverter = null; routeSelection = ''; leftover = null; };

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
    const data = project(), id = data.nextString;
    selectedStrings = new Set([id]);
    action.first = null;
    commit({ ...data, strings: [...data.strings, { id, modules: mods.map(({ ref }) => ref), inverter: null, reversed: false }] });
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

  /* ── one string from small tables: picked one by one, or grouped automatically ── */
  const joinWiring = () => (stringing.wiring === 'leapfrog' ? 'leapfrog' : 'daisy');
  const tableRules = () => ({
    size: stringSize(),
    live: (id, slot) => {
      const module = findModule(id, slot);
      return Boolean(module) && !state.removed.has(module.key);
    },
    free: (id, slot) => !app.layout.manualAssignments?.has(findModule(id, slot).key),
  });

  function createTableString(tables) {
    if (!liveLayout()) { toast(t('ly.manual.hint.fill')); return; }
    const size = stringSize();
    const result = stringFromTables({ tables, wiring: joinWiring(), ...tableRules() });
    if (result.error) {
      toast(t(`ly.manual.tableString.${result.error}`, { n: result.count, size }));
      return;
    }
    const data = project(), id = data.nextString;
    const modules = result.modules.map(({ tableId, slot }) => findModule(tableId, slot).ref);
    selectedStrings = new Set([id]);
    panel.open = true;
    commit({ ...data, strings: [...data.strings, { id, modules, inverter: null, reversed: false }] });
    toast(t('ly.manual.autoSaved', { string: stringName(id), n: modules.length }));
  }

  const tablesOf = (ids) => ids.map((id) => app.layout.result.tables.find((table) => table.id === id)).filter(Boolean);
  const liveModules = (table) => table.modules.map((_, slot) => findModule(table.id, slot)).filter((mod) => mod && !state.removed.has(mod.key));
  const joinedCount = () => tablesOf(action.tables).reduce((n, table) => n + liveModules(table).length, 0);
  const joinHint = () => (action.tables.length
    ? t('ly.manual.join.count', { n: joinedCount(), size: stringSize() }) : t('ly.manual.hint.join'));

  /** Why a table cannot join the picked ones, as a message; null when it can. */
  function joinError(table) {
    const mods = liveModules(table), size = stringSize(), left = size - joinedCount();
    if (mods.some((mod) => app.layout.manualAssignments?.has(mod.key))) return t('ly.manual.join.taken');
    if (mods.length >= size) return t('ly.manual.join.big', { n: mods.length, size });
    return mods.length > left ? t('ly.manual.join.over', { n: mods.length, left }) : null;
  }

  function pickTable(id) {
    const [table] = joining() && liveLayout() && id ? tablesOf([id]) : [];
    if (!table) return;
    if (action.tables.includes(id)) action.tables = action.tables.filter((other) => other !== id);
    else {
      const error = joinError(table);
      if (error) { toast(error); return; }
      action.tables.push(id);
      if (joinedCount() === stringSize()) {
        const tables = tablesOf(action.tables);
        action.tables = [];
        createTableString(tables);
      }
    }
    refreshDraft();
    map.redraw();
  }

  /** The picked tables with the one under the pointer: wired as they will be once they make a string. */
  function joinPreview(pt) {
    const ids = [...action.tables], hover = pt && app.tableAt(pt);
    if (hover && !ids.includes(hover) && !joinError(tablesOf([hover])[0])) ids.push(hover);
    const key = JSON.stringify([ids, joinWiring(), stringSize()]);
    if (action.preview?.key !== key) {
      const tables = tablesOf(ids);
      const result = stringFromTables({ tables, wiring: joinWiring(), ...tableRules() });
      const modules = result.modules ? result.modules.map(({ tableId, slot }) => findModule(tableId, slot)) : tables.flatMap(liveModules);
      action.preview = { key, modules, points: result.modules ? modules.map(({ center }) => center) : [] };
    }
    return { action: 'string', points: action.preview.points, modules: action.preview.modules };
  }

  /** Every small table without a string, joined where a few of them make one. */
  function joinTables() {
    if (!liveLayout()) return;
    const rules = tableRules(), tables = new Map(app.layout.result.tables.map((table) => [table.id, table]));
    const { groups, left } = groupTables({ tables: [...tables.values()], ...rules });
    const data = project(), ids = availableStringIds(new Set(data.strings.map(({ id }) => id)));
    const added = groups.map((group) => stringFromTables({ tables: group.map((id) => tables.get(id)), wiring: joinWiring(), ...rules }))
      .filter(({ modules }) => modules).map(({ modules }) => ({
        id: ids.next().value, inverter: null, reversed: false,
        modules: modules.map(({ tableId, slot }) => findModule(tableId, slot).ref),
      }));
    if (added.length) {
      selectedStrings = new Set(added.map(({ id }) => id));
      commit({ ...data, strings: [...data.strings, ...added] });
    }
    leftover = left.length ? { project: project(), ids: new Set(left) } : null;
    toast(!added.length ? t('ly.manual.join.none', { size: rules.size })
      : t(left.length ? 'ly.manual.join.doneLeft' : 'ly.manual.join.done', { n: added.length, left: left.length }));
    map.redraw();
  }
  /** The tables left without a partner, marked until the next change. */
  const leftTables = () => (leftover?.project === project() && open() ? leftover.ids : null);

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

  function inverterAt(id, point) {
    const data = project();
    const item = data.inverters.find((entry) => entry.id === id);
    if (!item || samePoint(item.point, point)) return null;
    return { ...data, inverters: data.inverters.map((entry) => (entry === item ? { ...entry, point } : entry)) };
  }

  function moveInverter(id, point) {
    const next = inverterAt(id, point);
    if (!next) return null;
    const automatic = (route) => route.automatic && route.inverter === id;
    const sides = new Map();
    for (const route of next.routes) {
      if (!automatic(route)) continue;
      if (!sides.has(route.string)) sides.set(route.string, []);
      sides.get(route.string).push(route.kind);
    }
    if (!sides.size) return next;
    const targets = autoRouteTargets().filter((string) => sides.has(string.id))
      .map((string) => ({ ...string, sides: sides.get(string.id) }));
    const routes = automaticRoutes(next, targets);
    return { ...next, routes: next.routes.map((route) => automatic(route)
      ? routes.get(manualRouteKey(route)) ?? { ...route, pending: true, waypoints: [] }
      : route) };
  }

  const canMoveInverter = () => panel.open && !drawing();
  const inverterDragTarget = (pt) => canMoveInverter() && app.insideAoi(pt.lon, pt.lat) ? hitInverter(pt) : null;

  function startInverterDrag(pt) {
    const id = inverterDragTarget(pt);
    if (id == null) return false;
    const data = project(), { point } = data.inverters.find((item) => item.id === id);
    const [x, y] = map.lonLatToScreen(...point);
    inverterDrag = { id, data, dx: x - pt.sx, dy: y - pt.sy, point: null };
    return true;
  }

  const liveInverterDrag = () => inverterDrag && inverterDrag.data === project() && canMoveInverter();

  function inverterDragPoint(pt) {
    if (!liveInverterDrag()) return null;
    const point = map.screenToLonLat(pt.sx + inverterDrag.dx, pt.sy + inverterDrag.dy);
    return app.insideAoi(...point) ? point : null;
  }

  function dragInverter(pt) {
    if (!inverterDrag) return false;
    inverterDrag.point = inverterDragPoint(pt);
    map.redraw();
    return true;
  }

  function finishInverterDrag(pt, moved) {
    if (!inverterDrag) return false;
    const { id } = inverterDrag;
    const point = moved && inverterDragPoint(pt);
    inverterDrag = null;
    const next = point && moveInverter(id, point);
    if (next) { selectedInverter = id; commit(next); }
    else map.redraw();
    return true;
  }

  function cancelInverterDrag() {
    if (!inverterDrag) return false;
    inverterDrag = null;
    map.redraw();
    return true;
  }

  const inverterMovePreview = () => liveInverterDrag() && inverterDrag.point
    ? inverterAt(inverterDrag.id, inverterDrag.point) : null;

  const screenDistance = (pt, a, b) => {
    const [ax, ay] = map.lonLatToScreen(...a), [bx, by] = map.lonLatToScreen(...b);
    const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, ((pt.sx - ax) * dx + (pt.sy - ay) * dy) / len)) : 0;
    return Math.hypot(pt.sx - (ax + t * dx), pt.sy - (ay + t * dy));
  };

  /** The strings whose cable, or bridge between tables, passes within a few pixels of the point. */
  function cableStrings(pt, bridges = true) {
    const found = new Set();
    if (!project().visible.dc) return [];
    for (const { string, drawing: lines } of solution().dc || []) {
      for (const { kind, points } of lines) {
        if (kind !== 'positive' && kind !== 'negative' && !(bridges && kind === 'bridge')) continue;
        if (points.some((p, i) => i && screenDistance(pt, points[i - 1], p) < 6)) { found.add(string); break; }
      }
    }
    return [...found];
  }

  /* ── moving a cable: drag the handle in the middle of one of its straight runs ── */
  const MAX_HANDLE_STRINGS = 8;
  let segmentDrag = null;
  /** The cables of the selected strings, ends included (lon/lat). */
  function selectedCables() {
    if (!selectedStrings.size || selectedStrings.size > MAX_HANDLE_STRINGS) return [];
    const sol = solution(), out = [];
    for (const route of project().routes) {
      if (route.kind === 'ac' || route.pending || !selectedStrings.has(route.string)) continue;
      const anchors = manualRouteAnchors(sol, route);
      if (anchors) out.push({ route, points: [anchors.start, ...route.waypoints, anchors.end] });
    }
    return out;
  }
  /** Handles: the middle of each straight run long enough to grab. */
  function segmentHandles() {
    if (!app.layout || action || inverterDrag) return [];
    const seen = new Set(), handles = [];
    for (const { points } of selectedCables()) {
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i];
        const [ax, ay] = map.lonLatToScreen(...a), [bx, by] = map.lonLatToScreen(...b);
        if (Math.hypot(bx - ax, by - ay) < 24) continue;
        const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const key = `${Math.round((ax + bx) / 2)}:${Math.round((ay + by) / 2)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        handles.push({ point: mid, a, b });
      }
    }
    return handles;
  }
  function segmentAt(pt) {
    let best = null, distance = 9;
    for (const handle of segmentHandles()) {
      const [x, y] = map.lonLatToScreen(...handle.point);
      const d = Math.hypot(pt.sx - x, pt.sy - y);
      if (d < distance) { best = handle; distance = d; }
    }
    return best;
  }
  function startSegmentDrag(handle) {
    const frame = app.layout.frame, local = (p) => frame.toLocal(...p);
    const a = local(handle.a), b = local(handle.b);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    segmentDrag = {
      a, b, normal: [-(b[1] - a[1]) / len, (b[0] - a[0]) / len], moved: false,
      lines: selectedCables().map(({ route, points }) => ({ route, points: points.map(local) })),
    };
  }
  function dragSegment(pt) {
    if (!segmentDrag || !liveLayout()) return;
    const { a, b, normal, lines } = segmentDrag, frame = app.layout.frame;
    const p = frame.toLocal(pt.lon, pt.lat);
    const shift = (p[0] - a[0]) * normal[0] + (p[1] - a[1]) * normal[1];
    const move = ([x, y]) => [x + normal[0] * shift, y + normal[1] * shift];
    const near = (u, w) => Math.hypot(u[0] - w[0], u[1] - w[1]) < 0.05;
    const changed = new Map();
    for (const { route, points } of lines) {
      const k = points.findIndex((q, i) => i && ((near(points[i - 1], a) && near(q, b)) || (near(points[i - 1], b) && near(q, a))));
      if (k < 1) continue;
      const next = points.map((q) => [...q]);
      const last = points.length - 1;
      // the ends stay on the terminal and the inverter: a short jog keeps the corners square
      if (k === last) next.splice(last, 0, move(points[last]));
      else next[k] = move(points[k]);
      if (k - 1 === 0) next.splice(1, 0, move(points[0]));
      else next[k - 1] = move(points[k - 1]);
      changed.set(manualRouteKey(route), next.slice(1, -1).map((q) => frame.toLonLat(...q)));
    }
    if (!changed.size) return;
    const data = project();
    const routes = data.routes.map((route) => {
      const waypoints = changed.get(manualRouteKey(route));
      return waypoints ? { ...route, automatic: false, waypoints } : route;
    });
    commit({ ...data, routes }, !segmentDrag.moved);
    segmentDrag.moved = true;
  }
  const endSegmentDrag = () => { segmentDrag = null; };

/* ── eraser: what lies on top goes first (inverter, cables, string), then the modules ── */
  /** The project without the given inverters, strings and routes. */
  function without(data, { inverters = new Set(), strings = new Set(), routes = new Set(), trenches = new Set(), outlet = false }) {
    return {
      ...data,
      inverters: data.inverters.filter(({ id }) => !inverters.has(id)),
      strings: data.strings.filter(({ id }) => !strings.has(id))
        .map((entry) => (inverters.has(entry.inverter) ? { ...entry, inverter: null } : entry)),
      routes: data.routes.filter((route) => !inverters.has(route.inverter) && !strings.has(route.string)
        && !routes.has(manualRouteKey(route)) && !(outlet && route.kind === 'ac')),
      trenches: data.trenches.filter((_, i) => !trenches.has(i)),
      acPoint: outlet ? null : data.acPoint,
    };
  }
  const nearLine = (pt, points, px = 6) => points.some((p, i) => i && screenDistance(pt, points[i - 1], p) < px);

  /** What the eraser would take at the point: one layer, the top one. */
  function eraseTarget(pt, module) {
    const data = project(), sol = solution();
    const inverterId = hitInverter(pt);
    if (inverterId != null) return { inverters: new Set([inverterId]) };
    if (data.acPoint && data.visible.ac) {
      const [x, y] = map.lonLatToScreen(...data.acPoint);
      if (Math.hypot(x - pt.sx, y - pt.sy) < 10) return { outlet: true };
    }
    if (data.visible.ac) {
      const ac = (sol.ac || []).filter(({ points }) => nearLine(pt, points)).map(manualRouteKey);
      if (ac.length) return { routes: new Set(ac) };
    }
    const cables = cableStrings(pt, false);   // a bridge is part of its string
    if (cables.length) {
      return { routes: new Set(data.routes.filter(({ kind, string }) => kind !== 'ac' && cables.includes(string)).map(manualRouteKey)) };
    }
    if (data.visible.ac) {
      const trench = data.trenches.findIndex((line) => nearLine(pt, line));
      if (trench >= 0) return { trenches: new Set([trench]) };
    }
    const owner = module && app.layout?.manualAssignments?.get(module.key);
    if (owner) return { strings: new Set([owner.string]) };
    return null;
  }
  function eraseAt(pt, module) {
    const target = eraseTarget(pt, module);
    if (!target) return false;
    selectedStrings = new Set();
    commit(without(project(), target));
    return true;
  }
  /** A box: every inverter, cable and string in it (or crossing it). False when there is none. */
  function eraseIn(x0, y0, x1, y1) {
    const [lx, hx, ly, hy] = [Math.min(x0, x1), Math.max(x0, x1), Math.min(y0, y1), Math.max(y0, y1)];
    const inside = (p) => { const [x, y] = map.lonLatToScreen(...p); return x >= lx && x <= hx && y >= ly && y <= hy; };
    const crosses = (points) => {
      const screen = points.map((p) => map.lonLatToScreen(...p));
      return screen.some(([x, y], i) => {
        if (x >= lx && x <= hx && y >= ly && y <= hy) return true;
        if (!i) return false;
        // a straight run through the box: sample it
        const [ax, ay] = screen[i - 1];
        for (let k = 1; k < 16; k++) {
          const t = k / 16, sx = ax + (x - ax) * t, sy = ay + (y - ay) * t;
          if (sx >= lx && sx <= hx && sy >= ly && sy <= hy) return true;
        }
        return false;
      });
    };
    const data = project(), sol = solution();
    const target = {
      inverters: new Set(data.visible.inverters ? data.inverters.filter(({ point }) => inside(point)).map(({ id }) => id) : []),
      strings: new Set(), routes: new Set(), trenches: new Set(),
      outlet: Boolean(data.acPoint && data.visible.ac && inside(data.acPoint)),
    };
    if (app.layout && !app.stale) {
      for (const mod of app.layout.mods) {
        const owner = app.layout.manualAssignments?.get(mod.key);
        if (owner && inside(mod.center)) target.strings.add(owner.string);
      }
    }
    if (data.visible.dc) {
      for (const { string, drawing: lines } of sol.dc || []) {
        if (lines.some(({ kind, points }) => (kind === 'positive' || kind === 'negative') && crosses(points))) {
          for (const route of data.routes) if (route.string === string && route.kind !== 'ac') target.routes.add(manualRouteKey(route));
        }
      }
    }
    if (data.visible.ac) {
      for (const route of sol.ac || []) if (crosses(route.points)) target.routes.add(manualRouteKey(route));
      data.trenches.forEach((line, i) => { if (crosses(line)) target.trenches.add(i); });
    }
    const count = target.inverters.size + target.strings.size + target.routes.size + target.trenches.size + Number(target.outlet);
    if (!count) return false;
    selectedStrings = new Set();
    commit(without(data, target));
    return true;
  }

  function pick(pt, module) {
    const id = hitInverter(pt);
    const toggle = pt.e.shiftKey || pt.e.ctrlKey || pt.e.metaKey;
    if (id != null) selectedInverter = id;
    else {
      const string = module && app.layout?.manualAssignments?.get(module.key)?.string;
      const cables = string == null ? cableStrings(pt) : [];
      if (!toggle) selectedStrings.clear();
      if (string != null) {
        if (toggle && selectedStrings.has(string)) selectedStrings.delete(string);
        else selectedStrings.add(string);
      } else if (cables.length) for (const id of cables) selectedStrings.add(id);
      else if (!toggle) selectedInverter = null;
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
      stop(moveInverter(action.id, point));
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
    } else if (joining()) {
      if (!action.tables.pop()) return false;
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
    if (joining()) return joinPreview(pt);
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
  el('join').addEventListener('click', () => { if (joining()) stop(); else if (liveLayout()) start({ type: 'join', tables: [] }); });
  el('auto-join').addEventListener('click', () => { if (drawing()) stop(); joinTables(); app.mapEl.focus(); });
  for (const button of wiringButtons) button.addEventListener('click', () => {
    stringing.wiring = button.dataset.joinWiring;
    saveStringing();
    refreshMap();
    if (joining()) app.mapEl.focus();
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
    if (joining()) { action.tables = []; refreshDraft(); map.redraw(); }
  });
  el('pattern').addEventListener('click', () => { if (drawing()) stop(); applyPattern(); });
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
    cancelInverterDrag();
    clearSelection();
    if (action) stop();
    else refreshMap();
  });
  el('ac-tools').addEventListener('toggle', () => map.redraw());

  return {
    refresh, reset, clearSelection, picking, drawing, focus, preview, pick, hitInverter, addModules, registerPoint, finish, back, createTableString, joining, pickTable, leftTables,
    cancel: () => stop(),
    type: () => action?.type,
    snapRoute: () => action?.type === 'route' || action?.type === 'trench',
    showTrenches: () => panel.open && (el('ac-tools').open || action?.type === 'route' || action?.type === 'trench'),
    selectedModules: () => picked().flatMap(({ modules }) => modules),
    autoWiring, pickBox, cableStrings, eraseTarget, eraseAt, eraseIn, segmentHandles, segmentAt, startSegmentDrag, dragSegment, endSegmentDrag,
    inverterDragTarget, startInverterDrag, dragInverter, finishInverterDrag, cancelInverterDrag, inverterMovePreview, open,
  };
}
