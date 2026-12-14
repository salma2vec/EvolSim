import { collectInterventionPanel, replayInterventionPanel } from "../lib/research/interventionReplay";
import { DEFAULT_INTERVENTION_PROTOCOL } from "../lib/research/interventionProtocol";

const args = process.argv.slice(2);
const help = "Usage: intervention-panel.ts run --output DIRECTORY [--smoke]\n       intervention-panel.ts replay DIRECTORY\n\nRun writes every planned outcome into a new or empty local directory.\nReplay checks source/seed bindings, scalar accounting and full fixed-policy reproduction.\nNo LLM or network calls are made. Smoke uses two seeds and twelve steps.";

async function main() {
  if (args.length === 0 || args.includes("--help") || args.includes("-h")) { console.log(help); return; }
  const command = args.shift();
  if (command === "run") {
    const smoke = args.includes("--smoke");
    const remaining = args.filter(a => a !== "--smoke");
    if (remaining.length !== 2 || remaining[0] !== "--output" || !remaining[1] || args.filter(a => a === "--smoke").length > 1) throw new Error(help);
    const protocol = smoke ? { ...DEFAULT_INTERVENTION_PROTOCOL, seeds: DEFAULT_INTERVENTION_PROTOCOL.seeds.slice(0, 2), horizon: 12 } : DEFAULT_INTERVENTION_PROTOCOL;
    const result = await collectInterventionPanel(remaining[1], protocol, (seed, runs) => console.error(JSON.stringify({ seed, runs, retained: true })));
    console.log(JSON.stringify({ directory: result.directory, runs: result.runs, auditedTransitions: result.auditedTransitions, conditionalViolations: result.conditionalViolations }));
    return;
  }
  if (command === "replay" && args.length === 1) {
    const result = await replayInterventionPanel(args[0]); console.log(JSON.stringify(result));
    if (!result.valid) process.exitCode = 1;
    return;
  }
  throw new Error(help);
}

main().catch(error => { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; });
