import { describe, it, expect } from "vitest";
import { pairedEstimate, summarizeInterventions } from "../../../lib/research/interventionStatistics";
import { DEFAULT_INTERVENTION_PROTOCOL as DEFAULT, ARMS } from "../../../lib/research/interventionProtocol";
import { runIntervention, type InterventionRun } from "../../../lib/research/interventionRunner";

describe("seed-block intervention estimates", () => {
  it("preserves pairing and reports unavailable one-seed uncertainty", () => {
    expect(pairedEstimate([1, 100, 1000], [3, 102, 1002])).toMatchObject({ difference: 2, bootstrap95: [2, 2], pairedVariance: 0 });
    expect(pairedEstimate([1], [2]).bootstrap95).toBeNull();
    expect(() => pairedEstimate([1, 2], [1])).toThrow();
  });
  it("requires every declared arm and retains withheld-harvest accounting", async () => {
    const protocol = { ...DEFAULT, horizon: 4, seeds: [11, 23], policies: ["defector" as const], scenarios: [DEFAULT.scenarios[0]] };
    const runs: InterventionRun[] = [];
    for (const seed of protocol.seeds) for (const arm of ARMS) runs.push(await runIntervention(protocol, seed, "defector", "mild", arm));
    const result = summarizeInterventions(protocol, runs);
    expect(result.runs).toBe(6); expect(result.conditionalViolations).toBe(0);
    expect(result.groups[0].byArm.find(r => r.arm === "fixed")!.means.withheld).toBeGreaterThan(0);
    expect(() => summarizeInterventions(protocol, runs.slice(1))).toThrow();
  });
});
