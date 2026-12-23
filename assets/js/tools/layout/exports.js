/**
 * PV Layout — downloads: DXF, KML, PVsyst, project JSON, PNG and cable report (Excel).
 */
import { BASEMAPS } from './map.js?v=__BUILD__';
import { buildLayoutDXF, buildLayoutKML } from './export.js?v=__BUILD__';
import { buildSldModel } from './sld-model.js?v=__BUILD__';
import { buildSldDXF } from './sld-dxf.js?v=__BUILD__';
import { buildPvsyst } from './pvsyst.js?v=__BUILD__';
import { cableReportXlsx } from './cable-report.js?v=__BUILD__';
import { XLSX_MIME } from './xlsx.js?v=__BUILD__';
import { summary, tableBreakdown, tableGeom } from './fill.js?v=__BUILD__';
import { createTerrain, groundUnder, heightFromProject, tableSurface } from './terrain.js?v=__BUILD__';
import { terrainDesign } from './terrain-scene.js?v=__BUILD__';
import { storageLines, storageObjects } from './storage-report.js?v=__BUILD__';
import { spacingText } from './terrain-pitch.js?v=__BUILD__';
import { inverterColor } from '../inverter-plan.js?v=__BUILD__';
import { t } from '../../i18n.js?v=__BUILD__';

