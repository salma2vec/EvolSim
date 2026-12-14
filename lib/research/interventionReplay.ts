import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createWorldFromPreset } from "../sim/presets";
import type { PhysicalDraw, ResourceState } from "../sim/types";
import { ARMS, DEFAULT_INTERVENTION_PROTOCOL, digest, freezeProtocol, stableJson, type InterventionProtocol } from "./interventionProtocol";
import { createPhysicalTape, type PhysicalTape } from "./physicalTape";
import { RESOURCE_COLUMNS, runIntervention, type InterventionRun } from "./interventionRunner";
import { auditResourceTransition } from "./resourceAudit";
import { verifyQuotaCap } from "./quotaAnalysis";
import { summarizeInterventions } from "./interventionStatistics";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const MAX_FILE_BYTES = 10_000_000;
const HASH = /^[a-f0-9]{64}$/;
const sha256 = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");

interface SeedRecord { seed: number; tape: PhysicalTape; runs: InterventionRun[] }
interface SeedReceipt { seed: number; file: string; sha256: string; tapeSha: string; runs: number; auditedTransitions: number }
interface Manifest {
  version: "resource-panel-v1";
  protocolSha: string;
  protocolFileSha: string;
  sourceSha256: Record<string, string>;
  seedFiles: SeedReceipt[];
  summarySha: string;
  runtime: { node: string; platform: string; arch: string };
  scope: string;
}

/** Strict, bounded JSON parsing; duplicate keys must not change artifact meaning. */
export function parsePanelJson(text: string): unknown {
  if (Buffer.byteLength(text, "utf8") > MAX_FILE_BYTES) throw new Error("artifact exceeds byte budget");
  let cursor = 0;
  const whitespace = () => { while (cursor < text.length && " \t\r\n".includes(text[cursor])) cursor++; };
  const string = (): string => {
    const start = cursor++;
    let escaped = false;
    while (cursor < text.length) {
      const char = text[cursor++];
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') return JSON.parse(text.slice(start, cursor)) as string;
    }
    throw new Error("unterminated JSON string");
  };
  const value = (depth: number): unknown => {
    if (depth > 40) throw new Error("artifact exceeds nesting budget");
    whitespace();
    const char = text[cursor];
    if (char === '"') return string();
    if (char === "{" || char === "[") {
      const object = char === "{";
      const result: Record<string, unknown> = Object.create(null);
      const items: unknown[] = [];
      cursor++; whitespace();
      if (text[cursor] === (object ? "}" : "]")) { cursor++; return object ? result : items; }
      for (;;) {
        whitespace();
        if (object) {
          if (text[cursor] !== '"') throw new Error("object key must be a string");
          const key = string(); whitespace();
          if (Object.hasOwn(result, key)) throw new Error("duplicate JSON key: " + key);
          if (text[cursor++] !== ":") throw new Error("missing JSON colon");
          result[key] = value(depth + 1);
        } else items.push(value(depth + 1));
        whitespace();
        const next = text[cursor++];
        if (next === (object ? "}" : "]")) return object ? result : items;
        if (next !== ",") throw new Error("invalid JSON separator");
      }
    }
    for (const [word, result] of [["true", true], ["false", false], ["null", null]] as const) {
      if (text.startsWith(word, cursor)) { cursor += word.length; return result; }
    }
    const token = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(text.slice(cursor));
    if (!token) throw new Error("invalid JSON value");
    cursor += token[0].length;
    const number = Number(token[0]);
    if (!Number.isFinite(number)) throw new Error("nonfinite JSON number");
    return number;
  };
  const parsed = value(0); whitespace();
  if (cursor !== text.length) throw new Error("trailing JSON content");
  return parsed;
}

function load(path: string): unknown {
  if (!statSync(path).isFile() || statSync(path).size > MAX_FILE_BYTES) throw new Error("invalid artifact file");
  return parsePanelJson(readFileSync(path, "utf8"));
}

function fields(value: unknown, keys: string[], label: string): asserts value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).sort().join("\0") !== [...keys].sort().join("\0")) throw new Error(label + " fields differ");
}

function write(path: string, value: unknown): string {
  const content = JSON.stringify(value) + "\n";
  if (Buffer.byteLength(content) > MAX_FILE_BYTES) throw new Error("generated artifact exceeds byte budget");
  writeFileSync(path, content, { flag: "wx" });
  return sha256(content);
}

