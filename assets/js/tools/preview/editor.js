import { applyStatic, numberFormat, parseNum, t } from '../../i18n.js?v=__BUILD__';
import { localFrame } from '../layout/geo.js?v=__BUILD__';
import { parsePoint, parsePointList } from '../layout/coord-text.js?v=__BUILD__';
import { createMap, BASEMAPS } from '../layout/map.js?v=__BUILD__';
import { area } from '../layout/fill.js?v=__BUILD__';
import {
  EQUIPMENT, newProject, nextId, footprint, ports, cablePoints, contains, lengthOf,
  equipmentChecks, validFeature, validateProject, distanceToSegment,
  ACCESS_SIDES, CHEMISTRIES, isBattery, validBatteryData, validDcWindow, validAccess, validAccessSource,
  batterySummary, voltageCheck,
} from './model.js?v=__BUILD__';
import { accessConflicts, accessZones, hasAccessConflict, obstructedAccess } from './access.js?v=__BUILD__';
import { drawPlan } from './render.js?v=__BUILD__';
import { renderSingleLine } from './single-line.js?v=__BUILD__';
import './strings.js?v=__BUILD__';

const STORAGE = 'ymp:bess-layout:1';
const MODES = ['select', 'boundary', 'fence', 'zone', 'road', 'cable', 'measure'];
const SHAPES = { boundary: 'SITE', fence: 'FENCE', zone: 'ZONE', road: 'ROAD' };
const FIELDS = ['length', 'width', 'height', 'angle', 'kwh', 'kw'];
const BATTERY_NUMBERS = ['usableKwh', 'chargeKw', 'dischargeKw', 'dcMinV', 'dcMaxV', 'dcMaxA', 'massKg'];
const BATTERY_TEXT = ['manufacturer', 'model', 'source'];
const WINDOW_NUMBERS = ['minV', 'maxV'];
const supportsAccess = (type) => isBattery(type) || type === 'pcs' || type === 'dcdc';
const isArea = (kind) => kind === 'boundary' || kind === 'zone';
const samePort = (a, b) => a.equipment === b.equipment && a.key === b.key;
const number = (value) => numberFormat(0, 3).format(value);

function readAutosave() {
  try { return validateProject(JSON.parse(localStorage.getItem(STORAGE))) ?? newProject(); }
  catch { return newProject(); }
}

function labelButton(action, key) {
  return '<button type="button" class="btn" data-be-action="' + action + '" data-i18n="' + key + '"></button>';
}

function inputFields(prefix, keys, { number = false, max = 120 } = {}) {
  const attributes = number ? ' inputmode="decimal" maxlength="20"' : ' maxlength="' + max + '"';
  return keys.map((key) => '<label><span data-i18n="be.' + key + '"></span><input id="be-' + prefix + key + '"' + attributes + '></label>').join('');
}

