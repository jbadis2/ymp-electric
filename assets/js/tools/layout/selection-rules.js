const MANY = new Set(['strings', 'cable', 'tables']);

export const isAdd = (e) => Boolean(e && (e.ctrlKey || e.metaKey || e.shiftKey));

export const tapAdds = (current, hit) => Boolean(current && hit && hit.kind === current.kind && MANY.has(hit.kind));

const some = (kind, ids) => (ids.size ? { kind, ids } : null);

export function afterClick(current, hit, add) {
  if (!add || !current) return hit;
  if (!hit || hit.kind !== current.kind || !MANY.has(hit.kind)) return current;
  const ids = new Set(current.ids), all = [...hit.ids].every((id) => ids.has(id));
  for (const id of hit.ids) if (all) ids.delete(id); else ids.add(id);
  return some(hit.kind, ids);
}

export function afterBox(current, { strings = [], tables = [], inverters = [], storage = [] }, add) {
  if (add && current) {
    const found = { strings, tables }[current.kind];
    return found ? some(current.kind, new Set([...current.ids, ...found])) : current;
  }
  return some('strings', new Set(strings)) || some('tables', new Set(tables)) || some('inverter', new Set(inverters.slice(0, 1)))
    || some('storage', new Set(storage.slice(0, 1)));
}

export function hasSmallTables(tables, size, { live, free }) {
  return tables.some(({ id, modules }) => {
    let count = 0, open = false;
    modules.forEach((_, slot) => { if (live(id, slot)) { count++; open ||= free(id, slot); } });
    return open && count < size;
  });
}

export function stringsOnTables(strings, tableIds) {
  const gone = new Set(tableIds);
  return new Set(strings.filter(({ modules }) => modules.every(({ tableId }) => gone.has(tableId))).map(({ id }) => id));
}

export function countDeleted({ inverters = 0, strings = 0, cables = 0, trenches = 0, outlets = 0, tables = 0, panels = 0, zones = 0, sites = 0, roads = 0, substations = 0, containers = 0, cabinets = 0, pcs = 0, objects = {} }) {
  return Object.entries({ site: sites, zone: zones, road: roads, substation: substations, container: containers, cabinet: cabinets, pcs, ...objects, inverter: inverters, outlet: outlets, string: strings, cable: cables, trench: trenches, table: tables, panel: panels })
    .filter(([, n]) => n > 0);
}
