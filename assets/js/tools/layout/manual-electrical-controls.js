import { t } from '../../i18n.js?v=__BUILD__';
import { availableStringIds, manualModuleKey, manualRouteAnchors, manualRouteKey } from './manual-electrical.js?v=__BUILD__';
import { groupTables, patternFits, planCopies, stringFromTables, stringFromTerminals } from './manual-stringing.js?v=__BUILD__';
import { hitsRing, insideRing, routeStringCables } from './cable-router.js?v=__BUILD__';
import { quadHitsBox } from './edit.js?v=__BUILD__';
import { localFrame } from './geo.js?v=__BUILD__';
import { alignCablePoint, cleanCableLine, limitRunShift, sharedRun, shiftRun } from './cable-run.js?v=__BUILD__';
import { hasSmallTables, stringsForInverter, stringsOnTables } from './selection-rules.js?v=__BUILD__';
import { newSubstation, normalAngle, substationGeometry, substationLoads, substationRing, parseSubstation, withKva } from './substation.js?v=__BUILD__';
import { parseNum } from '../../i18n.js?v=__BUILD__';
import { storageCorners } from './storage.js?v=__BUILD__';
import { isObject } from './site-objects.js?v=__BUILD__';
import { CABLE_DEFAULTS, parseCableSettings, scheduleLengths } from './cable-quantities.js?v=__BUILD__';

