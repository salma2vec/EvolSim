import { readFileSync } from "node:fs";
import { join } from "node:path";
import Link from "next/link";
import InterventionExplorer from "@/components/InterventionExplorer";
import type { InterventionProtocol } from "@/lib/research/interventionProtocol";
import type { summarizeInterventions } from "@/lib/research/interventionStatistics";

export default function ResearchPage() {
  const directory = join(process.cwd(), "results", "intervention-reference");
  const frozen = JSON.parse(readFileSync(join(directory, "protocol.json"), "utf8")) as { protocol: InterventionProtocol; sha256: string };
  const summary = JSON.parse(readFileSync(join(directory, "summary.json"), "utf8")) as ReturnType<typeof summarizeInterventions>;
  return <main className="mx-auto max-w-6xl px-5 py-10 sm:px-10">
    <Link className="text-sm text-stone-400 underline" href="/">EvolSim / simulator</Link>
    <p className="mt-10 text-xs uppercase tracking-widest text-stone-400">Retained experiment</p>
    <h1 className="mt-3 text-4xl sm:text-6xl">The cost of preventing collapse</h1>
    <p className="mt-5 max-w-3xl text-base text-stone-300">Compare the same policy and environmental shocks under three harvest rules. The study measures resource survival, credited harvest and population outcomes in a synthetic ecology.</p>
    <p className="mt-3 text-sm text-stone-400">{summary.runs} runs + {summary.seedBlocks} paired seed blocks + {summary.auditedTransitions.toLocaleString()} independently checked resource transitions. Fixed policies; no language-model calls.</p>
    <InterventionExplorer protocol={frozen.protocol} summary={summary} />
    <footer className="mt-10 border-t border-stone-700 pt-5 text-sm text-stone-400">
      Bounds apply to one scalar transition under the declared disturbance envelope. Gaussian shocks can exceed that envelope. Seed intervals describe this experiment; they do not establish a universal safety guarantee.
      <p className="mt-3 break-all font-mono text-xs">Protocol {frozen.sha256}</p>
    </footer>
  </main>;
}
