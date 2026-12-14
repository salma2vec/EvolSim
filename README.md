# EvolSim

EvolSim studies what resource interventions change, and what they cost, in a
reproducible multi-agent ecology. Fixed policies make harvest decisions;
resource dynamics, population changes and irreversible collapse are explicit.

The new intervention study compares no cap, a fixed quota and a state-dependent
cap on shared environmental disturbances. It checks resource accounting
independently and verifies proposed one-step caps with exact rational arithmetic.

## Run

Node.js 22.12+.

```bash
npm ci
npm test
npm run typecheck
npm run intervention:replay -- results/intervention-reference
npm run dev
```

Open `/research` for the retained study. Select a policy, noise scenario and seed;
inspect each step and export its evidence. The main page remains the interactive
simulator.

For a fresh collection:

```bash
npm run intervention:run -- --output local-runs/intervention-new
npm run intervention:replay -- local-runs/intervention-new
```

## Measured results

The frozen panel has **288 runs, 12 seed blocks and 23,040 audited resource
transitions**. With volatile noise and defector policies, collapse occurred in
12/12 uncapped runs, 3/12 fixed-quota runs and 1/12 state-dependent-cap runs.

The state-dependent rule does not win every comparison. With mild noise and
defector policies, it delivered less cumulative harvest and fewer alive-species
steps than the fixed quota. All outcomes, withheld harvest, adverse-bound
exceedances and paired uncertainty estimates are retained.

[Method + complete results](docs/RESOURCE_INTERVENTIONS.md) /
[raw panel](results/intervention-reference/) /
[summary](results/intervention-reference/summary.json).

## Scope

These are fixed-policy experiments in a synthetic ecology. A cap certificate is
conditional on one declared scalar transition and bounded adverse disturbances;
Gaussian noise can exceed those bounds. Resource survival is reported alongside
population and harvest outcomes.

Optional LLM calls remain separate. The earlier strategic-response experiments
and failed numeric pretests are preserved; this study makes no model calls or new
claim about sustainable LLM cooperation.

CI checks tests, types, complete panel replay, a fresh smoke panel, the production
build and the browser's selection/export flow. [Scientific scope](docs/SCIENTIFIC_OBJECT.md)
and [model-usage audit](docs/LLM_USAGE_AUDIT.md) describe the broader simulator.

[ISC license](LICENSE).