export function createExports(app) {
  const { toast, $, F, state, snapshot, map, underlay } = app;

  /* ── exports ─────────────────────────────────────────────────────── */
  const stamp = () => new Date().toISOString().slice(0, 10);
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
    download(`pv-cables-${stamp()}.xlsx`, xlsx, XLSX_MIME);
  });

  /** Live modules for DXF, including the default layer for unassigned panels. */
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
  /** DXF info block: project, date, power, modules, table structure and coordinate system. */
  function dxfInfo() {
    const pr = state.project || {}, p = app.layout?.params;
    const s = app.layout ? summary(app.layout.result, p, state.removed) : null;
    const rows = [];
    const add = (key, value) => { if (value != null && String(value).trim()) rows.push([key ? t(key) : '', String(value).trim()]); };
    add('ly.p.client', pr.client);
    add('ly.p.location', pr.location);
    add('ly.p.date', pr.date || stamp());
    if (s && p) {
      const g = tableGeom(p), fmt = (n) => F.int.format(n);
      add('ly.power', `${F.kwp.format(s.kwp)} kWp`);
      add('ly.m.modules', `${fmt(s.modules)} × ${F.m0.format(p.wp)} Wp`);
      for (const status of app.layoutStatus()) add('ly.p.layoutStatus', status);
      add('ly.p.model', pr.model);
      // "tables × modules per table", three sizes per row so the block stays narrow
      const sizes = p.tableMode === 'row' ? [] : s.tableSizes;
      const parts = [];
      for (let i = 0; i < sizes.length; i += 3) parts.push(tableBreakdown(sizes.slice(i, i + 3), fmt));
      add('ly.x.layout', `${p.stack}${p.orient} · ${parts[0] ?? (p.tableMode === 'row' ? t('ly.rows') : '—')}${parts.length > 1 ? ' +' : ''}`);
      parts.slice(1).forEach((part, i) => add('', `${part}${i < parts.length - 2 ? ' +' : ''}`));
      add('ly.p.tiltaz', `${F.plain.format(p.tilt)}° / ${F.plain.format(p.azimuth)}°`);
      const spacing = spacingText(p, g, app.layoutBase?.tables, F, app.fmtLen);
      add('ly.p.pitchgap', `${spacing.pitch} / ${spacing.gap}`);
      add('ly.m.gcr', spacing.gcr);
    }
    for (const { type, value } of storageLines(state.storage, { int: (v) => F.int.format(v), plain: (v) => F.plain.format(v) })) add(`ly.st.${type}`, value);
    add('ly.p.designer', pr.designer);
    add('ly.p.dwg', pr.dwg);
    add('ly.p.rev', pr.rev);
    add('ly.x.crs', 'ΕΓΣΑ87 (EPSG:2100)');
    return { title: pr.name?.trim() || t('ly.x.title'), subtitle: t('ly.p.drawing'), rows };
  }
  $('#ly-x-dxf').addEventListener('click', () => {
    if (!state.sites.length) { toast(t('ly.err.export')); return; }
    const dxf = buildLayoutDXF({
      sites: state.sites, roads: state.roads, origin: state.origin, ...dxfModules(),
      electrical: app.electricalDrawing, cableOverview: true, info: dxfInfo(),
      labels: {
        outlet: t('ly.el.outlet'), substation: (station) => `${app.electricalControls.names.substation(station)} · ${F.int.format(station.kva)} kVA`,
        inverter: (id) => app.electricalControls.names.inverter(app.electricalSolution.inverterById.get(id) || { id }),
        station: (id) => app.electricalControls.names.substation(app.electricalSolution.substationById?.get(id) || { id }),
      },
      keepout: app.layout?.params.keepout, storage: storageObjects(state.storage),
    });
    download(`pv-layout-${stamp()}.dxf`, dxf, 'application/dxf');
  });
  // The schematic is a different export: it represents committed electrical
  // connections, not the map geometry or the currently visible cable layers.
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
        ? t(report.warnings?.length ? 'ly.sld.readyWarning' : 'ly.sld.ready')
        : report.issues.map((issue) => t(`ly.sld.issue.${issue}`)).join(' ');
    }
    return report;
  }
  function invalidateSingleLineExport() {
    if (sldButton) sldButton.disabled = true;
    if (sldStatus) sldStatus.textContent = t('ly.sld.checking');
  }
  sldButton?.addEventListener('click', () => {
    // Re-check the actual current design at download time, not just the UI flag.
    app.cancelCalc?.();
    app.recompute?.();
    const report = refreshSingleLineExport();
    if (!report.ready) { toast(t('ly.sld.incomplete')); return; }
    const dxf = buildSldDXF(report.model);
    download(`pv-single-line-${stamp()}.dxf`, dxf, 'application/dxf');
  });
  const pvsystButton = $('#ly-x-pvsyst');
  pvsystButton?.addEventListener('click', async () => {
    const { layout } = app;
    const removed = new Set(state.removed);
    if (!state.sites.length || !layout?.result.tables.some(({ modules }) => modules.some(({ key }) => !removed.has(key)))) {
      toast(t('ly.x.pvsystEmpty'));
      return;
    }
    const { bounds } = terrainDesign(state, layout, app.electricalSolution, layout.frame);
    const clearance = heightFromProject(state.mountHeight), project = { ...state.project };
    // the stations as buildings that shade the panels, under the names shown on the plan
    const substations = (state.manualElectrical?.substations || []).map((station) => ({
      ...station, name: app.electricalControls?.names.substation(station) ?? station.name,
    }));
    const storage = storageObjects(state.storage);
    pvsystButton.disabled = true;
    try {
      let terrain, flat = false;
      try {
        terrain = await app.loadProjectTerrain(layout.frame, bounds, AbortSignal.timeout(12000));
      } catch {
        terrain = createTerrain(bounds, 1, 1, [0, 0, 0, 0]);
        flat = true;
      }
      const file = buildPvsyst({ layout, removed, terrain, clearance, project, substations, storage, flat });
      download(`pv-layout-${stamp()}.pvc2`, file, 'application/xml');
      if (flat) toast(t('ly.x.pvsystFlat'));
    } finally {
      pvsystButton.disabled = false;
    }
  });
  /** Every name and label of the KML in the language of the app: folders, equipment, cables. */
  function kmlNames() {
    const solution = app.electricalSolution, names = app.electricalControls?.names;
    return {
      site: (n) => t('ly.site.n', { n }), zone: (n) => t('ly.zone.n', { n }),
      road: (n) => t('ly.x.roadName', { n }), roadMargin: (n) => t('ly.x.roadMarginName', { n }),
      folders: {
        sites: t('ly.x.kml.sites'), modules: t('ly.x.modules'), substations: t('ly.x.kml.substations'), storage: t('ly.st.section'), inverters: t('ly.x.kml.inverters'),
        dc: t('ly.x.kml.dc'), ac: t('ly.x.kml.ac'), trenches: t('ly.el.trenches'),
        dcPos: t('ly.el.xlsx.item.dcPos'), dcNeg: t('ly.el.xlsx.item.dcNeg'), extensions: t('ly.el.xlsx.item.extension'), jumpers: t('ly.el.xlsx.item.jumper'),
      },
      fields: {
        tag: t('ly.el.xlsx.col.tag'), kind: t('ly.el.xlsx.col.kind'), from: t('ly.el.xlsx.col.from'), to: t('ly.el.xlsx.col.to'),
        route: t('ly.el.xlsx.col.route'), installed: t('ly.el.xlsx.col.installed'), type: t('ly.el.xlsx.col.type'),
        station: t('ly.ss'), kva: t('ly.ss.kva.title'), size: t('ly.x.kml.size'), clearance: t('ly.x.kml.clearance'),
        inverters: t('ly.el.xlsx.inverters'), strings: t('ly.el.xlsx.strings'), length: t('ly.el.xlsx.col.length'),
        depth: t('ly.x.kml.depth'), ac: t('ly.el.xlsx.col.ac'),
      },
      inverter: (id) => (names ? names.inverter(solution?.inverterById?.get(id) || { id }) : `INV-${id + 1}`),
      station: (id) => (names ? names.substation(solution?.substationById?.get(id) || { id }) : t('ly.ss.n', { n: id + 1 })),
      string: (id) => (names ? names.string(id) : `STR ${id + 1}`),
      outlet: t('ly.el.outlet'), trench: (n) => t('ly.el.trench.n', { n }),
      keepout: (name, m) => t('ly.x.kml.keepout', { name, m }),
      storageType: (type) => t(`ly.st.${type}`),
      kind: (kind) => t(`ly.el.xlsx.kind.${kind}`), kva: (value) => F.int.format(value),
    };
  }
  const kmlButton = $('#ly-x-kml');
  kmlButton.addEventListener('click', async () => {
    if (!state.sites.length) { toast(t('ly.err.export')); return; }
    const { sites, zones, roads, origin } = state;
    const { layout } = app;
    const data = {
      ...structuredClone({ sites, zones, roads, origin }),
      title: t('ly.x.title'), lines: [...app.summaryLines()], modules: [],
      names: { ...kmlNames(), modules: t('ly.x.modules') },
      electrical: app.electricalSolution, keepout: app.layout?.params.keepout, storage: storageObjects(state.storage),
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
          const note = t('ly.x.kmlFlat');
          data.lines.push(note);
          toast(note);
        }
        // a level roof over the lowest ground under the box, as in the 3D view and PVsyst
        data.roof = (corners, height) => {
          const ground = groundUnder(corners.map((p) => frame.toLocal(...p)), terrain);
          return (p) => Math.max(0, ground + height - terrain.height(frame.toLocal(...p)));
        };
        for (const table of tables) {
          const modules = table.modules.filter(({ key }) => !removed.has(key));
          if (!modules.length) continue;
          const top = tableSurface(table.corners, tilt, clearance, terrain);
          for (const { corners } of modules) {
            // Google Earth applies these offsets to its own terrain.
            data.modules.push(corners.map((p) => [...frame.toLonLat(...p), Math.max(0, top(p) - terrain.height(p))]));
          }
        }
      } finally {
        kmlButton.disabled = false;
      }
    }
    download(`pv-layout-${stamp()}.kml`, buildLayoutKML(data), 'application/vnd.google-earth.kml+xml');
  });
  $('#ly-x-save').addEventListener('click', () => {
    const underlayData = underlay.exportData();
    const data = snapshot();
    const json = underlayData ? JSON.stringify({ ...data, underlayData }) : JSON.stringify(data, null, 1);
    download(`pv-layout-${stamp()}.json`, json, 'application/json');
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
    if (BASEMAPS[state.basemap].cors) for (const tl of map.visibleTiles()) { try { c.drawImage(tl.img, tl.x, tl.y, tl.size + 0.5, tl.size + 0.5); } catch { /* skip */ } }
    app.drawOverlay(c, map, true);
    // scale bar + north arrow
    const sc = app.niceScale(map.metresPerPixel(), 140);
    const sx = W - sc.px - 24, sy = H - 26;
    c.strokeStyle = '#fff'; c.lineWidth = 2; c.beginPath(); c.moveTo(sx, sy - 4); c.lineTo(sx, sy); c.lineTo(sx + sc.px, sy); c.lineTo(sx + sc.px, sy - 4); c.stroke();
    app.label(c, sc.m >= 1000 ? `${F.plain.format(sc.m / 1000)} km` : `${F.plain.format(sc.m)} m`, sx + sc.px / 2, sy - 11);
    c.fillStyle = '#fff'; c.beginPath(); c.moveTo(W - 34, 16); c.lineTo(W - 26, 38); c.lineTo(W - 34, 33); c.lineTo(W - 42, 38); c.closePath(); c.fill();
    app.label(c, 'N', W - 34, 50, { bold: true });
    c.font = '500 10px system-ui, sans-serif'; c.fillStyle = 'rgba(255,255,255,.75)'; c.textAlign = 'right';
    c.fillText(BASEMAPS[state.basemap].cors ? BASEMAPS[state.basemap].attribution : '', W - 10, H - 6);
    cv.toBlob((b) => { if (b) download(`pv-layout-${stamp()}.png`, b, 'image/png'); }, 'image/png');
  });

  return { stamp, refreshSingleLineExport, invalidateSingleLineExport };
}
