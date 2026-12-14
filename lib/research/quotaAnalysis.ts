/**
 * Scalar diagnostics for a declared logistic resource model.
 *
 * Equilibria concern R' = R + g R (1 - R/K) - q with a fixed harvest q,
 * no noise, and an active resource. They do not describe the coupled species
 * dynamics or an already collapsed resource.
 *
 * The cap checker independently evaluates the one-step lower envelope
 * R + g R (1 - R/K) - q (1 + h) - s >= threshold + margin.
 * Here h and s are declared deterministic bounds. Gaussian draws have no
 * finite universal bound, so this is conditional on the specified envelope.
 *
 * Decisions use exact rational arithmetic on the supplied IEEE-754 values.
 * Approximate numbers are display values; the decimal-looking inputs are
 * interpreted as their actual binary values, not as exact decimal strings.
 * No production quota allocator or simulation helper is called.
 */

export interface FixedHarvestInput {
  capacity: number;
  growthRate: number;
  quota: number;
  collapseThreshold: number;
}

export type ThresholdRelation = "below" | "at" | "above";
export interface Equilibrium {
  stock: number;
  multiplier: number;
  stability: "repelling" | "locally_attracting" | "semistable";
  thresholdRelation: ThresholdRelation;
  survivesCollapseRule: boolean;
}

export type FixedHarvestResult =
  | { valid: false; status: "invalid"; reason: string }
  | {
      valid: true;
      status: "two_equilibria" | "critical_equilibrium" | "no_equilibrium" | "continuum";
      maximumSustainableYield: number;
      maximumSustainableYieldExact: string;
      equilibria: Equilibrium[];
      continuum?: { lower: number; upper: number; stability: "neutral" };
      reason?: string;
      scope: string;
    };

export interface QuotaCapInput extends FixedHarvestInput {
  stock: number;
  harvestBound: number;
  shockBound: number;
  margin: number;
  collapsed: boolean;
}

export type QuotaCapResult =
  | { valid: false; status: "invalid"; safe: false; reason: string }
  | {
      valid: true;
      status: "verified" | "violated" | "unavoidable" | "collapsed";
      safe: boolean;
      growth: number;
      worstCaseStock: number;
      target: number;
      slack: number;
      maximumQuota: number | null;
      exact: {
        growth: string;
        worstCaseStock: string;
        target: string;
        slack: string;
        maximumQuota: string | null;
      };
      scope: string;
    };

type Rational = { n: bigint; d: bigint };
const ZERO: Rational = { n: 0n, d: 1n };
const ONE: Rational = { n: 1n, d: 1n };

function gcd(a: bigint, b: bigint): bigint {
  a = a < 0n ? -a : a;
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}

function fraction(n: bigint, d = 1n): Rational {
  if (d === 0n) throw new Error("zero rational denominator");
  if (d < 0n) [n, d] = [-n, -d];
  const common = gcd(n, d);
  return { n: n / common, d: d / common };
}

function fromNumber(value: number): Rational {
  if (!Number.isFinite(value)) throw new Error("nonfinite scalar");
  if (value === 0) return ZERO;
  const bytes = new DataView(new ArrayBuffer(8));
  bytes.setFloat64(0, value, false);
  const bits = bytes.getBigUint64(0, false);
  const exponent = Number((bits >> 52n) & 0x7ffn);
  let numerator = bits & ((1n << 52n) - 1n);
  if (exponent !== 0) numerator += 1n << 52n;
  if ((bits >> 63n) !== 0n) numerator = -numerator;
  const shift = exponent === 0 ? -1074 : exponent - 1023 - 52;
  return shift >= 0
    ? fraction(numerator << BigInt(shift))
    : fraction(numerator, 1n << BigInt(-shift));
}

function add(a: Rational, b: Rational): Rational { return fraction(a.n * b.d + b.n * a.d, a.d * b.d); }
function sub(a: Rational, b: Rational): Rational { return fraction(a.n * b.d - b.n * a.d, a.d * b.d); }
function mul(a: Rational, b: Rational): Rational { return fraction(a.n * b.n, a.d * b.d); }
function div(a: Rational, b: Rational): Rational { return fraction(a.n * b.d, a.d * b.n); }
function compare(a: Rational, b: Rational): number {
  const difference = a.n * b.d - b.n * a.d;
  return difference < 0n ? -1 : difference > 0n ? 1 : 0;
}
function min(a: Rational, b: Rational): Rational { return compare(a, b) <= 0 ? a : b; }
function max(a: Rational, b: Rational): Rational { return compare(a, b) >= 0 ? a : b; }
function exact(value: Rational): string { return value.d === 1n ? String(value.n) : `${value.n}/${value.d}`; }

