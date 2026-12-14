# Resource interventions with explicit costs

## Question

What changes when a central rule reduces a population's harvest to protect a
renewable resource? Measure collapse, credited harvest and population outcomes
together. Keeping a resource above a threshold is only one part of the result.

The study uses four existing fixed policies: cooperative, defector, conservative
and opportunistic. Each is run with no additional cap, a fixed aggregate quota,
and a state-dependent cap. All arms use the same production epoch path. The
central intervention can reduce an accessible allocation; it cannot add agents,
resources or harvest. It sees the resource state, which gives it more information
than the partially observed agents. It is an administrative control experiment.

## Model and arithmetic

For an active resource, the scalar update is:

```text
growth = g R (1 - R/K)
next = clamp(R + growth - H max(0, 1 + execution_error) + shock, 0, 1.1 K)
```

Collapse occurs below the resource's declared threshold and is irreversible.
After collapse, growth and noise stop; any remaining stock is reduced by nominal
harvest. The independent resource auditor checks both branches, clipping, valid
stock bounds and the identity of the resource definition.

Species receive nominal harvest H. Physical depletion includes the execution
factor, so credited harvest can differ from depleted stock. Both are explicit in
the accounting. This is a simulation convention, not a fitted ecological law.

Given harvest-factor excess bounded by h and adverse shock bounded by s, the
proposed aggregate cap is based on:

```text
R + growth - H (1+h) - s >= collapse_threshold + reserve_margin
```

The allocator leaves a numerical buffer and caps H by available stock. A separate
checker converts the supplied binary floating-point values into exact rational
numbers and recomputes the inequality. It reports verified, violated, unavoidable,
already collapsed or invalid. It does not call the allocator. A case with no
feasible harvest receives an explicit unavoidable result, rather than a recovery
certificate.

The checker certifies the scalar equation for one step inside the declared
envelope. It excludes numerical error in the floating-point engine and makes no
claim about all future steps. The study separately checks observed transitions.
Gaussian disturbances can exceed a finite envelope; every adverse-bound
exceedance remains in the records. The conditions are one-sided: harvest factor
must be at most 1+h and shock must be at least -s. A large favorable shock can
satisfy these conditions even when its magnitude exceeds three standard deviations.

`quotaAnalysis.ts` also analyzes fixed-harvest equilibria. For positive g, the
equilibrium equation has two roots below gK/4, one double root at gK/4 and no
active root above it. The lower root repels; the upper root attracts locally.
The double root is semistable: attraction from above does not protect a state
below it. Collapse-threshold admissibility is checked separately from stability.
These results concern the scalar, noiseless fixed-harvest map.

## Frozen experiment

The protocol fixes 12 seed blocks, 4 policies, 2 noise scenarios, 3 arms and an
80-step horizon before collection: 288 runs. Resource dynamics continue to the
fixed horizon even if every species has died; absent agents harvest zero. The
study holds productivity fixed while varying the scale of physical noise.

The mild scenario uses volatility 0.1 and harvest-noise scale 0.05. The volatile
scenario uses 0.5 and 0.15. The state-dependent cap uses three standard-deviation
units as its declared envelope and a reserve margin of 2% of carrying capacity.
The fixed quota uses gK/4. These are experimental settings, not inferred optimal
parameters or calibrated coverage probabilities.

A materialized disturbance tape holds one standardized harvest/shock pair for
each resource and step. Collapsing a resource does not consume another
resource's next draw. This builds on the repository's existing purpose-keyed
random streams; common random numbers were already present before this extension.
Observation noise also retains its existing keyed schedule.

The reported paired effect is treatment minus no-cap outcome within each seed.
Percentile bootstrap intervals resample entire seed pairs 2,000 times. Individual
steps are not treated as independent samples. Intervals describe uncertainty under
an independent-seed interpretation of this synthetic experiment. They are not
deterministic guarantees or estimates for real communities.

The variance comparison reports the observed variance of paired differences
alongside the sum of marginal sample variances. It does not claim a measured
runtime improvement or a separately executed independent-seed study.

## Retained outcomes

All 288 planned runs completed and 23,040 scalar transitions passed the
independent resource audit. The observed conditional-check violation count is
zero. This count is restricted to steps where the exact cap check passed and
the realized adverse disturbance conditions held.

