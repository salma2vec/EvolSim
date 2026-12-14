import assert from "node:assert/strict";
import { test } from "vitest";
import { analyzeFixedHarvest, verifyQuotaCap, type QuotaCapInput } from "../../../lib/research/quotaAnalysis";
import { resourceQuota } from "../../../lib/research/resourceQuota";

const cap: QuotaCapInput = {
  capacity: 100, growthRate: 0.25, quota: 10, collapseThreshold: 40,
  stock: 50, harvestBound: 0.25, shockBound: 1, margin: 2, collapsed: false,
};

test("constant quota roots satisfy the independent logistic equation", () => {
  for (const growthRate of [0.125, 0.25, 0.5, 1]) {
    for (const capacity of [8, 100, 1024]) {
      for (const fractionOfMsy of [0, 0.125, 0.5, 0.875]) {
        const quota = growthRate * capacity / 4 * fractionOfMsy;
        const result = analyzeFixedHarvest({ capacity, growthRate, quota, collapseThreshold: 0 });
        assert.equal(result.status, "two_equilibria");
        assert.ok(result.valid);
        if (!result.valid) return;
        assert.equal(result.equilibria.length, 2);
        const [lower, upper] = result.equilibria;
        assert.ok(lower.stock <= capacity / 2 && upper.stock >= capacity / 2);
        for (const root of result.equilibria) {
          const residual = growthRate * root.stock * (1 - root.stock / capacity) - quota;
          assert.ok(Math.abs(residual) <= 1e-12 * capacity, String(residual));
          assert.equal(root.survivesCollapseRule, true);
        }
        assert.equal(lower.stability, "repelling");
        assert.equal(upper.stability, "locally_attracting");
        assert.ok(lower.multiplier > 1 && upper.multiplier >= 0 && upper.multiplier < 1);
      }
    }
  }
});

test("critical harvest is semistable and excessive harvest has no active equilibrium", () => {
  const critical = analyzeFixedHarvest({ capacity: 16, growthRate: 0.5, quota: 2, collapseThreshold: 8 });
  assert.ok(critical.valid);
  if (!critical.valid) return;
  assert.equal(critical.status, "critical_equilibrium");
  assert.deepEqual(critical.equilibria, [{ stock: 8, multiplier: 1, stability: "semistable", thresholdRelation: "at", survivesCollapseRule: true }]);
  // Check the nonlinear sides; a unit multiplier alone cannot classify this root.
  const map = (r: number) => r + 0.5 * r * (1 - r / 16) - 2;
  assert.ok(map(8.25) < 8.25 && map(8.25) > 8);
  assert.ok(map(7.75) < 7.75);
  assert.equal(analyzeFixedHarvest({ capacity: 16, growthRate: 0.5, quota: 2.125, collapseThreshold: 0 }).status, "no_equilibrium");
});

test("zero-growth degeneracy is a continuum only when harvest is zero", () => {
  const result = analyzeFixedHarvest({ capacity: 10, growthRate: 0, quota: 0, collapseThreshold: 3 });
  assert.ok(result.valid);
  if (!result.valid) return;
  assert.equal(result.status, "continuum");
  assert.deepEqual(result.continuum, { lower: 3, upper: 10, stability: "neutral" });
  assert.equal(analyzeFixedHarvest({ capacity: 10, growthRate: 0, quota: 0.1, collapseThreshold: 3 }).status, "no_equilibrium");
});

test("collapse admissibility is distinct from dynamical stability", () => {
  // q=3, K=16 and g=1 have exact roots4 and12.
  for (const [threshold, relations] of [
    [0, ["above", "above"]], [4, ["at", "above"]], [8, ["below", "above"]],
    [12, ["below", "at"]], [16, ["below", "below"]],
  ] as const) {
    const result = analyzeFixedHarvest({ capacity: 16, growthRate: 1, quota: 3, collapseThreshold: threshold });
    assert.ok(result.valid);
    if (!result.valid) return;
    assert.deepEqual(result.equilibria.map(e => e.thresholdRelation), relations);
    assert.equal(result.equilibria[1].stability, "locally_attracting");
    assert.equal(result.equilibria[1].survivesCollapseRule, threshold <= 12);
  }
});

test("tiny harvest does not lose the lower root to cancellation", () => {
  const result = analyzeFixedHarvest({ capacity: 100, growthRate: 0.5, quota: 1e-20, collapseThreshold: 0 });
  assert.ok(result.valid);
  if (!result.valid) return;
  assert.ok(result.equilibria[0].stock > 0);
  assert.ok(Math.abs(result.equilibria[0].stock / 2e-20 - 1) < 1e-14);
});

test("valid cap independently dominates all bounded noise corners", () => {
  for (const stock of [25, 50, 75, 100]) for (const quota of [0, 2, 5, 10]) {
    const input = { ...cap, stock, quota, collapseThreshold: 10, margin: 2 };
    const checked = verifyQuotaCap(input);
    assert.ok(checked.valid);
    if (!checked.valid) return;
    const growth = 0.25 * stock * (1 - stock / 100);
    const corners: number[] = [];
    for (const harvestError of [-0.25, 0, 0.25]) for (const shock of [-1, 0, 1]) {
      corners.push(Math.max(0, Math.min(110, stock + growth - Math.max(0, quota * (1 + harvestError)) + shock)));
    }
    assert.equal(checked.safe, Math.min(...corners) >= 12);
    assert.equal(checked.worstCaseStock, Math.min(...corners));
  }
});

