/** Portable electrical plan shared by PV Sizing and PV Layout. */
import { LIMITS } from './layout/fill.js?v=__BUILD__';

export const MAX_PLAN_INVERTERS = 10_000;
export const MAX_PLAN_MODULES = 1_000_000;
export const { min: MIN_PLAN_MODULE_WP, max: MAX_PLAN_MODULE_WP } = LIMITS.wp;

const FORMAT = 'pv-inverter-plan';
const VERSION = 1;
const PALETTE = ['#3878dc', '#dc4d58', '#31aa66', '#efc947', '#9966d8', '#339eb4', '#d4539b', '#8d9d36'];

/** Validate an imported JSON object and retain only the versioned format's fields. */
export function parseInverterPlan(value) {
  if (value?.ymp !== FORMAT || value.v !== VERSION) return null;
  const { moduleWp, inverters } = value;
  if (!Number.isFinite(moduleWp) || moduleWp < MIN_PLAN_MODULE_WP || moduleWp > MAX_PLAN_MODULE_WP) return null;
  if (!Array.isArray(inverters) || !inverters.length || inverters.length > MAX_PLAN_INVERTERS) return null;

  const normalized = [];
  let panels = 0;
  for (const inverter of inverters) {
    const strings = inverter?.strings;
    if (!Array.isArray(strings) || !strings.length || strings.length > MAX_PLAN_MODULES - panels) return null;
    for (const count of strings) {
      if (!Number.isSafeInteger(count) || count < 1 || count > MAX_PLAN_MODULES - panels) return null;
      panels += count;
    }
    normalized.push({ strings: [...strings] });
  }
  return { ymp: FORMAT, v: VERSION, moduleWp, inverters: normalized };
}

export function inverterPlanPanelCount(plan) {
  let count = 0;
  for (const { strings } of plan.inverters) {
    for (const panels of strings) count += panels;
  }
  return count;
}

/**
 * Assign a validated plan in the fill engine's existing site, row, table and
 * module order. Retain the panels that fit, even when the last string is
 * incomplete. The output reuses the original module keys and coordinates.
 */
export function assignInverterPlan(tables, plan) {
  const target = inverterPlanPanelCount(plan);
  const assignedTables = [];
  const assignments = new Map();
  let placed = 0;
  let inverter = 0, string = 0, inString = 0;
  let assignment = { inverter, string };

  for (const table of tables) {
    if (placed === target) break;
    const count = Math.min(table.modules.length, target - placed);
    if (!count) continue;

    const modules = table.modules.slice(0, count);
    assignedTables.push({ ...table, modules });
    for (const module of modules) {
      assignments.set(module.key, assignment);
      placed++;
      inString++;
      if (inString === plan.inverters[inverter].strings[string]) {
        inString = 0;
        if (++string === plan.inverters[inverter].strings.length) {
          inverter++;
          string = 0;
        }
        assignment = { inverter, string };
      }
    }
  }
  return { tables: assignedTables, assignments, target, placed };
}

/** Retain the electrical assignment of surviving fill modules when table edits change their keys. */
export function assignEditedInverterPlan(baseTables, editedTables, plan) {
  const original = assignInverterPlan(baseTables, plan);
  const fillIds = new Set(baseTables.map(({ id }) => id));
  const originalById = new Map(original.tables.map((table) => [table.id, table.modules]));
  const assignments = new Map();
  const remaining = plan.inverters.map(({ strings }) => [...strings]);

  for (const { id, modules } of editedTables) {
    const source = originalById.get(id);
    if (!source) continue;
    // applyEdits keeps module order even when a move replaces a module key.
    for (let i = 0; i < Math.min(source.length, modules.length); i++) {
      const membership = original.assignments.get(source[i].key);
      assignments.set(modules[i].key, membership);
      remaining[membership.inverter][membership.string]--;
    }
  }

  function* vacantSlots() {
    for (let inverter = 0; inverter < remaining.length; inverter++) {
      for (let string = 0; string < remaining[inverter].length; string++) {
        const membership = { inverter, string };
        for (let n = 0; n < remaining[inverter][string]; n++) yield membership;
      }
    }
  }

  const slots = vacantSlots(), tables = [];
  for (const table of editedTables) {
    const modules = [];
    if (fillIds.has(table.id)) {
      for (const module of table.modules) if (assignments.has(module.key)) modules.push(module);
    } else {
      // Copies only fill vacant slots. The surviving original assignments are already reserved.
      for (const module of table.modules) {
        const slot = slots.next();
        if (slot.done) break;
        assignments.set(module.key, slot.value);
        modules.push(module);
      }
    }
    if (modules.length) tables.push({ ...table, modules });
  }
  return { tables, assignments, target: original.target, placed: assignments.size };
}

export function inverterColor(index) {
  if (index < PALETTE.length) return PALETTE[index];
  // Spread additional consecutive inverter colours around the colour wheel.
  const hue = ((index * 137.507764) % 360).toFixed(2);
  return `hsl(${hue} 62% ${index % 2 ? 55 : 44}%)`;
}