const stringName = (id) => `STR ${id + 1}`;
const inverterName = ({ id, name }) => name || `INV-${id + 1}`;
const substationName = ({ id, name }) => name || t('ly.ss.n', { n: id + 1 });
const samePoint = (a, b) => a && b && Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-10;
const DC_SIDES = ['positive', 'negative'];
const CABLE_KEYS = ['lead', 'trench', 'reserve', 'dcType', 'acType'];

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
  let drag = null;       // an inverter, the AC panel, a substation, a cable or a trench on its way
  let selection = null;  // { kind: 'strings' | 'cable' | 'inverter' | 'outlet' | 'substation' | 'trench', ids: Set }; cables by route key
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
  const substationById = (id) => (project().substations || []).find((entry) => entry.id === id);
  const substation = () => { const [id] = idsOf('substation'); return id == null ? null : substationById(id); };
  /** Where AC cables can end: the AC panel, or the panels of the substations. */
  const hasOutlet = (data = project()) => Boolean(data.acPoint || data.substations?.length);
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
    if (now.kind === 'substation') return keep((id) => substationById(id));
    if (now.kind === 'trench') return keep((i) => i < data.trenches.length);
    return keep((key) => { const route = routeOf(key); return route.inverter != null && inverterById(route.inverter) && (route.kind !== 'ac' || hasOutlet(data)); });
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

  /** The string from the clicked + to the hovered or clicked −. */
  function fromTerminals(minus) {
    return stringFromTerminals({ tables: app.layout.result.tables, plus: action.first, minus, size: stringSize(), free: freeModule });
  }

  const freeCount = () => (liveLayout() ? app.layout.mods.filter((mod) => !state.removed.has(mod.key) && !app.layout.manualAssignments?.has(mod.key)).length : 0);

  const onPlan = ({ modules }) => modules.every((ref) => app.layout.moduleByRef.has(manualModuleKey(ref)));
  const tablesUnder = ({ modules }) => new Set(modules.map(({ tableId }) => tableId)).size;
  /** The table of the selected strings, or the `error` why they cannot be copied table by table. */
  function patternSource() {
    const strings = picked(), joined = strings.find((string) => tablesUnder(string) > 1);
    if (!strings.length) return { error: t('ly.manual.patternPick') };
    if (joined) return { error: t('ly.copy.joined', { string: stringName(joined.id), n: tablesUnder(joined) }) };
    const table = strings[0].modules[0].tableId;
    if (strings.some(({ modules }) => modules[0].tableId !== table)) return { error: t('ly.copy.tables') };
    return strings.every(onPlan) ? { table } : { error: t('ly.copy.missing') };
  }
  /** Every string that lies wholly on the table: the template to copy. */
  const tableStrings = (tableId) => project().strings.filter((string) => string.modules.every((ref) => ref.tableId === tableId) && onPlan(string));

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

  /** What no DC cable passes, in local metres: the keep-out zones, the substations and the batteries. */
  const cableBlocks = (data) => [...state.zones, ...(data.substations || []).map((station) => substationRing(station)), ...(state.storage || []).filter((item) => !isObject(item)).map((item) => storageCorners(item))]
    .map((ring) => ring.map((p) => app.layout.frame.toLocal(...p)));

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
      tables: app.layout.result.tables, continuous: app.layout.params?.tableMode === 'row',
      sites: state.sites.map((ring) => ring.map(local)), blocks: cableBlocks(data),
      roads: state.roads?.map((road) => ({ ...road, points: road.points.map(local) })),
      strings: targets.map((string) => ({
        key: String(string.id), inverter: string.inverter, sides: string.sides, tables: [...new Set(string.modules.map(({ tableId }) => tableId))],
        positive: terminal(string.id, 'positive'), negative: terminal(string.id, 'negative'),
      })),
      inverters: new Map(data.inverters.filter(({ id }) => owners.has(id)).map(({ id, point }) => [id, local(point)])),
      devices: data.inverters.map(({ point }) => local(point)),
      trenches: data.trenches.map((line) => line.map(local)),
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
    const without = [...new Set([...routes.values()].filter(({ pending }) => pending).map(({ string }) => string))].sort((a, b) => a - b).map(stringName);
    toast([routed && t('ly.manual.autoRouted', { n: routed }),
      without.length && t('ly.manual.autoMissing', { strings: without.slice(0, 5).join(', ') + (without.length > 5 ? ` +${without.length - 5}` : '') })].filter(Boolean).join(' · '));
  }
  /** Draw the cables of these strings automatically, also where they were drawn by hand. */
  function routeStrings(ids) {
    const data = project(), owners = new Set(data.strings.filter(({ id }) => ids.has(id)).map(({ inverter: id }) => id));
    const keys = new Set([...ids].flatMap(dcKeys));
    commit(withCables({ ...data, routes: data.routes.filter((route) => !keys.has(manualRouteKey(route))) }, owners, ids));
  }
  /** The automatic cables of an inverter's strings, drawn anew; the ones drawn by hand stay. */
  const routeInverter = (id) => commit(withCables(project(), new Set([id]), stringsOf(id)));
  /** After tables moved or came: the automatic cables of their inverters follow, and those now under a table or through a building, in the same undo step. */
  function followTables(tableIds) {
    const moved = new Set(tableIds), owners = new Set(project().strings
      .filter(({ inverter: id, modules }) => id != null && modules.some(({ tableId }) => moved.has(tableId))).map(({ inverter: id }) => id));
    if (!liveLayout()) return;
    const blocks = cableBlocks(project()), inTheWay = (line) => {
      const points = line.map((p) => app.layout.frame.toLocal(...p));
      return blocks.some((ring) => !insideRing(ring, points.at(-1)) && points.some((p, i) => i && hitsRing(points[i - 1], p, ring)));
    };
    for (const { inverter: id, drawing } of app.electricalSolutionFor(project()).dc) {
      if (id != null && drawing.some(({ automatic, issue, points }) => automatic && (issue === 'crosses-table' || inTheWay(points)))) owners.add(id);
    }
    // cables that lost their string's tables for a while are drawn again once it is whole
    const strings = new Map(project().strings.map((string) => [string.id, string]));
    for (const { kind, string, automatic, pending } of project().routes) {
      const item = kind !== 'ac' && automatic && pending && strings.get(string);
      if (item && item.inverter != null && !owners.has(item.inverter) && terminalsOf(item)) owners.add(item.inverter);
    }
    if (owners.size) commit(withCables(project(), owners), false);
  }
  /** After a battery or substation came, moved or left: the same. */
  const followBlocked = () => followTables([]);
  /** After tables were deleted: the strings wholly on them go too, in the same undo step. Their count. */
  function dropStringsOn(tableIds) {
    const gone = stringsOnTables(project().strings, tableIds);
    if (gone.size) commit(without(project(), { strings: gone }), false);
    return gone.size;
  }

  /* ── copying the strings of a table: to the whole park, or to the tables picked on the map ── */
  /** What these strings of the table `source` give on every other table that still has panels. */
  function fitsOf(source, strings, mirror) {
    const owners = app.layout.manualAssignments;
    const gone = (tableId, slot) => { const mod = findModule(tableId, slot); return !mod || state.removed.has(mod.key); };
    return patternFits({
      tables: app.layout.result.tables.filter(({ id, modules }) => id === source || modules.some((_, slot) => !gone(id, slot))),
      source, strings: strings.map(({ modules }) => modules), mirror,
      taken: (tableId, slot) => Boolean(owners?.has(findModule(tableId, slot).key)), skip: gone,
    });
  }
  /** The project with the copies as new strings without inverter; their ids. */
  function withCopies(copies) {
    const data = project(), ids = availableStringIds(new Set(data.strings.map(({ id }) => id)));
    const added = copies.map((cells) => ({
      id: ids.next().value, inverter: null, reversed: false,
      modules: cells.map(({ tableId, slot }) => findModule(tableId, slot).ref),
    }));
    return { next: { ...data, strings: [...data.strings, ...added] }, ids: new Set(added.map(({ id }) => id)) };
  }
  const countText = (kind, n) => app.countOf?.(kind, n) ?? String(n);
  /** "12 strings on 12 tables · Not copied: 2 tables with a string, 1 table of another size" */
  function reportCopies({ copies, tables, partial, skipped }) {
    const left = Object.entries(skipped).filter(([, n]) => n).map(([why, n]) => t(`ly.copy.left.${why}`, { tables: countText('table', n) }));
    (app.toastUndo || toast)([
      t('ly.copy.done', { strings: countText('string', copies.length), tables: countText('table', tables) }),
      partial && t('ly.copy.partial', { tables: countText('table', partial) }),
      left.length && t('ly.copy.left', { what: left.join(', ') }),
    ].filter(Boolean).join(' · '));
  }

  function applyPattern() {
    if (!liveLayout()) return;
    const { table, error } = patternSource();
    if (error) { toast(error); return; }
    const plan = planCopies(fitsOf(table, tableStrings(table), el('mirror').checked));
    if (!plan.copies.length) { toast(t('ly.manual.patternNone')); return; }
    selection = null;   // nothing stays selected, or the next inverter would take it all
    commit(withCopies(plan.copies).next);
    reportCopies(plan);
  }

  /** Copying to tables picked on the map; `only`: the selected strings without the
   *  others of their table. `mirror` starts from the setting of the panel and holds for this copy alone. */
  const copying = () => action?.type === 'copy';
  const copyStrings = () => (action.only ? picked() : tableStrings(action.source));
  function copyFits() {
    const { layout } = app, key = [layout, layout.manualAssignments, state.removed, state.removed.size, action.mirror, action.only];
    if (!action.fits || key.some((value, i) => value !== action.key[i])) {
      action.key = key;
      action.fits = fitsOf(action.source, copyStrings(), action.mirror);
    }
    return action.fits;
  }
  const canTake = (id) => Boolean(copyFits().get(id)?.copies.length);
  /** The picked tables, with those in the box being drawn. */
  const copyTargets = () => (action.box.length ? new Set([...action.tables, ...action.box]) : action.tables);

  function startCopy() {
    if (!liveLayout()) return;
    const { table, error } = patternSource();
    if (error) { toast(error); return; }
    const next = { type: 'copy', source: table, only: false, mirror: Boolean(el('mirror').checked), tables: new Set(), steps: [], box: [], all: false };
    const any = (only) => planCopies(fitsOf(table, only ? picked() : tableStrings(table), next.mirror)).tables > 0;
    if (!any(false) && !any(true)) { toast(t('ly.manual.patternNone')); return; }
    start(next);
  }
  /** One step of picking; `back` takes it off again. */
  function setTargets(tables, all = false) {
    action.steps.push([action.tables, action.all]);
    action.tables = tables;
    action.all = all;
    refreshDraft();
    map.redraw();
  }
  function pickTarget(id) {
    if (!copying() || !liveLayout() || !id) return;
    if (!canTake(id)) { toast(t(id === action.source ? 'ly.copy.no.source' : `ly.copy.no.${copyFits().get(id)?.why || 'size'}`)); return; }
    const tables = new Set(action.tables);
    if (!tables.delete(id)) tables.add(id);
    setTargets(tables);
  }
  /** The tables a box touches: shown while it is drawn, picked when it is `done`. Boxes add up. */
  function boxTargets(ids, done = false) {
    if (!copying() || !liveLayout()) return;
    const found = ids.filter((id) => id !== action.source);
    action.box = done ? [] : found;
    if (done && found.some((id) => !action.tables.has(id))) setTargets(new Set([...action.tables, ...found]));
    else { refreshDraft(); map.redraw(); }
  }
  /** Every table that can take the strings, to leave some out before copying. */
  function allTargets() {
    if (copying() && liveLayout()) setTargets(new Set([...copyFits().keys()].filter(canTake)), true);
  }
  function setCopy(options) {
    if (!copying()) return;
    Object.assign(action, options);
    refreshMap();
  }
  function finishCopy() {
    const plan = planCopies(copyFits(), action.tables), { next, ids } = withCopies(plan.copies);
    // the new strings are selected, as after drawing one; not the whole park, or the next inverter would take it all
    selection = action.all ? null : some('strings', ids);
    stop(next);
    reportCopies(plan);
  }
  /** What the bar says of the copy: the strings, the tables and what they get. */
  function copyInfo() {
    const strings = copyStrings(), own = tableStrings(action.source).length, chosen = picked(), plan = planCopies(copyFits(), copyTargets());
    const names = (list) => (list.length > 3 ? countText('string', list.length) : list.map(({ id }) => stringName(id)).join(' + '));
    return {
      from: names(strings), tables: plan.tables, strings: plan.copies.length, mirror: action.mirror, only: action.only,
      part: own > chosen.length ? names(chosen) : null,
    };
  }
  /** For the overlay: the source, what each table can take, and the copies about to be made. */
  function copyPreview(pt) {
    const fits = copyFits(), hover = pt && !action.box.length ? app.tableAt?.(pt) : null, targets = copyTargets();
    const ghost = (fit) => (fit.ghost ||= fit.copies.map((cells) => cells.map(({ tableId, slot }) => findModule(tableId, slot))));
    const tables = new Map([...fits].map(([id, fit]) => [id, !fit.copies.length ? { state: 'no' }
      : targets.has(id) ? { state: 'picked', strings: ghost(fit) } : id === hover ? { state: 'hover', strings: ghost(fit) } : { state: 'can' }]));
    return { source: action.source, modules: modulesOf(copyStrings()), tables };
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
    // the panels or the strings being copied are gone
    if (copying() && (!liveLayout() || patternSource().table !== action.source)) { reset(); end(); return; }
    const data = project(), active = drawing(), strings = picked(), target = inverter(), live = liveLayout();
    const free = !active || autoWiring() || joining() || copying();   // the string tools follow one another directly
    const tool = (name, type, on = action?.type === type) => {
      el(name).disabled = !live || (active && !on && !free);
      el(name).setAttribute('aria-pressed', String(on));
      el(name).title = live ? t(`ly.manual.${name}.title`) : t('ly.manual.hint.fill');
    };
    tool('add-string', 'string', autoWiring());
    tool('join', 'join');
    tool('add-inverter', 'inverter');
    tool('outlet', 'outlet');
    tool('substation', 'substation');
    tool('trench', 'trench');
    el('outlet').disabled = el('trench').disabled = el('substation').disabled
      = active && !free && !['outlet', 'trench', 'substation'].includes(action.type);
    el('auto-join').disabled = !free || !live;
    el('join-tools').hidden = !joining() && !smallTables();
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
    const crossing = solution().dc.reduce((n, { drawing: lines }) => n + lines.filter(({ issue }) => issue === 'crosses-table').length, 0)
      + solution().ac.filter(({ issue }) => issue === 'crosses-table').length;
    if (crossing) warnings.push(t('ly.manual.crossingRoutes', { n: crossing }));
    const noAc = solution().acMissing?.length || 0;
    if (noAc) warnings.push(t('ly.manual.acMissing', { n: noAc }));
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
    for (const key of CABLE_KEYS) {
      const field = el(`cable-${key}`);
      if (field && field !== document.activeElement) field.value = String(data.cable?.[key] ?? CABLE_DEFAULTS[key]);
    }
    el('csv').disabled = !solution().dc.some(({ metres }) => metres > 0) && !solution().ac.some(({ metres }) => metres > 0) && !data.substations?.length && !state.storage?.length;
    refreshStations();

    refreshDraft();
  }

  /** Tables smaller than a string, with free panels: only then do the joining tools show. */
  let small = null;
  function smallTables() {
    if (!liveLayout()) return false;
    const { layout } = app, owners = layout.manualAssignments, size = stringSize(), gone = state.removed.size;
    if (small?.layout !== layout || small.owners !== owners || small.size !== size || small.gone !== gone) {
      small = { layout, owners, size, gone, found: hasSmallTables(layout.result.tables, size, tableRules()) };
    }
    return small.found;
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
    if (copying()) return '';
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
    outlet: 'ly.el.hint.outlet', trench: 'ly.el.hint.trench', substation: 'ly.ss.hint', 'move-substation': 'ly.ss.hint.move',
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
    app.select?.(null);
    selection = some('strings', new Set([id]));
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
    app.select?.(null);
    selection = some('strings', new Set([id]));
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
      selection = null;
      commit({ ...data, strings: [...data.strings, ...added] });
    }
    leftover = left.length ? { project: project(), ids: new Set(left) } : null;
    toast(!added.length ? t('ly.manual.join.none', { size: rules.size })
      : t(left.length ? 'ly.manual.join.doneLeft' : 'ly.manual.join.done', { n: added.length, left: left.length }));
    map.redraw();
  }
  /** The tables left without a partner, marked until the next change. */
  const leftTables = () => (leftover?.project === project() && liveLayout() ? leftover.ids : null);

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

  /** The substation under the pointer: inside its footprint, or on its AC panel. */
  function hitSubstation(pt) {
    for (const station of [...solution().substations].reverse()) {
      const ring = station.corners.map((p) => map.lonLatToScreen(...p));
      let hit = false;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i], [xj, yj] = ring[j];
        if ((yi > pt.sy) !== (yj > pt.sy) && pt.sx < ((xj - xi) * (pt.sy - yi)) / (yj - yi) + xi) hit = !hit;
      }
      const [px, py] = map.lonLatToScreen(...station.panel);
      if (hit || Math.hypot(px - pt.sx, py - pt.sy) < 10) return station.id;
    }
    return null;
  }

  /* ── what lies under the pointer ── */
  function equipmentAt(pt) {
    const id = hitInverter(pt);
    if (id != null) return { kind: 'inverter', ids: new Set([id]) };
    const station = hitSubstation(pt);
    if (station != null) return { kind: 'substation', ids: new Set([station]) };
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
      const from = target.type === 'inverter' ? inverterById(target.id).point : target.type === 'outlet' ? data.acPoint
        : target.type === 'substation' ? substationById(target.id).point : [pt.lon, pt.lat];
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
      const { a, normal, members, lines } = drag.run, p = metric().toLocal(pt.lon, pt.lat);
      const shift = (p[0] - a[0]) * normal[0] + (p[1] - a[1]) * normal[1];
      drag.shift = members.reduce((distance, { key, index }) => limitRunShift(lines.get(key).points, index, normal, distance), shift);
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
    if (drag.type === 'substation') return substationAt(drag.data, drag.id, { point: drag.point });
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
    } else if (done?.point && !app.storageControls?.refuses(done.type, done.id, done.point)) {
      next = done.type === 'inverter' ? moveInverter(done.id, done.point) : dragPreview();
      now = { kind: done.type, ids: new Set([done.id]) };
    }
    drag = null;
    if (!next) { map.redraw(); return; }
    if (app.select) app.select(now); else setSelection(now);
    const before = blockedCount();
    commit(next);
    if (done.type === 'substation') underStation(done.id, before);
  }
  function cancelDrag() {
    if (!drag) return false;
    drag = null;
    map.redraw();
    return true;
  }

