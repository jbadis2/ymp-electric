/**
 * PV Layout — the rules of selection on the map, without DOM or drawing.
 * A selection is { kind, ids: Set } or null: one kind of object at a time.
 * Kinds: strings, cable (route keys), inverter, outlet, substation, trench, storage, tables, zone, site, road, corner.
 */

const MANY = new Set(['strings', 'cable', 'tables']);   // kinds that hold several objects

/** Ctrl, Cmd and Shift all mean "add to the selection". */
export const isAdd = (e) => Boolean(e && (e.ctrlKey || e.metaKey || e.shiftKey));

/** A finger has no Ctrl: once something of a kind is selected, a tap on another of that kind adds it. */
export const tapAdds = (current, hit) => Boolean(current && hit && hit.kind === current.kind && MANY.has(hit.kind));

const some = (kind, ids) => (ids.size ? { kind, ids } : null);

/**
 * The selection after a click. A plain click selects what was hit, or nothing.
 * With `add` the hit joins or leaves the selection; an object of another kind,
 * or empty ground, leaves it as it is.
 */
export function afterClick(current, hit, add) {
  if (!add || !current) return hit;
  if (!hit || hit.kind !== current.kind || !MANY.has(hit.kind)) return current;
  const ids = new Set(current.ids), all = [...hit.ids].every((id) => ids.has(id));
  for (const id of hit.ids) if (all) ids.delete(id); else ids.add(id);
  return some(hit.kind, ids);
}

/**
 * The selection after a box over `strings`, `tables` and `inverters` (ids):
 * the strings it touches, else the tables, else an inverter, else an item of the storage. With `add` it adds
 * objects of the selected kind only.
 */
export function afterBox(current, { strings = [], tables = [], inverters = [], storage = [] }, add) {
  if (add && current) {
    const found = { strings, tables }[current.kind];
    return found ? some(current.kind, new Set([...current.ids, ...found])) : current;
  }
  return some('strings', new Set(strings)) || some('tables', new Set(tables)) || some('inverter', new Set(inverters.slice(0, 1)))
    || some('storage', new Set(storage.slice(0, 1)));
}

/**
 * The strings a new inverter takes from the selected ones: the free ones. Strings
 * of other inverters only when nothing but such strings is selected.
 */
export function stringsForInverter(strings, selected) {
  const picked = strings.filter(({ id }) => selected.has(id));
  const free = picked.filter(({ inverter }) => inverter == null);
  const take = free.length ? free : picked;
  return { take: new Set(take.map(({ id }) => id)), left: picked.length - take.length };
}

/** Is there a table that holds fewer panels than a string, with a panel still free? */
export function hasSmallTables(tables, size, { live, free }) {
  return tables.some(({ id, modules }) => {
    let count = 0, open = false;
    modules.forEach((_, slot) => { if (live(id, slot)) { count++; open ||= free(id, slot); } });
    return open && count < size;
  });
}

/** Strings whose every panel is on one of the given tables: they go when the tables go. */
export function stringsOnTables(strings, tableIds) {
  const gone = new Set(tableIds);
  return new Set(strings.filter(({ modules }) => modules.every(({ tableId }) => gone.has(tableId))).map(({ id }) => id));
}

/** [[kind, count]] of what a deletion takes, largest things first; the empty kinds left out. `objects`: site equipment, type → count. */
export function countDeleted({ inverters = 0, strings = 0, cables = 0, trenches = 0, outlets = 0, tables = 0, panels = 0, zones = 0, sites = 0, roads = 0, substations = 0, containers = 0, cabinets = 0, pcs = 0, objects = {} }) {
  return Object.entries({ site: sites, zone: zones, road: roads, substation: substations, container: containers, cabinet: cabinets, pcs, ...objects, inverter: inverters, outlet: outlets, string: strings, cable: cables, trench: trenches, table: tables, panel: panels })
    .filter(([, n]) => n > 0);
}
