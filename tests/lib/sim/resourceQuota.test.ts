import { describe, it, expect } from "vitest";
import { resourceQuota, applyResourceQuotas } from "../../../lib/research/resourceQuota";
import type { ResourceState } from "../../../lib/sim/types";
const resource = (stock: number): ResourceState => ({ def: { id: "r", name: "r", capacityK: 100,
  regenRate: 0.2, collapseThreshold: 10, valuePerUnit: 1 }, amount: stock, collapsed: false });

describe("bounded-disturbance resource caps", () => {
  it("keeps every bounded corner above the declared floor", () => {
    const envelope = { harvestBound: 0.2, shockBound: 5, margin: 2 };
    for (const stock of [20, 40, 60, 90, 110]) {
      const q = resourceQuota(resource(stock), envelope);
      expect(q.certified).toBe(true);
      for (const factor of [0, 0.8, 1.2]) for (const shock of [-5, 0, 5]) {
        expect(stock + q.growth - factor * q.cap + shock).toBeGreaterThanOrEqual(12);
      }
    }
  });
  it("reports unavoidable shocks and preserves proportional allocation", () => {
    expect(resourceQuota(resource(10), { harvestBound: 0, shockBound: 5, margin: 1 })).toMatchObject({ cap: 0, certified: false, reason: "unavoidable_in_envelope" });
    const requests = { a: { r: 40 }, b: { r: 20 } };
    const result = applyResourceQuotas([resource(50)], requests, { r: { harvestBound: 0.1, shockBound: 10, margin: 2 } });
    expect(result.allocation.a.r / result.allocation.b.r).toBeCloseTo(2, 12);
    expect(requests.a.r).toBe(40);
    expect(result.decisions[0].withheld).toBeGreaterThan(0);
    expect(() => resourceQuota(resource(50), { harvestBound: -1, shockBound: 0, margin: 0 })).toThrow();
  });
});