/* ── eraser: what lies on top goes first (inverter, cables, string), then the modules ── */
  /** The project without the given inverters, strings and routes. */
  function without(data, { inverters = new Set(), strings = new Set(), routes = new Set(), trenches = new Set(), outlet = false, substations = new Set() }) {
    const stations = (data.substations || []).filter(({ id }) => !substations.has(id));
    const owners = solution().owners || new Map();
    // an AC cable goes with the panel it ends at
    const panelGone = (id) => (substations.size && substations.has(owners.get(id))) || (outlet && !stations.length)
      || (!stations.length && !data.acPoint);
    return {
      ...data,
      substations: stations,
      inverters: data.inverters.filter(({ id }) => !inverters.has(id))
        .map((entry) => (substations.has(entry.substation) ? (({ substation: _, ...rest }) => rest)(entry) : entry)),
      strings: data.strings.filter(({ id }) => !strings.has(id))
        .map((entry) => (inverters.has(entry.inverter) ? { ...entry, inverter: null } : entry)),
      routes: data.routes.filter((route) => !inverters.has(route.inverter) && !strings.has(route.string)
        && !routes.has(manualRouteKey(route)) && !(route.kind === 'ac' && panelGone(route.inverter))),
      trenches: data.trenches.filter((_, i) => !trenches.has(i)),
      acPoint: outlet ? null : data.acPoint,
    };
  }
  const cableCount = (keys) => new Set([...keys].map((key) => { const { kind, string, inverter: id } = routeOf(key); return kind === 'ac' ? key : string ?? id; })).size;
  /** Delete the target as one undo step, and say what went; `also`: counts of what went before, in the same step. */
  function erase(target, also = null) {
    const { inverters = new Set(), strings = new Set(), routes = new Set(), trenches = new Set(), outlet = false, substations = new Set() } = target;
    selection = null;
    const before = project();
    commit(without(before, target), !also);
    const goneAc = before.routes.filter((route) => route.kind === 'ac' && !routes.has(manualRouteKey(route)) && !inverters.has(route.inverter)
      && !project().routes.some((other) => manualRouteKey(other) === manualRouteKey(route))).map(manualRouteKey);
    for (const key of goneAc) routes.add(key);
    const cables = new Set([...routes].filter((key) => { const { string } = routeOf(key); return string == null || !strings.has(string); }));
    app.toastDeleted?.({
      inverters: inverters.size, strings: strings.size, trenches: trenches.size, outlets: Number(outlet), cables: cableCount(cables),
      substations: substations.size, ...also,
    });
  }

  /** What the eraser would take at the point: one layer, the top one. Null when only a panel, or nothing, is there. */
  function eraseTarget(pt, module) {
    const equipment = equipmentAt(pt);
    if (equipment) return equipment.kind === 'outlet' ? { outlet: true } : equipment.kind === 'substation' ? { substations: equipment.ids } : { inverters: equipment.ids };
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
      substations: new Set((data.substations || []).filter(({ point }) => inside(point)).map(({ id }) => id)),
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
    const count = target.inverters.size + target.strings.size + target.routes.size + target.trenches.size + Number(target.outlet) + target.substations.size;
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
    erase({ strings: { strings: ids }, inverter: { inverters: ids }, cable: { routes: ids }, trench: { trenches: ids }, outlet: { outlet: true }, substation: { substations: new Set(ids) } }[kind]);
  }

  function registerPoint(point) {
    if (!action || app.storageControls?.refuses(action.type, action.id, point)) return;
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
    } else if (action.type === 'substation') {
      const id = data.nextSubstation, station = newSubstation(id, point, { rotation: stationAngle(point) });
      selection = some('substation', new Set([id]));
      const before = blockedCount();
      stop({ ...data, nextSubstation: id + 1, substations: [...data.substations, station] });
      underStation(id, before);
    } else if (action.type === 'move-substation') {
      const id = action.id, before = blockedCount();
      selection = some('substation', new Set([id]));
      stop(substationAt(data, id, { point }));
      underStation(id, before);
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

  /** One cursor position for preview and clicks. Alt allows free placement. */
  function drawingPoint(pt) {
    if (!pt || !['route', 'trench'].includes(action?.type)) return pt;
    if (action.type === 'route' && app.insideAoi(pt.lon, pt.lat) && atRouteEnd(pt)) {
      return { ...pt, routeEnd: true };
    }
    if (pt.e?.altKey) return pt;
    if (action.type === 'route' && app.insideAoi(pt.lon, pt.lat)) {
      const anchors = manualRouteAnchors(solution(), action.routes[0]);
      if (anchors) {
        const from = action.points.at(-1) || anchors.start;
        const frame = metric(), tolerance = Math.min(0.30, map.metresPerPixel() * 7);
        const aligned = alignCablePoint(frame.toLocal(...from), frame.toLocal(pt.lon, pt.lat), rowAngle() * Math.PI / 180, tolerance);
        if (aligned) {
          const [lon, lat] = frame.toLonLat(...aligned);
          if (app.insideAoi(lon, lat)) {
            const [sx, sy] = map.lonLatToScreen(lon, lat);
            return { ...pt, lon, lat, sx, sy, snapped: true };
          }
        }
      }
    }
    return app.snapDraw(pt);
  }

  function routeLine({ start, end }, waypoints) {
    const points = [start, ...waypoints, end], frame = metric();
    const local = new Map(points.map((point) => [frame.toLocal(...point), point]));
    return cleanCableLine([...local.keys()]).map((point) => local.get(point));
  }

  function canFinish() {
    if (copying()) return liveLayout() && [...action.tables].some(canTake);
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
    if (copying()) { finishCopy(); return; }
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
      const routes = action.routes.map((route) => ({
        ...route, waypoints: routeLine(manualRouteAnchors(solution(), route), action.points).slice(1, -1),
      }));
      const keys = new Set(routes.map(manualRouteKey));
      stop({ ...data, routes: [...data.routes.filter((saved) => !keys.has(manualRouteKey(saved))), ...routes] });
    }
  }

  function back() {
    if (autoWiring()) {
      if (!action.first) return false;
      action.first = null;
    } else if (joining()) {
      if (!action.tables.pop()) return false;
    } else if (copying()) {
      if (!action.steps.length) return false;
      [action.tables, action.all] = action.steps.pop();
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
      return { size: ids.size, strings: true, has: (id, string = -1) => (string < 0 ? id != null && owners.has(id) : ids.has(string)) };
    }
    if (kind === 'inverter') return { size: 1, inverter: [...ids][0], has: (id) => ids.has(id) };
    if (kind === 'substation') {
      const own = new Set(solution().substations.filter(({ id }) => ids.has(id)).flatMap(({ inverters }) => inverters));
      return { size: own.size || 1, has: (id, string = -1) => string < 0 && own.has(id) };      // its AC cables, not the strings
    }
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
      const result = hover?.ref ? fromTerminals(hover.ref) : null;
      const modules = result?.modules ? result.modules.map(({ tableId, slot }) => findModule(tableId, slot)).filter(Boolean) : [first];
      return { action: 'string', points: modules.map(({ center }) => center), modules };
    }
    if (joining()) return joinPreview(pt);
    if (copying()) return { action: 'copy', points: [], copy: copyPreview(pt) };
    if (action.type === 'string') {
      const modules = action.modules.map((ref) => app.layout?.moduleByRef?.get(manualModuleKey(ref)))
        .filter((module) => module && !state.removed.has(module.key));
      return { action: 'string', points: modules.map(({ center }) => center), modules };
    }
    if (action.type === 'route') {
      const anchors = manualRouteAnchors(solution(), action.routes[0]);
      if (!anchors) return null;
      const points = pt?.routeEnd ? routeLine(anchors, action.points) : [anchors.start, ...action.points];
      if (point && !pt.routeEnd && !samePoint(point, points.at(-1))) points.push(point);
      return { action: 'route', points, endpoints: [anchors.start, anchors.end] };
    }
    if (action.type === 'inverter') {
      const { take } = stringsForInverter(project().strings, idsOf('strings'));
      return { action: 'inverter', points: [], point, label: inverterLabel(), modules: modulesOf(project().strings.filter(({ id }) => take.has(id))) };
    }
    if (action.type === 'substation' || action.type === 'move-substation') {
      const ghost = point && ghostStation(point);
      return { action: 'substation', points: [], ghost };
    }
    return { action: action.type, points: action.points || [], point };
  }
  const modulesOf = (strings) => (liveLayout() ? strings.flatMap(({ modules }) => modules).map((ref) => app.layout.moduleByRef.get(manualModuleKey(ref))).filter(Boolean) : []);

  /* ── what the selection bar does ── */
  const editString = () => { const [item] = picked(); if (item && picked().length === 1) startString(item); };
  const placeInverter = () => { if (liveLayout()) start({ type: 'inverter' }); };
  const placeOutlet = () => start({ type: 'outlet' });
  const placeSubstation = () => start({ type: 'substation' });
  const startMoveSubstation = () => { if (substation()) start({ type: 'move-substation', id: substation().id }); };

  /* ── substations ── */
  /** The direction of the rows, so a new station lines up with them (degrees from east). */
  function rowAngle() {
    const azimuth = app.layout?.params?.azimuth ?? parseNum(state.inputs?.azimuth);
    return Number.isFinite(azimuth) ? normalAngle(-azimuth) : 0;
  }
  /** The same at a point, from true east: the rows may follow the ΕΓΣΑ87 grid. */
  function stationAngle(point) {
    const plan = app.layout?.frame, a = (rowAngle() * Math.PI) / 180;
    if (!plan) return rowAngle();
    const [x, y] = plan.toLocal(...point);
    const [u, v] = localFrame(...point).toLocal(...plan.toLonLat(x + 10 * Math.cos(a), y + 10 * Math.sin(a)));
    return normalAngle((Math.atan2(v, u) * 180) / Math.PI);
  }
  /** The project with one station changed. */
  function substationAt(data, id, patch) {
    return { ...data, substations: data.substations.map((entry) => (entry.id === id ? { ...entry, ...patch } : entry)) };
  }
  /** The outline of the station about to be placed or moved, at the pointer. */
  function ghostStation(point) {
    const moving = action?.type === 'move-substation' && substationById(action.id);
    const station = moving ? { ...moving, point } : newSubstation(project().nextSubstation, point, { rotation: stationAngle(point) });
    return station && substationGeometry(station);
  }
  /** After a station is placed or moved: how many tables give way to it. */
  const blockedCount = () => app.layout?.blocked?.size || 0;
  function underStation(id, before) {
    const blocked = blockedCount() - before;
    const station = substationById(id);
    if (blocked && station) toast(t('ly.ss.blocked', { name: substationName(station), n: blocked }));
  }
  function updateSubstation(patch) {
    const item = substation();
    if (!item) return;
    const next = patch.kva != null ? { ...withKva(item, patch.kva), ...(({ kva: _, ...rest }) => rest)(patch) } : { ...item, ...patch };
    if (patch.rotation != null) next.rotation = normalAngle(patch.rotation);
    const taken = parseSubstation(next) || next;      // its sizes as they will be, in range
    if (['length', 'width', 'rotation'].some((name) => taken[name] !== item[name]) && app.storageControls?.refuses('substation', item.id, item.point, taken)) return;
    commit(substationAt(project(), item.id, next));
  }
  const rotateSubstation = (by) => { const item = substation(); if (item) updateSubstation({ rotation: item.rotation + by }); };
  /** The DC kWp of each inverter: the panels of its strings. */
  function dcKwp() {
    const wp = app.layout?.params?.wp ?? parseNum(state.inputs?.wp);
    const panels = new Map();
    for (const { inverter: id, modules } of project().strings) if (id != null) panels.set(id, (panels.get(id) || 0) + modules.length);
    return (id) => ((panels.get(id) || 0) * (Number.isFinite(wp) ? wp : 0)) / 1000;
  }
  const loads = () => substationLoads(project().substations || [], project().inverters, solution().owners || new Map(), dcKwp());
  /** The inverter goes to this substation (null: the nearest). */
  function setInverterSubstation(id) {
    const item = inverter(), data = project();
    if (!item) return;
    commit({ ...data, inverters: data.inverters.map((entry) => {
      if (entry !== item) return entry;
      const { substation: _, ...rest } = entry;
      return id == null ? rest : { ...rest, substation: id };
    }) });
  }
  function setInverterKw(kw) {
    const item = inverter(), data = project();
    if (!item) return;
    commit({ ...data, inverters: data.inverters.map((entry) => {
      if (entry !== item) return entry;
      const { kw: _, ...rest } = entry;
      return Number.isFinite(kw) && kw > 0 ? { ...rest, kw } : rest;
    }) });
  }
  /** The substations in the panel: one line each, red when the inverters exceed it. */
  function refreshStations() {
    const list = el('stations');
    if (!list) return;
    const rows = loads().map((load) => {
      const station = substationById(load.id), { F } = app;
      const kw = F ? F.int.format(Math.round(load.ac)) : String(Math.round(load.ac));
      const text = t(load.estimated ? 'ly.ss.lineEst' : 'ly.ss.line', {
        name: substationName(station), kva: F ? F.int.format(station.kva) : station.kva,
        inverters: app.countOf ? app.countOf('inverter', load.inverters.length) : load.inverters.length, kw,
      });
      return [load.id, load.over ? `${text} · ${t('ly.ss.over')}` : text, load.over];
    });
    const key = JSON.stringify(rows);
    if (list.dataset.key === key) return;
    list.dataset.key = key;
    list.replaceChildren(...rows.map(([id, text, over]) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = over ? 'link-btn ly-el-station err' : 'link-btn ly-el-station';
      button.dataset.substation = id;
      button.textContent = text;
      return button;
    }));
    list.hidden = !rows.length;
  }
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
      // the installed length and its route, from the cable schedule
      const lengths = run ? scheduleLengths(solution().schedule, route) : null;
      return {
        key: keys[i], ...route, metres: run?.metres ?? null, installed: lengths?.total ?? null, route: lengths?.route ?? null,
        state: !saved ? (run?.automatic ? 'trench' : 'none') : saved.pending || !manualRouteAnchors(solution(), route) ? 'pending'
          : run?.issue === 'outside-site' ? 'outside' : run?.issue === 'crosses-table' ? 'crosses' : saved.automatic ? 'automatic' : 'saved',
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
  tool('join', 'join', () => { if (liveLayout()) start({ type: 'join', tables: [] }); });
  tool('add-inverter', 'inverter', placeInverter);
  tool('outlet', 'outlet', placeOutlet);
  tool('substation', 'substation', placeSubstation);
  el('stations')?.addEventListener('click', ({ target }) => {
    const button = target.closest('[data-substation]'), item = button && substationById(Number(button.dataset.substation));
    if (item) find({ kind: 'substation', ids: new Set([item.id]) }, [item.point]);
  });
  tool('trench', 'trench', () => start({ type: 'trench', points: [] }));
  el('auto-join').addEventListener('click', () => { if (drawing()) stop(); joinTables(); app.mapEl.focus(); });
  for (const button of wiringButtons) button.addEventListener('click', () => {
    stringing.wiring = button.dataset.joinWiring;
    saveStringing();
    refreshMap();
    if (joining()) app.mapEl.focus();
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
    if (joining()) action.tables = [];
    refreshMap();
  });
  el('pattern').addEventListener('click', () => { if (drawing()) stop(); applyPattern(); app.mapEl?.focus?.(); });
  el('mirror').addEventListener('change', () => setCopy({ mirror: el('mirror').checked }));
  // the cable inputs: module lead, trench depth, reserve and the two cable types
  for (const key of CABLE_KEYS) {
    const field = el(`cable-${key}`);
    field?.addEventListener('change', () => {
      const data = project(), text = String(field.value).trim();
      const value = key.endsWith('Type') ? text : parseNum(text);
      const next = parseCableSettings({ ...data.cable, [key]: value });
      const accepted = typeof value === 'string' ? next[key] === value.slice(0, 60) : Math.abs(next[key] - value) < 1e-3;
      if (!accepted || next[key] === data.cable?.[key]) { refresh(); return; }
      commit({ ...data, cable: next });
    });
    field?.addEventListener('keydown', (e) => { if (e.key === 'Enter') field.blur(); });
  }
  for (const layer of layers) layer.addEventListener('change', () => {
    const data = project();
    commit({ ...data, visible: { ...data.visible, [layer.dataset.electricalLayer]: layer.checked } }, false);
  });
  panel.addEventListener('toggle', () => {
    if (!panel.open && action) stop();
    else refreshMap();
  });

  return {
    refresh, reset, drawing, drawingPoint, focus, preview, hitInverter, addModules, registerPoint, finish, back, createTableString, joining, pickTable, leftTables,
    copying, canCopy: () => liveLayout() && Boolean(patternSource().table), startCopy, pickTarget, boxTargets, allTargets, setCopy, canTake, copyInfo, canFinish,
    isTarget: (id) => action.tables.has(id),
    cancel: () => stop(),
    type: () => action?.type,
    snapRoute: () => action?.type === 'route' || action?.type === 'trench',
    selectedModules: () => modulesOf(picked()), modulesOfStrings: (ids) => modulesOf(project().strings.filter(({ id }) => ids.has(id))),
    autoWiring, open,
    selected, setSelection, stringsIn, invertersIn, equipmentAt, lineAt, deleteSelected,
    dragTarget, startDrag, dragTo, finishDrag, cancelDrag, dragPreview, cablePreview, dragging: () => Boolean(drag),
    eraseTarget, eraseBoxTarget, erase, eraseIn, followTables, followBlocked, dropStringsOn,
    connect, placeInverter, editString, swap, startMove, rename, drawRoutes, cableParts, cableStrings, routeStrings, routeInverter, placeOutlet, linesOf, stringsOf, dcKeys,
    placeSubstation, startMoveSubstation, updateSubstation, rotateSubstation, stationAngle, setInverterSubstation, setInverterKw, loads, hasOutlet,
    names: { string: stringName, inverter: inverterName, substation: substationName }, pickedStrings: picked, pickedInverter: inverter, pickedSubstation: substation,
  };
}
