import type { ResourceState } from "../sim/types";
import { verifyQuotaCap } from "./quotaAnalysis";

export interface DisturbanceEnvelope { harvestBound: number; shockBound: number; margin: number }
export type HarvestAllocation = Record<string, Record<string, number>>;

export function resourceQuota(resource: ResourceState, envelope: DisturbanceEnvelope) {
  const { amount: stock, def } = resource;
  const { capacityK: k, regenRate: g, collapseThreshold: threshold } = def;
  const { harvestBound, shockBound, margin } = envelope;
  if (![stock, k, g, threshold, harvestBound, shockBound, margin].every(Number.isFinite) ||
      k <= 0 || k > 1e12 || stock < 0 || stock > 1.1 * k || g < 0 || g > 1 || threshold < 0 || threshold > k ||
      harvestBound < 0 || shockBound < 0 || margin < 0 || threshold + margin > k) throw new Error("invalid quota domain");
  const growth = resource.collapsed ? 0 : g * stock * (1 - stock / k);
  const headroom = stock + growth - shockBound - threshold - margin;
  // Keep a numerical buffer; this is a floating-point check, not interval arithmetic.
  const cap = resource.collapsed || headroom < 0 ? 0
    : Math.min(stock, Math.max(0, headroom / (1 + harvestBound) - 1e-9 * Math.max(k, 1)));
  const lowerNext = stock + growth - cap * (1 + harvestBound) - shockBound;
  const checked = verifyQuotaCap({ stock, capacity: k, growthRate: g, quota: cap, collapseThreshold: threshold,
    harvestBound, shockBound, margin, collapsed: resource.collapsed });
  if (!checked.valid) throw new Error(checked.reason);
  return { cap, growth, lowerNext, certified: checked.safe, certificateStatus: checked.status,
    reason: resource.collapsed ? "already_collapsed" : headroom < 0 ? "unavoidable_in_envelope" : "bounded_disturbance_cap",
    envelope: { ...envelope } };
}

export function applyResourceQuotas(resources: ResourceState[], allocation: HarvestAllocation,
                                    envelopes: Record<string, DisturbanceEnvelope>) {
  const ids = new Set(resources.map(r => r.def.id));
  if (ids.size !== resources.length) throw new Error("duplicate resource ID");
  for (const requests of Object.values(allocation)) for (const [id, value] of Object.entries(requests)) {
    if (!ids.has(id) || !Number.isFinite(value) || value < 0) throw new Error("invalid allocated harvest");
  }
  const adjusted = structuredClone(allocation);
  const decisions = resources.map(resource => {
    const id = resource.def.id;
    const quota = resourceQuota(resource, envelopes[id]);
    const requested = Object.values(allocation).reduce((sum, requests) => sum + (requests[id] ?? 0), 0);
    const factor = requested > quota.cap ? quota.cap / requested : 1;
    for (const requests of Object.values(adjusted)) if (id in requests) requests[id] *= factor;
    const executed = Object.values(adjusted).reduce((sum, requests) => sum + (requests[id] ?? 0), 0);
    return { resourceId: id, requested, executed, withheld: requested - executed, ...quota };
  });
  return { allocation: adjusted, decisions };
}