function sourceHashes(): Record<string, string> {
  const paths = ["lib/config.ts", ...readdirSync(join(ROOT, "lib/sim")).filter(p => p.endsWith(".ts")).map(p => "lib/sim/" + p),
    ...["interventionProtocol", "physicalTape", "resourceAudit", "resourceQuota", "quotaAnalysis",
      "interventionRunner", "interventionStatistics", "interventionReplay"].map(p => "lib/research/" + p + ".ts"),
    "scripts/intervention-panel.ts"];
  return Object.fromEntries(paths.sort().map(path => [path, sha256(readFileSync(join(ROOT, path)))]));
}

function close(actual: number, expected: number, label: string): void {
  if (!Number.isFinite(actual) || !Number.isFinite(expected) ||
      Math.abs(actual - expected) > 1e-10 * Math.max(1, Math.abs(actual), Math.abs(expected))) {
    throw new Error(label + " differs");
  }
}

function compareReproduction(actual: unknown, expected: unknown, path = "run"): void {
  if (typeof actual === "number" && typeof expected === "number") { close(actual, expected, path); return; }
  if (Array.isArray(actual) && Array.isArray(expected)) {
    if (actual.length !== expected.length) throw new Error(path + " length differs");
    actual.forEach((v, i) => compareReproduction(v, expected[i], path + "[" + i + "]")); return;
  }
  if (actual && expected && typeof actual === "object" && typeof expected === "object") {
    fields(actual, Object.keys(expected), path);
    for (const key of Object.keys(expected)) compareReproduction(actual[key], (expected as Record<string, unknown>)[key], path + "." + key);
    return;
  }
  if (actual !== expected) throw new Error(path + " differs");
}

/** Independent scalar replay uses explicit tape values, not updateResources. */
export function auditRecordedResources(run: InterventionRun, tape: PhysicalTape, protocol: InterventionProtocol) {
  const scenario = protocol.scenarios.find(s => s.id === run.scenario);
  if (!scenario || stableJson(run.resourceColumns) !== stableJson(RESOURCE_COLUMNS) ||
      run.resources.length !== protocol.horizon || run.populations.length !== protocol.horizon ||
      run.auditedTransitions !== protocol.horizon * run.initialResources.length ||
      !run.initialResources.length || new Set(run.initialResources.map(r => r.def.id)).size !== run.initialResources.length ||
      stableJson(tape.resources) !== stableJson(run.initialResources.map(r => r.def.id))) throw new Error("run dimensions differ");
  let before = structuredClone(run.initialResources);
  let checked = 0, certified = 0;
  for (let step = 0; step < protocol.horizon; step++) {
    const rows = run.resources[step];
    if (!Array.isArray(rows) || rows.length !== before.length) throw new Error("missing resource row");
    const after: ResourceState[] = [];
    for (let index = 0; index < before.length; index++) {
      const row = rows[index], resource = before[index], pair = tape.steps[step]?.[index];
      if (!Array.isArray(row) || row.length !== 6 || row.some(n => !Number.isFinite(n)) ||
          ![0, 1].includes(row[1]) || ![0, 1].includes(row[5]) || row[2] < 0 || row[3] < row[2] - 1e-8 ||
          !pair || pair.length !== 2 || pair.some(n => !Number.isFinite(n))) throw new Error("invalid transition cell");
      const k = resource.def.capacityK;
      const draw: PhysicalDraw = { harvestFactor: Math.max(0, 1 + scenario.harvestNoise * pair[0]),
        shock: pair[1] * scenario.volatility * k * 0.1 };
      const next = { ...resource, amount: row[0], collapsed: row[1] === 1 };
      const balance = auditResourceTransition({ before: resource, after: next, nominalHarvest: row[2], draw });
      if (!balance.valid) throw new Error("independent resource balance: " + balance.reason);
      const envelope = { harvestBound: protocol.envelopeSigmas * scenario.harvestNoise,
        shockBound: protocol.envelopeSigmas * scenario.volatility * k * 0.1, margin: protocol.marginFraction * k };
      const exactInput = { stock: resource.amount, capacity: k, growthRate: resource.def.regenRate,
        quota: row[2], collapseThreshold: resource.def.collapseThreshold, ...envelope, collapsed: resource.collapsed };
      const cap = verifyQuotaCap(exactInput);
      if (!cap.valid) throw new Error("invalid exact quota input: " + cap.reason);
      close(row[4], cap.worstCaseStock, "recorded worst next stock");
      const envelopeHolds = resource.collapsed ||
        (draw.harvestFactor <= 1 + envelope.harvestBound && draw.shock >= -envelope.shockBound);
      if (row[5] !== Number(envelopeHolds)) throw new Error("recorded envelope flag differs");
      if (run.arm === "none") close(row[2], row[3], "unmodified nominal allocation");
      if (run.arm === "fixed") close(row[2], Math.min(row[3], protocol.fixedQuotaFraction * resource.def.regenRate * k / 4), "fixed quota");
      if (run.arm === "bounded") {
        const zero = verifyQuotaCap({ ...exactInput, quota: 0 });
        if (!zero.valid) throw new Error("invalid zero-harvest control");
        if (!zero.safe && row[2] !== 0) throw new Error("uncertifiable bounded allocation must withhold all harvest");
        if (zero.safe && !cap.safe) throw new Error("bounded allocation violates an achievable reserve");
      }
      if (cap.safe) {
        certified++;
        if (envelopeHolds && row[0] < resource.def.collapseThreshold + envelope.margin - 1e-8) throw new Error("conditional reserve violated");
      }
      checked++; after.push(next);
    }
    before = after;
  }
  return { transitions: checked, certified };
}

