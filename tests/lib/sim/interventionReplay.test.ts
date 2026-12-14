import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { collectInterventionPanel, parsePanelJson, replayInterventionPanel } from "../../../lib/research/interventionReplay";
import { DEFAULT_INTERVENTION_PROTOCOL, digest, type InterventionProtocol } from "../../../lib/research/interventionProtocol";

const hash = (text: string) => createHash("sha256").update(text).digest("hex");

describe("complete intervention evidence", () => {
  const protocol: InterventionProtocol = { ...DEFAULT_INTERVENTION_PROTOCOL, seeds: [11, 23], horizon: 5,
    policies: ["defector"], scenarios: [DEFAULT_INTERVENTION_PROTOCOL.scenarios[0]] };
  const temp = mkdtempSync(join(tmpdir(), "evolsim-panel-test-"));
  const baseline = join(temp, "original");
  let sequence = 0;
  const copied = () => { const path = join(temp, "mutation-" + ++sequence); cpSync(baseline, path, { recursive: true }); return path; };
  const seedEdit = (path: string, edit: (seed: any) => void) => {
    const file = join(path, "seed-11.json"), data = JSON.parse(readFileSync(file, "utf8"));
    edit(data); const content = JSON.stringify(data) + "\n"; writeFileSync(file, content);
    const manifestFile = join(path, "manifest.json"), manifest = JSON.parse(readFileSync(manifestFile, "utf8"));
    manifest.seedFiles[0].sha256 = hash(content);
    writeFileSync(manifestFile, JSON.stringify(manifest) + "\n");
  };
  beforeAll(async () => { await collectInterventionPanel(baseline, protocol); });
  afterAll(() => rmSync(temp, { recursive: true, force: true }));

  it("retains every declared arm, shared potential noise and independent transition replay", async () => {
    const result = await replayInterventionPanel(baseline);
    expect(result).toMatchObject({ valid: true, seeds: 2, runs: 6, reproducedRuns: 6 });
    if (!result.valid) return;
    expect(result.independentTransitions).toBeGreaterThanOrEqual(30);
    const seed = JSON.parse(readFileSync(join(baseline, "seed-11.json"), "utf8"));
    expect(new Set(seed.runs.map((r: { tapeSha: string }) => r.tapeSha))).toEqual(new Set([digest(seed.tape)]));
    const manifest = JSON.parse(readFileSync(join(baseline, "manifest.json"), "utf8"));
    expect(Object.keys(manifest.sourceSha256)).toContain("lib/sim/dynamics.ts");
    expect(Object.keys(manifest.sourceSha256)).toContain("lib/research/resourceAudit.ts");
    const wrapper = JSON.parse(readFileSync(join(baseline, "protocol.json"), "utf8"));
    expect(wrapper).toMatchObject({ protocol, sha256: digest(protocol), arms: ["none", "fixed", "bounded"] });
  });

  it("preserves existing outcomes and writes the protocol before any seed completes", async () => {
    const before = readFileSync(join(baseline, "summary.json"), "utf8");
    await expect(collectInterventionPanel(baseline, protocol)).rejects.toThrow("new or empty");
    expect(readFileSync(join(baseline, "summary.json"), "utf8")).toBe(before);
    const path = join(temp, "ordered"); let callbacks = 0;
    await collectInterventionPanel(path, { ...protocol, seeds: [11], horizon: 1 }, () => {
      expect(JSON.parse(readFileSync(join(path, "protocol.json"), "utf8")).protocol.horizon).toBe(1); callbacks++;
    });
    expect(callbacks).toBe(1);
  });

  it("rejects altered resource accounting even after file hashes are recomputed", async () => {
    const path = copied(); seedEdit(path, seed => { seed.runs[0].resources[0][0][0] += 1; });
    expect(await replayInterventionPanel(path)).toMatchObject({ valid: false, reason: expect.stringContaining("resource balance") });
  });

  it("checks claimed lower bounds independently of the trajectory", async () => {
    const path = copied(); seedEdit(path, seed => { seed.runs[0].resources[0][0][4] += 1; });
    expect(await replayInterventionPanel(path)).toMatchObject({ valid: false, reason: expect.stringContaining("worst next stock") });
  });

  it("reruns policy and population dynamics instead of trusting recorded populations", async () => {
    const path = copied(); seedEdit(path, seed => { seed.runs[0].populations[0][0] += 100; });
    expect(await replayInterventionPanel(path)).toMatchObject({ valid: false, reason: expect.stringContaining("populations") });
  });

  it("rejects missing arms, reordered identities and absent seed files", async () => {
    const missing = copied(); seedEdit(missing, seed => { seed.runs.pop(); });
    expect(await replayInterventionPanel(missing)).toMatchObject({ valid: false, reason: expect.stringContaining("incomplete") });
    const reordered = copied(); seedEdit(reordered, seed => { seed.runs.reverse(); });
    expect(await replayInterventionPanel(reordered)).toMatchObject({ valid: false, reason: expect.stringContaining("identity") });
    const absent = copied(); rmSync(join(absent, "seed-23.json"));
    expect(await replayInterventionPanel(absent)).toMatchObject({ valid: false, reason: expect.stringContaining("panel file") });
  });

  it("binds tapes to seeded potential draws, not only to a self-consistent checksum", async () => {
    const path = copied(); seedEdit(path, seed => {
      seed.tape.steps[0][0][0] += 0.1;
      const tapeSha = digest(seed.tape);
      seed.runs.forEach((run: { tapeSha: string }) => { run.tapeSha = tapeSha; });
    });
    const manifestPath = join(path, "manifest.json"), manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    const seed = JSON.parse(readFileSync(join(path, "seed-11.json"), "utf8"));
    manifest.seedFiles[0].tapeSha = digest(seed.tape); writeFileSync(manifestPath, JSON.stringify(manifest));
    expect(await replayInterventionPanel(path)).toMatchObject({ valid: false, reason: expect.stringContaining("potential-noise") });
  });

  it("recomputes summaries even if their checksum is updated", async () => {
    const path = copied(), file = join(path, "summary.json");
    const summary = JSON.parse(readFileSync(file, "utf8")); summary.groups[0].byArm[0].means.harvest += 1;
    const content = JSON.stringify(summary); writeFileSync(file, content);
    const manifestFile = join(path, "manifest.json"), manifest = JSON.parse(readFileSync(manifestFile, "utf8"));
    manifest.summarySha = hash(content); writeFileSync(manifestFile, JSON.stringify(manifest));
    expect(await replayInterventionPanel(path)).toMatchObject({ valid: false, reason: expect.stringContaining("summary") });
  });

  it("does not accept a source revision silently", async () => {
    const path = copied(), file = join(path, "manifest.json"), manifest = JSON.parse(readFileSync(file, "utf8"));
    manifest.sourceSha256["lib/sim/dynamics.ts"] = "0".repeat(64); writeFileSync(file, JSON.stringify(manifest));
    expect(await replayInterventionPanel(path)).toMatchObject({ valid: false, reason: expect.stringContaining("source") });
  });
});

describe("bounded artifact parsing", () => {
  it("rejects duplicate keys, escaped duplicate keys, nonfinite numbers and trailing data", () => {
    for (const text of ['{"a":1,"a":2}', '{"a":1,"\\u0061":2}', '[1e309]', '[1,]', '{"x":NaN}', '{}{}', '\ufeff{}']) {
      expect(() => parsePanelJson(text)).toThrow();
    }
    expect(() => parsePanelJson("[".repeat(42) + "0" + "]".repeat(42))).toThrow("nesting");
  });
  it("reads ordinary JSON without changing prototype properties", () => {
    const value = parsePanelJson('{"__proto__":{"polluted":true},"a":[1,-2.5e-3,true,null,"x"]}') as Record<string, unknown>;
    expect(Object.getPrototypeOf(value)).toBeNull();
    expect(value.a).toEqual([1, -0.0025, true, null, "x"]);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});
