import { t } from '../../i18n.js?v=__BUILD__';
import { availableStringIds, manualModuleKey, manualRouteAnchors, manualRouteKey } from './manual-electrical.js?v=__BUILD__';
import { applyStringPattern, bridgeFinder, groupTables, joinedTables, joinProblem, stringFromTables, stringPlan } from './manual-stringing.js?v=__BUILD__';
import { routeStringCables } from './cable-router.js?v=__BUILD__';
import { quadHitsBox } from './edit.js?v=__BUILD__';
import { localFrame } from './geo.js?v=__BUILD__';
import { sharedRun, shiftRun } from './cable-run.js?v=__BUILD__';
import { stringsForInverter, stringsOnTables } from './selection-rules.js?v=__BUILD__';

const stringName = (id) => `STR ${id + 1}`;
const inverterName = ({ id, name }) => name || `INV-${id + 1}`;
const samePoint = (a, b) => a && b && Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-10;
const DC_SIDES = ['positive', 'negative'];

/**
 * The electrical panel, what is selected of the electrical design, and every edit of it.
 * Selection and drafts belong to the drawing session. Only an explicit edit changes the project.
 */
export function createManualElectricalControls(app, { commit, begin, end }) {
  const { $, root, state, map, toast } = app;
  const el = (name) => $(`#ly-el-${name}`);
  const panel = $('#ly-electrical');
  const layers = [...panel.querySelectorAll('[data-electrical-layer]')];
  const wiringButtons = [...panel.querySelectorAll('[data-join-wiring]')];
  const optionsCache = new WeakMap();
  let action = null;
  let drag = null;       // an inverter, the AC panel, a cable or a trench on its way
  let selection = null;  // { kind: 'strings' | 'cable' | 'inverter' | 'outlet' | 'trench', ids: Set }; cables by route key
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
  const idsOf = (kind) => (selection?.kind === kind ? selection.ids : new Set());
  const picked = () => { const ids = idsOf('strings'); return ids.size ? project().strings.filter(({ id }) => ids.has(id)) : []; };
  const refreshMap = () => { refresh(); map.redraw(); };
  const stringById = (id) => project().strings.find((entry) => entry.id === id);
  const inverterById = (id) => project().inverters.find((entry) => entry.id === id);
  const inverter = () => { const [id] = idsOf('inverter'); return id == null ? null : inverterById(id); };
  const routeOf = (key) => {
    const [kind, id] = key.split(':'), owner = Number(id);
    return kind === 'ac' ? { kind, inverter: owner } : { kind, string: owner, inverter: stringById(owner)?.inverter ?? null };
  };
  const dcKeys = (id) => DC_SIDES.map((kind) => manualRouteKey({ kind, string: id }));
  const some = (kind, ids) => (ids.size ? { kind, ids } : null);

  /** Keep what still exists: after an undo, a deletion or another project. */
  function pruned(now) {
    if (!now) return null;
    const data = project(), keep = (test) => {
      const ids = new Set([...now.ids].filter(test));
      return ids.size === now.ids.size ? now : some(now.kind, ids);
    };
    if (now.kind === 'strings') { const live = new Set(data.strings.map(({ id }) => id)); return keep((id) => live.has(id)); }
    if (now.kind === 'inverter') return keep((id) => inverterById(id));
    if (now.kind === 'outlet') return data.acPoint ? now : null;
    if (now.kind === 'trench') return keep((i) => i < data.trenches.length);
    return keep((key) => { const route = routeOf(key); return route.inverter != null && inverterById(route.inverter) && (route.kind !== 'ac' || data.acPoint); });
  }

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

  function stringSize() {
    const saved = Number(stringing.size);
    if (Number.isInteger(saved) && saved >= 1) return saved;
    return app.layout?.result?.tables?.[0]?.cols || 14;
  }

  const freeModule = (tableId, slot) => {
    const mod = findModule(tableId, slot);
    return Boolean(mod) && !state.removed.has(mod.key) && ownerOf(mod) == null;
  };


  const freeCount = () => (liveLayout() ? app.layout.mods.filter((mod) => !state.removed.has(mod.key) && !app.layout.manualAssignments?.has(mod.key)).length : 0);

  /** The table of the selected strings, when they all lie on one. */
  function patternTable() {
    const ids = new Set(picked().flatMap(({ modules }) => modules.map(({ tableId }) => tableId)));
    return ids.size === 1 ? [...ids][0] : null;
  }
  /** Every string that lies wholly on the table: the template to copy. */
  const tableStrings = (tableId) => project().strings.filter(({ modules }) => modules.every((ref) => ref.tableId === tableId));

  /** The + and − of a string of any project on the panels shown; null while a panel is missing. */
  function terminalsOf({ modules, reversed }) {
    if (!liveLayout()) return null;
    const ends = [modules[0], modules.at(-1)].map((ref) => ({ tableId: ref.tableId, point: app.layout.moduleByRef.get(manualModuleKey(ref))?.center }));
    const whole = modules.every((ref) => { const mod = app.layout.moduleByRef.get(manualModuleKey(ref)); return mod && !state.removed.has(mod.key); });
    if (!whole) return null;
    if (reversed) ends.reverse();
    return { positive: ends[0], negative: ends[1] };
  }
  /** Strings on an inverter whose + and − are on the plan: the ones to cable. */
  const autoRouteTargets = () => project().strings.filter(({ id, inverter: owner }) => owner != null && solution().stringById.get(id)?.terminals);

  /** Route the requested DC conductors through the aisles and shared crossings. */
  function automaticRoutes(data, targets) {
    const ends = new Map(liveLayout() ? targets.map((string) => [string.id, terminalsOf(string)]) : []);
    targets = targets.filter(({ id }) => ends.get(id));
    if (!targets.length) return new Map();
    const { frame } = app.layout;
    const local = (p) => frame.toLocal(...p);
    const terminal = (id, kind) => { const { tableId, point } = ends.get(id)[kind]; return { tableId, point: local(point) }; };
    const owners = new Set(targets.map(({ inverter: id }) => id));
    const runs = routeStringCables({
      tables: app.layout.result.tables,
      sites: state.sites.map((ring) => ring.map(local)),
      roads: state.roads?.map(({ points, width }) => ({ points: points.map(local), width })),
      strings: targets.map((string) => ({
        key: String(string.id), inverter: string.inverter, sides: string.sides,
        positive: terminal(string.id, 'positive'), negative: terminal(string.id, 'negative'),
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

  /**
   * The project with the automatic cables of the inverters `owners` drawn again, and the
   * missing cables of the strings `full` drawn too. Cables drawn or moved by hand stay.
   */
  function withCables(data, owners, full = new Set()) {
    const saved = new Map(data.routes.map((route) => [manualRouteKey(route), route])), targets = [];
    for (const string of data.strings) {
      if (string.inverter == null || !owners.has(string.inverter)) continue;
      const sides = DC_SIDES.filter((kind) => {
        const route = saved.get(manualRouteKey({ kind, string: string.id }));
        return route ? route.automatic : full.has(string.id);
      });
      if (sides.length) targets.push({ ...string, sides });
    }
    if (!targets.length) return data;
    const routes = automaticRoutes(data, targets);
    for (const { id, sides } of targets) {
      for (const kind of sides) {
        const key = manualRouteKey({ kind, string: id });
        if (routes.has(key)) saved.set(key, routes.get(key));
        else if (saved.has(key)) saved.set(key, { ...saved.get(key), pending: true, waypoints: [] });   // no + or − on the plan now
      }
    }
    return { ...data, routes: [...saved.values()] };
  }
  const handDrawn = (strings, data = project()) => data.routes.filter(({ kind, string, automatic }) => kind !== 'ac' && !automatic && strings.has(string));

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
    const routed = new Set([...routes.values()].filter(({ pending }) => !pending).map(({ string }) => string)).size;
    toast(t('ly.manual.autoRouted', { n: routed }));
  }
  /** Draw the cables of these strings automatically, also where they were drawn by hand. */
  function routeStrings(ids) {
    const data = project(), owners = new Set(data.strings.filter(({ id }) => ids.has(id)).map(({ inverter: id }) => id));
    const keys = new Set([...ids].flatMap(dcKeys));
    commit(withCables({ ...data, routes: data.routes.filter((route) => !keys.has(manualRouteKey(route))) }, owners, ids));
  }
  /** The automatic cables of an inverter's strings, drawn anew; the ones drawn by hand stay. */
  const routeInverter = (id) => commit(withCables(project(), new Set([id]), stringsOf(id)));
  /** After tables moved: the automatic cables of their inverters follow, in the same undo step. */
  function followTables(tableIds) {
    const moved = new Set(tableIds), owners = new Set(project().strings
      .filter(({ inverter: id, modules }) => id != null && modules.some(({ tableId }) => moved.has(tableId))).map(({ inverter: id }) => id));
    if (owners.size && liveLayout()) commit(withCables(project(), owners), false);
  }
  /** After tables were deleted: the strings wholly on them go too, in the same undo step. Their count. */
  function dropStringsOn(tableIds) {
    const gone = stringsOnTables(project().strings, tableIds);
    if (gone.size) commit(without(project(), { strings: gone }), false);
    return gone.size;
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
    selection = null;   // nothing stays selected, or the next inverter would take it all
    commit({ ...data, strings: [...data.strings, ...added] });
    toast(t('ly.manual.patternDone', { n: added.length }));
  }

  /* ── the selection, as selection.js asks for it ── */
  const selected = () => selection;
  function setSelection(next) {
    selection = next && { kind: next.kind, ids: new Set(next.ids) };
    leftover = null;
  }

  /** The strings with a panel in the screen box. */
  function stringsIn({ x0, y0, x1, y1 }) {
    const owners = liveLayout() && app.layout.manualAssignments, found = new Set();
    if (!owners?.size) return found;
    const [ax, ay] = map.screenToMerc(Math.min(x0, x1), Math.max(y0, y1)), [bx, by] = map.screenToMerc(Math.max(x0, x1), Math.min(y0, y1));
    const box = [ax, ay, bx, by];
    for (const mod of app.layout.mods) {
      const owner = owners.get(mod.key);
      if (owner && !found.has(owner.string) && quadHitsBox(mod.m, box)) found.add(owner.string);
    }
    return found;
  }
  const inBox = ({ x0, y0, x1, y1 }) => (p) => {
    const [x, y] = map.lonLatToScreen(...p);
    return x >= Math.min(x0, x1) && x <= Math.max(x0, x1) && y >= Math.min(y0, y1) && y <= Math.max(y0, y1);
  };
  const invertersIn = (box) => (project().visible.inverters ? project().inverters.filter(({ point }) => inBox(box)(point)).map(({ id }) => id) : []);

  function refresh() {
    selection = pruned(selection);
    const data = project(), active = drawing(), strings = picked(), target = inverter(), live = liveLayout();
    const free = !active || autoWiring() || joining();   // the string tools follow one another directly
    const tool = (name, type, on = action?.type === type) => {
      el(name).disabled = !live || (active && !on && !free);
      el(name).setAttribute('aria-pressed', String(on));
      el(name).title = live ? t(`ly.manual.${name}.title`) : t('ly.manual.hint.fill');
    };
    tool('add-string', 'string', autoWiring());
    tool('join', 'join');
    tool('add-inverter', 'inverter');
    tool('outlet', 'outlet');
    tool('trench', 'trench');
    el('outlet').disabled = el('trench').disabled = active && !free && action.type !== 'outlet' && action.type !== 'trench';
    el('auto-join').disabled = !free || !live;
    for (const button of wiringButtons) button.setAttribute('aria-pressed', String(button.dataset.joinWiring === joinWiring()));
    el('pattern').disabled = !free || !data.strings.length || !live;
    el('auto-route').disabled = active || !autoRouteTargets().length;

    el('find').hidden = !data.strings.length && !data.inverters.length;
    el('string').disabled = !data.strings.length;
    el('inverter').disabled = !data.inverters.length;
    const stringOptions = [['', '—']];
    if (data.strings.length > 1) stringOptions.push(['all', t('ly.manual.allStrings')]);
    if (strings.length > 1 && strings.length < data.strings.length) stringOptions.push(['multiple', t('ly.manual.manyStrings', { n: strings.length })]);
    for (const item of [...data.strings].sort((a, b) => a.id - b.id)) stringOptions.push([item.id, stringName(item.id)]);
    setOptions(el('string'), stringOptions, strings.length > 1 ? (strings.length === data.strings.length ? 'all' : 'multiple') : strings[0]?.id);
    setOptions(el('inverter'), [['', '—'], ...data.inverters.map((item) => [item.id, inverterName(item)])], target?.id);

    const warnings = [];
    const outside = solution().dc.reduce((n, { drawing: lines }) => n + lines.filter(({ issue }) => issue === 'outside-site').length, 0);
    const unrouted = data.routes.filter(({ pending }) => pending).length;
    if (outside) warnings.push(t('ly.manual.outsideRoutes', { n: outside }));
    if (unrouted) warnings.push(t('ly.manual.unroutedConductors', { n: unrouted }));
    el('route-warning').textContent = warnings.join(' · ');
    el('route-warning').hidden = !warnings.length;
    const size = el('size');
    if (size !== document.activeElement) size.value = String(stringSize());
    const unwired = data.strings.length ? freeCount() : 0, waiting = data.strings.length && app.layout && app.stale;
    el('free').hidden = !unwired && !waiting;
    el('free').textContent = waiting ? t('ly.manual.stale') : unwired ? t('ly.manual.freePanels', { n: unwired }) : '';
    const orphans = live ? solution().strings.filter(({ pending }) => pending).length : 0;
    el('orphans').hidden = !orphans;
    el('orphans-text').textContent = orphans ? t('ly.manual.orphans', { n: orphans }) : '';

    for (const layer of layers) layer.checked = data.visible[layer.dataset.electricalLayer];
    el('csv').disabled = !solution().dc.some(({ metres }) => metres > 0) && !solution().ac.some(({ metres }) => metres > 0);

    refreshDraft();
  }

  function refreshDraft() {
    const active = drawing(), auto = autoWiring();
    el('finish').hidden = !active || auto || !['string', 'route', 'trench'].includes(action.type);
    el('finish').disabled = !canFinish();
    el('clear-draft').hidden = action?.type !== 'string' || auto || !action.modules.length;
    el('draft-info').textContent = active ? draftHint() : '';
    app.syncBar?.();
  }
  function draftHint() {
    if (autoWiring()) return t(action.first ? 'ly.manual.hint.endsLast' : 'ly.manual.hint.ends');
    if (joining()) return joinHint();
    if (action.type === 'string') return `${t('ly.manual.hint.string')} ${t('ly.manual.selectedPanels', { n: action.modules.length })}`;
    if (action.type === 'inverter') return [t(hint('inverter')), inverterLabel()].filter(Boolean).join(' · ');
    if (action.type === 'route') return t(action.routes[0].kind === 'ac' ? 'ly.manual.hint.routeAc' : 'ly.manual.hint.route');
    return t(hint(action.type));
  }
  /** What the inverter about to be placed takes: "7 strings", "7 of 10 strings (the free ones)". */
  function inverterLabel() {
    const { take, left } = stringsForInverter(project().strings, idsOf('strings'));
    if (!take.size) return '';
    return left ? t('ly.manual.takesFree', { n: take.size, all: take.size + left }) : app.countOf('string', take.size);
  }

  const hint = (type) => ({
    inverter: 'ly.manual.hint.inverter', move: 'ly.el.hint.move',
    outlet: 'ly.el.hint.outlet', trench: 'ly.el.hint.trench',
  })[type];
  /** A new string from its first and last module, wired by the chosen method. */
  const autoWiring = () => action?.type === 'string' && action.id == null;
  /** Joining tables into strings, by clicks on the tables. */
  const joining = () => action?.type === 'join';
  const drawing = () => Boolean(action);
  const reset = () => { action = null; drag = null; };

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

  const slotIndex = new WeakMap();
  function findModule(tableId, slot) {
    let index = slotIndex.get(app.layout);
    if (!index) {
      index = new Map(app.layout.mods.map((mod) => [`${mod.ref.tableId}|${mod.ref.slot}`, mod]));
      slotIndex.set(app.layout, index);
    }
    return index.get(`${tableId}|${slot}`) || null;
  }

  /* ── one string from its + and −: on one table or row (String), or on the tables picked (Ένωση τραπεζιών) ── */
  const joinWiring = () => (stringing.wiring === 'leapfrog' ? 'leapfrog' : 'daisy');
  const tableRules = () => ({
    size: stringSize(),
    live: (id, slot) => {
      const module = findModule(id, slot);
      return Boolean(module) && !state.removed.has(module.key);
    },
    free: (id, slot) => { const module = findModule(id, slot); return Boolean(module) && !app.layout.manualAssignments?.has(module.key); },
  });
  const sameRef = (a, b) => a && b && a.tableId === b.tableId && a.slot === b.slot;

  /** Save the string the + and − gave, select it, and wait for the next one. */
  function saveString(result) {
    const mods = result.modules.map(({ tableId, slot }) => findModule(tableId, slot)).filter(Boolean);
    const busy = mods.map(ownerOf).find((owner) => owner != null);
    if (busy != null) { toast(t('ly.manual.panelTaken', { string: stringName(busy) })); return false; }
    const data = project(), id = data.nextString, size = stringSize();
    app.select?.(null);
    selection = some('strings', new Set([id]));
    commit({ ...data, strings: [...data.strings, { id, modules: mods.map(({ ref }) => ref), inverter: null, reversed: false }] });
    toast(mods.length < size ? t('ly.manual.shortString', { string: stringName(id), n: mods.length, size })
      : t('ly.manual.autoSaved', { string: stringName(id), n: mods.length }));
    return true;
  }
  const errorText = (error) => {
    const key = { minus: 'ly.manual.err.minus', plus: 'ly.manual.err.plus', long: 'ly.manual.err.long', shape: 'ly.manual.err.shape', odd: 'ly.manual.err.odd', row: 'ly.manual.err.row' }[error];
    return key ? t(key, { n: stringSize() }) : t('ly.manual.routeUnavailable');
  };
  /** What the preview says beside the pointer: "Leapfrog · 28 · 2 extensions 15.6 m". */
  function stringLabel(result) {
    const { m1 } = app.F || {};
    const metres = m1 ? m1.format(result.metres) : result.metres.toFixed(1);
    return [
      t(result.style === 'leapfrog' ? 'ly.manual.join.leapfrog' : 'ly.manual.join.daisy'),
      String(result.modules.length),
      result.extensions ? t(result.extensions === 1 ? 'ly.manual.ext.one' : 'ly.manual.ext', { n: result.extensions, m: metres }) : '',
      result.farEnd ? t('ly.manual.farEnd') : '',
    ].filter(Boolean).join(' · ');
  }
  const finders = new WeakMap();
  /** The extension cable from module a to module b, as the saved string will draw it; null where the leads reach. */
  const bridgeOf = (a, b) => {
    const { tables } = app.layout.result;
    if (!finders.has(tables)) finders.set(tables, bridgeFinder(tables));
    return finders.get(tables)(a, b);
  };
  /** The map preview of a string: its modules, the path with its extension cables, the label. */
  function stringDraft(result) {
    const modules = result.modules.map(({ tableId, slot }) => findModule(tableId, slot)).filter(Boolean);
    const { frame } = app.layout, points = [], bridges = [];
    modules.forEach((mod, i) => {
      const bridge = i && bridgeOf(result.modules[i - 1], result.modules[i]);
      if (bridge) {
        const way = bridge.points.slice(1, -1).map((p) => frame.toLonLat(...p));
        points.push(...way);
        bridges.push([modules[i - 1].center, ...way, mod.center]);
      }
      points.push(mod.center);
    });
    return { modules, points, dots: modules.map(({ center }) => center), bridges, label: stringLabel(result) };
  }
  const centres = (refs) => refs.map((ref) => findModule(ref.tableId, ref.slot)?.center).filter(Boolean);

  /** The String tool: the first click sets +, the second −. */
  function autoEnd(module) {
    if (!module?.ref) return;
    const taken = ownerOf(module);
    if (taken != null) { toast(t('ly.manual.panelTaken', { string: stringName(taken) })); return; }
    if (!action.first) {
      const plan = stringPlan({ tables: app.layout.result.tables, plus: module.ref, ...tableRules() });
      if (plan.error) { toast(errorText(plan.error)); return; }
      action.first = module.ref;
      action.plan = plan;
      action.marks = centres(plan.minus());
      action.preview = null;
      refreshDraft();
      map.redraw();
      return;
    }
    const result = action.plan.string(module.ref, joinWiring());
    if (result.error) {
      if (result.error !== 'same') toast(errorText(result.error));
      return;
    }
    if (saveString(result)) { action.first = action.plan = action.marks = action.preview = null; }
    refreshDraft();
  }

  const tablesOf = (ids) => ids.map((id) => app.layout.result.tables.find((table) => table.id === id)).filter(Boolean);
  const freeModules = (table) => {
    const { live, free } = tableRules();
    return table.modules.reduce((n, _, slot) => n + (live(table.id, slot) && free(table.id, slot) ? 1 : 0), 0);
  };
  const joinedCount = () => tablesOf(action.tables).reduce((n, table) => n + freeModules(table), 0);
  function joinHint() {
    if (!action.tables.length) return t('ly.manual.hint.join');
    const count = t('ly.manual.join.count', { n: joinedCount(), size: stringSize() });
    if (!action.joined) return count;
    return `${count} · ${t(action.first ? 'ly.manual.hint.endsLast' : 'ly.manual.hint.ends')}`;
  }

  /** Why a table cannot join the picked ones, as a message; null when it can. */
  function joinError(table) {
    const n = freeModules(table), left = stringSize() - joinedCount();
    if (!n) return t('ly.manual.join.taken');
    const problem = joinProblem(tablesOf(action.tables), table);
    if (problem) return t(`ly.manual.join.${problem}`);
    return n > left ? t('ly.manual.join.over', { n, left }) : null;
  }
  /** Once the picked tables hold exactly one string: one virtual table, waiting for + and −. */
  function settleJoin() {
    action.first = action.marks = action.preview = null;
    action.joined = joinedCount() === stringSize()
      ? joinedTables({ tables: tablesOf(action.tables), ...tableRules(), around: app.layout.result.tables }) : null;
    action.starts = action.joined ? centres(action.joined.plus()) : null;
  }
  /** Add tables to the picked ones, in order; the first that does not fit says why. */
  function addTables(ids) {
    let error = null;
    for (const id of ids) {
      if (action.joined || action.tables.includes(id)) continue;
      const [table] = tablesOf([id]);
      const why = table && joinError(table);
      if (!table || why) { error ||= why; continue; }
      action.tables.push(id);
      settleJoin();
    }
    if (error && ids.length === 1) toast(error);
    else if (error && !action.joined) toast(error);
  }

  /** A click while joining: a table to add or take out; then the + and the − on the joined tables. */
  function pickJoin(module, id) {
    if (!joining() || !liveLayout()) return;
    const ref = module?.ref;
    if (!action.joined) {
      if (!id) return;
      if (action.tables.includes(id)) { action.tables = action.tables.filter((other) => other !== id); settleJoin(); }
      else addTables([id]);
    } else if (!action.first) {
      if (!ref || !action.joined.has(ref)) return;   // outside the joined tables: nothing
      if (!action.joined.minus(ref).length) { toast(t('ly.manual.err.plus')); return; }
      action.first = ref;
      action.marks = centres(action.joined.minus(ref));
    } else {
      if (!ref || sameRef(ref, action.first)) return;
      const result = action.joined.has(ref) && action.joined.string(action.first, ref, joinWiring());
      if (!result) { toast(t('ly.manual.err.minus')); return; }
      if (saveString(result)) { action.tables = []; settleJoin(); }
    }
    refreshDraft();
    map.redraw();
  }
  /** Shift or Ctrl + drag while joining: every table in the box. */
  function pickJoinBox(ids) {
    if (!joining() || !liveLayout() || action.joined) return;
    addTables(ids);
    refreshDraft();
    map.redraw();
  }
  const collecting = () => joining() && !action.joined;

  /** From the selection bar: the selected tables, ready for + and − in the joining tool. */
  function createTableString(tables) {
    if (!liveLayout()) { toast(t('ly.manual.hint.fill')); return; }
    const size = stringSize(), { live, free } = tableRules();
    const count = tables.reduce((n, table) => n + table.modules.reduce((m, _, slot) => m + (live(table.id, slot) && free(table.id, slot) ? 1 : 0), 0), 0);
    if (count !== size) { toast(t('ly.manual.tableString.count', { n: count, size })); return; }
    start({ type: 'join', tables: [], joined: null });
    addTables(tables.map(({ id }) => id));
    refreshDraft();
    map.redraw();
  }

  /** While joining: the picked tables (with the one under the pointer when it fits), then + and − on them. */
  function joinPreview(pt) {
    if (!action.joined) return { action: 'string', points: [], modules: [] };
    const modules = tablesOf(action.tables).flatMap((table) => table.modules.map((_, slot) => findModule(table.id, slot)))
      .filter((mod) => mod && tableRules().live(mod.ref.tableId, mod.ref.slot) && tableRules().free(mod.ref.tableId, mod.ref.slot));
    if (!action.first) return { action: 'string', points: [], modules, marks: action.starts };
    const plus = findModule(action.first.tableId, action.first.slot);
    const hover = pt && app.moduleAt?.(pt);
    const result = hover?.ref && !sameRef(hover.ref, action.first) && action.joined.has(hover.ref) ? cachedString(hover.ref, () => action.joined.string(action.first, hover.ref, joinWiring())) : null;
    if (!result) return { action: 'string', points: [], modules, marks: action.marks, plus: plus?.center };
    return { action: 'string', ...stringDraft(result), plus: plus?.center, marks: action.marks };
  }
  /** One string per hovered − and wiring, while the pointer stays on it. */
  function cachedString(minus, make) {
    const key = `${minus.tableId}|${minus.slot}|${joinWiring()}`;
    if (action.preview?.key !== key) { const result = make(); action.preview = { key, result: result && !result.error ? result : null }; }
    return action.preview.result;
  }

  /** Every small table without a string, joined where a few of them make one. */
  function joinTables() {
    if (!liveLayout()) return;
    const rules = tableRules(), tables = new Map(app.layout.result.tables.map((table) => [table.id, table]));
    const { groups, left } = groupTables({ tables: [...tables.values()], ...rules });
    const data = project(), ids = availableStringIds(new Set(data.strings.map(({ id }) => id)));
    const around = app.layout.result.tables;
    const added = groups.map((group) => stringFromTables({ tables: group.map((id) => tables.get(id)), wiring: joinWiring(), ...rules, around }))
      .filter(({ modules }) => modules).map(({ modules }) => ({
        id: ids.next().value, inverter: null, reversed: false,
        modules: modules.map(({ tableId, slot }) => findModule(tableId, slot).ref),
      }));
    if (added.length) {
      selection = null;
      commit({ ...data, strings: [...data.strings, ...added] });
    }
    leftover = left.length ? { project: project(), ids: new Set(left) } : null;
    toast(!added.length ? t('ly.manual.join.none', { size: rules.size })
      : t(left.length ? 'ly.manual.join.doneLeft' : 'ly.manual.join.done', { n: added.length, left: left.length }));
    map.redraw();
  }
  /** The tables outlined on the plan: the ones picked for joining (and the one under the pointer when it fits), else those the automatic joining left without a partner. */
  function leftTables() {
    if (!liveLayout()) return null;
    if (joining()) {
      const ids = new Set(action.tables), hover = !action.joined && app.hoverPt && app.tableAt(app.hoverPt);
      if (hover && !ids.has(hover) && !joinError(tablesOf([hover])[0])) ids.add(hover);
      return ids.size ? ids : null;
    }
    return leftover?.project === project() ? leftover.ids : null;
  }

  function addModules(modules, click = false) {
    if (action?.type !== 'string' || !liveLayout()) return;
    if (autoWiring()) { if (modules.length === 1) autoEnd(modules[0]); return; }
    const again = click && modules[0]?.ref && manualModuleKey(modules[0].ref);
    if (again && action.keys.has(again)) {   // a click on a panel of the string takes it out
      action.keys.delete(again);
      action.modules = action.modules.filter((ref) => manualModuleKey(ref) !== again);
      refreshDraft();
      map.redraw();
      return;
    }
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
    const data = project(), item = inverterById(id);
    if (!item || samePoint(item.point, point)) return null;
    return { ...data, inverters: data.inverters.map((entry) => (entry === item ? { ...entry, point } : entry)) };
  }
  function moveInverter(id, point) {
    const next = inverterAt(id, point);
    return next && withCables(next, new Set([id]));
  }

  const screenDistance = (pt, a, b) => {
    const [ax, ay] = map.lonLatToScreen(...a), [bx, by] = map.lonLatToScreen(...b);
    const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, ((pt.sx - ax) * dx + (pt.sy - ay) * dy) / len)) : 0;
    return Math.hypot(pt.sx - (ax + t * dx), pt.sy - (ay + t * dy));
  };

  /* ── what lies under the pointer ── */
  function equipmentAt(pt) {
    const id = hitInverter(pt);
    if (id != null) return { kind: 'inverter', ids: new Set([id]) };
    const { acPoint, visible } = project();
    if (!acPoint || !visible.ac) return null;
    const [x, y] = map.lonLatToScreen(...acPoint);
    return Math.hypot(x - pt.sx, y - pt.sy) < 12 ? { kind: 'outlet', ids: new Set([0]) } : null;
  }

  /** The cables and bridges on the plan, as drawn: { key, kind, string, inverter, points }. */
  const cableLines = (kinds) => {
    const { visible } = project(), sol = solution(), out = [];
    if (visible.dc) for (const { string, inverter: owner, drawing: lines } of sol.dc || []) {
      for (const { kind, points } of lines) if (kinds.has(kind)) out.push({ key: manualRouteKey({ kind, string }), kind, string, inverter: owner, points });
    }
    if (visible.ac && kinds.has('ac')) for (const route of sol.ac || []) out.push({ key: manualRouteKey(route), kind: 'ac', string: null, inverter: route.inverter, points: route.points });
    return out;
  };
  const DC_LINES = new Set(DC_SIDES), AC_LINES = new Set(['ac']), CABLES = new Set([...DC_SIDES, 'ac']), WITH_BRIDGES = new Set([...CABLES, 'bridge']);
  const metric = () => app.layout?.frame || localFrame(...(state.origin || project().inverters[0]?.point || project().acPoint));

  /** The line nearest to the point, within a few pixels: { line, index } of its segment. */
  function nearestLine(pt, kinds, px = 6) {
    let best = null;
    for (const line of cableLines(kinds)) {
      for (let i = 1; i < line.points.length; i++) {
        const d = screenDistance(pt, line.points[i - 1], line.points[i]);
        if (d < px) { px = d; best = { line, index: i }; }
      }
    }
    return best;
  }
  /** The straight run of cable under the point, with every cable that shares it there (local metres). */
  function cableRunAt(pt) {
    const hit = nearestLine(pt, CABLES);
    if (!hit) return null;
    const frame = metric(), local = (p) => frame.toLocal(...p);
    const lines = cableLines(hit.line.kind === 'ac' ? AC_LINES : DC_LINES).map((line) => ({ ...line, points: line.points.map(local) }));
    // Alt, or one conductor selected from the bar: only that one
    const picked = [...idsOf('cable')], alone = picked.length === 1 && hit.line.string != null ? routeOf(picked[0]) : null;
    const chosen = alone?.string === hit.line.string ? alone.kind : null;
    const single = Boolean(pt.e?.altKey || chosen);
    let line = lines.find(({ key }) => key === hit.line.key);
    if (single && line.string != null) {
      // + and − lie on one route, drawn side by side: + on the one side of it
      const [ax, ay] = map.lonLatToScreen(...hit.line.points[hit.index - 1]), [bx, by] = map.lonLatToScreen(...hit.line.points[hit.index]);
      const side = (by - ay) * (pt.sx - ax) - (bx - ax) * (pt.sy - ay);
      const other = sharedRun(lines.filter(({ string }) => string === line.string), line, hit.index, frame.toLocal(pt.lon, pt.lat))?.members.find(({ key }) => key !== line.key);
      const wanted = chosen || (side > 0 ? 'positive' : 'negative');
      if (other && line.kind !== wanted) { line = lines.find(({ key }) => key === other.key); hit.index = other.index; }
    }
    const run = sharedRun(lines, line, hit.index, frame.toLocal(pt.lon, pt.lat), single);
    return run && { ...run, lines: new Map(lines.map((entry) => [entry.key, entry])), kind: line.kind };
  }
  /** The whole cables of a run: both conductors of each string, or the AC cables. */
  const cablesOf = ({ kind, members }) => new Set(kind === 'ac' ? members.map(({ key }) => key) : members.flatMap(({ string }) => dcKeys(string)));

  function trenchAt(pt) {
    const { trenches, visible } = project();
    return visible.ac ? trenches.findIndex((line) => line.some((p, i) => i && screenDistance(pt, line[i - 1], p) < 6)) : -1;
  }
  /** A cable or a trench under the pointer; the bridge between two tables stands for its string. */
  function lineAt(pt) {
    const hit = nearestLine(pt, WITH_BRIDGES);
    if (hit?.line.kind === 'bridge') return { kind: 'strings', ids: new Set([hit.line.string]) };
    const run = hit && cableRunAt(pt);
    if (run) return { kind: 'cable', ids: cablesOf(run) };
    const trench = trenchAt(pt);
    return trench >= 0 ? { kind: 'trench', ids: new Set([trench]) } : null;
  }

  /* ── dragging: an inverter, the AC panel, a cable anywhere along it, a trench or its corner ── */
  /** What a press here would move: inverters and the AC panel, or with `lines` the cables and trenches. */
  function dragTarget(pt, lines = false) {
    if (drawing() || !app.insideAoi(pt.lon, pt.lat)) return null;
    if (!lines) { const hit = equipmentAt(pt); return hit && { type: hit.kind, id: [...hit.ids][0] }; }
    if (nearestLine(pt, CABLES)) return { type: 'cable' };
    const id = trenchAt(pt);
    if (id < 0) return null;
    const corner = idsOf('trench').has(id) ? project().trenches[id].findIndex((p) => { const [x, y] = map.lonLatToScreen(...p); return Math.hypot(x - pt.sx, y - pt.sy) < 9; }) : -1;
    return { type: 'trench', id, corner };
  }
  function startDrag(pt, lines = false) {
    const target = dragTarget(pt, lines);
    if (!target) return false;
    const data = project();
    if (target.type === 'cable') {
      const run = cableRunAt(pt);
      if (!run) return false;
      drag = { ...target, data, run, shift: 0 };
    } else {
      const from = target.type === 'inverter' ? inverterById(target.id).point : target.type === 'outlet' ? data.acPoint : [pt.lon, pt.lat];
      const [x, y] = map.lonLatToScreen(...from);
      drag = { ...target, data, from, dx: x - pt.sx, dy: y - pt.sy, point: null };
    }
    return true;
  }
  const liveDrag = () => drag && drag.data === project() && !drawing();

  function dragTo(pt) {
    if (!drag) return;
    if (!liveDrag()) return;
    if (drag.type === 'cable') {
      const { a, normal } = drag.run, p = metric().toLocal(pt.lon, pt.lat);
      drag.shift = (p[0] - a[0]) * normal[0] + (p[1] - a[1]) * normal[1];
    } else {
      const point = map.screenToLonLat(pt.sx + drag.dx, pt.sy + drag.dy);
      drag.point = app.insideAoi(...point) ? point : null;
    }
    map.redraw();
  }
  function movedCables() {
    const { run, shift } = drag, frame = metric();
    return new Map(run.members.map(({ key, index }) => [key, shiftRun(run.lines.get(key).points, index, run.normal, shift).map((p) => frame.toLonLat(...p))]));
  }
  function movedTrenches() {
    const { data, id, corner, from, point } = drag, d = [point[0] - from[0], point[1] - from[1]];
    return data.trenches.map((line, i) => (i !== id ? line : line.map((p, k) => (corner < 0 || k === corner ? [p[0] + d[0], p[1] + d[1]] : p))));
  }
  /** The project while an inverter, the AC panel or a trench is dragged: same routes, new ends. */
  function dragPreview() {
    if (!liveDrag() || !drag.point) return null;
    if (drag.type === 'inverter') return inverterAt(drag.id, drag.point);
    if (drag.type === 'outlet') return { ...drag.data, acPoint: drag.point };
    return { ...drag.data, trenches: movedTrenches() };
  }
  /** The cables being dragged, at their new place (lon/lat lines). */
  const cablePreview = () => (liveDrag() && drag.type === 'cable' && drag.shift ? [...movedCables().values()] : []);

  function finishDrag(pt, moved) {
    if (moved) dragTo(pt);
    const done = moved && liveDrag() ? drag : null;
    let next = null, now = null;
    if (done?.type === 'cable' && Math.abs(done.shift) > 1e-3) {
      const lines = movedCables();
      next = { ...done.data, routes: done.data.routes.map((route) => {
        const points = lines.get(manualRouteKey(route));
        return points ? { ...route, automatic: false, waypoints: points.slice(1, -1) } : route;   // moved by hand: it stays there
      }) };
      now = { kind: 'cable', ids: cablesOf(done.run) };
    } else if (done?.point) {
      next = done.type === 'inverter' ? moveInverter(done.id, done.point) : dragPreview();
      now = { kind: done.type, ids: new Set([done.id]) };
    }
    drag = null;
    if (!next) { map.redraw(); return; }
    if (app.select) app.select(now); else setSelection(now);
    commit(next);
  }
  function cancelDrag() {
    if (!drag) return false;
    drag = null;
    map.redraw();
    return true;
  }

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
  const cableCount = (keys) => new Set([...keys].map((key) => { const { kind, string, inverter: id } = routeOf(key); return kind === 'ac' ? key : string ?? id; })).size;
  /** Delete the target as one undo step, and say what went. */
  function erase(target) {
    const { inverters = new Set(), strings = new Set(), routes = new Set(), trenches = new Set(), outlet = false } = target;
    selection = null;
    commit(without(project(), target));
    const cables = new Set([...routes].filter((key) => { const { string } = routeOf(key); return string == null || !strings.has(string); }));
    app.toastDeleted?.({
      inverters: inverters.size, strings: strings.size, trenches: trenches.size, outlets: Number(outlet), cables: cableCount(cables),
    });
  }

  /** What the eraser would take at the point: one layer, the top one. Null when only a panel, or nothing, is there. */
  function eraseTarget(pt, module) {
    const equipment = equipmentAt(pt);
    if (equipment) return equipment.kind === 'outlet' ? { outlet: true } : { inverters: equipment.ids };
    const run = cableRunAt(pt);   // a bridge is part of its string
    if (run) return { routes: new Set([...cablesOf(run)].filter((key) => project().routes.some((route) => manualRouteKey(route) === key))) };
    const trench = trenchAt(pt);
    if (trench >= 0) return { trenches: new Set([trench]) };
    const owner = module && app.layout?.manualAssignments?.get(module.key);
    return owner ? { strings: new Set([owner.string]) } : null;
  }

  /** The inverters, cables, strings and trenches in the box or crossing it. Null when there is none. */
  function eraseBoxTarget(x0, y0, x1, y1) {
    const [lx, hx, ly, hy] = [Math.min(x0, x1), Math.max(x0, x1), Math.min(y0, y1), Math.max(y0, y1)];
    const inside = inBox({ x0, y0, x1, y1 });
    const crosses = (points) => {
      const screen = points.map((p) => map.lonLatToScreen(...p));
      return screen.some(([x, y], i) => {
        if (x >= lx && x <= hx && y >= ly && y <= hy) return true;
        if (!i) return false;
        // a straight run through the box: sample it
        const [ax, ay] = screen[i - 1];
        if (Math.max(ax, x) < lx || Math.min(ax, x) > hx || Math.max(ay, y) < ly || Math.min(ay, y) > hy) return false;
        for (let k = 1; k < 64; k++) {
          const t = k / 64, sx = ax + (x - ax) * t, sy = ay + (y - ay) * t;
          if (sx >= lx && sx <= hx && sy >= ly && sy <= hy) return true;
        }
        return false;
      });
    };
    const data = project();
    const target = {
      inverters: new Set(invertersIn({ x0, y0, x1, y1 })),
      strings: new Set(), routes: new Set(), trenches: new Set(),
      outlet: Boolean(data.acPoint && data.visible.ac && inside(data.acPoint)),
    };
    if (liveLayout()) {
      for (const mod of app.layout.mods) {
        const owner = app.layout.manualAssignments?.get(mod.key);
        if (owner && !target.strings.has(owner.string) && inside(mod.center)) target.strings.add(owner.string);
      }
    }
    const crossed = new Set(), strings = new Set();
    for (const { key, kind, string, points } of cableLines(CABLES)) {
      if ((string == null || !strings.has(string)) && crosses(points)) { if (kind === 'ac') crossed.add(key); else strings.add(string); }
    }
    for (const route of data.routes) if (crossed.has(manualRouteKey(route)) || (route.kind !== 'ac' && strings.has(route.string))) target.routes.add(manualRouteKey(route));
    if (data.visible.ac) data.trenches.forEach((line, i) => { if (crosses(line)) target.trenches.add(i); });
    const count = target.inverters.size + target.strings.size + target.routes.size + target.trenches.size + Number(target.outlet);
    return count ? target : null;
  }
  function eraseIn(x0, y0, x1, y1) {
    const target = eraseBoxTarget(x0, y0, x1, y1);
    if (target) erase(target);
    return Boolean(target);
  }

  /** Delete what is selected. */
  function deleteSelected() {
    if (!selection) return;
    const { kind, ids } = selection;
    erase({ strings: { strings: ids }, inverter: { inverters: ids }, cable: { routes: ids }, trench: { trenches: ids }, outlet: { outlet: true } }[kind]);
  }

  function registerPoint(point) {
    if (!action) return;
    const data = project();
    if (action.type === 'inverter') {
      const id = data.nextInverter;
      const { take } = stringsForInverter(data.strings, idsOf('strings'));
      const placed = {
        ...data, nextInverter: id + 1, inverters: [...data.inverters, { id, point }],
        strings: data.strings.map((string) => (take.has(string.id) ? { ...string, inverter: id } : string)),
        routes: take.size ? withoutRoutes(take) : data.routes,
      };
      selection = null;   // the strings are placed: a second inverter starts from none
      stop(withCables(placed, new Set([id]), take));
      if (take.size) connected(take, id, data);
    } else if (action.type === 'move') {
      stop(moveInverter(action.id, point));
    } else if (action.type === 'outlet') {
      stop({ ...data, acPoint: point });
    } else if (action.type === 'route' || action.type === 'trench') {
      const anchors = (action.routes || []).map((route) => manualRouteAnchors(solution(), route));
      if (samePoint(point, action.points.at(-1)) || anchors.some((ends) => samePoint(point, ends?.start) || samePoint(point, ends?.end))) return;
      action.points.push(point);
      refreshDraft();
      map.redraw();
    }
  }

  const withoutRoutes = (changed) => project().routes.filter(({ kind, string }) => kind === 'ac' || !changed.has(string));

  /** A click on the inverter or the AC panel where the cable ends finishes it. */
  function atRouteEnd(pt) {
    const end = action?.type === 'route' && manualRouteAnchors(solution(), action.routes[0])?.end;
    if (!end) return false;
    const [x, y] = map.lonLatToScreen(...end);
    return Math.hypot(x - pt.sx, y - pt.sy) < 12;
  }

  function canFinish() {
    if (action?.type === 'string') return action.modules.length > 0 && liveLayout();
    if (action?.type === 'trench') return action.points.length >= 2 && action.points.some((point) => !samePoint(point, action.points[0]));
    if (action?.type === 'route') {
      const anchors = action.routes.map((route) => manualRouteAnchors(solution(), route));
      return anchors.every((ends) => ends && (!samePoint(ends.start, ends.end) || action.points.length > 0));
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
      selection = some('strings', new Set([id]));
      const next = {
        ...data,
        strings: old ? data.strings.map((string) => (string.id === id ? item : string)) : [...data.strings, item],
        routes: movedEnds ? withoutRoutes(new Set([id])) : data.routes,
      };
      // its cables start elsewhere now: drawn again if it had any
      const cabled = movedEnds && item.inverter != null && data.routes.some((route) => route.string === id);
      const byHand = cabled && handDrawn(new Set([id]), data).length > 0;
      stop(cabled ? withCables(next, new Set([item.inverter]), new Set([id])) : next);
      if (byHand) app.toastUndo?.(t('ly.manual.handReplaced', { n: 1 }));
    } else if (action.type === 'trench') {
      selection = some('trench', new Set([data.trenches.length]));
      stop({ ...data, trenches: [...data.trenches, action.points] });
    } else {
      const routes = action.routes.map((route) => ({ ...route, waypoints: action.points }));
      const keys = new Set(routes.map(manualRouteKey));
      stop({ ...data, routes: [...data.routes.filter((saved) => !keys.has(manualRouteKey(saved))), ...routes] });
    }
  }

  function back() {
    if (autoWiring()) {
      if (!action.first) return false;
      action.first = action.plan = action.marks = action.preview = null;
    } else if (joining()) {
      if (action.first) { action.first = action.marks = action.preview = null; }
      else if (!action.tables.pop()) return false;
      else settleJoin();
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

  /** After strings went to another inverter: how many, where, and whether drawn cables were replaced. */
  function connected(strings, id, before) {
    const drawn = new Set(handDrawn(strings, before).map(({ string }) => string)).size;
    const text = id == null ? t('ly.manual.detached', { strings: app.countOf?.('string', strings.size) })
      : t('ly.manual.connected', { strings: app.countOf?.('string', strings.size), inverter: inverterName(inverterById(id) || { id }) });
    app.toastUndo?.(drawn ? `${text} · ${t('ly.manual.handReplaced', { n: drawn })}` : text);
  }
  /** The selected strings go to the inverter with their cables drawn, or off it (null). One undo step. */
  function connect(id) {
    const data = project();
    const changed = new Set(picked().filter(({ inverter: owner }) => owner !== id).map((string) => string.id));
    if (!changed.size) return;
    const next = { ...data, strings: data.strings.map((string) => (changed.has(string.id) ? { ...string, inverter: id } : string)), routes: withoutRoutes(changed) };
    if (id != null) selection = null;
    commit(id == null ? next : withCables(next, new Set([id]), changed));
    connected(changed, id, data);
  }

  /** What the overlay brings out: the selected strings, or those of the selected inverter or cable. */
  function focus() {
    if (!selection) return null;
    const { kind, ids } = selection;
    if (kind === 'strings') {
      const owners = new Set(picked().map(({ inverter: id }) => id));
      return { size: ids.size, has: (id, string = -1) => (string < 0 ? id != null && owners.has(id) : ids.has(string)) };
    }
    if (kind === 'inverter') return { size: 1, inverter: [...ids][0], has: (id) => ids.has(id) };
    if (kind !== 'cable') return null;
    const routes = [...ids].map(routeOf), strings = new Set(), ac = new Set();
    for (const route of routes) if (route.kind === 'ac') ac.add(route.inverter); else strings.add(route.string);
    return { size: ids.size, cable: true, has: (id, string = -1) => (string < 0 ? ac.has(id) : strings.has(string)) };
  }

  function preview(pt, insideAoi) {
    if (!drawing()) return null;
    const point = pt && insideAoi(pt.lon, pt.lat) ? [pt.lon, pt.lat] : null;
    if (autoWiring()) {
      const first = action.first && app.layout?.moduleByRef?.get(manualModuleKey(action.first));
      if (!first) return { action: 'string', points: [], modules: [] };
      const hover = pt && app.moduleAt?.(pt);
      const result = hover?.ref && !sameRef(hover.ref, action.first) ? cachedString(hover.ref, () => action.plan.string(hover.ref, joinWiring())) : null;
      if (!result) return { action: 'string', points: [], modules: [first], plus: first.center, marks: action.marks };
      return { action: 'string', ...stringDraft(result), plus: first.center, marks: action.marks };
    }
    if (joining()) return joinPreview(pt);
    if (action.type === 'string') {
      const modules = action.modules.map((ref) => app.layout?.moduleByRef?.get(manualModuleKey(ref)))
        .filter((module) => module && !state.removed.has(module.key));
      return { action: 'string', points: modules.map(({ center }) => center), modules };
    }
    if (action.type === 'route') {
      const anchors = manualRouteAnchors(solution(), action.routes[0]);
      if (!anchors) return null;
      const points = [anchors.start, ...action.points];
      if (point && !samePoint(point, points.at(-1)) && !samePoint(point, anchors.end)) points.push(point);
      points.push(anchors.end);
      return { action: 'route', points };
    }
    if (action.type === 'inverter') {
      const { take } = stringsForInverter(project().strings, idsOf('strings'));
      return { action: 'inverter', points: [], point, label: inverterLabel(), modules: modulesOf(project().strings.filter(({ id }) => take.has(id))) };
    }
    return { action: action.type, points: action.points || [], point };
  }
  const modulesOf = (strings) => (liveLayout() ? strings.flatMap(({ modules }) => modules).map((ref) => app.layout.moduleByRef.get(manualModuleKey(ref))).filter(Boolean) : []);

  /* ── what the selection bar does ── */
  const editString = () => { const [item] = picked(); if (item && picked().length === 1) startString(item); };
  const placeInverter = () => { if (liveLayout()) start({ type: 'inverter' }); };
  const placeOutlet = () => start({ type: 'outlet' });
  /** The drawn lines of these cables. */
  const linesOf = (keys) => cableLines(CABLES).filter(({ key }) => keys.has(key)).map(({ points }) => points);
  const startMove = () => { if (inverter()) start({ type: 'move', id: inverter().id }); };
  function rename(value) {
    const item = inverter(), data = project(), name = value.trim();
    if (item && name !== (item.name || '')) commit({ ...data, inverters: data.inverters.map((entry) => (entry.id === item.id ? { ...entry, name } : entry)) });
  }
  /** + and − change places; each conductor keeps its way. */
  function swap() {
    const ids = idsOf('strings'), data = project();
    const other = { positive: 'negative', negative: 'positive' };
    if (ids.size) commit({
      ...data, strings: data.strings.map((entry) => (ids.has(entry.id) ? { ...entry, reversed: !entry.reversed } : entry)),
      routes: data.routes.map(({ terminal, ...route }) => (route.kind !== 'ac' && ids.has(route.string) ? { ...route, kind: other[route.kind] } : { ...route, ...(terminal && { terminal }) })),
    });
  }
  /** Draw a cable by hand: both conductors of a string on one way, one of them, or an AC cable. */
  function drawRoutes(keys) {
    const routes = keys.map(routeOf);
    if (!routes.length || !routes.every((route) => manualRouteAnchors(solution(), route))) { toast(t('ly.manual.routeUnavailable')); return; }
    start({ type: 'route', routes, points: [] });
  }
  /** The cable of one string or of one inverter, conductor by conductor: [{ key, kind, state, metres }]; null for several. */
  function cableParts() {
    const keys = [...idsOf('cable')], routes = keys.map(routeOf);
    if (!keys.length || new Set(routes.map(({ kind, string, inverter: id }) => (kind === 'ac' ? `ac${id}` : string))).size > 1) return null;
    return routes.map((route, i) => {
      const saved = project().routes.find((entry) => manualRouteKey(entry) === keys[i]);
      const run = route.kind === 'ac' ? solution().ac.find(({ inverter: id }) => id === route.inverter)
        : solution().dc.find(({ string }) => string === route.string)?.drawing.find(({ kind }) => kind === route.kind);
      return {
        key: keys[i], ...route, metres: run?.metres ?? null,
        state: !saved ? 'none' : saved.pending || !manualRouteAnchors(solution(), route) ? 'pending'
          : run?.issue === 'outside-site' ? 'outside' : saved.automatic ? 'automatic' : 'saved',
      };
    });
  }
  const cableStrings = () => new Set([...idsOf('cable')].map(routeOf).filter(({ kind }) => kind !== 'ac').map(({ string }) => string));
  const stringsOf = (id) => new Set(project().strings.filter(({ inverter: owner }) => owner === id).map(({ id: string }) => string));

  /** Select by name, and bring it into view. */
  function find(next, points) {
    app.select(next);
    if (points.length && !points.some((p) => { const [x, y] = map.lonLatToScreen(...p); return x > 0 && y > 0 && x < map.width && y < map.height; })) map.fitLonLat(points, 140, 20);
  }

  const tool = (name, type, begins) => el(name).addEventListener('click', () => { if (action?.type === type) stop(); else begins(); });
  el('add-string').addEventListener('click', () => { if (autoWiring()) stop(); else startString(); });
  tool('join', 'join', () => { if (liveLayout()) start({ type: 'join', tables: [], joined: null }); });
  tool('add-inverter', 'inverter', placeInverter);
  tool('outlet', 'outlet', placeOutlet);
  tool('trench', 'trench', () => start({ type: 'trench', points: [] }));
  el('auto-join').addEventListener('click', () => { if (drawing()) stop(); joinTables(); app.mapEl.focus(); });
  for (const button of wiringButtons) button.addEventListener('click', () => {
    stringing.wiring = button.dataset.joinWiring;
    saveStringing();
    refreshMap();
    if (joining() || autoWiring()) app.mapEl.focus();
  });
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
  el('string').addEventListener('change', ({ target: { value } }) => {
    if (value === 'multiple') return;
    const ids = new Set(value === 'all' ? project().strings.map(({ id }) => id) : value === '' ? [] : [Number(value)]);
    find(some('strings', ids), value === 'all' ? [] : modulesOf(project().strings.filter(({ id }) => ids.has(id))).map(({ center }) => center));
  });
  el('inverter').addEventListener('change', ({ target: { value } }) => {
    const item = value === '' ? null : inverterById(Number(value));
    find(item && { kind: 'inverter', ids: new Set([item.id]) }, item ? [item.point] : []);
  });
  el('orphans-pick').addEventListener('click', () => {
    app.select(some('strings', new Set(solution().strings.filter(({ pending }) => pending).map(({ id }) => id))));
    app.mapEl.focus();
  });
  el('auto-route').addEventListener('click', () => { autoRoute(); app.mapEl?.focus?.(); });
  const saveStringing = () => localStorage.setItem(STRINGING_KEY, JSON.stringify(stringing));
  el('size').addEventListener('change', ({ target }) => {
    const value = Math.round(Number(target.value));
    if (value >= 2 && value <= 200) { stringing.size = value; saveStringing(); }
    target.value = String(stringSize());
    if (joining()) { action.tables = []; settleJoin(); }
    if (autoWiring()) action.first = action.plan = action.marks = action.preview = null;
    refreshMap();
  });
  el('pattern').addEventListener('click', () => { if (drawing()) stop(); applyPattern(); app.mapEl?.focus?.(); });
  for (const layer of layers) layer.addEventListener('change', () => {
    const data = project();
    commit({ ...data, visible: { ...data.visible, [layer.dataset.electricalLayer]: layer.checked } }, false);
  });
  panel.addEventListener('toggle', () => {
    if (!panel.open && action) stop();
    else refreshMap();
  });

  return {
    refresh, reset, drawing, focus, preview, hitInverter, addModules, registerPoint, finish, back, createTableString, joining, pickJoin, pickJoinBox, collecting, leftTables,
    cancel: () => stop(),
    /** Esc: the + and − tools step back (− → + → tables) before they close. */
    escape: () => { if (!((autoWiring() || joining()) && back())) stop(); },
    type: () => action?.type,
    snapRoute: () => action?.type === 'route' || action?.type === 'trench',
    selectedModules: () => modulesOf(picked()), modulesOfStrings: (ids) => modulesOf(project().strings.filter(({ id }) => ids.has(id))),
    autoWiring, open,
    selected, setSelection, stringsIn, invertersIn, equipmentAt, lineAt, deleteSelected,
    dragTarget, startDrag, dragTo, finishDrag, cancelDrag, dragPreview, cablePreview, dragging: () => Boolean(drag),
    atRouteEnd, eraseTarget, eraseBoxTarget, erase, eraseIn, followTables, dropStringsOn,
    connect, placeInverter, editString, swap, startMove, rename, drawRoutes, cableParts, cableStrings, routeStrings, routeInverter, placeOutlet, linesOf, stringsOf, dcKeys,
    names: { string: stringName, inverter: inverterName }, pickedStrings: picked, pickedInverter: inverter,
  };
}