/** Write the complete declared panel; existing outcomes are never overwritten. */
export async function collectInterventionPanel(destination: string, input = DEFAULT_INTERVENTION_PROTOCOL,
  onSeed?: (seed: number, runs: number) => void) {
  const frozen = freezeProtocol(input), { protocol } = frozen;
  const directory = resolve(destination);
  if (existsSync(directory) && (!statSync(directory).isDirectory() || readdirSync(directory).length > 0)) throw new Error("use a new or empty output directory");
  mkdirSync(directory, { recursive: true });
  // This predeclared file exists before the first simulation is executed.
  const protocolFileSha = write(join(directory, "protocol.json"), frozen);
  const sources = sourceHashes();
  const allRuns: InterventionRun[] = [], receipts: SeedReceipt[] = [];
  for (const seed of protocol.seeds) {
    const { world } = createWorldFromPreset(protocol.preset, {}, seed);
    const tape = createPhysicalTape(world.resources.map(r => r.def.id), seed, protocol.horizon);
    const tapeSha = digest(tape), runs: InterventionRun[] = [];
    for (const policy of protocol.policies) for (const scenario of protocol.scenarios) for (const arm of ARMS) {
      const run = await runIntervention(protocol, seed, policy, scenario.id, arm, tape);
      run.tapeSha = tapeSha;
      auditRecordedResources(run, tape, protocol);
      runs.push(run); allRuns.push(run);
    }
    const file = `seed-${seed}.json`;
    receipts.push({ seed, file, sha256: write(join(directory, file), { seed, tape, runs } satisfies SeedRecord),
      tapeSha, runs: runs.length, auditedTransitions: runs.reduce((n, r) => n + r.auditedTransitions, 0) });
    onSeed?.(seed, runs.length);
  }
  const summary = summarizeInterventions(protocol, allRuns);
  const summarySha = write(join(directory, "summary.json"), summary);
  if (stableJson(sourceHashes()) !== stableJson(sources)) throw new Error("source changed during collection; incomplete panel retained");
  const manifest: Manifest = { version: "resource-panel-v1", protocolSha: frozen.sha256, protocolFileSha,
    sourceSha256: sources, seedFiles: receipts, summarySha,
    runtime: { node: process.version, platform: process.platform, arch: process.arch },
    scope: "Complete fixed-policy synthetic panel, shared potential noise by seed, independently checked scalar transitions and exact conditional quota checks. No LLM or real-governance claim." };
  write(join(directory, "manifest.json"), manifest);
  return { directory, runs: allRuns.length, auditedTransitions: summary.auditedTransitions, conditionalViolations: summary.conditionalViolations, manifest, summary };
}

/**
 * Validate all files and all planned identities, replay scalar accounting, then
 * rerun production fixed policies to check action and population reproduction.
 * The second check is reproduction, not an independent population-model proof.
 */
