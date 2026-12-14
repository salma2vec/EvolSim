import type { PhysicalDraw, ResourceState } from "../sim/types";

export interface ResourceTransition {
  before: ResourceState;
  after: ResourceState;
  nominalHarvest: number;
  draw: PhysicalDraw;
}

/** Separate arithmetic from updateResources; verifies the declared scalar model. */
export function auditResourceTransition(entry: ResourceTransition) {
  const fail = (reason: string) => ({ valid: false as const, reason });
  try {
    const { before, after, nominalHarvest: harvest, draw } = entry;
    const { capacityK: k, regenRate: g, collapseThreshold: threshold } = before.def;
    if (![k, g, threshold, before.amount, after.amount, harvest, draw.harvestFactor, draw.shock].every(Number.isFinite) ||
        k <= 0 || g < 0 || g > 1 || threshold < 0 || threshold > k || before.amount < 0 || before.amount > 1.1 * k ||
        after.amount < 0 || after.amount > 1.1 * k ||
        harvest < 0 || harvest > before.amount + 1e-10 * Math.max(k, 1) || draw.harvestFactor < 0 ||
        typeof before.collapsed !== "boolean" || typeof after.collapsed !== "boolean") return fail("invalid transition domain");
    if (JSON.stringify(before.def) !== JSON.stringify(after.def)) return fail("resource definition changed");
    const growth = before.collapsed ? 0 : g * before.amount * (1 - before.amount / k);
    const depletion = harvest * (before.collapsed ? 1 : draw.harvestFactor);
    const shock = before.collapsed ? 0 : draw.shock;
    const raw = before.amount + growth - depletion + shock;
    const expected = before.collapsed ? Math.max(0, raw) : Math.min(1.1 * k, Math.max(0, raw));
    const collapsed = before.collapsed || expected < threshold;
    const residual = after.amount - expected;
    if (Math.abs(residual) > 1e-10 * Math.max(k, 1) || after.collapsed !== collapsed) return fail("resource balance or irreversible collapse differs");
    return { valid: true as const, growth, nominalHarvest: harvest, physicalDepletion: depletion,
      executionGap: depletion - harvest, appliedShock: shock, clipping: expected - raw, residual,
      scope: "declared scalar transition; nominal credited harvest differs from physical depletion under execution noise" };
  } catch { return fail("malformed transition"); }
}

export function auditResourceBatch(before: ResourceState[], after: ResourceState[], harvest: Record<string, number>, draws: Record<string, PhysicalDraw>) {
  if (before.length !== after.length || new Set(before.map(r => r.def.id)).size !== before.length ||
      new Set(after.map(r => r.def.id)).size !== after.length) return { valid: false, reason: "resource set differs", entries: [] };
  const entries = before.map(resource => auditResourceTransition({ before: resource,
    after: after.find(r => r.def.id === resource.def.id)!, nominalHarvest: harvest[resource.def.id] ?? 0,
    draw: draws[resource.def.id] }));
  return { valid: entries.every(e => e.valid), entries };
}
