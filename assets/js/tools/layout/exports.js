/**
 * PV Layout — downloads: DXF, KML, project JSON, PNG and the cable CSV.
 */
import { BASEMAPS } from './map.js?v=__BUILD__';
import { buildLayoutDXF, buildLayoutKML } from './export.js?v=__BUILD__';
import { electricalCsv } from './electrical-layout.js?v=__BUILD__';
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
  $('#ly-el-csv').addEventListener('click', () => {
    const excel = {
      headers: t('ly.el.csv.head').split('|'), total: t('ly.el.csv.total'),
      decimal: (1.5).toLocaleString(document.documentElement.lang || undefined).includes(',') ? ',' : '.',
      words: { ok: t('ly.el.csv.ok'), incomplete: t('ly.el.csv.incomplete'), chain: t('ly.el.chain'), leapfrog: 'Leapfrog' },
    };
    excel.sep = excel.decimal === ',' ? ';' : ',';
    download(`pv-cables-${stamp()}.csv`, electricalCsv(app.electricalSolution, excel), 'text/csv;charset=utf-8');
  });

  $('#ly-x-dxf').addEventListener('click', () => {
    if (!state.sites.length) { toast(t('ly.err.export')); return; }
    const mods = liveModules();
    const tables = app.layout ? app.layout.result.tables.filter((tb) => tb.modules.some((md) => !state.removed.has(md.key))).map((tb) => toLL(tb.corners)) : [];
    const dxf = buildLayoutDXF({
      sites: state.sites, zones: state.zones, roads: state.roads, origin: state.origin,
      tables, modules: mods.map((md) => toLL(md.corners)), electrical: app.electricalDrawing, lines: app.summaryLines(),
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
