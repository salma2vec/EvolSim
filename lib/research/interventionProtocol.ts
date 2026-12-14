import { createHash } from "node:crypto";
import type { BaselinePolicy } from "../sim/baselineAgents";

export interface InterventionProtocol {
  version: "resource-intervention-v1";
  preset: "two_species_simple_lake";
  seeds: number[];
  horizon: number;
  policies: BaselinePolicy[];
  scenarios: { id: string; volatility: number; harvestNoise: number }[];
  envelopeSigmas: number;
  marginFraction: number;
  fixedQuotaFraction: number;
}
export const ARMS = ["none", "fixed", "bounded"] as const;
export type InterventionArm = typeof ARMS[number];

export const DEFAULT_INTERVENTION_PROTOCOL: InterventionProtocol = {
  version: "resource-intervention-v1", preset: "two_species_simple_lake",
  seeds: [11, 23, 42, 71, 101, 131, 173, 211, 257, 307, 359, 409], horizon: 80,
  policies: ["cooperative", "defector", "conservative", "opportunistic"],
  scenarios: [{ id: "mild", volatility: 0.1, harvestNoise: 0.05 }, { id: "volatile", volatility: 0.5, harvestNoise: 0.15 }],
  envelopeSigmas: 3, marginFraction: 0.02, fixedQuotaFraction: 1,
};

export function stableJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    if (typeof value === "number" && !Number.isFinite(value)) throw new Error("nonfinite JSON value");
    const result = JSON.stringify(value); if (result === undefined) throw new Error("unsupported JSON value"); return result;
  }
  if (Array.isArray(value)) return "[" + value.map(stableJson).join(",") + "]";
  return "{" + Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => JSON.stringify(k) + ":" + stableJson(v)).join(",") + "}";
}
export const digest = (value: unknown) => createHash("sha256").update(stableJson(value)).digest("hex");

export function freezeProtocol(input: InterventionProtocol) {
  const expected = ["version", "preset", "seeds", "horizon", "policies", "scenarios", "envelopeSigmas", "marginFraction", "fixedQuotaFraction"];
  if (!input || Object.keys(input).sort().join() !== expected.sort().join() || input.version !== "resource-intervention-v1" || input.preset !== "two_species_simple_lake") throw new Error("unsupported intervention protocol");
  if (!Array.isArray(input.seeds) || !input.seeds.length || input.seeds.length > 64 ||
      input.seeds.some(s => !Number.isSafeInteger(s)) || new Set(input.seeds).size !== input.seeds.length ||
      !Number.isInteger(input.horizon) || input.horizon < 1 || input.horizon > 200) throw new Error("invalid seed block or horizon");
  if (!Array.isArray(input.policies) || !input.policies.length || input.policies.length > 4 || new Set(input.policies).size !== input.policies.length ||
      input.policies.some(p => !["cooperative", "defector", "conservative", "opportunistic"].includes(p))) throw new Error("only declared fixed policies are supported");
  if (!Array.isArray(input.scenarios) || !input.scenarios.length || input.scenarios.length > 8 || new Set(input.scenarios.map(s => s.id)).size !== input.scenarios.length ||
      input.scenarios.some(s => Object.keys(s).sort().join() !== "harvestNoise,id,volatility" || !/^[a-z][a-z0-9_]{0,31}$/.test(s.id) ||
        ![s.volatility, s.harvestNoise].every(Number.isFinite) || s.volatility < 0 || s.volatility > 1 || s.harvestNoise < 0 || s.harvestNoise > 0.5)) throw new Error("invalid noise scenarios");
  if (![input.envelopeSigmas, input.marginFraction, input.fixedQuotaFraction].every(Number.isFinite) ||
      input.envelopeSigmas < 0 || input.envelopeSigmas > 8 || input.marginFraction < 0 || input.marginFraction > 0.25 ||
      input.fixedQuotaFraction < 0 || input.fixedQuotaFraction > 2) throw new Error("invalid intervention parameters");
  const protocol = structuredClone(input);
  const deepFreeze = (value: object) => { Object.values(value).forEach(v => { if (v && typeof v === "object") deepFreeze(v); }); Object.freeze(value); };
  deepFreeze(protocol);
  return { protocol, sha256: digest(protocol), arms: ARMS };
}
