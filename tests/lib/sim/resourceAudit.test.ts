import { describe, it, expect } from "vitest";
import { updateResources } from "../../../lib/sim/dynamics";
import { auditResourceTransition } from "../../../lib/research/resourceAudit";
import type { ResourceState } from "../../../lib/sim/types";

const resource = (amount: number, collapsed = false): ResourceState => ({
  def: { id: "food", name: "food", capacityK: 100, regenRate: 0.2, collapseThreshold: 10, valuePerUnit: 1 }, amount, collapsed,
});
const planet = { gravity: 1, volatility: 0.1, richness: 1, temperature: 0, metabolicCost: 1, productivity: 1 };

describe("independent resource accounting", () => {
  it("checks clipping, collapse and already-collapsed transitions", () => {
    for (const stock of [0, 10, 35, 100, 110]) for (const collapsed of [false, true]) for (const shock of [-50, 0, 50]) {
      const before = resource(stock, collapsed); const draw = { harvestFactor: 1.2, shock };
      const harvest = stock / 2;
      const after = updateResources([structuredClone(before)], { food: harvest }, planet, {}, 0, { food: draw })[0];
      expect(auditResourceTransition({ before, after, nominalHarvest: harvest, draw }).valid).toBe(true);
      expect(auditResourceTransition({ before, after: { ...after, amount: after.amount + 0.01 }, nominalHarvest: harvest, draw }).valid).toBe(false);
    }
  });
  it("distinguishes credited harvest and physical depletion", () => {
    const before = resource(50); const draw = { harvestFactor: 1.2, shock: 0 };
    const after = updateResources([structuredClone(before)], { food: 10 }, planet, {}, 0, { food: draw })[0];
    expect(auditResourceTransition({ before, after, nominalHarvest: 10, draw })).toMatchObject({ valid: true, nominalHarvest: 10, physicalDepletion: 12, executionGap: 2 });
    expect(auditResourceTransition({ before, after: { ...after, collapsed: true }, nominalHarvest: 10, draw }).valid).toBe(false);
    const empty = resource(0, true);
    expect(auditResourceTransition({ before: empty, after: { ...empty, amount: -1e-12 }, nominalHarvest: 0, draw }).valid).toBe(false);
  });
});
