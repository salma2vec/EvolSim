import { describe, it, expect } from "vitest";
import { createWorldFromPreset } from "../../../lib/sim/presets";
import { stepWorld } from "../../../lib/sim/gameLoop";
import { generateBaselineDecision } from "../../../lib/sim/baselineAgents";
import { checkReducedAllocation, type ResourceEpochRecord, type Allocation } from "../../../lib/sim/experimentHooks";
import { auditResourceBatch } from "../../../lib/research/resourceAudit";

describe("central harvest interventions", () => {
  it("rejects added agents, resources and increased withdrawals", () => {
    const before = { a: { r: 5 } };
    const badAllocations: Allocation[] = [{ a: { r: 6 } }, { a: { r: -1 } }, { a: { x: 1 } }, { b: { r: 1 } }];
    for (const bad of badAllocations) {
      expect(() => checkReducedAllocation(before, bad)).toThrow();
    }
    expect(checkReducedAllocation(before, { a: { r: 0 } })).toEqual({ a: { r: 0 } });
  });
  it("uses reduced harvest consistently in events, dynamics and audit records", async () => {
    const { world, config } = createWorldFromPreset("two_species_simple_lake", {}, 11,
      { useBaselineAgents: true, useEpistemicOrders: false, useTreaties: false });
    const draws = Object.fromEntries(world.resources.map(r => [r.def.id, { harvestFactor: 1, shock: 0 }]));
    let record: ResourceEpochRecord | undefined;
    const result = await stepWorld(world, config, async observations => observations.map(o => generateBaselineDecision(o, "defector", world.resources)), [world], {
      physicalDraws: draws,
      transformHarvest: allocated => Object.fromEntries(Object.entries(allocated).map(([id, values]) => [id, Object.fromEntries(Object.keys(values).map(r => [r, 0]))])),
      onResources: value => { record = value; },
    });
    expect(record).toBeDefined();
    expect(Object.values(record!.totalHarvest).every(x => x === 0)).toBe(true);
    expect(result.events.filter(e => e.type === "HARVEST").every(e => e.data?.harvestAmount === 0)).toBe(true);
    expect(auditResourceBatch(record!.before, record!.after, record!.totalHarvest, record!.draws!).valid).toBe(true);
  });
});