export function createEditor(root) {
  root.innerHTML = `
    <header class="be-head">
      <h1 tabindex="-1" data-i18n="be.title"></h1>
      <div class="be-actions">
        ${labelButton('undo', 'be.undo')}${labelButton('redo', 'be.redo')}
        ${labelButton('new', 'be.new')}${labelButton('save', 'be.save')}${labelButton('open', 'be.open')}
        <input id="be-file" type="file" accept=".json,application/json" hidden>
      </div>
    </header>
    <div class="be-workspace">
      <aside class="be-sidebar">
        <section>
          <h2 data-i18n="be.tools"></h2>
          <div class="be-actions" id="be-tools">
            ${MODES.map((mode) => '<button type="button" class="btn" data-be-mode="' + mode + '" data-i18n="be.' + mode + '"></button>').join('')}
            ${labelButton('finish', 'be.finish')}
          </div>
          <label class="be-road-width"><span data-i18n="be.roadWidth"></span><input id="be-road-width" inputmode="decimal" value="5"></label>
          <details>
            <summary data-i18n="be.paste"></summary>
            <label><span data-i18n="be.pasteLabel"></span><textarea rows="4" id="be-coordinates"></textarea></label>
            ${labelButton('addBoundary', 'be.addBoundary')}
          </details>
        </section>
        <section>
          <label><span data-i18n="be.type"></span>
            <select id="be-type">${Object.keys(EQUIPMENT).map((type) => '<option value="' + type + '" data-i18n="be.type.' + type + '"></option>').join('')}</select>
          </label>
          <div class="be-fields">${inputFields('', FIELDS, { number: true })}</div>
          <details id="be-battery-spec" class="be-equipment-details" hidden>
            <summary data-i18n="be.batterySpec"></summary>
            <div class="be-fields">
              ${inputFields('battery-', ['manufacturer', 'model'])}
              <label class="be-field-wide"><span data-i18n="be.chemistry"></span>
                <select id="be-chemistry">${CHEMISTRIES.map((code) => '<option value="' + code + '" data-i18n="be.chemistry.' + code + '"></option>').join('')}</select>
              </label>
              ${inputFields('battery-', BATTERY_NUMBERS, { number: true })}
            </div>
            ${inputFields('battery-', ['source'], { max: 500 })}
            <small data-i18n="be.dcBatteryHint"></small>
          </details>
          <details id="be-dc-window" class="be-equipment-details" hidden>
            <summary data-i18n="be.dcWindow"></summary>
            <div class="be-fields">${inputFields('pcs-', WINDOW_NUMBERS, { number: true })}</div>
            ${inputFields('pcs-', ['source'], { max: 500 })}
          </details>
          <details id="be-access-spec" class="be-equipment-details" hidden>
            <summary data-i18n="be.access"></summary>
            <div class="be-fields">${inputFields('access-', ACCESS_SIDES, { number: true })}</div>
            ${inputFields('access-', ['source'], { max: 500 })}
            <small data-i18n="be.accessHint"></small>
          </details>
          <div class="be-actions">
            ${labelButton('place', 'be.place')}${labelButton('update', 'be.update')}${labelButton('rotate', 'be.rotate')}
          </div>
        </section>
        <section>
          <h2 data-i18n="be.objects"></h2>
          <p id="be-battery-summary" class="be-inspect" hidden></p>
          <select id="be-objects" size="6" data-i18n-aria="be.objects"></select>
          <p id="be-inspect" class="be-inspect" role="status"></p>
          ${labelButton('delete', 'be.delete')}
        </section>
      </aside>
      <section class="be-surface">
        <div class="be-location">
          <div class="be-actions">
            ${labelButton('plan', 'be.plan')}${labelButton('sld', 'be.sld')}
            ${labelButton('fit', 'be.fit')}
            <label class="be-layer"><input type="checkbox" id="be-access-visible" checked><span data-i18n="be.accessLayer"></span></label>
          </div>
          <div class="be-actions">
            <input id="be-location" data-i18n-aria="be.location" placeholder="38.1234, 23.5678">
            ${labelButton('go', 'be.go')}
            <select id="be-basemap" data-i18n-aria="be.basemap">
              <option value="grid" data-i18n="be.grid"></option>
              <option value="esri" data-i18n="be.esri"></option>
              <option value="ktimatologio" data-i18n="be.ktimatologio"></option>
            </select>
          </div>
        </div>
        <div id="be-map" class="ly-map be-map" tabindex="0" data-i18n-aria="be.plan">
          <div class="be-zoom">
            <button type="button" class="btn" data-be-action="zoomIn" data-i18n-aria="be.zoomIn">+</button>
            <button type="button" class="btn" data-be-action="zoomOut" data-i18n-aria="be.zoomOut">−</button>
          </div>
          <span id="be-attribution" class="be-attribution"></span>
        </div>
        <div id="be-sld" class="be-sld" hidden></div>
        <div class="be-status">
          <p id="be-help"></p>
          <p id="be-status" role="status"></p>
          <small id="be-origin"></small>
        </div>
      </section>
    </div>`;

  const $ = (selector) => root.querySelector(selector);
  const mapEl = $('#be-map'), sldEl = $('#be-sld'), typeEl = $('#be-type');
  const objectList = $('#be-objects'), baseEl = $('#be-basemap'), locationEl = $('#be-location');
  const fields = Object.fromEntries(FIELDS.map((key) => [key, $('#be-' + key)]));
  const accessVisible = $('#be-access-visible');
  const modeButtons = [...root.querySelectorAll('[data-be-mode]')];
  const actionButtons = [...root.querySelectorAll('[data-be-action]')];
  const button = (action) => actionButtons.find((el) => el.dataset.beAction === action);
  let project = readAutosave();
  let frame = localFrame(...project.origin);
  let reference = 'grid';
  let tab = 'plan';
  let mode = 'select';
  let draft = null, hover = null, drag = null, selection = null;
  let message = null;
  let placement = null;
  let measure = [];
  let opened = false;
  const undo = [], redo = [];

  const projectPoint = (point) => map.lonLatToScreen(...frame.toLonLat(...point));
  const localPoint = (sx, sy) => frame.toLocal(...map.screenToLonLat(sx, sy));
  const itemAt = ({ type, id }) => project[type].find((item) => item.id === id);
  const listEntries = () => ['equipment', 'features', 'routes'].flatMap((type) => project[type].map((item) => ({ type, item })));
  const current = () => selection && itemAt(selection);

  const map = createMap(mapEl, {
    showTiles: false,
    handler: { down, click, dblclick, drag: dragging, up, cancel: cancelDrag, hover: hoverAt, leave, context },
    onRender(ctx) {
      const ghost = mode === 'place' && hover && placement && { ...placement, x: hover[0], y: hover[1], id: EQUIPMENT[placement.type].prefix };
      const displayedDraft = mode === 'measure' ? { points: measure } : draft;
      drawPlan(ctx, map, project, {
        projectPoint, localPoint, selection, mode, draft: displayedDraft, hover, drag, ghost,
        tiles: reference !== 'grid', showAccess: accessVisible.checked, north: t('be.north'),
      });
    },
  });

  function notify(key, params) {
    message = key ? { key, params } : null;
    $('#be-status').textContent = key ? t(key, params) : '';
  }

  function updateReference(value) {
    reference = !project.located ? 'grid' : value;
    baseEl.value = reference;
    if (BASEMAPS[reference]) map.setBasemap(reference);
    map.setTilesVisible(reference !== 'grid');
    $('#be-attribution').textContent = BASEMAPS[reference]?.attribution ?? '';
  }

  function autosave() {
    try { localStorage.setItem(STORAGE, JSON.stringify(project)); }
    catch { notify('be.storageError'); }
  }

  function commit(change) {
    undo.push(structuredClone(project));
    if (undo.length > 50) undo.shift();
    redo.length = 0;
    change();
    autosave();
    update();
  }

  function history(from, to) {
    if (!from.length) return;
    to.push(project);
    project = from.pop();
    const newOrigin = frame.lon0 !== project.origin[0] || frame.lat0 !== project.origin[1];
    frame = localFrame(...project.origin);
    if (newOrigin) map.setView(...project.origin, 20);
    updateReference(reference);
    select(null);
    setMode('select');
    autosave();
    update();
  }

  function updateControls() {
    for (const el of modeButtons) el.setAttribute('aria-pressed', String(mode === el.dataset.beMode));
    for (const name of ['plan', 'sld']) button(name).setAttribute('aria-pressed', String(tab === name));
    button('finish').disabled = !Object.hasOwn(SHAPES, mode) || !draft?.points.length;
    button('undo').disabled = !undo.length;
    button('redo').disabled = !redo.length;
    button('delete').disabled = !current();
    button('update').disabled = selection?.type !== 'equipment';
    button('rotate').disabled = selection?.type !== 'equipment';
    for (const option of baseEl.options) if (option.value !== 'grid') option.disabled = !project.located;
    $('#be-road-width').closest('label').hidden = mode !== 'road';
    mapEl.dataset.cursor = mode === 'select' ? 'grab' : 'crosshair';
    $('#be-help').textContent = t('be.help.' + mode);
    $('#be-origin').textContent = project.located
      ? t('be.located', { longitude: project.origin[0].toFixed(6), latitude: project.origin[1].toFixed(6) })
      : t('be.local');
  }

  function description(item, type) {
    if (type === 'equipment') {
      return item.battery?.model
        ? t('be.type.' + item.type) + ' · ' + item.battery.model
        : t('be.type.' + item.type);
    }
    if (type === 'routes') return item.kind.toUpperCase() + ' · ' + number(lengthOf(cablePoints(project, item))) + ' m';
    return t('be.' + item.kind);
  }

  function inspect() {
    const item = current();
    if (!item) return '';
    if (selection.type === 'features') {
      return isArea(item.kind) ? t('be.area', { area: number(area(item.points)) }) : t('be.lineLength', { length: number(lengthOf(item.points)) });
    }
    if (selection.type === 'routes') {
      const voltage = voltageCheck(project, item);
      return [
        item.from.equipment + ' → ' + item.to.equipment + ' · ' + description(item, 'routes'),
        voltage && t('be.voltage.' + voltage),
      ].filter(Boolean).join(' ');
    }
    const checks = equipmentChecks(project, item);
    const accessIssues = accessConflicts(project, item).filter(hasAccessConflict).map((conflict) => {
      const refs = [...conflict.equipment, ...conflict.zones, ...conflict.fences];
      if (conflict.outside) refs.push(t('be.accessOutside'));
      return t('be.accessConflict', { side: t('be.side.' + conflict.side), refs: refs.join(', ') });
    });
    const blockedNeighbours = obstructedAccess(project, item).map(({ id, sides }) => t('be.accessBlocks', {
      id, sides: sides.map((side) => t('be.side.' + side)).join(', '),
    }));
    return [
      checks.outside && t('be.outside'),
      checks.zone && t('be.zoneOverlap'),
      checks.overlaps.length && t('be.overlap', { ids: checks.overlaps.join(', ') }),
      ...accessIssues,
      ...blockedNeighbours,
    ].filter(Boolean).join(' ');
  }

  function update() {
    const options = listEntries().map(({ item, type }) => {
      const option = new Option(item.id + ' · ' + description(item, type), item.id);
      option.dataset.type = type;
      return option;
    });
    const empty = new Option(t('be.empty'), '');
    empty.disabled = true;
    objectList.replaceChildren(...(options.length ? options : [empty]));
    objectList.value = selection?.id ?? '';
    $('#be-inspect').textContent = inspect();
    const summary = batterySummary(project);
    const totals = $('#be-battery-summary');
    totals.hidden = !summary.count;
    if (summary.count) {
      const total = (value, known) => known
        ? t('be.energyWithCoverage', { energy: number(value), known, count: summary.count })
        : t('be.energyUnknown');
      totals.textContent = t('be.batteryTotal', {
        count: summary.count,
        nominal: total(summary.nominalKwh, summary.knownNominal),
        usable: total(summary.usableKwh, summary.knownUsable),
      });
    }
    updateControls();
    if (tab === 'sld') renderSingleLine(sldEl, project);
    map.redraw();
  }

  function setMode(next) {
    draft = hover = drag = null;
    measure = [];
    mode = next;
    setTab('plan');
    notify(null);
    updateControls();
    map.redraw();
  }

  function setTab(next) {
    tab = next;
    mapEl.hidden = next !== 'plan';
    sldEl.hidden = next !== 'sld';
    if (next === 'sld') renderSingleLine(sldEl, project);
    else map.redraw();
    updateControls();
  }

  function fillFields(item) {
    const type = item?.type ?? typeEl.value;
    typeEl.value = type;
    const [length, width, height] = EQUIPMENT[type].size;
    const values = item ?? { length, width, height, angle: 0 };
    for (const key of FIELDS) fields[key].value = values[key] ?? '';
    $('#be-battery-spec').hidden = !isBattery(type);
    $('#be-dc-window').hidden = type !== 'pcs';
    $('#be-access-spec').hidden = !supportsAccess(type);
    setDetails('battery-', [...BATTERY_TEXT, ...BATTERY_NUMBERS], item?.battery);
    $('#be-chemistry').value = item?.battery?.chemistry ?? 'unknown';
    setDetails('pcs-', [...WINDOW_NUMBERS, 'source'], item?.dcWindow);
    setDetails('access-', ACCESS_SIDES, item?.access);
    $('#be-access-source').value = item?.accessSource ?? '';
  }

  function setDetails(prefix, keys, values) {
    for (const key of keys) $('#be-' + prefix + key).value = values?.[key] ?? '';
  }

  function detailValues(prefix, keys, convert) {
    return Object.fromEntries(keys.map((key) => [key, convert($('#be-' + prefix + key).value.trim())]));
  }

  function select(ref) {
    const hadEquipment = selection?.type === 'equipment';
    selection = ref;
    if (ref?.type === 'equipment') fillFields(itemAt(ref));
    else if (hadEquipment) fillFields();
    update();
  }

  function readFields() {
    const values = Object.fromEntries(FIELDS.map((key) => [key, fields[key].value.trim() === '' ? null : parseNum(fields[key].value)]));
    const good = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;
    if (!['length', 'width', 'height'].every((key) => good(values[key], .05, 100))
      || values.angle === null || !Number.isFinite(values.angle)
      || !['kwh', 'kw'].every((key) => values[key] === null || good(values[key], 0, 1e7))) {
      notify('be.invalidFields');
      return null;
    }
    values.angle = ((values.angle % 360) + 360) % 360;
    const type = typeEl.value;
    const equipment = { type, ...values };
    const optionalNumber = (raw) => raw === '' ? null : parseNum(raw);
    if (isBattery(type)) {
      const battery = {
        ...detailValues('battery-', BATTERY_TEXT, String),
        ...detailValues('battery-', BATTERY_NUMBERS, optionalNumber),
        chemistry: $('#be-chemistry').value,
      };
      if (!validBatteryData(battery, values.kwh)) { notify('be.invalidBattery'); return null; }
      equipment.battery = battery;
    }
    if (type === 'pcs') {
      const dcWindow = {
        ...detailValues('pcs-', WINDOW_NUMBERS, optionalNumber),
        source: $('#be-pcs-source').value.trim(),
      };
      if (!validDcWindow(dcWindow)) { notify('be.invalidWindow'); return null; }
      equipment.dcWindow = dcWindow;
    }
    if (supportsAccess(type)) {
      const access = detailValues('access-', ACCESS_SIDES, optionalNumber);
      const source = $('#be-access-source').value.trim();
      if (!validAccess(access) || !validAccessSource(source)) { notify('be.invalidAccess'); return null; }
      equipment.access = access;
      equipment.accessSource = source;
    }
    return equipment;
  }

  function startPlacement() {
    placement = readFields();
    if (!placement) return;
    setMode('place');
    mapEl.focus();
  }

  function finishDrawing(close = false) {
    if (!Object.hasOwn(SHAPES, mode) || !draft) return false;
    const kind = mode, points = [...draft.points];
    if (kind === 'fence' && close) points.push(points[0]);
    const width = kind === 'road' ? parseNum($('#be-road-width').value) : null;
    if (!validFeature(kind, points) || (kind === 'road' && !(width >= .1 && width <= 100))) {
      notify('be.invalidSite');
      return false;
    }
    commit(() => project.features.push({ id: nextId(project, SHAPES[kind]), kind, points, width }));
    setMode('select');
    select({ type: 'features', id: project.features.at(-1).id });
    return true;
  }

  function drawClick(point, sx, sy) {
    draft ??= { points: [] };
    if (draft.points.length >= 3 && mode !== 'road') {
      const [x, y] = projectPoint(draft.points[0]);
      if (Math.hypot(sx - x, sy - y) < 10) { finishDrawing(true); return; }
    }
    if (draft.points.length && lengthOf([point, draft.points.at(-1)]) < .02) return;
    draft.points.push(point);
    updateControls();
    map.redraw();
  }

  function findPort(sx, sy) {
    let best = null, distance = 12;
    for (const item of project.equipment) {
      for (const port of ports(item)) {
        const [x, y] = projectPoint(port.point);
        const delta = Math.hypot(x - sx, y - sy);
        if (delta <= distance) { distance = delta; best = port; }
      }
    }
    return best;
  }

  function cableClick(point, sx, sy) {
    const port = findPort(sx, sy);
    if (!draft?.from) {
      if (!port) { notify('be.startCable'); return; }
      draft = { from: port, points: [] };
      map.redraw();
      return;
    }
    if (!port) {
      if (lengthOf([point, draft.points.at(-1) ?? draft.from.point]) > .02) draft.points.push(point);
      map.redraw();
      return;
    }
    const { from, points } = draft;
    if (port.kind !== from.kind || port.equipment === from.equipment) { notify('be.incompatible'); return; }
    const duplicates = (route) => (samePort(route.from, from) && samePort(route.to, port))
      || (samePort(route.from, port) && samePort(route.to, from));
    if (project.routes.some(duplicates)) { notify('be.routeExists'); return; }
    const ref = ({ equipment, key }) => ({ equipment, key });
    commit(() => project.routes.push({ id: nextId(project, from.kind.toUpperCase() + '-C'), kind: from.kind, from: ref(from), to: ref(port), points }));
    setMode('select');
    select({ type: 'routes', id: project.routes.at(-1).id });
  }

  function findObject(point, sx, sy) {
    const equipment = [...project.equipment].reverse().find((item) => {
      const [x, y] = projectPoint([item.x, item.y]);
      return contains(item, point) || Math.hypot(x - sx, y - sy) < 7;
    });
    if (equipment) return { type: 'equipment', id: equipment.id };
    const nearLine = (points) => points.slice(1).some((end, i) => distanceToSegment([sx, sy], projectPoint(points[i]), projectPoint(end)) < 8);
    const route = [...project.routes].reverse().find((item) => nearLine(cablePoints(project, item)));
    if (route) return { type: 'routes', id: route.id };
    const feature = [...project.features].reverse().find((item) => nearLine(isArea(item.kind) ? [...item.points, item.points[0]] : item.points));
    return feature ? { type: 'features', id: feature.id } : null;
  }

  const allowedPoint = (point) => point.every((value) => Number.isFinite(value) && Math.abs(value) <= 100000);
  function click({ sx, sy }) {
    notify(null);
    const point = localPoint(sx, sy);
    if (!allowedPoint(point)) { notify('be.invalidPoint'); return; }
    if (mode === 'select') { select(findObject(point, sx, sy)); return; }
    if (mode === 'cable') { cableClick(point, sx, sy); return; }
    if (mode === 'measure') {
      if (measure.length === 2) measure = [];
      measure.push(point);
      if (measure.length === 2) notify('be.lineLength', { length: number(lengthOf(measure)) });
      map.redraw();
      return;
    }
    if (mode === 'place') {
      commit(() => project.equipment.push({ ...placement, id: nextId(project, EQUIPMENT[placement.type].prefix), x: point[0], y: point[1] }));
      setMode('select');
      select({ type: 'equipment', id: project.equipment.at(-1).id });
      return;
    }
    drawClick(point, sx, sy);
  }

  function dblclick() {
    if (mode === 'select') return false;
    if (Object.hasOwn(SHAPES, mode)) finishDrawing();
    return true;
  }

  function down({ sx, sy }) {
    mapEl.focus({ preventScroll: true });
    if (mode !== 'select') return false;
    const point = localPoint(sx, sy);
    const selected = current();
    if (selected?.points) {
      const index = selected.points.findIndex((vertex) => {
        const [x, y] = projectPoint(vertex);
        return Math.hypot(x - sx, y - sy) < 10;
      });
      if (index >= 0) {
        drag = { type: selection.type, item: structuredClone(selected), index };
        return true;
      }
    }
    const ref = findObject(point, sx, sy);
    if (ref?.type !== 'equipment') return false;
    select(ref);
    const item = current();
    drag = { type: ref.type, item: { ...item }, offset: [item.x - point[0], item.y - point[1]] };
    return true;
  }

  function dragging({ sx, sy }) {
    if (!drag) return;
    const point = localPoint(sx, sy);
    if (!allowedPoint(point)) return;
    if (drag.type === 'equipment') {
      const location = point.map((value, i) => value + drag.offset[i]);
      if (!allowedPoint(location)) return;
      [drag.item.x, drag.item.y] = location;
    } else {
      drag.item.points[drag.index] = point;
    }
    map.redraw();
  }

  function up(pt, moved) {
    if (!drag) return;
    if (!moved) { cancelDrag(); return; }
    dragging(pt);
    const { item, type } = drag;
    cancelDrag();
    if (type === 'features' && !validFeature(item.kind, item.points)) { notify('be.invalidSite'); return; }
    commit(() => project[type].splice(project[type].findIndex(({ id }) => id === item.id), 1, item));
  }

  function cancelDrag() { drag = null; map.redraw(); }
  function leave() { hover = null; map.redraw(); }
  function context() {
    if (draft?.points.length) { draft.points.pop(); updateControls(); map.redraw(); }
  }
  function hoverAt({ sx, sy }) {
    const point = localPoint(sx, sy);
    hover = allowedPoint(point) && !(mode === 'measure' && measure.length === 2) ? point : null;
    if (mode !== 'select') map.redraw();
  }

  function fit() {
    const points = [
      ...project.equipment.flatMap(footprint),
      ...(accessVisible.checked ? project.equipment.flatMap(accessZones).flatMap(({ points }) => points) : []),
      ...project.features.flatMap((feature) => feature.points),
      ...project.routes.flatMap((route) => route.points),
    ];
    setTab('plan');
    if (points.length) map.fitLonLat(points.map((point) => frame.toLonLat(...point)), 35, 22);
    else map.setView(...project.origin, 20);
  }

  function go() {
    const point = parsePoint(locationEl.value);
    if (!point || Math.abs(point.lat) > 84) { notify('be.invalidLocation'); return; }
    if (!project.located) {
      commit(() => {
        project.located = true;
        project.origin = [point.lon, point.lat];
        frame = localFrame(...project.origin);
      });
    }
    setTab('plan');
    updateReference(reference === 'grid' ? 'esri' : reference);
    map.setView(point.lon, point.lat, Math.max(19, map.zoom));
    notify(null);
  }

  function pasteBoundary() {
    const parsed = parsePointList($('#be-coordinates').value);
    if (parsed.broken.length || parsed.points.length < 3 || parsed.points.length > 5000) { notify('be.invalidSite'); return; }
    const first = parsed.points[0];
    const origin = project.located ? project.origin : [first.lon, first.lat];
    if (Math.abs(origin[1]) > 84) { notify('be.invalidLocation'); return; }
    const nextFrame = localFrame(...origin);
    const points = parsed.points.map(({ lon, lat }) => nextFrame.toLocal(lon, lat));
    if (!points.every(allowedPoint) || !validFeature('boundary', points)) { notify('be.invalidSite'); return; }
    commit(() => {
      project.origin = origin;
      project.located = true;
      frame = nextFrame;
      project.features.push({ id: nextId(project, 'SITE'), kind: 'boundary', points, width: null });
    });
    setMode('select');
    select({ type: 'features', id: project.features.at(-1).id });
    fit();
  }

  function removeSelection() {
    if (!current()) return false;
    const { id, type } = selection;
    selection = null;
    commit(() => {
      project[type] = project[type].filter((item) => item.id !== id);
      if (type === 'equipment') project.routes = project.routes.filter((route) => route.from.equipment !== id && route.to.equipment !== id);
    });
    return true;
  }

  function save() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'bess-layout.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  let fileRequest = 0;
  async function load(file) {
    if (!file) return;
    const request = ++fileRequest;
    try {
      if (file.size > 10 * 1024 * 1024) throw Error();
      const loaded = validateProject(JSON.parse(await file.text()));
      if (request !== fileRequest) return;
      if (!loaded) throw Error();
      setMode('select');
      selection = null;
      commit(() => {
        project = loaded;
        frame = localFrame(...project.origin);
        updateReference(reference);
      });
      fit();
      notify('be.opened');
    } catch { if (request === fileRequest) notify('be.openError'); }
  }

  const actions = {
    undo: () => history(undo, redo), redo: () => history(redo, undo), save, open: () => $('#be-file').click(),
    finish: () => finishDrawing(), addBoundary: pasteBoundary, go, fit,
    plan: () => setTab('plan'), sld: () => setTab('sld'), delete: removeSelection,
    zoomIn: () => map.zoomBy(1), zoomOut: () => map.zoomBy(-1), place: startPlacement,
    new() {
      fileRequest++;
      setMode('select');
      select(null);
      locationEl.value = '';
      commit(() => {
        project = newProject();
        frame = localFrame(...project.origin);
        updateReference('grid');
        map.setView(...project.origin, 20);
      });
    },
    update() {
      const values = readFields();
      if (!values || selection?.type !== 'equipment') return;
      notify(null);
      commit(() => Object.assign(current(), values));
    },
    rotate() {
      if (selection?.type !== 'equipment') return;
      commit(() => { current().angle = (current().angle + 90) % 360; });
      fillFields(current());
    },
  };
  actionButtons.forEach((el) => el.addEventListener('click', actions[el.dataset.beAction]));
  modeButtons.forEach((el) => el.addEventListener('click', () => { setMode(el.dataset.beMode); mapEl.focus(); }));
  typeEl.addEventListener('change', () => { select(null); fillFields(); });
  accessVisible.addEventListener('change', () => map.redraw());
  baseEl.addEventListener('change', () => { updateReference(baseEl.value); setTab('plan'); });
  locationEl.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); go(); } });
  objectList.addEventListener('change', () => {
    const option = objectList.selectedOptions[0];
    if (option?.value) { setMode('select'); select({ type: option.dataset.type, id: option.value }); }
  });
  $('#be-file').addEventListener('change', (event) => {
    const file = event.target.files[0];
    event.target.value = '';
    load(file);
  });
  root.addEventListener('keydown', (event) => {
    if (event.target.matches('input, textarea, select')) return;
    const key = event.key.toLowerCase();
    if ((event.ctrlKey || event.metaKey) && key === 'z') actions[event.shiftKey ? 'redo' : 'undo']();
    else if ((event.ctrlKey || event.metaKey) && key === 'y') actions.redo();
    else if (key === 'escape') setMode('select');
    else if (key === 'enter' && event.target === mapEl && Object.hasOwn(SHAPES, mode)) finishDrawing();
    else if (key === 'delete' && current()) removeSelection();
    else if (key === 'backspace' && draft?.points.length) context();
    else return;
    event.preventDefault();
  });

  fillFields();
  function refresh() {
    applyStatic(root);
    if (message) notify(message.key, message.params);
    update();
  }
  return {
    refresh,
    show() {
      refresh();
      if (!opened) { opened = true; map.setView(...project.origin, 20); if (listEntries().length) requestAnimationFrame(fit); }
      root.querySelector('h1').focus({ preventScroll: true });
    },
    hide() {
      fileRequest++;
      setMode('select');
    },
  };
}
