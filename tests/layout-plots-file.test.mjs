import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePlots, plotsUnderlay, replacePlots } from '../assets/js/tools/layout/plots-file.js';
import { parseUnderlay } from '../assets/js/tools/layout/dxf-import.js';
import { GRIDS } from '../assets/js/tools/layout/systems.js';

const A = [[23.5, 38.1], [23.51, 38.1], [23.51, 38.11], [23.5, 38.11]], B = A.map(([x, y]) => [x + 0.02, y]);
const H = [[23.503, 38.103], [23.503, 38.106], [23.506, 38.106]];
const shut = (r) => [...r, r[0]];
const text = (r) => shut(r).map((p) => `${p.join(',')},0`).join('\n ');
const ringTag = (r) => `<LinearRing><coordinates>${text(r)}</coordinates></LinearRing>`;
const polygon = (r, ...holes) => `<Polygon>${holes.map((h) => `<innerBoundaryIs>${ringTag(h)}</innerBoundaryIs>`).join('')}<outerBoundaryIs>${ringTag(r)}</outerBoundaryIs></Polygon>`;
const placemark = (body, style = '') => `<Placemark>${style && `<styleUrl>${style}</styleUrl>`}${body}</Placemark>`;
const kml = (body) => `<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document>${body}</Document></kml>`;
const plots = (source) => { const r = parsePlots(typeof source === 'string' ? source : JSON.stringify(source)); return r.error || r.plots.map((p) => [p.outer, p.holes]); };
const feature = (geometry) => ({ type: 'Feature', properties: {}, geometry });

test('KML: every polygon with its holes, in a MultiGeometry and with namespace prefixes', () => {
  const both = kml(placemark(`<MultiGeometry>${polygon(A, H)}${polygon(B)}</MultiGeometry>`));
  assert.deepEqual(plots(both), [[A, [H]], [B, []]]);
  assert.deepEqual(plots(both.replace(/<(\/?)(?=[A-Za-z])/g, '<$1kml:')), [[A, [H]], [B, []]]);
  assert.deepEqual(plots(kml(`<!-- ${polygon(B)} -->${placemark(polygon(A))}`)), [[A, []]]);
});

test('KML: a closed line is a plot only without polygons, an open one never', () => {
  const line = (r) => `<LineString><coordinates>${r.map((p) => p.join(',')).join(' ')}</coordinates></LineString>`;
  assert.deepEqual(plots(kml(placemark(line(shut(A))))), [[A, []]]);
  assert.equal(plots(kml(placemark(line(A)))), 'open');
  const mixed = parsePlots(kml(placemark(polygon(A)) + placemark(line(shut(B)))));
  assert.equal(mixed.plots.length, 1);
  assert.equal(mixed.open, 1);
});

test('KML: a file without its end, bad coordinates and no polygon are not passed over', () => {
  const whole = kml(placemark(polygon(A)) + placemark(polygon(B)));
  assert.equal(plots(whole.slice(0, -60)), 'cut');
  assert.equal(plots(kml(placemark('<Point><coordinates>23.5,38.1</coordinates></Point>'))), 'none');
  const bad = parsePlots(whole.replace('23.53,38.11', '23.5x,38.11'));
  assert.deepEqual([bad.plots.length, bad.broken], [1, 1]);
});

test("the app's own KML gives its plots and zones, not the modules and the roads", () => {
  const styles = ['site', 'pv', 'zone'].map((id) => `<Style id="${id}"></Style>`).join('');
  const own = parsePlots(kml(styles + placemark(polygon(A), '#site') + placemark(polygon(H), '#zone') + placemark(polygon(B), '#pv').repeat(300)));
  assert.deepEqual(own.plots.map((p) => p.outer), [A]);
  assert.deepEqual(own.zones, [H]);
});

test('GeoJSON: every geometry type, with holes', () => {
  const pa = { type: 'Polygon', coordinates: [shut(A), shut(H)] }, pb = { type: 'Polygon', coordinates: [shut(B)] };
  const want = [[A, [H]], [B, []]];
  assert.deepEqual(plots({ type: 'FeatureCollection', features: [feature(pa), feature(pb)] }), want);
  assert.deepEqual(plots(feature({ type: 'MultiPolygon', coordinates: [pa.coordinates, pb.coordinates] })), want);
  assert.deepEqual(plots({ type: 'GeometryCollection', geometries: [pa, pb] }), want);
  assert.equal(plots(feature({ type: 'LineString', coordinates: A })), 'open');
  assert.equal(plots(JSON.stringify(feature(pa)).slice(0, -9)), 'cut');
});

test('GeoJSON: the system from `crs` or the numbers, latitude first, and no absurd plot', () => {
  const close = (r, want) => r.forEach(([x, y], i) => assert.ok(Math.abs(x - want[i][0]) < 1e-9 && Math.abs(y - want[i][1]) < 1e-9, `${x} ${y}`));
  for (const [sys, epsg] of [['utm34', 32634], ['utm35', 32635], ['egsa', 2100], ['merc', 3857]]) {
    const r = parsePlots(JSON.stringify({ crs: { type: 'name', properties: { name: `urn:ogc:def:crs:EPSG::${epsg}` } }, ...feature({ type: 'Polygon', coordinates: [A.map((p) => GRIDS[sys].fromWgs(...p))] }) }));
    assert.deepEqual([r.sys, r.by], [sys, 'file']);
    close(r.plots[0].outer, A);
  }
  for (const [sys, by] of [['egsa', 'assumed'], ['tm07', 'numbers'], ['merc', 'numbers']]) {
    const r = parsePlots(JSON.stringify(feature({ type: 'Polygon', coordinates: [A.map((p) => GRIDS[sys].fromWgs(...p))] })));
    assert.deepEqual([r.sys, r.by], [sys, by]);
    close(r.plots[0].outer, A);
  }
  const turned = parsePlots(JSON.stringify(feature({ type: 'Polygon', coordinates: [A.map(([x, y]) => [y, x])] })));
  assert.equal(turned.turned, true);
  assert.deepEqual(turned.plots[0].outer, A);
  assert.equal(plots(feature({ type: 'Polygon', coordinates: [[[1e9, 5], [2e9, 5], [2e9, 9]]] })), 'place');
  assert.deepEqual(parsePlots(JSON.stringify({ crs: { properties: { name: 'EPSG:27700' } }, ...feature({ type: 'Polygon', coordinates: [A] }) })), { error: 'crs', crs: 'EPSG:27700' });
});

test('plots read again in another system, and many of them as a drawing', () => {
  const E = [[397100, 4335100], [397200, 4335100], [397200, 4335200]], as = (sys) => E.map((p) => GRIDS[sys].toWgs(...p));
  replacePlots(as('egsa'), 'egsa', 'utm34').forEach(([x, y], i) => { const [u, v] = as('utm34')[i]; assert.ok(Math.abs(x - u) < 1e-10 && Math.abs(y - v) < 1e-10); });
  const u = parseUnderlay(plotsUnderlay(parsePlots(kml(`<Folder><name>Α &amp; Β</name>${placemark(polygon(A, H))}</Folder>${placemark(polygon(B))}`)), 'a.kml'));
  assert.deepEqual(u.layers.map((l) => l.name), ['Α & Β', '0']);
  assert.deepEqual(u.lines.map(([l, closed, ll]) => [l, closed, ll]), [[0, 1, A.flat()], [0, 1, H.flat()], [1, 1, B.map(([x, y]) => [Math.round(x * 1e11) / 1e11, y]).flat()]]);
});
