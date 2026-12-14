import { describe, it, expect } from "vitest";
import { DEFAULT_INTERVENTION_PROTOCOL as DEFAULT } from "../../../lib/research/interventionProtocol";
import { runIntervention } from "../../../lib/research/interventionRunner";

describe("paired fixed-policy intervention runner", () => {
  const protocol = { ...DEFAULT, horizon: 5, seeds: [11] };
  it("replays exactly with all resource transitions independently audited", async () => {
    const first = await runIntervention(protocol, 11, "defector", "mild", "bounded");
    expect(await runIntervention(protocol, 11, "defector", "mild", "bounded")).toEqual(first);
    expect(first.auditedTransitions).toBe(first.initialResources.length * 5);
    expect(first.resources.flat().every(row => row[2] <= row[3] + 1e-8)).toBe(true);
  });
  it("preserves the unmodified trajectory when a fixed cap never binds", async () => {
    const p = { ...protocol, fixedQuotaFraction: 2 };
    const baseline = await runIntervention(p, 11, "cooperative", "mild", "none");
    const capped = await runIntervention(p, 11, "cooperative", "mild", "fixed");
    expect(capped.resources).toEqual(baseline.resources);
    expect(capped.populations).toEqual(baseline.populations);
    await expect(runIntervention(p, 12, "cooperative", "mild", "none")).rejects.toThrow();
  });
});
