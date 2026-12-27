import { continuousRows } from './cable-router.js?v=__BUILD__';
import { availableStringIds, manualModuleKey } from './manual-electrical.js?v=__BUILD__';
import { placePattern, sameShape, stringEnds, stringPattern } from './string-picks.js?v=__BUILD__';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const single = (table) => ({ ...table, members: [table.id], refs: table.modules.map((_, slot) => ({ tableId: table.id, slot })) });

export function joinRows(tables) {
  if (!tables.length) return [];
  const [a, b] = tables[0].corners, len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const d = [(b[0] - a[0]) / len, (b[1] - a[1]) / len], n = [-d[1], d[0]];
  const { of } = continuousRows(tables.map(({ id, corners }) => {
    const us = corners.map((p) => dot(p, d)), vs = corners.map((p) => dot(p, n));
    return { id, u0: Math.min(...us), u1: Math.max(...us), v0: Math.min(...vs), v1: Math.max(...vs) };
  }));
  const rows = new Map();
  for (const table of tables) {
    const row = of.get(table.id);
    if (!rows.has(row)) rows.set(row, []);
    rows.get(row).push(single(table));
  }
  return [...rows].map(([{ u0, u1, v0, v1 }, parts]) => ({
    id: parts[0].id, members: parts.map(({ id }) => id), refs: parts.flatMap(({ refs }) => refs), modules: parts.flatMap(({ modules }) => modules),
    corners: [[u0, v0], [u1, v0], [u1, v1], [u0, v1]].map(([u, v]) => [u * d[0] + v * n[0], u * d[1] + v * n[1]]),
  }));
}

export function createStringTool(app, { live, rules, size, findModule }) {
  const { state } = app;
  let seen = null, grouped = null;
  function known(kind) {
    const { layout } = app, stamp = [layout, layout.manualAssignments, state.removed.size];
    if (!seen || stamp.some((value, i) => value !== seen.stamp[i])) seen = { stamp, ends: new Map(), placed: new Map() };
    return seen[kind];
  }
  function groups() {
    const { tables } = app.layout.result;
    if (grouped?.tables !== tables) {
      const list = app.layout.params?.tableMode === 'row' ? joinRows(tables) : tables.map(single);
      const of = new Map(list.flatMap((group) => group.members.map((id) => [id, group.id])));
      grouped = { tables, of, byId: new Map(list.map((group) => [group.id, group])), places: new Map() };
    }
    return grouped;
  }
  const groupOf = (id) => (live() ? groups().of.get(id) : undefined);
  const groupBy = (id) => (live() ? groups().byId.get(id) : undefined);
  function placeOf(group, { tableId, slot }) {
    const { places } = groups();
    if (!places.has(group.id)) places.set(group.id, new Map(group.refs.map((ref, i) => [`${ref.tableId}|${ref.slot}`, i])));
    return places.get(group.id).get(`${tableId}|${slot}`);
  }
  function rulesOf(group) {
    const { live: there, free } = rules(), on = (test) => (_, i) => test(group.refs[i].tableId, group.refs[i].slot);
    return { table: group, live: on(there), free: on(free) };
  }

  function endsFrom({ tableId, slot }) {
    const group = groupBy(groupOf(tableId)), count = size();
    if (!group) return [];
    const ends = known('ends'), key = `${tableId}|${slot}|${count}`;
    if (!ends.has(key)) {
      ends.set(key, stringEnds({ ...rulesOf(group), size: count, start: placeOf(group, { tableId, slot }) })
        .map((end) => ({ wiring: end.wiring, ref: group.refs[end.slot], refs: end.slots.map((i) => group.refs[i]) })));
    }
    return ends.get(key);
  }
  const taken = (module) => Boolean(app.layout.manualAssignments?.has(module.key));
  const startError = (module) => (taken(module) ? 'taken' : endsFrom(module.ref).length ? null : 'room');
  const endAt = (from, module) => (module && endsFrom(from).find(({ ref }) => ref.tableId === module.ref.tableId && ref.slot === module.ref.slot)) || null;
  const stringOf = (refs, reversed, id) => ({
    id, modules: refs.map(({ tableId, slot }) => findModule(tableId, slot).ref), inverter: null, reversed,
  });

  function sourceOf(strings) {
    const first = strings[0]?.modules[0]?.tableId, group = first == null ? null : groupBy(groupOf(first));
    if (!group || !strings.every(({ modules }) => modules.every((ref) => groupOf(ref.tableId) === group.id && app.layout.moduleByRef.get(manualModuleKey(ref))))) return null;
    const pattern = stringPattern(strings.map(({ modules, reversed }) => ({
      reversed, modules: modules.map((ref) => ({ tableId: group.id, slot: placeOf(group, ref) })),
    })), group);
    return pattern && { group: group.id, pattern, key: JSON.stringify(pattern), strings: new Set(strings.map(({ id }) => id)) };
  }
  function placement({ group: from, pattern, key }, id) {
    const group = groupBy(groupOf(id));
    if (!group || group.id === from) return null;
    const placed = known('placed');
    if (!placed.has(key)) placed.set(key, new Map());
    const byGroup = placed.get(key);
    if (!byGroup.has(group.id)) {
      byGroup.set(group.id, placePattern({ pattern, ...rulesOf(group) })?.map(({ slots, reversed }) => ({ reversed, refs: slots.map((i) => group.refs[i]) })) || null);
    }
    return byGroup.get(group.id);
  }
  const eligible = (source) => (live() ? [...groups().byId.keys()].filter((id) => placement(source, id)) : []);
  const membersOf = (ids) => new Set(ids.flatMap((id) => groupBy(id)?.members || []));
  function similar(source) {
    const from = groupBy(source.group);
    return from ? eligible(source).filter((id) => sameShape(from, groupBy(id))) : [];
  }
  function copies(source, ids, strings) {
    const next = availableStringIds(new Set(strings.map(({ id }) => id)));
    return ids.flatMap((id) => (placement(source, id) || []).map(({ refs, reversed }) => stringOf(refs, reversed, next.next().value)));
  }

  return { endsFrom, startError, endAt, stringOf, sourceOf, placement, groupOf, membersOf, eligible, similar, copies };
}
