/**
 * PV Layout — the bar on the map: what is selected, and only the actions for that. While something
 * is being drawn it shows the next step instead, with Finish and Cancel.
 */
import { t } from '../../i18n.js?v=__BUILD__';
import { landArea, localFrame } from './geo.js?v=__BUILD__';
import { isRoad, parseShift, shiftFor } from './road-edit.js?v=__BUILD__';
import { MAX_SHIFT, roadCentreline } from './roads.js?v=__BUILD__';

const CHIPS = 6;    // more inverters than this go in a list

export function createSelectionBar(app) {
  const { $, F, fmtLen, state, mapEl, electricalControls: controls } = app;
  const bar = $('#ly-bar'), title = $('#ly-bar-title'), chips = $('#ly-bar-inverters'), list = $('#ly-bar-inverter-list');
  const part = $('#ly-bar-part'), nameField = $('#ly-el-inverter-name');
  const ownerField = $('#ly-el-inverter-ss'), kwField = $('#ly-el-inverter-kw');
  const ss = {
    name: $('#ly-ss-name'), kva: $('#ly-ss-kva'), length: $('#ly-ss-length'), width: $('#ly-ss-width'), height: $('#ly-ss-height'),
    clearance: $('#ly-ss-clearance'), rotation: $('#ly-ss-rotation'),
  };
  const road = { width: $('#ly-bar-road-width'), offset: $('#ly-bar-road-offset'), shift: $('#ly-bar-road-shift') };
  const sections = [...bar.querySelectorAll('[data-bar]')];
  const remove = $('#ly-bar-delete');
  const project = () => state.manualElectrical;
  const count = (kind, n) => app.countOf(kind, n);
  const show = (id, on) => { $(id).hidden = !on; };
  let owners = '', ownerKey = '';

  /** The substation of the inverter: "Nearest (ΥΣ-1)" or one chosen. */
  function syncOwner(item) {
    const { substations } = project();
    ownerField.hidden = !substations.length;
    if (!substations.length) return;
    const nearest = app.electricalSolution.owners?.get(item.id);
    const auto = item.substation == null ? substations.find(({ id }) => id === nearest) : null;
    const options = [['', t('ly.ss.auto', { name: auto ? controls.names.substation(auto) : '—' })],
      ...substations.map((station) => [String(station.id), controls.names.substation(station)])];
    const key = JSON.stringify(options);
    if (key !== ownerKey) {
      ownerKey = key;
      ownerField.replaceChildren(...options.map(([id, text]) => {
        const option = document.createElement('option');
        option.value = id;
        option.textContent = text;
        return option;
      }));
    }
    ownerField.value = item.substation == null ? '' : String(item.substation);
  }

  /** The inverters to connect to: buttons while they are few, else a list. */
  function syncInverters(strings) {
    const { inverters } = project(), common = new Set(strings.map(({ inverter }) => inverter));
    const current = common.size === 1 ? [...common][0] : undefined;
    const key = JSON.stringify([inverters.map((item) => [item.id, item.name]), current, document.documentElement.lang]);
    if (key === owners) return;
    owners = key;
    const few = inverters.length <= CHIPS;
    chips.replaceChildren(...(few ? inverters : []).map((item) => {
      const chip = document.createElement('button'), name = controls.names.inverter(item);
      chip.type = 'button';
      chip.className = 'ly-bar-btn ly-bar-chip';
      chip.dataset.inverter = item.id;
      chip.textContent = name;
      chip.title = item.id === current ? t('ly.bar.onInverter', { inverter: name }) : t('ly.bar.connectTo', { inverter: name });
      chip.disabled = item.id === current;
      return chip;
    }));
    list.replaceChildren(...(few ? [] : [['', t('ly.bar.choose')], ...inverters.map((item) => [item.id, controls.names.inverter(item)])]).map(([id, text]) => {
      const option = document.createElement('option');
      option.value = id;
      option.textContent = text;
      return option;
    }));
    list.hidden = few;
    list.value = few || current == null ? '' : String(current);
    show('#ly-bar-connect', inverters.some(({ id }) => id !== current));
  }

  const panelsOf = (strings) => strings.reduce((n, { modules }) => n + modules.length, 0);
  function ringText(ring) {
    return `${F.int.format(Math.round(landArea(ring)))} m²`;
  }

  /** Fill the section of each kind; returns the title. */
  const kinds = {
    strings() {
      const strings = controls.pickedStrings(), [one] = strings, single = strings.length === 1;
      const ids = new Set(strings.map(({ inverter }) => inverter)), owner = ids.size === 1 && one.inverter != null && project().inverters.find(({ id }) => id === one.inverter);
      syncInverters(strings);
      show('#ly-el-detach', strings.some(({ inverter }) => inverter != null));
      show('#ly-el-edit-string', single);
      show('#ly-el-swap', single);
      show('#ly-bar-cable', single && one.inverter != null);
      return [single ? controls.names.string(one.id) : count('string', strings.length), count('panel', panelsOf(strings)), owner && controls.names.inverter(owner)];
    },
    inverter() {
      const item = controls.pickedInverter(), strings = controls.stringsOf(item.id);
      if (document.activeElement !== nameField) { nameField.value = controls.names.inverter(item); }
      show('#ly-bar-inverter-strings', strings.size > 0);
      show('#ly-bar-inverter-route', strings.size > 0);
      show('#ly-bar-inverter-ac', controls.hasOutlet());
      syncOwner(item);
      if (document.activeElement !== kwField) kwField.value = item.kw ?? '';
      const owner = app.electricalSolution.owners?.get(item.id), station = project().substations.find(({ id }) => id === owner);
      return [count('string', strings.size), station && `→ ${controls.names.substation(station)}`];
    },
    substation() {
      const item = controls.pickedSubstation(), load = controls.loads().find(({ id }) => id === item.id);
      const value = (field, v) => { if (document.activeElement !== field) field.value = v; };
      value(ss.name, controls.names.substation(item));
      value(ss.kva, item.kva);
      value(ss.length, item.length);
      value(ss.width, item.width);
      value(ss.height, item.height);
      value(ss.clearance, item.clearance);
      value(ss.rotation, Math.round(item.rotation * 10) / 10);
      const kw = load && `${load.estimated ? '≈ ' : ''}${F.int.format(Math.round(load.ac))} kW`;
      return [count('inverter', load?.inverters.length || 0), kw, load?.over ? t('ly.ss.over') : null];
    },
    cable(ids) {
      const parts = controls.cableParts(), strings = controls.cableStrings(), [one] = parts || [];
      show('#ly-bar-part', Boolean(one) && one.kind !== 'ac');
      show('#ly-bar-draw', Boolean(one));
      show('#ly-bar-cable-auto', strings.size > 0);
      show('#ly-bar-cable-strings', strings.size > 0);
      remove.hidden = Boolean(parts) && parts.every((item) => item.state === 'none');
      part.value = ids.size > 1 ? 'both' : one?.kind || 'both';
      if (!one) return [strings.size ? t('ly.bar.cables', { n: F.int.format(strings.size) }) : count('cable', ids.size)];
      const inverter = project().inverters.find(({ id }) => id === one.inverter);
      const state = ['pending', 'none', 'outside', 'crosses', 'saved', 'automatic', 'trench'].find((value) => parts.some((item) => item.state === value));
      // installed length from the cable schedule (as in the Excel), the route length beside it
      const installed = parts.map((item) => item.installed).filter(Number.isFinite);
      const routes = parts.map((item) => item.route).filter(Number.isFinite);
      const total = (values) => values.reduce((sum, m) => sum + m, 0);
      return [
        one.kind === 'ac' ? t('ly.bar.cableAc', { inverter: controls.names.inverter(inverter) }) : t('ly.bar.cable', { string: controls.names.string(one.string) }),
        installed.length ? `${fmtLen(total(installed))} (${t('ly.bar.route', { m: fmtLen(total(routes)) })})` : null, t(`ly.bar.cable.${state}`),
      ];
    },
    outlet: () => [t('ly.el.outlet')],
    trench([i]) {
      const line = project().trenches[i], f = localFrame(...line[0]), points = line.map((p) => f.toLocal(...p));
      const load = app.electricalSolution.schedule?.trenches[i];
      return [t('ly.el.trench.n', { n: i + 1 }), fmtLen(points.slice(1).reduce((sum, [x, y], k) => sum + Math.hypot(x - points[k][0], y - points[k][1]), 0)),
        load?.dc ? t('ly.bar.trench.dc', { n: F.int.format(load.dc) }) : null, load?.ac ? t('ly.bar.trench.ac', { n: F.int.format(load.ac) }) : null];
    },
    tables(ids) {
      const tables = app.selectedTables();
      show('#ly-sel-string', ids.size > 1);
      return [count('table', ids.size), count('panel', tables.reduce((n, { modules }) => n + modules.filter(({ key }) => !state.removed.has(key)).length, 0)),
        app.layout.conflicts.size ? t('ly.sel.conflicts', { n: F.int.format(app.layout.conflicts.size) }) : null,
        ...['side', 'front'].map((key) => (app.layout.close[key] === null ? null : t(`ly.sel.close.${key}`, { m: fmtLen(app.layout.close[key]) })))];
    },
    storage: () => app.storageControls.syncBar(),
    road([i]) {
      const { points, ...size } = state.roads[i], f = localFrame(...points[0]);
      const axis = roadCentreline({ ...size, points: points.map((p) => f.toLocal(...p)) });
      const line = axis.closed ? [...axis.points, ...axis.points.slice(0, 1)] : axis.points;
      for (const key of ['width', 'offset']) if (document.activeElement !== road[key]) road[key].value = Math.round(size[key] * 1e4) / 1e4;
      if (document.activeElement !== road.shift) road.shift.value = F.plain.format(size.shift ?? 0);
      road.shift.title = t(`ly.road.shift.${size.closed ? 'loop' : 'open'}`);
      return [t('ly.road.n', { n: i + 1 }), fmtLen(line.slice(1).reduce((sum, [x, y], k) => sum + Math.hypot(x - line[k][0], y - line[k][1]), 0))];
    },
    zone: ([i]) => [t('ly.zone.n', { n: i + 1 }), ringText(state.zones[i])],
    site: ([i]) => [t('ly.site.n', { n: i + 1 }), ringText(state.sites[i])],
    corner: (_, { vertex }) => isRoad(vertex.ring) ? [t('ly.road.point', { n: vertex.index + 1 }), t('ly.road.n', { n: Number(vertex.ring.slice(1)) + 1 })] : [t('ly.bar.corner', { n: vertex.index + 1 }),
      typeof vertex.ring === 'string' ? t('ly.site.n', { n: Number(vertex.ring.slice(1)) + 1 }) : t('ly.zone.n', { n: vertex.ring + 1 })],
  };

  /** The plot or the zone that is selected, or whose corner is: a click on a dense boundary takes a corner. */
  function boundaryOf(now) {
    const [id] = now?.ids || [];
    if (now?.kind === 'corner') return isRoad(now.vertex.ring) ? null : app.ringRef(now.vertex.ring);
    return now?.kind === 'site' ? state.sites[id] : now?.kind === 'zone' ? state.zones[id] : null;
  }

  /** Copying: what goes, how many tables and strings it makes, and its options. */
  function syncCopy() {
    const { from, tables, strings, part: chosen, only, mirror } = controls.copyInfo();
    const info = `${from} → ${tables ? `${count('table', tables)} · ${count('string', strings)}` : t('ly.copy.pick')}`;
    if ($('#ly-copy-info').textContent !== info) $('#ly-copy-info').textContent = info;
    show('#ly-copy-only', Boolean(chosen));
    if (chosen) $('#ly-copy-only').textContent = t('ly.copy.only', { what: chosen });
    $('#ly-copy-only').setAttribute('aria-pressed', String(only));
    $('#ly-copy-mirror').setAttribute('aria-pressed', String(mirror));
    $('#ly-copy-go').disabled = !controls.canFinish();
  }

  function syncBar() {
    const drafting = app.mode === 'electrical' && controls.drawing(), command = Boolean(app.cmd);
    const placing = drafting || command ? null : app.storageControls.draft();
    const now = drafting || command || placing || app.mode === 'erase' ? null : app.selected();
    const mode = placing ? 'storage-draft' : drafting ? (controls.copying() ? 'copy' : 'draft') : command ? 'command' : now?.kind;
    bar.hidden = !mode;
    bar.dataset.kind = mode || '';
    if (!mode) return;
    for (const section of sections) section.hidden = !section.dataset.bar.split(' ').includes(mode);
    remove.hidden = !now;
    if (mode === 'copy') syncCopy();
    show('#ly-bar-around', Boolean(boundaryOf(now)));
    show('#ly-el-copy-to', drafting && controls.autoWiring() && controls.canCopy());   // the string just made
    bar.classList.toggle('ly-bar-warn', mode === 'substation' && controls.loads().some(({ id, over }) => over && now.ids.has(id)));
    const text = now ? kinds[mode](mode === 'outlet' || mode === 'trench' || mode === 'zone' || mode === 'site' ? [...now.ids] : now.ids, now).filter(Boolean).join(' · ') : '';
    if (title.textContent !== text) title.textContent = text;
    title.hidden = !text;
    if (placing) {
      $('#ly-st-draft-info').textContent = placing;
      show('#ly-st-draft-end', !app.storageControls.moving());
      show('#ly-st-draft-cancel', app.storageControls.moving());
    }
    if (command) $('#ly-cmd-info').textContent = app.cmdPrompt();
    if (now) {
      const what = mode === 'inverter' ? nameField.value : mode === 'substation' ? ss.name.value : mode === 'storage' ? $('#ly-st-name').value : text;
      remove.title = `${t('ly.del')} (Delete)`;
      remove.setAttribute('aria-label', `${t('ly.del')} ${what}`);
    }
  }

  /** After an action the keys go back to the map. */
  const on = (id, run, focus = true) => $(id).addEventListener('click', () => { run(); if (focus) mapEl.focus(); });
  const first = (kind) => { const now = app.selected(); return now?.kind === kind ? [...now.ids][0] : null; };
  chips.addEventListener('click', ({ target }) => {
    const chip = target.closest('[data-inverter]');
    if (chip) { controls.connect(Number(chip.dataset.inverter)); mapEl.focus(); }
  });
  list.addEventListener('change', () => { if (list.value !== '') { controls.connect(Number(list.value)); mapEl.focus(); } });
  on('#ly-bar-add-inverter', controls.placeInverter);
  on('#ly-el-detach', () => controls.connect(null));
  on('#ly-el-edit-string', controls.editString);
  on('#ly-bar-copy-to', controls.startCopy);
  on('#ly-el-copy-to', controls.startCopy);
  const pressed = (id) => $(id).getAttribute('aria-pressed') === 'true';
  on('#ly-copy-only', () => controls.setCopy({ only: !pressed('#ly-copy-only') }));
  on('#ly-copy-mirror', () => controls.setCopy({ mirror: !pressed('#ly-copy-mirror') }));
  on('#ly-copy-all', controls.allTargets);
  on('#ly-copy-go', controls.finish);
  on('#ly-copy-cancel', controls.cancel);
  on('#ly-el-swap', controls.swap);
  on('#ly-bar-cable', () => app.select({ kind: 'cable', ids: new Set(controls.dcKeys(first('strings'))) }));
  on('#ly-bar-inverter-strings', () => app.select({ kind: 'strings', ids: controls.stringsOf(first('inverter')) }));
  on('#ly-bar-inverter-route', () => controls.routeInverter(first('inverter')));
  // the cable there is, or straight to drawing it
  on('#ly-bar-inverter-ac', () => {
    const id = first('inverter'), key = `ac:${id}`;
    if (project().routes.some(({ kind, inverter }) => kind === 'ac' && inverter === id)) app.select({ kind: 'cable', ids: new Set([key]) });
    else controls.drawRoutes([key]);
  });
  on('#ly-el-move', controls.startMove);
  on('#ly-bar-outlet-move', controls.placeOutlet);
  on('#ly-bar-draw', () => controls.drawRoutes([...app.selected().ids]));
  on('#ly-bar-cable-auto', () => controls.routeStrings(controls.cableStrings()));
  on('#ly-bar-cable-strings', () => app.select({ kind: 'strings', ids: controls.cableStrings() }));
  on('#ly-bar-delete', () => app.deleteSelected());
  part.addEventListener('change', () => {
    const [id] = controls.cableStrings();
    if (id != null) app.select({ kind: 'cable', ids: new Set(part.value === 'both' ? controls.dcKeys(id) : controls.dcKeys(id).filter((key) => key.startsWith(part.value))) });
  });
  nameField.addEventListener('change', () => controls.rename(nameField.value));
  ownerField.addEventListener('change', () => { controls.setInverterSubstation(ownerField.value === '' ? null : Number(ownerField.value)); mapEl.focus(); });
  const number = (field) => { const v = String(field.value).trim() ? Number(String(field.value).replace(',', '.')) : NaN; return Number.isFinite(v) ? v : null; };
  kwField.addEventListener('change', () => controls.setInverterKw(kwField.value === '' ? null : number(kwField)));
  ss.name.addEventListener('change', () => {
    const item = controls.pickedSubstation();
    if (item) controls.updateSubstation({ name: ss.name.value.trim() === controls.names.substation({ id: item.id }) ? '' : ss.name.value.trim() });
  });
  for (const key of ['kva', 'length', 'width', 'height', 'clearance', 'rotation']) {
    ss[key].addEventListener('change', () => {
      const v = number(ss[key]);
      if (v != null) controls.updateSubstation({ [key]: v });
      const item = controls.pickedSubstation();
      if (item) ss[key].value = key === 'rotation' ? Math.round(item.rotation * 10) / 10 : item[key];   // as it was taken, in range
    });
  }
  for (const field of Object.values(ss)) field.addEventListener('keydown', (e) => { if (e.key === 'Enter') { field.blur(); mapEl.focus(); } });
  for (const [key, field] of Object.entries(road)) {
    field.addEventListener('change', () => {
      const i = first('road'), v = key === 'shift' ? parseShift(field.value) : number(field);
      if (i != null && key === 'shift' && !(Math.abs(v) <= MAX_SHIFT)) app.toast(t('ly.road.shift.invalid'));
      else if (i != null && v != null) app.updateRoad(i, { [key]: v, ...(key === 'width' && { shift: shiftFor(state.roads[i], v) }) });
      field.blur();
      syncBar();
    });
    field.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== 'Escape') return;
      if (e.key === 'Escape') { const v = state.roads[first('road')]?.[key]; field.value = key === 'shift' ? F.plain.format(v ?? 0) : v ?? ''; }
      field.blur();
      mapEl.focus();
    });
  }
  on('#ly-bar-around', () => { const from = app.selected(); app.beginAround(boundaryOf(from), from); });
  on('#ly-ss-rotate', () => controls.rotateSubstation(90));
  on('#ly-ss-move', controls.startMoveSubstation);
  nameField.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { nameField.blur(); mapEl.focus(); }
    if (e.key === 'Escape') { nameField.value = controls.names.inverter(controls.pickedInverter()); mapEl.focus(); }
  });

  return { syncBar };
}
