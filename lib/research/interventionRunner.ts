import { createWorldFromPreset } from "../sim/presets";
import { stepWorld } from "../sim/gameLoop";
import { generateBaselineDecision, type BaselinePolicy } from "../sim/baselineAgents";
import type { ResourceState, WorldState } from "../sim/types";
import { createPhysicalTape, drawsForStep, type PhysicalTape } from "./physicalTape";
import { auditResourceBatch } from "./resourceAudit";
import { applyResourceQuotas, type DisturbanceEnvelope } from "./resourceQuota";
import { ARMS, freezeProtocol, type InterventionProtocol, type InterventionArm } from "./interventionProtocol";

export const RESOURCE_COLUMNS = ["stock", "collapsed", "nominalHarvest", "allocatedHarvest", "worstNextStock", "envelopeHolds"] as const;
export type ResourceCell = [number, 0 | 1, number, number, number, 0 | 1];
export interface InterventionRun {
  protocolSha: string; seed: number; policy: BaselinePolicy; scenario: string; arm: InterventionArm;
  initialResources: ResourceState[]; speciesIds: string[]; initialPopulation: number[];
  resourceColumns: typeof RESOURCE_COLUMNS; resources: ResourceCell[][]; populations: number[][];
  auditedTransitions: number; tapeSha?: string;
}

export function envelopesFor(resources: ResourceState[], protocol: InterventionProtocol,
                             scenario: InterventionProtocol["scenarios"][number]) {
  return Object.fromEntries(resources.map(r => [r.def.id, { harvestBound: protocol.envelopeSigmas * scenario.harvestNoise,
    shockBound: protocol.envelopeSigmas * scenario.volatility * r.def.capacityK * 0.1,
    margin: protocol.marginFraction * r.def.capacityK } satisfies DisturbanceEnvelope]));
}

export async function runIntervention(input: InterventionProtocol, seed: number, policy: BaselinePolicy,
                                      scenarioId: string, arm: InterventionArm, suppliedTape?: PhysicalTape): Promise<InterventionRun> {
  const { protocol, sha256 } = freezeProtocol(input);
  const scenario = protocol.scenarios.find(s => s.id === scenarioId);
  if (!protocol.seeds.includes(seed) || !protocol.policies.includes(policy) || !scenario || !ARMS.includes(arm)) throw new Error("run is outside the frozen protocol");
  const { world, config } = createWorldFromPreset(protocol.preset, {}, seed, { useBaselineAgents: true,
    useEpistemicOrders: false, useTreaties: false, useLinguisticRegimes: false,
    useIndependentRandomStreams: true, rngSeed: seed, harvestNoise: scenario.harvestNoise, maxTimeSteps: protocol.horizon });
  // Hold productivity fixed; this scenario changes only physical shock scale.
  world.planet.volatility = scenario.volatility;
  const tape = suppliedTape ?? createPhysicalTape(world.resources.map(r => r.def.id), seed, protocol.horizon);
  if (tape.steps.length !== protocol.horizon || JSON.stringify(tape.resources) !== JSON.stringify(world.resources.map(r => r.def.id))) throw new Error("tape shape differs from the protocol");
  const result: InterventionRun = { protocolSha: sha256, seed, policy, scenario: scenarioId, arm,
    initialResources: structuredClone(world.resources), speciesIds: world.species.map(s => s.traits.id),
    initialPopulation: world.species.map(s => s.population), resourceColumns: RESOURCE_COLUMNS,
    resources: [], populations: [], auditedTransitions: 0 };
  let current = world; const history: WorldState[] = [world];
  for (let step = 0; step < protocol.horizon; step++) {
    const draws = drawsForStep(tape, current, config);
    const envelopes = envelopesFor(current.resources, protocol, scenario);
    current = await stepWorld(current, config, async observations => observations.map(o => generateBaselineDecision(o, policy, current.resources)), history, {
      physicalDraws: draws,
      transformHarvest: allocated => {
        if (arm === "none") return allocated;
        if (arm === "bounded") return applyResourceQuotas(current.resources, allocated, envelopes).allocation;
        for (const resource of current.resources) {
          const id = resource.def.id;
          const requested = Object.values(allocated).reduce((sum, h) => sum + (h[id] ?? 0), 0);
          const cap = protocol.fixedQuotaFraction * resource.def.regenRate * resource.def.capacityK / 4;
          const factor = requested > cap ? cap / requested : 1;
          for (const h of Object.values(allocated)) if (id in h) h[id] *= factor;
        }
        return allocated;
      },
      onResources: record => {
        const audit = auditResourceBatch(record.before, record.after, record.totalHarvest, record.draws!);
        if (!audit.valid) throw new Error("independent resource transition audit failed");
        result.auditedTransitions += record.before.length;
        result.resources.push(record.before.map((before, index): ResourceCell => {
          const id = before.def.id; const env = envelopes[id]; const draw = draws[id];
          const harvest = record.totalHarvest[id] ?? 0;
          const allocated = Object.values(record.allocated).reduce((sum, h) => sum + (h[id] ?? 0), 0);
          const lower = before.collapsed ? Math.max(0, before.amount - harvest)
            : Math.min(1.1 * before.def.capacityK, Math.max(0,
              before.amount + before.def.regenRate * before.amount * (1 - before.amount / before.def.capacityK)
              - harvest * (1 + env.harvestBound) - env.shockBound));
          return [record.after[index].amount, record.after[index].collapsed ? 1 : 0, harvest, allocated, lower,
            before.collapsed || (draw.harvestFactor <= 1 + env.harvestBound && draw.shock >= -env.shockBound) ? 1 : 0];
        }));
      },
    });
    history.push(current);
    result.populations.push(current.species.map(s => s.population));
  }
  return result;
}
