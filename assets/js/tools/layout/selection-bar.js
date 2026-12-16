/**
 * PV Layout — the bar on the map: what is selected, and only the actions for that. While something
 * is being drawn it shows the next step instead, with Finish and Cancel.
 */
import { t } from '../../i18n.js?v=__BUILD__';
import { area } from './fill.js?v=__BUILD__';
import { localFrame } from './geo.js?v=__BUILD__';

const CHIPS = 6;    // more inverters than this go in a list

export function createSelectionBar(app) {
  const { $, F, fmtLen, state, mapEl, electricalControls: controls } = app;
  const bar = $('#ly-bar'), title = $('#ly-bar-title'), chips = $('#ly-bar-inverters'), list = $('#ly-bar-inverter-list');
  const part = $('#ly-bar-part'), nameField = $('#ly-el-inverter-name');
  const sections = [...bar.querySelectorAll('[data-bar]')];
  const remove = $('#ly-bar-delete');
  const project = () => state.manualElectrical;
  const count = (kind, n) => app.countOf(kind, n);
  const show = (id, on) => { $(id).hidden = !on; };
  let owners = '';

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
    const f = localFrame(...(state.origin || ring[0]));
    return `${F.int.format(Math.round(area(ring.map((p) => f.toLocal(...p)))))} m²`;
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
      show('#ly-bar-inverter-ac', Boolean(project().acPoint));
      return [count('string', strings.size)];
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
      const state = ['pending', 'none', 'outside', 'saved', 'automatic'].find((value) => parts.some((item) => item.state === value));
      const metres = parts.map((item) => item.metres).filter(Number.isFinite);
      return [
        one.kind === 'ac' ? t('ly.bar.cableAc', { inverter: controls.names.inverter(inverter) }) : t('ly.bar.cable', { string: controls.names.string(one.string) }),
        metres.length ? fmtLen(metres.reduce((sum, m) => sum + m, 0)) : null, t(`ly.bar.cable.${state}`),
      ];
    },
    outlet: () => [t('ly.el.outlet')],
    trench([i]) {
      const line = project().trenches[i], f = localFrame(...line[0]), points = line.map((p) => f.toLocal(...p));
      return [t('ly.el.trench.n', { n: i + 1 }), fmtLen(points.slice(1).reduce((sum, [x, y], k) => sum + Math.hypot(x - points[k][0], y - points[k][1]), 0))];
    },
    tables(ids) {
      const tables = app.selectedTables();
      show('#ly-sel-string', ids.size > 1);
      return [count('table', ids.size), count('panel', tables.reduce((n, { modules }) => n + modules.filter(({ key }) => !state.removed.has(key)).length, 0)),
        app.layout.conflicts.size ? t('ly.sel.conflicts', { n: F.int.format(app.layout.conflicts.size) }) : null];
    },
    zone: ([i]) => [t('ly.zone.n', { n: i + 1 }), ringText(state.zones[i])],
    site: ([i]) => [t('ly.site.n', { n: i + 1 }), ringText(state.sites[i])],
    corner: (_, { vertex }) => [t('ly.bar.corner', { n: vertex.index + 1 }),
      typeof vertex.ring === 'string' ? t('ly.site.n', { n: Number(vertex.ring.slice(1)) + 1 }) : t('ly.zone.n', { n: vertex.ring + 1 })],
  };

  function syncBar() {
    const drafting = app.mode === 'electrical' && controls.drawing(), command = Boolean(app.cmd);
    const now = drafting || command || app.mode === 'erase' ? null : app.selected();
    const mode = drafting ? 'draft' : command ? 'command' : now?.kind;
    bar.hidden = !mode;
    bar.dataset.kind = mode || '';
    if (!mode) return;
    for (const section of sections) section.hidden = section.dataset.bar !== mode;
    remove.hidden = !now;
    const text = now ? kinds[mode](mode === 'outlet' || mode === 'trench' || mode === 'zone' || mode === 'site' ? [...now.ids] : now.ids, now).filter(Boolean).join(' · ') : '';
    if (title.textContent !== text) title.textContent = text;
    title.hidden = !text;
    if (command) $('#ly-cmd-info').textContent = app.cmdPrompt();
    if (now) {
      const what = mode === 'inverter' ? nameField.value : text;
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
  nameField.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { nameField.blur(); mapEl.focus(); }
    if (e.key === 'Escape') { nameField.value = controls.names.inverter(controls.pickedInverter()); mapEl.focus(); }
  });

  return { syncBar };
}
