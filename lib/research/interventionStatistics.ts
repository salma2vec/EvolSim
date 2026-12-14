import { ARMS, freezeProtocol, type InterventionProtocol } from "./interventionProtocol";
import { envelopesFor, type InterventionRun } from "./interventionRunner";
import { verifyQuotaCap } from "./quotaAnalysis";

const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
const variance = (xs: number[]) => xs.length < 2 ? null : xs.reduce((s, x) => s + (x - mean(xs)) ** 2, 0) / (xs.length - 1);

export function pairedEstimate(baseline: number[], treatment: number[], seed = 20261215) {
  if (!baseline.length || baseline.length !== treatment.length || [...baseline, ...treatment].some(x => !Number.isFinite(x))) throw new Error("invalid paired observations");
  const differences = baseline.map((x, i) => treatment[i] - x);
  let word = seed >>> 0 || 1;
  const random = () => { word ^= word << 13; word ^= word >>> 17; word ^= word << 5; return (word >>> 0) / 4294967296; };
  let interval: number[] | null = null;
  if (differences.length >= 2) {
    const resamples = Array.from({ length: 2000 }, () => mean(differences.map(() => differences[Math.floor(random() * differences.length)]))).sort((a, b) => a - b);
    interval = [resamples[49], resamples[1949]];
  }
  const pairedVariance = variance(differences);
  const independentVariance = baseline.length < 2 ? null : variance(baseline)! + variance(treatment)!;
  return { seeds: baseline.length, baselineMean: mean(baseline), treatmentMean: mean(treatment),
    difference: mean(differences), bootstrap95: interval, pairedVariance,
    estimatedIndependentVariance: independentVariance,
    pairedToIndependentVariance: independentVariance && pairedVariance !== null ? pairedVariance / independentVariance : null,
    uncertainty: "percentile resampling of whole seed pairs; descriptive under an independent-seed model, not a deterministic safety bound" };
}

export function runMetrics(run: InterventionRun, protocol: InterventionProtocol) {
  const scenario = protocol.scenarios.find(s => s.id === run.scenario);
  if (!scenario || run.resources.length !== protocol.horizon || run.populations.length !== protocol.horizon ||
      run.initialResources.length === 0 || run.initialPopulation.length !== run.speciesIds.length) throw new Error("incomplete run");
  const envelopes = envelopesFor(run.initialResources, protocol, scenario);
  const k = run.initialResources.reduce((sum, r) => sum + r.def.capacityK, 0);
  let harvest = 0, withheld = 0, resourceSurvivalSteps = 0, aliveSpeciesSteps = 0;
  let boundExceedances = 0, certifiedSteps = 0, observedConditionalViolations = 0, interventionSteps = 0;
  let stockArea = 0;
  for (let step = 0; step < protocol.horizon; step++) {
    const cells = run.resources[step];
    if (cells.length !== run.initialResources.length || run.populations[step].length !== run.speciesIds.length ||
        run.populations[step].some(n => !Number.isFinite(n) || n < 0)) throw new Error("malformed run dimensions");
    let changed = false;
    for (let index = 0; index < cells.length; index++) {
      const row = cells[index]; const initial = run.initialResources[index]; const env = envelopes[initial.def.id];
      if (row.length !== 6 || row.some(x => !Number.isFinite(x)) || ![0, 1].includes(row[1]) || ![0, 1].includes(row[5]) || row[2] < 0 || row[3] < row[2] - 1e-8) throw new Error("malformed resource row");
      const stock = step === 0 ? initial.amount : run.resources[step - 1][index][0];
      const collapsed = step === 0 ? initial.collapsed : run.resources[step - 1][index][1] === 1;
      const checked = verifyQuotaCap({ stock, capacity: initial.def.capacityK, growthRate: initial.def.regenRate,
        quota: row[2], collapseThreshold: initial.def.collapseThreshold, ...env, collapsed });
      if (!checked.valid) throw new Error("invalid cap audit inputs: " + checked.reason);
      harvest += row[2]; withheld += row[3] - row[2];
      resourceSurvivalSteps += row[1] === 0 ? 1 : 0;
      stockArea += row[0] / k;
      if (!collapsed && row[5] === 0) boundExceedances++;
      if (checked.safe) {
        certifiedSteps++;
        if (row[5] === 1 && row[0] < initial.def.collapseThreshold + env.margin - 1e-8) observedConditionalViolations++;
      }
      changed ||= row[3] - row[2] > 1e-8;
    }
    interventionSteps += changed ? 1 : 0;
    aliveSpeciesSteps += run.populations[step].filter(n => n > 0).length;
  }
  const final = run.resources.at(-1)!;
  return { harvest, withheld, resourceSurvivalSteps, aliveSpeciesSteps, stockArea,
    finalStockFraction: final.reduce((sum, row) => sum + row[0], 0) / k,
    collapses: final.filter(row => row[1] === 1).length, boundExceedances,
    certifiedSteps, observedConditionalViolations, interventionSteps };
}

export function summarizeInterventions(protocolInput: InterventionProtocol, runs: InterventionRun[]) {
  const { protocol, sha256 } = freezeProtocol(protocolInput);
  const expected = protocol.seeds.length * protocol.policies.length * protocol.scenarios.length * ARMS.length;
  const keys = runs.map(r => [r.seed, r.policy, r.scenario, r.arm].join("/"));
  if (runs.length !== expected || new Set(keys).size !== expected || runs.some(r => r.protocolSha !== sha256 ||
      !protocol.seeds.includes(r.seed) || !protocol.policies.includes(r.policy) || !protocol.scenarios.some(s => s.id === r.scenario) || !ARMS.includes(r.arm))) throw new Error("panel is incomplete, duplicated or outside protocol");
  const measured = runs.map(run => ({ run, metrics: runMetrics(run, protocol) }));
  const metrics = ["harvest", "resourceSurvivalSteps", "aliveSpeciesSteps", "finalStockFraction"] as const;
  const groups = protocol.policies.flatMap(policy => protocol.scenarios.map(scenario => {
    const subset = measured.filter(r => r.run.policy === policy && r.run.scenario === scenario.id);
    const byArm = ARMS.map(arm => {
      const rows = subset.filter(r => r.run.arm === arm);
      return { arm, runs: rows.length, collapsedRuns: rows.filter(r => r.metrics.collapses > 0).length,
        means: Object.fromEntries(Object.keys(rows[0].metrics).map(key => [key, mean(rows.map(r => r.metrics[key as keyof typeof r.metrics]))])) };
    });
    const paired = (["fixed", "bounded"] as const).map(arm => ({ arm,
      metrics: Object.fromEntries(metrics.map(metric => {
        const values = (name: string) => protocol.seeds.map(seed => subset.find(r => r.run.seed === seed && r.run.arm === name)!.metrics[metric]);
        return [metric, pairedEstimate(values("none"), values(arm))];
      })) }));
    return { policy, scenario: scenario.id, byArm, paired };
  }));
  return { version: 1, protocolSha: sha256, runs: expected, seedBlocks: protocol.seeds.length,
    auditedTransitions: runs.reduce((sum, run) => sum + run.auditedTransitions, 0), groups,
    conditionalViolations: measured.reduce((sum, r) => sum + r.metrics.observedConditionalViolations, 0),
    scope: "fixed-policy synthetic ecology; paired seed inference, nominal credited harvest and conditional scalar checks; no LLM or real-governance result" };
}
