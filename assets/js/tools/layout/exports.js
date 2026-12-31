import { buildLayoutDXF, buildLayoutKML } from './export.js?v=__BUILD__';
import { buildSldModel } from './sld-model.js?v=__BUILD__';
import { buildSldDXF, sldWarnings } from './sld-dxf.js?v=__BUILD__';
import { buildPvsyst } from './pvsyst.js?v=__BUILD__';
import { cableReportXlsx } from './cable-report.js?v=__BUILD__';
import { XLSX_MIME } from './xlsx.js?v=__BUILD__';
import { summary, tableBreakdown, tableGeom } from './fill.js?v=__BUILD__';
import { createTerrain, heightFromProject, restingRoof, tableSurface } from './terrain.js?v=__BUILD__';
import { terrainDesign } from './terrain-scene.js?v=__BUILD__';
import { storageObjects } from './storage-report.js?v=__BUILD__';
import { footing } from './object-solids.js?v=__BUILD__';
import { inverterColor } from '../inverter-plan.js?v=__BUILD__';
import { getLang, inLanguage, t } from '../../i18n.js?v=__BUILD__';

export function createExports(app) {
  const { toast, $, F, state, snapshot, map, underlay } = app;

  const stamp = (day = new Date()) => [day.getFullYear(), day.getMonth() + 1, day.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
  const fileName = (key, type) => `${t(`ly.x.file.${key}`)}-${stamp()}.${type}`;
  function download(name, data, type) {
    const blob = data instanceof Blob ? data : new Blob([data], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  const liveModules = () => (app.layout ? app.layout.result.tables.flatMap((tb) => tb.modules.filter((md) => !state.removed.has(md.key))) : []);
  const toLL = (c) => c.map(([x, y]) => app.layout.frame.toLonLat(x, y));
  $('#ly-el-csv')?.addEventListener('click', () => {
    if (!app.electricalSolution?.dc.length && !app.electricalSolution?.ac.length && !app.electricalSolution?.substations?.length && !state.storage.length) return;
    const live = app.layout ? summary(app.layout.result, app.layout.params, state.removed) : null;
    const xlsx = cableReportXlsx(app.electricalSolution, {
      name: state.project?.name?.trim(), modules: live?.modules, kwp: live?.kwp,
      wp: app.layout?.params.wp,
      substations: app.substationRows(), storage: storageObjects(state.storage),
    });
    download(fileName('cables', 'xlsx'), xlsx, XLSX_MIME);
  });

  function dxfModules() {
    const corners = new Map(liveModules().map((md) => [md.key, md.corners]));
    if (!app.layout?.inverterGroups) return { modules: [...corners.values()].map(toLL) };
    return {
      moduleGroups: [...app.layout.inverterGroups].map(([inverter, mods]) => ({
        inverter, color: inverter == null ? undefined : inverterColor(inverter),
        modules: mods.filter((md) => corners.has(md.key)).map((md) => toLL(corners.get(md.key))),
      })),
    };
  }
  function dxfInfo() {
    const pr = state.project || {}, p = app.layout?.params;
    const s = app.layout ? summary(app.layout.result, p, state.removed) : null;
    const rows = [];
    const add = (key, value) => { if (value != null && String(value).trim()) rows.push([key ? t(key) : '', String(value).trim()]); };
    if (s && p) {
      const g = tableGeom(p), fmt = (n) => F.int.format(n);
      add('ly.power', `${F.kwp.format(s.kwp)} kWp`);
      add('ly.m.modules', `${fmt(s.modules)} × ${F.plain.format(p.wp)} Wp`);
      for (const status of app.layoutStatus()) add('ly.p.layoutStatus', status);
      add('ly.p.model', pr.model);
      const sizes = p.tableMode === 'row' ? [] : s.tableSizes;
      const parts = [];
      for (let i = 0; i < sizes.length; i += 3) parts.push(tableBreakdown(sizes.slice(i, i + 3), fmt));
      add('ly.x.layout', `${p.stack}${p.orient} · ${parts[0] ?? (p.tableMode === 'row' ? t('ly.rows') : '—')}${parts.length > 1 ? ' +' : ''}`);
      parts.slice(1).forEach((part, i) => add('', `${part}${i < parts.length - 2 ? ' +' : ''}`));
      add('ly.p.tiltaz', `${F.plain.format(p.tilt)}° / ${F.plain.format(p.azimuth)}°`);
      const spacing = app.spacingOf(p);
      add('ly.p.pitchgap', `${spacing.pitch} / ${spacing.gap}`);
      add('ly.m.gcr', spacing.gcr);
    }
    const { name, client, location, designer, dwg, rev } = Object.fromEntries(Object.entries(pr).map(([key, value]) => [key, String(value ?? '').trim()]));
    return {
      title: name, subtitle: t(app.electricalDrawing?.inverters?.length ? 'ly.sh.electrical' : 'ly.p.drawing'),
      crs: `${t('ly.sys.egsa')} (EPSG:2100)`, client, location, designer, date: pr.date || stamp(), dwg, rev, rows,
      labels: {
        title: t('ly.sh.title'), project: t('ly.p.name'), client: t('ly.p.client'), location: t('ly.p.location'), designer: t('ly.p.designer'),
        date: t('ly.p.date'), crs: t('ly.x.crs'), scale: t('ly.p.scale'), paper: t('ly.p.size'), dwg: t('ly.p.dwg'), rev: t('ly.p.rev'),
        stamp: t('ly.p.stamp'), data: t('ly.p.data'),
      },
    };
  }
  $('#ly-x-dxf').addEventListener('click', () => {
    if (!state.sites.length) { toast(t('ly.err.export')); return; }
    const dxf = buildLayoutDXF({
      sites: state.sites, roads: state.roads, origin: state.origin, ...dxfModules(),
      electrical: app.electricalDrawing, cableOverview: true, info: dxfInfo(),
      labels: {
        outlet: t('ly.el.outlet'), substation: (station) => `${app.electricalControls.names.substation(station)} · ${F.int.format(station.kva)} kVA`,
      },
      storage: storageObjects(state.storage),
      legend: { title: t('ly.p.legend'), label: (key) => t(`ly.lg.${key}`) },
    });
    download(fileName('layout', 'dxf'), dxf, 'application/dxf');
  });
  const sldButton = $('#ly-x-sld-dxf');
  const sldStatus = $('#ly-x-sld-status');
  function refreshSingleLineExport() {
    const report = buildSldModel({
      layout: app.layout, removed: state.removed, stale: app.stale,
      solution: app.electricalSolution, project: state.project,
    });
    if (sldButton) sldButton.disabled = !report.ready;
    if (sldStatus) {
      sldStatus.textContent = report.ready
        ? t(report.warnings.length ? 'ly.sld.readyWarning' : 'ly.sld.ready', { list: sldWarnings(report.model).join('; ') })
        : report.issues.map((issue) => t(`ly.sld.issue.${issue}`)).join(' ');
    }
    return report;
  }
  function invalidateSingleLineExport() {
    if (sldButton) sldButton.disabled = true;
    if (sldStatus) sldStatus.textContent = t('ly.sld.checking');
  }
  sldButton?.addEventListener('click', () => {
    app.cancelCalc?.();
    app.recompute?.();
    const report = refreshSingleLineExport();
    if (!report.ready) { toast(t('ly.sld.incomplete')); return; }
    const dxf = buildSldDXF(report.model);
    download(fileName('sld', 'dxf'), dxf, 'application/dxf');
  });
  const layoutNotes = () => (app.layoutStatus?.() || []).map((status) => `${t('ly.p.layoutStatus')}: ${status}`);
  const pvsystButton = $('#ly-x-pvsyst');
  pvsystButton?.addEventListener('click', async () => {
    const { layout } = app;
    const removed = new Set(state.removed);
    if (!state.sites.length || !layout?.result.tables.some(({ modules }) => modules.some(({ key }) => !removed.has(key)))) {
      toast(t('ly.x.pvsystEmpty'));
      return;
    }
    const { bounds } = terrainDesign(state, layout, app.electricalSolution, layout.frame);
    const clearance = heightFromProject(state.mountHeight), project = { ...state.project }, status = layoutNotes(), lang = getLang();
    const substations = (state.manualElectrical?.substations || []).map((station) => ({
      ...station, name: app.electricalControls?.names.substation(station) ?? station.name,
    })), storage = storageObjects(state.storage);
    pvsystButton.disabled = true;
    try {
      let terrain, flat = false;
      try {
        terrain = await app.loadProjectTerrain(layout.frame, bounds, AbortSignal.timeout(12000));
      } catch {
        terrain = createTerrain(bounds, 1, 1, [0, 0, 0, 0]);
        flat = true;
      }
      const file = inLanguage(lang, () => buildPvsyst({ layout, removed, terrain, clearance, project, substations, storage, flat, status }));
      download(fileName('layout', 'pvc2'), file, 'application/xml');
      if (flat) toast(t('ly.x.pvsystFlat'));
    } finally {
      pvsystButton.disabled = false;
    }
  });
  function kmlNames() {
    const solution = app.electricalSolution, names = app.electricalControls?.names;
    return {
      site: (n) => t('ly.site.n', { n }), road: (n) => t('ly.x.roadName', { n }), modules: t('ly.x.modules'),
      folders: {
        sites: t('ly.x.kml.sites'), roads: t('ly.roads'), modules: t('ly.x.modules'), substations: t('ly.x.kml.substations'),
        storage: t('ly.st.section'), objects: t('ly.ob.section'), inverters: t('ly.x.kml.inverters'),
      },
      fields: {
        kind: t('ly.el.xlsx.col.kind'), station: t('ly.ss'), kva: t('ly.ss.kva.title'), size: t('ly.x.kml.size'),
        inverters: t('ly.el.xlsx.inverters'), strings: t('ly.el.xlsx.strings'),
      },
      inverter: (id) => (names ? names.inverter(solution?.inverterById?.get(id) || { id }) : `INV-${id + 1}`),
      station: (id) => (names ? names.substation(solution?.substationById?.get(id) || { id }) : t('ly.ss.n', { n: id + 1 })),
      outlet: t('ly.el.outlet'), storageType: (type) => t(`ly.st.${type}`), kva: (value) => F.int.format(value),
    };
  }
  const kmlButton = $('#ly-x-kml');
  kmlButton.addEventListener('click', async () => {
    if (!state.sites.length) { toast(t('ly.err.export')); return; }
    const { sites, roads, origin } = state;
    const { layout } = app;
    const lang = getLang();
    const data = {
      ...structuredClone({ sites, roads, origin }),
      title: t('ly.x.title'), lines: [...app.summaryLines(), ...layoutNotes()], modules: [],
      names: kmlNames(), electrical: app.electricalSolution, storage: storageObjects(state.storage, (v) => F.plain.format(v)),
    };
    const removed = new Set(state.removed);
    if (layout?.result.tables.some(({ modules }) => modules.some(({ key }) => !removed.has(key)))) {
      const { frame, params } = layout;
      const { tables, bounds, projectBounds: [w, s, e, n], tilt } = terrainDesign(state, layout, app.electricalSolution, frame);
      const clearance = heightFromProject(state.mountHeight);
      const [lon, lat] = frame.toLonLat((w + e) / 2, (s + n) / 2);
      data.view = { lon, lat, heading: (params.azimuth + 25 + 360) % 360, range: Math.max(25, 1.65 * Math.hypot(e - w, n - s)) };
      kmlButton.disabled = true;
      try {
        let terrain;
        try {
          terrain = await app.loadProjectTerrain(frame, bounds, AbortSignal.timeout(12000));
        } catch {
          terrain = createTerrain(bounds, 1, 1, [0, 0, 0, 0]);
          data.lines.push(inLanguage(lang, () => t('ly.x.kmlFlat')));
          toast(t('ly.x.kmlFlat'));
        }
        data.roof = (corners, height) => {
          const top = restingRoof(corners.map((p) => frame.toLocal(...p)), height, terrain);
          return (p) => { const q = frame.toLocal(...p); return Math.max(0, top(q) - terrain.height(q)); };
        };
        data.over = (ring) => {
          const { floor } = footing(ring.map((p) => frame.toLocal(...p)), terrain);
          return (p, z) => Math.max(0, floor + z - terrain.height(frame.toLocal(...p)));
        };
        for (const table of tables) {
          const modules = table.modules.filter(({ key }) => !removed.has(key));
          if (!modules.length) continue;
          const top = tableSurface(table.corners, tilt, clearance, terrain);
          for (const { corners } of modules) {
            data.modules.push(corners.map((p) => [...frame.toLonLat(...p), Math.max(0, top(p) - terrain.height(p))]));
          }
        }
      } finally {
        kmlButton.disabled = false;
      }
    }
    download(fileName('layout', 'kml'), inLanguage(lang, () => buildLayoutKML(data)), 'application/vnd.google-earth.kml+xml');
  });
  $('#ly-x-save').addEventListener('click', () => {
    const underlayData = underlay.exportData();
    const data = snapshot();
    const json = underlayData ? JSON.stringify({ ...data, underlayData }) : JSON.stringify(data, null, 1);
    download(fileName('layout', 'json'), json, 'application/json');
    toast(t('ly.toast.saved'));
  });
  $('#ly-x-png').addEventListener('click', async () => {
    if (!state.sites.length) { toast(t('ly.err.export')); return; }
    const W = map.width, H = map.height, k = 2;
    const cv = document.createElement('canvas');
    cv.width = W * k; cv.height = H * k;
    const c = cv.getContext('2d');
    c.scale(k, k);
    c.fillStyle = '#1a1d1a'; c.fillRect(0, 0, W, H);
    app.drawOverlay(c, map, true);
    const sc = app.niceScale(map.metresPerPixelAcross(), 140);
    const sx = W - sc.px - 24, sy = H - 26;
    c.strokeStyle = '#fff'; c.lineWidth = 2; c.beginPath(); c.moveTo(sx, sy - 4); c.lineTo(sx, sy); c.lineTo(sx + sc.px, sy); c.lineTo(sx + sc.px, sy - 4); c.stroke();
    app.label(c, sc.m >= 1000 ? `${F.plain.format(sc.m / 1000)} km` : `${F.plain.format(sc.m)} m`, sx + sc.px / 2, sy - 11);
    c.fillStyle = '#fff'; c.beginPath(); c.moveTo(W - 34, 16); c.lineTo(W - 26, 38); c.lineTo(W - 34, 33); c.lineTo(W - 42, 38); c.closePath(); c.fill();
    app.label(c, 'N', W - 34, 50, { bold: true });
    cv.toBlob((b) => { if (b) download(fileName('layout', 'png'), b, 'image/png'); }, 'image/png');
  });

  return { stamp, refreshSingleLineExport, invalidateSingleLineExport };
}
