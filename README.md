# EvolSim / The Third Pillar

EvolSim is a reproducible multi-agent commons simulator. Agents choose harvest requests, relations, governance parameters and optional treaties in a toy ecology with renewable resources, scarcity and irreversible collapse.

The working baseline uses four explicit policies: cooperative, defector, conservative and opportunistic. A seeded batch runner and browser interface share the simulation path. Restricted observations and semantic validation control which resources, species and actions each agent can reference. Invalid model decisions fail visibly.

## Run

Requires Node.js 22.12+.

```bash
npm ci
npm test
npm run typecheck
npm run build
npm run dev
```

Open the local URL printed by Next.js. Step / Play / Reset explore a trajectory; Export saves its history. The browser uses seed 12345 and a 200-step limit.

For a repeatable comparison:

```bash
npm run benchmark -- results/baseline.json
```

## Retained experiment

The [baseline panel](results/baseline-summary.json) compares four policies on the same five seeds, with 100 requested steps, shared environmental shocks and zero harvest noise. Resource collapse occurred in **1/5 cooperative, 5/5 defector, 0/5 conservative and 0/5 opportunistic runs**. Records include configurations, protocol versions and trajectory hashes.

This is a five-seed demonstration of the simulator. Fixed policies do not communicate or propose treaties, so this panel leaves institutional mechanisms unvalidated. Optional model calls are opt-in; the retained pilots do not establish sustainable LLM cooperation.

[Scientific scope](docs/SCIENTIFIC_OBJECT.md) / [evaluation surface](docs/EVALUATION_SURFACE.md) / [model-usage audit](docs/LLM_USAGE_AUDIT.md) / [related work](docs/POSITIONING.md). Local models use Ollama's [OpenAI-compatible interface](https://docs.ollama.com/api/openai-compatibility); the UI follows Tailwind's [browser requirements](https://tailwindcss.com/docs/upgrade-guide#browser-requirements).

[ISC license](LICENSE).
