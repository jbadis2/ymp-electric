import { DEFAULTS } from './fill.js?v=__BUILD__';
import { parseRoad } from './roads.js?v=__BUILD__';
import { parseNum } from '../../i18n.js?v=__BUILD__';
import { URL_KEYS, CONFIGS, ALIGNMENTS, TABLE_SIZES_TEXT_MAX } from './state.js?v=__BUILD__';
import { DEFAULT_MOUNT_HEIGHT, heightFromProject } from './terrain.js?v=__BUILD__';
import { parseManualElectrical } from './manual-electrical.js?v=__BUILD__';
import { parseStorage } from './storage.js?v=__BUILD__';
import { hasEdits, parseEdits } from './edit.js?v=__BUILD__';
import { fillKeepouts } from './substation.js?v=__BUILD__';
import { t } from '../../i18n.js?v=__BUILD__';

const ADDRESS_KEY = 'ymp:layout-address';
const EDITS_MAX = 6000;

export function createShare(app) {
  const { $, F, projectDefaults, state, siteCentre } = app;

  const ringStr = (r) => r.map(([lon, lat]) => `${lon},${lat}`).join(';');
  const sameSites = (a, b) => a.length === b.length && a.every((r, i) => r.length === b[i].length
    && r.every((p, j) => p.every((v, k) => Math.abs(v - b[i][j][k]) < 1.01e-7)));
  const parseRing = (s) => {
    const r = String(s || '').split(';').map((p) => p.split(',').map(Number)).filter((p) => p.length === 2 && p.every(Number.isFinite));
    return r.length >= 3 && r.every(([lon, lat]) => Math.abs(lon) <= 180 && Math.abs(lat) <= 85) ? r : null;
  };
  const roadStr = ({ points, width, offset, shift = 0, closed, truck }) => `${width},${offset}${truck ? `,${shift},${closed ? 1 : 0},1` : closed ? `,${shift},1` : shift ? `,${shift}` : ''}~${ringStr(points)}`;
  const parseSharedRoad = (s) => {
    const [size, line, extra] = s.split('~');
    const dims = size.split(',');
    if (dims.length < 2 || dims.length > 5 || (dims.length === 4 && dims[3] !== '1') || (dims.length === 5 && (!['0', '1'].includes(dims[3]) || dims[4] !== '1')) || dims.some((v) => !v.trim()) || !line || extra !== undefined) return null;
    const [width, offset, shift] = dims.map(Number);
    const coords = line.split(';').map((p) => p.split(','));
    if (coords.some((p) => p.length !== 2 || p.some((v) => !v.trim()))) return null;
    const points = coords.map((p) => p.map(Number));
    return parseRoad({ points, width, offset, ...(shift !== undefined && { shift }), ...(dims[3] === '1' && { closed: true }), ...(dims.length === 5 && { truck: true }) });
  };
  const stationStr = ({ point, length, width, rotation, kva, clearance, height }) =>
    [point[0], point[1], length, width, rotation, kva, clearance, height].join(',');
  const parseStations = (s) => String(s || '').split('|').map((item, id) => {
    const [lon, lat, length, width, rotation, kva, clearance, height] = item.split(',').map(Number);
    return { id, point: [lon, lat], length, width, rotation, kva, clearance, height };
  });
  const storageStr = ({ type, point, length, width, height, rotation, name, option }) =>
    [type, point[0], point[1], length, width, height, rotation,
      ...(name || option ? [(name || '').replace(/[%,|]/g, encodeURIComponent)] : []), ...(option ? [option] : [])].join(',');
  const decoded = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
  const parseSharedStorage = (s) => parseStorage(String(s || '').split('|').map((item, id) => {
    const [type, ...values] = item.split(',');
    const [lon, lat, length, width, height, rotation] = values.slice(0, 6).map((v) => (v.trim() ? Number(v) : NaN));
    return { id, type, point: [lon, lat], length, width, height, rotation, ...(values[6] && { name: decoded(values[6]) }), ...(values[7] && { option: Number(values[7]) }) };
  }));
  const editsText = () => {
    const { del, move, add } = state.edits, removed = [...state.removed];
    return state.filled && (hasEdits(state.edits) || removed.length) ? JSON.stringify({ del, move, add, removed }) : '';
  };
  function shareNote() {
    const { strings, inverters, trenches } = state.manualElectrical;
    const out = [
      editsText().length > EDITS_MAX && t('ly.link.edits'),
      [strings, inverters, trenches].some((list) => list?.length) && t('ly.link.electrical'),
      state.underlay && t('ly.link.dxf'),
    ].filter(Boolean);
    const { fill } = state, keep = fill && fillKeepouts(state.manualElectrical.substations, fill.params.keepout);
    const outdated = state.filled && fill && (app.stale || JSON.stringify(keep) !== JSON.stringify(fill.keep || []));
    return [out.length && t('ly.link.without', { list: out.join(', ') }), outdated && t('ly.link.stale')].filter(Boolean).join(' ');
  }
  function hashParams() {
    const p = new URLSearchParams();
    p.set('v', `${state.view.lat.toFixed(6)},${state.view.lon.toFixed(6)},${state.view.z.toFixed(2)}`);
    p.set('cfg', `${state.stack}${state.orient}`);
    if (state.tableMode === 'row') p.set('tm', 'row');
    if (state.align !== 'grid') p.set('al', state.align);
    if (state.align === 'custom' && state.inputs.tableSizes) p.set('ts', state.inputs.tableSizes);
    if (state.roadAlign) p.set('ra', '1');
    if (!state.autoPitch) p.set('ap', '0');
    if (state.terrainPitch) p.set('tp', '1');
    for (const [f, key] of Object.entries(URL_KEYS)) {
      if (f === 'pitch' && state.autoPitch) continue;
      if (f === 'minGap' && !state.terrainPitch) continue;
      const v = parseNum(state.inputs[f]);
      if (Number.isFinite(v) && v !== DEFAULTS[f]) p.set(key, String(v));
    }
    if (state.sites.length) p.set('sites', state.sites.map(ringStr).join('|'));
    if (state.mountHeight !== DEFAULT_MOUNT_HEIGHT) p.set('h3d', String(state.mountHeight));
    if (state.filled) p.set('f', '1');
    if (state.zones.length) p.set('zones', state.zones.map(ringStr).join('|'));
    if (state.roads.length) p.set('roads', state.roads.map(roadStr).join('|'));
    if (state.filled && state.fill?.junctions) p.set('rj', '1');
    if (state.filled && state.fill?.grid) p.set('g', String(state.fill.rules || 1));
    if (state.filled && state.fill?.ground?.steady) p.set('gs', '1');
    if (state.filled && state.origin) p.set('o', state.origin.join(','));
    if (state.manualElectrical.substations.length) p.set('ss', state.manualElectrical.substations.map(stationStr).join('|'));
    if (state.storage.length) p.set('st', state.storage.map(storageStr).join('|'));
    const edits = editsText();
    if (edits && edits.length <= EDITS_MAX) p.set('ed', edits);
    return p;
  }
  const design = (p) => [...p].filter(([key]) => !['tool', 'lang', 'v', 'bm', 'site', 'sites', 'rj', 'g', 'gs', 'o'].includes(key))
    .map(([key, text]) => `${key}=${text.replace(/-?\d+\.\d{10,}/g, (n) => Number(n).toFixed(10))}`).sort().join('&');
  const linkDialog = $?.('#ly-link-dialog');
  let linked = null;
  linkDialog?.addEventListener('close', () => {
    const p = linked;
    linked = null;
    if (p && linkDialog.returnValue === 'link') openLink(p);
    app.changed?.({ immediate: true });
  });
  function ask(p, title) {
    linked = p;
    const heading = $('#ly-link-title');
    heading.dataset.i18n = title;
    heading.textContent = t(title);
    linkDialog.returnValue = 'mine';
    setTimeout(() => { if (!linkDialog.open) linkDialog.showModal(); });
  }
  const address = () => globalThis.location?.hash || '';
  let known = '';
  try { known = globalThis.sessionStorage?.getItem(ADDRESS_KEY) || ''; } catch { }
  globalThis.window?.addEventListener('pagehide', () => {
    try { if (!linked) globalThis.sessionStorage?.setItem(ADDRESS_KEY, address()); } catch { }
  });
  const linkSites = (p) => (p.get('sites') || p.get('site') || '').split('|').map(parseRing).filter(Boolean);
  function applyHash(p) {
    const sites = linkSites(p);
    const v = (p.get('v') || '').split(',').map(Number);
    if (!sites.length || sameSites(sites, state.sites)) {
      if (!state.sites.length && !state.aoi && v.length === 3 && v.every(Number.isFinite)) state.view = { lat: v[0], lon: v[1], z: v[2] };
      if (!sites.length && !state.sites.length && !state.zones.length && !state.roads.length && !state.storage.length) {
        if (p.has('roads')) state.roads = p.get('roads').split('|').map(parseSharedRoad).filter(Boolean);
        if (p.has('st')) state.storage = parseSharedStorage(p.get('st'));
      }
      app.afterLoad();
      const own = known && known === address();
      known = '';
      if (linkDialog && sites.length && !own && design(p) !== design(hashParams())) ask(p, 'ly.link.other');
      return;
    }
    known = '';
    if (linkDialog && app.hasWork?.()) { app.afterLoad(); ask(p, 'ly.link.replace'); } else openLink(p);
  }
  function openLink(p) {
    const sites = linkSites(p), v = (p.get('v') || '').split(',').map(Number);
    app.clearProjectSession();
    Object.assign(state, projectDefaults());
    if (v.length === 3 && v.every(Number.isFinite)) state.view = { lat: v[0], lon: v[1], z: v[2] };
    const cfg = p.get('cfg');
    if (cfg && CONFIGS.includes(cfg)) { state.stack = Number(cfg[0]); state.orient = cfg[1]; }
    if (p.has('tm')) state.tableMode = p.get('tm') === 'row' ? 'row' : 'table';
    if (ALIGNMENTS.includes(p.get('al'))) state.align = p.get('al');
    if (state.align === 'custom') state.inputs.tableSizes = (p.get('ts') || '').slice(0, TABLE_SIZES_TEXT_MAX);
    state.roadAlign = p.get('ra') === '1';
    if (p.has('ap')) state.autoPitch = p.get('ap') !== '0';
    state.terrainPitch = state.autoPitch && p.get('tp') === '1';
    for (const [f, key] of Object.entries(URL_KEYS)) {
      const n = parseNum(p.get(key));
      if (p.has(key) && Number.isFinite(n)) state.inputs[f] = F.plain.format(n);
    }
    state.sites = sites;
    state.mountHeight = heightFromProject(parseNum(p.get('h3d')));
    state.origin = siteCentre(sites[0]);
    const origin = (p.get('o') || '').split(',').map(Number);
    const placed = origin.length === 2 && Math.abs(origin[0]) <= 180 && Math.abs(origin[1]) <= 85;
    if (placed) state.origin = origin;
    if (p.has('ed') && placed) {
      try {
        const { removed, ...edits } = JSON.parse(p.get('ed'));
        state.edits = parseEdits(edits);
        state.removed = new Set(Array.isArray(removed) ? removed.filter((key) => typeof key === 'string') : []);
      } catch { }
    }
    const roads = p.has('roads') ? p.get('roads').split('|').map(parseSharedRoad) : [];
    state.roads = roads.filter(Boolean);
    state.filled = p.get('f') === '1' && state.roads.length === roads.length;
    app.linkJunctions = p.get('rj') === '1';
    app.linkGrid = ['1', '2', '3'].includes(p.get('g'));
    app.linkSteady = p.get('gs') === '1';
    app.linkRules = ['2', '3'].includes(p.get('g')) && Number(p.get('g'));
    if (p.has('zones')) state.zones = (p.get('zones') || '').split('|').map(parseRing).filter(Boolean);
    if (p.has('ss')) state.manualElectrical = parseManualElectrical({ v: 1, substations: parseStations(p.get('ss')) });
    if (p.has('st')) state.storage = parseSharedStorage(p.get('st'));
    app.afterLoad();
  }

  return { hashParams, applyHash, shareNote };
}