export async function replayInterventionPanel(destination: string) {
  try {
    const directory = resolve(destination);
    const wrapper = load(join(directory, "protocol.json"));
    fields(wrapper, ["protocol", "sha256", "arms"], "protocol wrapper");
    const frozen = freezeProtocol(wrapper.protocol as InterventionProtocol), { protocol } = frozen;
    if (stableJson(wrapper) !== stableJson(frozen)) throw new Error("frozen protocol binding differs");
    const rawManifest = load(join(directory, "manifest.json"));
    fields(rawManifest, ["version", "protocolSha", "protocolFileSha", "sourceSha256", "seedFiles", "summarySha", "runtime", "scope"], "manifest");
    const manifest = rawManifest as unknown as Manifest;
    fields(manifest.runtime, ["node", "platform", "arch"], "runtime provenance");
    if (Object.values(manifest.runtime).some(v => typeof v !== "string" || !v || v.length > 128)) throw new Error("invalid runtime provenance");
    if (manifest.version !== "resource-panel-v1" || manifest.protocolSha !== frozen.sha256 ||
        manifest.protocolFileSha !== sha256(readFileSync(join(directory, "protocol.json"))) ||
        stableJson(manifest.sourceSha256) !== stableJson(sourceHashes()) ||
        !Array.isArray(manifest.seedFiles) || manifest.seedFiles.length !== protocol.seeds.length ||
        !HASH.test(manifest.summarySha)) throw new Error("manifest source, protocol or file binding differs");
    const expectedFiles = ["protocol.json", "summary.json", "manifest.json", ...protocol.seeds.map(s => `seed-${s}.json`)].sort();
    if (readdirSync(directory).sort().join("\0") !== expectedFiles.join("\0")) throw new Error("missing or undeclared panel file");
    const allRuns: InterventionRun[] = [];
    let independentTransitions = 0, reproducedRuns = 0;
    for (let block = 0; block < protocol.seeds.length; block++) {
      const seed = protocol.seeds[block], receipt = manifest.seedFiles[block];
      fields(receipt, ["seed", "file", "sha256", "tapeSha", "runs", "auditedTransitions"], "seed receipt");
      const path = join(directory, `seed-${seed}.json`);
      if (receipt.seed !== seed || receipt.file !== `seed-${seed}.json` || receipt.sha256 !== sha256(readFileSync(path))) throw new Error("seed file binding differs");
      const raw = load(path); fields(raw, ["seed", "tape", "runs"], "seed record");
      const record = raw as unknown as SeedRecord;
      const { world } = createWorldFromPreset(protocol.preset, {}, seed);
      const expectedTape = createPhysicalTape(world.resources.map(r => r.def.id), seed, protocol.horizon);
      if (record.seed !== seed || stableJson(record.tape) !== stableJson(expectedTape) || digest(record.tape) !== receipt.tapeSha) throw new Error("seed tape differs from the frozen potential-noise schedule");
      const identities = protocol.policies.flatMap(policy => protocol.scenarios.flatMap(scenario => ARMS.map(arm => ({ policy, scenario: scenario.id, arm }))));
      if (!Array.isArray(record.runs) || record.runs.length !== identities.length || receipt.runs !== identities.length) throw new Error("seed panel incomplete");
      let blockTransitions = 0;
      for (let i = 0; i < identities.length; i++) {
        const run = record.runs[i], identity = identities[i];
        if (run.seed !== seed || run.protocolSha !== frozen.sha256 || run.policy !== identity.policy ||
            run.scenario !== identity.scenario || run.arm !== identity.arm || run.tapeSha !== receipt.tapeSha) throw new Error("planned run identity differs");
        const checked = auditRecordedResources(run, record.tape, protocol);
        independentTransitions += checked.transitions; blockTransitions += checked.transitions;
        const reproduced = await runIntervention(protocol, seed, identity.policy, identity.scenario, identity.arm, expectedTape);
        reproduced.tapeSha = receipt.tapeSha;
        compareReproduction(run, reproduced);
        reproducedRuns++; allRuns.push(run);
      }
      if (receipt.auditedTransitions !== blockTransitions) throw new Error("claimed audit count differs");
    }
    const summaryPath = join(directory, "summary.json");
    if (sha256(readFileSync(summaryPath)) !== manifest.summarySha) throw new Error("summary file binding differs");
    compareReproduction(load(summaryPath), summarizeInterventions(protocol, allRuns), "summary");
    return { valid: true as const, protocolSha: frozen.sha256, seeds: protocol.seeds.length,
      runs: allRuns.length, independentTransitions, reproducedRuns,
      scope: "All planned outcomes, source/file bindings, scalar accounting and conditional quota checks verified; fixed-policy/population trajectories reproduced. Hashes do not authenticate collection time or undisclosed external runs." };
  } catch (error) {
    return { valid: false as const, reason: error instanceof Error ? error.message : String(error) };
  }
}
