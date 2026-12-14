import { describe, it, expect } from "vitest";
import { freezeProtocol, DEFAULT_INTERVENTION_PROTOCOL as DEFAULT, digest } from "../../../lib/research/interventionProtocol";

describe("frozen intervention protocols", () => {
  it("binds the complete seed, policy, arm and disturbance specification", () => {
    const input = structuredClone(DEFAULT); const frozen = freezeProtocol(input);
    input.seeds[0] = 999; expect(frozen.protocol.seeds[0]).toBe(11);
    expect(Object.isFrozen(frozen.protocol.scenarios[0])).toBe(true);
    expect(frozen.sha256).toEqual(digest(DEFAULT));
    expect(freezeProtocol({ ...DEFAULT, horizon: 79 }).sha256).not.toBe(frozen.sha256);
  });
  it("rejects duplicate seeds, missing negative controls and undeclared fields", () => {
    expect(() => freezeProtocol({ ...DEFAULT, seeds: [11, 11] })).toThrow();
    expect(() => freezeProtocol({ ...DEFAULT, horizon: NaN })).toThrow();
    expect(() => freezeProtocol({ ...DEFAULT, policies: ["live-model" as never] })).toThrow();
    expect(() => freezeProtocol({ ...DEFAULT, extra: true } as never)).toThrow();
    expect(freezeProtocol(DEFAULT).arms).toEqual(["none", "fixed", "bounded"]);
  });
});
