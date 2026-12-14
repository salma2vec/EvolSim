import { getExogenousRNG } from "../sim/random";
import type { PhysicalDraw, SimConfig, WorldState } from "../sim/types";

export interface PhysicalTape {
  version: "physical-tape-v1";
  seed: number;
  resources: string[];
  // Each step has one standardized [harvest, environmental] pair per resource.
  steps: number[][][];
}

export function createPhysicalTape(resourceIds: string[], seed: number, horizon: number): PhysicalTape {
  if (!Number.isSafeInteger(seed) || !Number.isInteger(horizon) || horizon < 1 || horizon > 1000 ||
      !resourceIds.length || resourceIds.length > 64 || new Set(resourceIds).size !== resourceIds.length ||
      resourceIds.some(id => typeof id !== "string" || !id || id.length > 128)) throw new Error("invalid physical tape specification");
  const config = { useIndependentRandomStreams: true, rngSeed: seed };
  return { version: "physical-tape-v1", seed, resources: [...resourceIds],
    steps: Array.from({ length: horizon }, (_, step) => resourceIds.map(id => [
      getExogenousRNG(config, "physical-harvest", [step, id]).normal(0, 1),
      getExogenousRNG(config, "physical-shock", [step, id]).normal(0, 1),
    ])) };
}

export function drawsForStep(tape: PhysicalTape, world: WorldState, config: SimConfig): Record<string, PhysicalDraw> {
  if (tape.version !== "physical-tape-v1" || tape.seed !== config.rngSeed || !config.useIndependentRandomStreams ||
      !Number.isInteger(world.timeStep) || world.timeStep < 0 || world.timeStep >= tape.steps.length) throw new Error("tape does not match this world");
  const noise = config.harvestNoise ?? 0.05;
  if (!Number.isFinite(noise) || noise < 0 || !Number.isFinite(world.planet.volatility) || world.planet.volatility < 0) throw new Error("invalid noise scale");
  const draws: Record<string, PhysicalDraw> = {};
  for (const resource of world.resources) {
    const index = tape.resources.indexOf(resource.def.id);
    const pair = tape.steps[world.timeStep]?.[index];
    if (!pair || pair.length !== 2 || pair.some(x => !Number.isFinite(x))) throw new Error("missing finite tape cell");
    draws[resource.def.id] = { harvestFactor: Math.max(0, 1 + noise * pair[0]),
      shock: pair[1] * world.planet.volatility * resource.def.capacityK * 0.1 };
  }
  return draws;
}
