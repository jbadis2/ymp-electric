/**
 * PV Layout — the one selection of the map, whatever tool or side panel is open: what lies
 * under the pointer or in a box, selecting it, clearing it and deleting it. The strings,
 * inverters and cables are kept by the electrical controls, the rest by the app.
 */
import { afterBox, afterClick, isAdd, tapAdds } from './selection-rules.js?v=__BUILD__';

const ELECTRICAL = new Set(['strings', 'cable', 'inverter', 'outlet', 'substation', 'trench']);
const only = (id) => new Set([id]);

export function createSelection(app) {
  const { state, map, scr, hitHandle, moduleAt, tableAt, tablesInBox, liveTable, zoneAt, siteAt } = app;
  const controls = () => app.electricalControls;

  function selected() {
    const electrical = controls().selected();
    if (electrical) return electrical;
    if (app.selection.size && app.layout) return { kind: 'tables', ids: app.selection };
    if (app.selectedVertex) return { kind: 'corner', ids: only(0), vertex: app.selectedVertex };
    const item = app.storageControls?.picked();
    if (item) return { kind: 'storage', ids: only(item.id) };
    if (state.roads[app.selectedRoad]) return { kind: 'road', ids: only(app.selectedRoad) };
    if (state.zones[app.selectedZone]) return { kind: 'zone', ids: only(app.selectedZone) };
    if (state.sites[app.selectedSite]) return { kind: 'site', ids: only(app.selectedSite) };
    return null;
  }

  /** Make `next` the selection; whatever else was selected is let go. */
  function select(next) {
    const kind = next?.kind, id = next ? [...next.ids][0] : null;
    const zone = kind === 'zone' ? id : -1, site = kind === 'site' ? id : -1;
    const lists = zone !== app.selectedZone || site !== app.selectedSite, road = app.pickedRoad();
    app.selectedZone = zone;
    app.selectedSite = site;
    app.selectedStorage = kind === 'storage' ? id : null;
    app.selectedRoad = kind === 'road' ? id : -1;
    app.selectedVertex = kind === 'corner' ? next.vertex : null;
    app.selection = kind === 'tables' ? new Set(next.ids) : new Set();
    controls().setSelection(ELECTRICAL.has(kind) ? next : null);
    if (lists || road !== app.pickedRoad()) app.renderZones();
    app.syncEditUi();
    controls().refresh();
    map.redraw();
  }

  /** A plot is taken by its outline; with no panels in the way, anywhere inside it. */
  function siteUnder(pt) {
    const onEdge = state.sites.findIndex((ring) => ring.some((p, i) => {
      const [ax, ay] = scr(...p), [bx, by] = scr(...ring[(i + 1) % ring.length]);
      const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
      const k = len ? Math.max(0, Math.min(1, ((pt.sx - ax) * dx + (pt.sy - ay) * dy) / len)) : 0;
      return Math.hypot(pt.sx - ax - k * dx, pt.sy - ay - k * dy) < 6;
    }));
    return onEdge >= 0 || app.layout ? onEdge : siteAt(pt);
  }

  /** The object a click selects, top one first; `handles`: the corners are shown, so they count too. */
  function objectAt(pt, handles = false) {
    const equipment = controls().equipmentAt(pt);
    if (equipment) return equipment;
    const item = handles && app.hitOwnHandle(pt)?.kind === 'vertex' ? null : app.storageControls.hit(pt);
    if (item != null) return { kind: 'storage', ids: only(item) };
    const handle = handles && hitHandle(pt);
    if (handle?.kind === 'vertex') return { kind: 'corner', ids: only(0), vertex: { ring: handle.ring, index: handle.index } };
    const module = moduleAt(pt), owner = module && app.layout.manualAssignments?.get(module.key);
    if (owner) return { kind: 'strings', ids: only(owner.string) };
    const line = controls().lineAt(pt);
    if (line) return line;
    const table = tableAt(pt);
    if (table) return { kind: 'tables', ids: only(table) };
    const road = app.roadAt(pt);
    if (road >= 0) return { kind: 'road', ids: only(road) };
    const zone = zoneAt(pt);
    if (zone >= 0) return { kind: 'zone', ids: only(zone) };
    const site = siteUnder(pt);
    return site >= 0 ? { kind: 'site', ids: only(site) } : null;
  }
  function pickAt(pt, handles) {
    const now = selected(), hit = objectAt(pt, handles);
    select(afterClick(now, hit, isAdd(pt.e) || (pt.e?.pointerType === 'touch' && tapAdds(now, hit))));
  }

  /** A box touches what it overlaps, whichever way it was drawn. */
  function pickBox({ x0, y0, x1, y1, add }) {
    const box = { x0: Math.max(x0, x1) + 0.01, x1: Math.min(x0, x1), y0, y1 };
    const found = { strings: controls().stringsIn(box), inverters: controls().invertersIn(box), tables: app.layout ? tablesInBox(box) : [], storage: [...(app.storageControls?.inBox(box) || [])] };
    select(afterBox(selected(), found, add));
  }

  /** Delete exactly what is lit, as one undo step. False when there is nothing to delete. */
  function deleteSelected() {
    const now = selected();
    if (!now) return false;
    const [id] = now.ids;
    if (now.kind === 'tables') app.deleteTables();
    else if (now.kind === 'corner') app.deleteVertex(now.vertex);
    else if (now.kind === 'storage') app.storageControls.deleteSelected();
    else if (now.kind === 'road') app.deleteRoad(id);
    else if (now.kind === 'zone') app.deleteZone(id);
    else if (now.kind === 'site') app.deleteSite(id);
    else controls().deleteSelected();
    return true;
  }

  const allTables = () => ({ kind: 'tables', ids: new Set(app.layout.tq.filter((_, i) => liveTable(i)).map(({ id }) => id)) });

  return { selected, select, objectAt, pickAt, pickBox, deleteSelected, allTables };
}
