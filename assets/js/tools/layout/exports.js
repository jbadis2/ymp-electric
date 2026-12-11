/**
 * PV Layout — downloads: DXF, KML, project JSON, PNG and the cable report (Excel).
 */
import { BASEMAPS } from './map.js?v=__BUILD__';
import { buildLayoutDXF, buildLayoutKML } from './export.js?v=__BUILD__';
import { cableReportXlsx } from './cable-report.js?v=__BUILD__';
import { XLSX_MIME } from './xlsx.js?v=__BUILD__';
import { summary, tableBreakdown, tableGeom } from './fill.js?v=__BUILD__';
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
    if (!app.electricalSolution?.dc.length && !app.electricalSolution?.ac.length) return;
    const live = app.layout ? summary(app.layout.result, app.layout.params, state.removed) : null;
    const xlsx = cableReportXlsx(app.electricalSolution, {
      name: state.project?.name?.trim(), modules: live?.modules, kwp: live?.kwp,
      wp: app.layout?.params.wp,
    });
    download(`pv-cables-${stamp()}.xlsx`, xlsx, XLSX_MIME);
  });

  /** Live modules for DXF, including the default layer for unassigned panels. */
  function dxfModules() {
    const live = liveModules();
    if (!app.layout?.inverterGroups) return { modules: live.map((md) => toLL(md.corners)) };
    const corners = new Map(live.map((md) => [md.key, md.corners]));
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
      add('ly.p.model', pr.model);
      // "tables × modules per table", three sizes per row so the block stays narrow
      const sizes = p.tableMode === 'row' ? [] : s.tableSizes;
      const parts = [];
      for (let i = 0; i < sizes.length; i += 3) parts.push(tableBreakdown(sizes.slice(i, i + 3), fmt));
      add('ly.x.layout', `${p.stack}${p.orient} · ${parts[0] ?? (p.tableMode === 'row' ? t('ly.rows') : '—')}${parts.length > 1 ? ' +' : ''}`);
      parts.slice(1).forEach((part, i) => add('', `${part}${i < parts.length - 2 ? ' +' : ''}`));
      add('ly.p.tiltaz', `${F.plain.format(p.tilt)}° / ${F.plain.format(p.azimuth)}°`);
      add('ly.p.pitchgap', `${app.fmtLen(p.pitch)} / ${app.fmtLen(Math.max(0, p.pitch - g.a))}`);
      add('ly.m.gcr', `${F.pct.format((g.D / p.pitch) * 100)}%`);
    }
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
      electrical: app.electricalDrawing, cableOverview: true, info: dxfInfo(), labels: { outlet: t('ly.el.outlet') },
    });
    download(`pv-layout-${stamp()}.dxf`, dxf, 'application/dxf');
  });
  $('#ly-x-kml').addEventListener('click', () => {
    if (!state.sites.length) { toast(t('ly.err.export')); return; }
    const kml = buildLayoutKML({
      title: t('ly.x.title'), lines: app.summaryLines(), sites: state.sites, zones: state.zones,
      roads: state.roads, origin: state.origin,
      modules: liveModules().map((md) => toLL(md.corners)),
      names: {
        site: (n) => t('ly.site.n', { n }), zone: (n) => t('ly.zone.n', { n }), modules: t('ly.x.modules'),
        road: (n) => t('ly.x.roadName', { n }), roadMargin: (n) => t('ly.x.roadMarginName', { n }),
      },
    });
    download(`pv-layout-${stamp()}.kml`, kml, 'application/vnd.google-earth.kml+xml');
  });
  $('#ly-x-save').addEventListener('click', () => {
    const underlayData = underlay.exportData(2e6);   // the DXF drawing travels with the project when small
    download(`pv-layout-${stamp()}.json`, JSON.stringify(underlayData ? { ...snapshot(), underlayData } : snapshot(), null, 1), 'application/json');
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

  return { stamp };
}