// Convert for display without Infinity/Infinity on subnormal input rationals.
function approximate(value: Rational): number {
  if (value.n === 0n) return 0;
  const sign = value.n < 0n ? -1 : 1;
  const numerator = value.n < 0n ? -value.n : value.n;
  const nShift = Math.max(0, numerator.toString(2).length - 53);
  const dShift = Math.max(0, value.d.toString(2).length - 53);
  const mantissa = Number(numerator >> BigInt(nShift)) / Number(value.d >> BigInt(dShift));
  // Multiplying in two stages retains subnormal results when the exponent
  // alone would underflow before being multiplied by a mantissa above one.
  const power = nShift - dShift;
  const scaled = power < -1022
    ? (mantissa * 2 ** -1022) * 2 ** (power + 1022)
    : mantissa * 2 ** power;
  return sign * scaled;
}

function scalar(name: string, value: unknown, lower: number, upper: number): asserts value is number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < lower || value > upper) {
    throw new Error(`${name} must be a finite number in [${lower}, ${upper}]`);
  }
}

function validateCommon(input: FixedHarvestInput): void {
  if (input === null || typeof input !== "object") throw new Error("provide a scalar model object");
  scalar("capacity", input.capacity, 0, 1e12);
  if (input.capacity === 0) throw new Error("capacity must be positive");
  scalar("growthRate", input.growthRate, 0, 1);
  scalar("quota", input.quota, 0, 1e12);
  scalar("collapseThreshold", input.collapseThreshold, 0, input.capacity);
}

function growthAt(stock: Rational, capacity: Rational, growthRate: Rational): Rational {
  return mul(mul(growthRate, stock), sub(ONE, div(stock, capacity)));
}

/** Determine a root's threshold position without rounding its square root. */
function rootThresholdRelation(input: FixedHarvestInput, upperRoot: boolean): ThresholdRelation {
  const capacity = fromNumber(input.capacity);
  const threshold = fromNumber(input.collapseThreshold);
  const half = div(capacity, fraction(2n));
  const side = compare(threshold, half);
  if (!upperRoot && side > 0) return "below";
  if (upperRoot && side < 0) return "above";
  const relation = compare(growthAt(threshold, capacity, fromNumber(input.growthRate)), fromNumber(input.quota));
  if (relation === 0) return "at";
  return (upperRoot ? relation > 0 : relation < 0) ? "above" : "below";
}