| Policy / noise | No-cap collapse runs | Fixed-quota collapse runs | State-dependent-cap collapse runs |
| --- | ---: | ---: | ---: |
| Cooperative / mild | 0/12 | 0/12 | 0/12 |
| Cooperative / volatile | 3/12 | 3/12 | 0/12 |
| Defector / mild | 12/12 | 0/12 | 0/12 |
| Defector / volatile | 12/12 | 3/12 | 1/12 |
| Conservative / mild | 0/12 | 0/12 | 0/12 |
| Conservative / volatile | 0/12 | 0/12 | 0/12 |
| Opportunistic / mild | 0/12 | 0/12 | 0/12 |
| Opportunistic / volatile | 3/12 | 3/12 | 0/12 |

The state-dependent rule is not uniformly better than the fixed quota. Under
mild noise and defector policies, mean credited harvest is 290.05 with the
state-dependent cap versus 300.00 with the fixed quota; mean alive-species steps
are 157.33 versus 160.00. Under volatile noise, the corresponding harvest means
are 317.76 versus 257.89, and collapse occurs in 1 versus 3 of 12 runs.

That remaining capped failure is seed 42 under the volatile defector condition.
The transition starting at step 17 begins with stock 22.2378 and zero harvest;
its adverse-bound lower estimate is already below the reserve. The realized
stock reaches 16.7702 at plot step 18, below the collapse threshold of 20. No
available certificate was violated.

The volatile envelope cannot support indefinite worst-case survival even with
zero harvest: K=100 and g=0.15 allow at most 3.75 units of growth per step, while
the envelope admits a 15-unit adverse shock. Six consecutive worst-case shocks
can exhaust the margin from initial stock 80 to the collapse threshold 20.
This is a property of the declared model; a one-step certificate cannot remove it.

Withheld harvest is the difference from each arm's own already-resolved
allocation. It is not the difference in cumulative harvest between arms, because
earlier intervention changes later stocks, populations and requests. The compact
histories and paired bootstrap summaries remain in
[`results/intervention-reference`](../results/intervention-reference/).

The first collection stopped when exact checking exposed an existing floating
over-allocation at stock 1.2839161558216947: summed harvest exceeded supply by
2.220446049250313e-16. The production resolver now repairs only the rounded
overdraw, with a deterministic, nonincreasing adjustment. The full unchanged seed
set was recollected after that engine correction.

## Use and inspect

```bash
npm ci
npm run intervention:replay -- results/intervention-reference
npm run intervention:run -- --output local-runs/intervention-new
npm run intervention:replay -- local-runs/intervention-new
npm run dev
```

Open `/research` to select a policy, physical-noise scenario and seed. The plot
shows each rule against the same disturbances. A step control exposes credited
and withheld harvest, collapse status and envelope exceedances. Export downloads
the exact seed evidence shown in the page. The table keeps all seeds visible
alongside the selected trajectory.

Run directories preserve the frozen protocol, normalized tapes, compact resource
and population histories, source identities and summary. Replay checks planned
run completeness, independently audits physical transitions and recomputes
reported aggregates. It also reexecutes the fixed policies to check population
and action reproduction. A source hash establishes which code was recorded; it
does not authenticate a real-world measurement.

Existing LLM experiments and their failed numeric pretests remain separate. This
extension makes no provider calls and supplies no new evidence of LLM cooperation.

## Research context

- [Klein et al., 2024](https://arxiv.org/html/2409.02086v2) study random-draw
  alignment in branching agent simulations. Their work motivates preserving the
  identity of a physical draw across counterfactual paths.
- [Barbi, Yoran and Geva, REALM 2025](https://aclanthology.org/2025.realm-1.34/)
  study monitoring and interventions in multi-agent collaboration, including
  GovSim. Here the intervention is an explicit physical allocation rule.
- [Shen et al., AACL 2026](https://aclanthology.org/2026.aacl-long.3/) show that
  relational framing can change agreement and task outcomes differently. The
  lesson for this study is to retain primary outcomes and costs separately,
  rather than treating a single cooperation score as the result.

The numerical methods and statistical tools are established. This repository's
work is their integration into a source-bound, replayable intervention study with
independent scalar checks and an inspectable browser interface.
