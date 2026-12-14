import type { PhysicalDraw, ResourceState, WorldState } from "./types";

export type Allocation = Record<string, Record<string, number>>;
export interface ResourceEpochRecord {
  step: number;
  before: ResourceState[];
  after: ResourceState[];
  allocated: Allocation;
  executed: Allocation;
  totalHarvest: Record<string, number>;
  draws?: Record<string, PhysicalDraw>;
}
export interface EpochExperiment {
  physicalDraws?: Record<string, PhysicalDraw>;
  transformHarvest?: (allocated: Allocation, world: WorldState) => Allocation;
  onResources?: (record: ResourceEpochRecord) => void;
}

/** A central experiment may only reduce already-resolved, accessible harvests. */
export function checkReducedAllocation(before: Allocation, proposed: Allocation): Allocation {
  if (!proposed || typeof proposed !== "object" || Array.isArray(proposed) ||
      JSON.stringify(Object.keys(before).sort()) !== JSON.stringify(Object.keys(proposed).sort())) throw new Error("intervention changed the species set");
  for (const [id, requests] of Object.entries(before)) {
    const next = proposed[id];
    if (!next || typeof next !== "object" || Array.isArray(next) ||
        JSON.stringify(Object.keys(requests).sort()) !== JSON.stringify(Object.keys(next).sort())) throw new Error("intervention changed the resource set");
    for (const [resourceId, amount] of Object.entries(next)) {
      if (!Number.isFinite(amount) || amount < 0 || amount > requests[resourceId]) throw new Error("intervention increased or invalidated harvest");
    }
  }
  return structuredClone(proposed);
}