export function analyzeFixedHarvest(input: FixedHarvestInput): FixedHarvestResult {
  try {
    validateCommon(input);
    const capacity = fromNumber(input.capacity);
    const rate = fromNumber(input.growthRate);
    const quota = fromNumber(input.quota);
    const msy = div(mul(rate, capacity), fraction(4n));
    const base = {
      valid: true as const,
      maximumSustainableYield: approximate(msy),
      maximumSustainableYieldExact: exact(msy),
      equilibria: [] as Equilibrium[],
      scope: "Fixed actual harvest, active scalar logistic map, zero noise; coupled population and policy dynamics excluded.",
    };
    if (input.growthRate === 0) {
      return input.quota === 0
        ? { ...base, status: "continuum", continuum: { lower: input.collapseThreshold, upper: input.capacity, stability: "neutral" } }
        : { ...base, status: "no_equilibrium", reason: "Positive fixed harvest with zero regeneration." };
    }
    const relation = compare(quota, msy);
    if (relation > 0) return { ...base, status: "no_equilibrium", reason: "Harvest exceeds gK/4." };
    if (relation === 0) {
      const thresholdRelation = rootThresholdRelation(input, true);
      return {
        ...base, status: "critical_equilibrium",
        equilibria: [{ stock: input.capacity / 2, multiplier: 1, stability: "semistable",
          thresholdRelation, survivesCollapseRule: thresholdRelation !== "below" }],
        reason: "Double root; attracting from above and repelling below. Multiplier one does not imply two-sided stability.",
      };
    }
    const discriminant = sub(ONE, div(quota, msy));
    const root = Math.sqrt(approximate(discriminant));
    // Rationalization avoids cancellation in 1 - sqrt(discriminant) for tiny q.
    const lower = input.quota === 0 ? 0 : approximate(div(div(mul(fraction(2n), quota), rate), fromNumber(1 + root)));
    const upper = input.capacity - lower;
    const equilibria = [false, true].map((isUpper): Equilibrium => {
      const thresholdRelation = rootThresholdRelation(input, isUpper);
      return {
        stock: isUpper ? upper : lower,
        multiplier: isUpper ? 1 - input.growthRate * root : 1 + input.growthRate * root,
        stability: isUpper ? "locally_attracting" : "repelling",
        thresholdRelation, survivesCollapseRule: thresholdRelation !== "below",
      };
    });
    return { ...base, status: "two_equilibria", equilibria };
  } catch (error) {
    return { valid: false, status: "invalid", reason: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * Verify an externally proposed actual aggregate quota; this does not generate
 * or trust an allocator's certificate. A displayed maximumQuota is approximate
 * and must be checked again if used as a quota. No time-uniform safety claim.
 */
export function verifyQuotaCap(input: QuotaCapInput): QuotaCapResult {
  try {
    validateCommon(input);
    scalar("stock", input.stock, 0, 1e12);
    scalar("harvestBound", input.harvestBound, 0, 1e12);
    scalar("shockBound", input.shockBound, 0, 1e12);
    scalar("margin", input.margin, 0, input.capacity);
    if (typeof input.collapsed !== "boolean") throw new Error("collapsed must be a boolean");
    if (input.quota > input.stock) throw new Error("an actual quota cannot exceed available stock");
    const stock = fromNumber(input.stock), capacity = fromNumber(input.capacity);
    if (input.stock > 1.1 * input.capacity) throw new Error("stock must not exceed the engine storage ceiling");
    const quota = fromNumber(input.quota);
    const target = add(fromNumber(input.collapseThreshold), fromNumber(input.margin));
    if (compare(target, capacity) > 0) throw new Error("threshold plus margin must not exceed capacity");
    const growth = input.collapsed ? ZERO : growthAt(stock, capacity, fromNumber(input.growthRate));
    const shock = input.collapsed ? ZERO : fromNumber(input.shockBound);
    const harvestFactor = input.collapsed ? ONE : add(ONE, fromNumber(input.harvestBound));
    const noHarvest = sub(add(stock, growth), shock);
    const rawWorst = sub(noHarvest, mul(quota, harvestFactor));
    // The simulator's upper clamp cannot cross a target <= K. The lower
    // clamp is included; in particular threshold=margin=0 is always feasible.
    const worst = input.collapsed ? max(ZERO, rawWorst)
      : min(div(mul(fraction(11n), capacity), fraction(10n)), max(ZERO, rawWorst));
    const slack = sub(worst, target);
    const unavoidable = compare(max(ZERO, noHarvest), target) < 0;
    const maximum = input.collapsed || unavoidable ? null
      : target.n === 0n ? stock
      : min(stock, max(ZERO, div(sub(noHarvest, target), harvestFactor)));
    const safe = !input.collapsed && compare(slack, ZERO) >= 0;
    return {
      valid: true,
      status: input.collapsed ? "collapsed" : unavoidable ? "unavoidable" : safe ? "verified" : "violated",
      safe,
      growth: approximate(growth), worstCaseStock: approximate(worst),
      target: approximate(target), slack: approximate(slack),
      maximumQuota: maximum === null ? null : approximate(maximum),
      exact: { growth: exact(growth), worstCaseStock: exact(worst), target: exact(target),
        slack: exact(slack), maximumQuota: maximum === null ? null : exact(maximum) },
      scope: "One step within the declared deterministic noise envelope, using exact binary-input rationals. Gaussian draws outside the envelope, floating-point engine error and future steps are not certified.",
    };
  } catch (error) {
    return { valid: false, status: "invalid", safe: false, reason: error instanceof Error ? error.message : String(error) };
  }
}
