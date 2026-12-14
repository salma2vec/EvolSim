import { describe, it, expect } from "vitest";
import { createWorldFromPreset } from "../../../lib/sim/presets";
import { createPhysicalTape, drawsForStep } from "../../../lib/research/physicalTape";
import { updateResources } from "../../../lib/sim/dynamics";

describe("explicit physical tape", () => {
  it("matches existing keyed dynamics and preserves shocks after branch changes", () => {
    const { world, config } = createWorldFromPreset("two_species_simple_lake", {}, 42,
      { useIndependentRandomStreams: true, rngSeed: 42, harvestNoise: 0.08 });
    const tape = createPhysicalTape(world.resources.map(r => r.def.id), 42, 5);
    const draws = drawsForStep(tape, world, config);
    const demand = Object.fromEntries(world.resources.map(r => [r.def.id, 23]));
    const expected = updateResources(structuredClone(world.resources), demand, world.planet, config, 0);
    const actual = updateResources(structuredClone(world.resources), demand, world.planet, config, 0, draws);
    actual.forEach((r, i) => expect(r.amount).toBeCloseTo(expected[i].amount, 10));
    const changed = structuredClone(world); changed.resources[0].collapsed = true;
    expect(drawsForStep(tape, changed, config)).toEqual(draws);
    expect(() => updateResources(world.resources, demand, world.planet, config, 0, {})).toThrow();
  });
  it("rejects ambiguous or invalid tape inputs", () => {
    expect(() => createPhysicalTape(["a", "a"], 1, 3)).toThrow();
    expect(() => createPhysicalTape(["a"], NaN, 3)).toThrow();
    expect(createPhysicalTape(["a"], 2, 3)).toEqual(createPhysicalTape(["a"], 2, 3));
  });
});