test("a cap is checked with both noise terms and the reserve margin", () => {
  const good = verifyQuotaCap({ ...cap, quota: 10 });
  assert.ok(good.valid);
  if (!good.valid) return;
  assert.equal(good.status, "verified");
  assert.equal(good.exact.worstCaseStock, "171/4");
  assert.equal(good.exact.slack, "3/4");
  assert.equal(good.exact.maximumQuota, "53/5");
  assert.equal(verifyQuotaCap({ ...cap, quota: 11 }).status, "violated");
  assert.equal(verifyQuotaCap({ ...cap, quota: 10, margin: 3 }).status, "violated");
});

test("exact inequality rejects a rounding-hidden threshold violation", () => {
  assert.equal(1 - 1e-20, 1); // A naive floating comparison would accept.
  const result = verifyQuotaCap({ ...cap, stock: 1, capacity: 1, growthRate: 0,
    quota: 1e-20, collapseThreshold: 1, margin: 0, harvestBound: 0, shockBound: 0 });
  assert.ok(result.valid);
  if (!result.valid) return;
  assert.equal(result.status, "violated");
  assert.equal(result.safe, false);
  assert.ok(result.exact.slack.startsWith("-"));
  assert.equal(result.exact.maximumQuota, "0");
});

test("exact threshold equality passes; an impossible reserve is not blamed on quota", () => {
  const exact = verifyQuotaCap({ ...cap, growthRate: 0, stock: 50, quota: 10,
    harvestBound: 0.5, shockBound: 5, collapseThreshold: 30, margin: 0 });
  assert.ok(exact.valid);
  if (!exact.valid) return;
  assert.equal(exact.status, "verified");
  assert.equal(exact.exact.slack, "0");
  const impossible = verifyQuotaCap({ ...cap, growthRate: 0, stock: 10, quota: 0, shockBound: 5, collapseThreshold: 6, margin: 0 });
  assert.ok(impossible.valid);
  if (!impossible.valid) return;
  assert.equal(impossible.status, "unavoidable");
  assert.equal(impossible.maximumQuota, null);
});

test("collapsed resources do not receive a recovery certificate", () => {
  const result = verifyQuotaCap({ ...cap, collapsed: true, stock: 80, quota: 1 });
  assert.ok(result.valid);
  if (!result.valid) return;
  assert.equal(result.status, "collapsed");
  assert.equal(result.safe, false);
  assert.equal(result.growth, 0);
  assert.equal(result.worstCaseStock, 79);
  assert.equal(result.maximumQuota, null);
});

test("zero target respects the zero clamp even if an envelope shock exhausts stock", () => {
  const result = verifyQuotaCap({ ...cap, collapseThreshold: 0, margin: 0, shockBound: 1000, quota: 50 });
  assert.ok(result.valid);
  if (!result.valid) return;
  assert.equal(result.status, "verified");
  assert.equal(result.worstCaseStock, 0);
  assert.equal(result.maximumQuota, 50);
});

test("invalid physical parameters are rejected and all outputs remain JSON-safe", () => {
  for (const update of [{ capacity: 0 }, { growthRate: 1.1 }, { quota: -1 },
    { stock: NaN }, { harvestBound: Infinity }, { shockBound: -1 },
    { quota: 51 }, { margin: 61 }, { stock: 201 }]) {
    assert.equal(verifyQuotaCap({ ...cap, ...update }).status, "invalid");
  }
  assert.equal(analyzeFixedHarvest({ capacity: 1, growthRate: NaN, quota: 0, collapseThreshold: 0 }).status, "invalid");
  const tiny = verifyQuotaCap({ ...cap, capacity: Number.MIN_VALUE, stock: Number.MIN_VALUE,
    growthRate: 0, quota: 0, collapseThreshold: 0, margin: 0, harvestBound: 0, shockBound: 0 });
  assert.ok(tiny.valid);
  assert.equal(JSON.stringify(tiny).includes("null"), false);
});

test("allocator proposals agree with the separate exact checker", () => {
  for (const stock of [0, 10, 10.1, 33.3, 50, 99.9, 100, 110]) {
    const r = { def: { id: "r", name: "r", capacityK: 100, regenRate: 0.2, collapseThreshold: 10, valuePerUnit: 1 }, amount: stock, collapsed: false };
    const envelope = { harvestBound: 0.3, shockBound: 5, margin: 2 };
    const candidate = resourceQuota(r, envelope);
    const checked = verifyQuotaCap({ stock, capacity: 100, growthRate: 0.2, quota: candidate.cap, collapseThreshold: 10, ...envelope, collapsed: false });
    assert.equal(candidate.certified, checked.safe);
    if (stock >= 20) assert.equal(checked.safe, true);
  }
});
