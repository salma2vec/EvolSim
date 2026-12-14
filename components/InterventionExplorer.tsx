"use client";

import { useEffect, useMemo, useState } from "react";
import type { InterventionProtocol, InterventionArm } from "@/lib/research/interventionProtocol";
import type { InterventionRun } from "@/lib/research/interventionRunner";
import type { summarizeInterventions } from "@/lib/research/interventionStatistics";

const ARMS: InterventionArm[] = ["none", "fixed", "bounded"];
const LABEL = { none: "No cap", fixed: "Fixed quota", bounded: "State-dependent cap" };
const COLOR = { none: "#a8a29e", fixed: "#d9b677", bounded: "#8dc4bb" };
const DASH: Record<InterventionArm, string | undefined> = { none: "8 5", fixed: "2 4", bounded: undefined };
type Summary = ReturnType<typeof summarizeInterventions>;
type SeedData = { seed: number; runs: InterventionRun[]; tape: unknown };
const number = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 });

export default function InterventionExplorer({ protocol, summary }: { protocol: InterventionProtocol; summary: Summary }) {
  const [seed, setSeed] = useState(protocol.seeds[0]);
  const [policy, setPolicy] = useState(protocol.policies[0]);
  const [scenario, setScenario] = useState(protocol.scenarios[0].id);
  const [step, setStep] = useState(protocol.horizon);
  const [data, setData] = useState<SeedData | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController(); setData(null); setError("");
    fetch(`/api/research/interventions?seed=${seed}`, { signal: controller.signal })
      .then(response => { if (!response.ok) throw new Error("Recorded trajectory could not be loaded."); return response.json(); })
      .then((payload: SeedData) => {
        if (controller.signal.aborted) return;
        if (payload.seed !== seed || !Array.isArray(payload.runs) ||
            payload.runs.some(run => run.seed !== seed || run.protocolSha !== summary.protocolSha)) throw new Error("Recorded seed or protocol does not match.");
        setData(payload);
      })
      .catch(reason => { if (!controller.signal.aborted) setError(reason.message); });
    return () => controller.abort();
  }, [seed, summary.protocolSha]);
  // A changed selection must never label or export the previous seed while
  // the next effect is starting or an aborted response is settling.
  const selectedData = data?.seed === seed ? data : null;
  const runs = useMemo(() => selectedData?.runs.filter(r => r.policy === policy && r.scenario === scenario) ?? [], [selectedData, policy, scenario]);
  const group = summary.groups.find(g => g.policy === policy && g.scenario === scenario)!;
  const resource = runs[0]?.initialResources[0];
  const capacity = resource?.def.capacityK ?? 1;
  const target = resource ? resource.def.collapseThreshold + protocol.marginFraction * capacity : 0;
  const stockAt = (run: InterventionRun, t: number) => t === 0 ? run.initialResources[0].amount : run.resources[t - 1][0][0];
  const x = (t: number) => 52 + t / protocol.horizon * 748;
  const y = (stock: number) => 264 - stock / (capacity * 1.1) * 230;
  const exportSeed = () => {
    if (!selectedData) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(selectedData, null, 2)], { type: "application/json" }));
    const link = document.createElement("a"); link.href = url; link.download = `evolsim-seed-${seed}.json`;
    document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return <section className="mt-10 space-y-7">
    <div className="flex flex-wrap items-end gap-5 border-y border-stone-700 py-5">
      <label className="text-sm">Policy<select aria-label="Policy" className="mt-2 block border border-stone-600 bg-stone-950 px-3 py-2" value={policy} onChange={e => setPolicy(e.target.value as typeof policy)}>{protocol.policies.map(p => <option key={p}>{p}</option>)}</select></label>
      <label className="text-sm">Physical noise<select aria-label="Physical noise" className="mt-2 block border border-stone-600 bg-stone-950 px-3 py-2" value={scenario} onChange={e => setScenario(e.target.value)}>{protocol.scenarios.map(s => <option key={s.id} value={s.id}>{s.id}</option>)}</select></label>
      <label className="text-sm">Seed<select aria-label="Seed" className="mt-2 block border border-stone-600 bg-stone-950 px-3 py-2" value={seed} onChange={e => setSeed(Number(e.target.value))}>{protocol.seeds.map(s => <option key={s}>{s}</option>)}</select></label>
      <button className="btn ml-auto" disabled={!selectedData} onClick={exportSeed}>Export seed evidence</button>
    </div>
    {error ? <p role="alert">{error}</p> : !selectedData ? <p role="status">Loading paired trajectories…</p> : <>
      <div className="flex flex-wrap gap-6 text-sm">{ARMS.map(arm => <span key={arm} className="inline-flex items-center gap-2" style={{ color: COLOR[arm] }}>
        <svg width="36" height="12" aria-hidden="true"><line x1="0" x2="36" y1="6" y2="6" stroke={COLOR[arm]} strokeWidth="2" strokeDasharray={DASH[arm]} /></svg>{LABEL[arm]}</span>)}</div>
      <svg role="img" aria-label={`Resource stock across ${protocol.horizon} steps; seed ${seed}`} aria-describedby="resource-plot-description" viewBox="0 0 840 300" className="w-full border border-stone-800 bg-stone-950">
        {[0, 0.5, 1].map(f => <g key={f}><line x1="52" x2="800" y1={y(f * capacity)} y2={y(f * capacity)} stroke="#44403c" /><text x="44" y={y(f * capacity) + 4} textAnchor="end" fill="#a8a29e" fontSize="11">{Math.round(f * 100)}%</text></g>)}
        <line x1="52" x2="800" y1={y(target)} y2={y(target)} stroke="#bfa8c7" strokeDasharray="5 5" />
        <text x="800" y={y(target) - 6} textAnchor="end" fill="#bfa8c7" fontSize="11">Reserve floor</text>
        {runs.map(run => <polyline key={run.arm} data-testid={`trajectory-${run.arm}`} points={Array.from({ length: protocol.horizon + 1 }, (_, t) => `${x(t)},${y(stockAt(run, t))}`).join(" ")} fill="none" stroke={COLOR[run.arm]} strokeWidth="2" strokeDasharray={DASH[run.arm]} />)}
        <line x1={x(step)} x2={x(step)} y1="24" y2="264" stroke="#f5f5f4" strokeOpacity="0.5" />
        <text x="52" y="286" fill="#a8a29e" fontSize="11">0</text><text x="800" y="286" textAnchor="end" fill="#a8a29e" fontSize="11">Step {protocol.horizon}</text>
      </svg>
      <p id="resource-plot-description" className="text-sm text-stone-400">Dashed: no cap. Dotted: fixed quota. Solid: state-dependent cap. The reserve line marks the one-step target; some states cannot satisfy it.</p>
      <label className="block text-sm">Inspect step <output data-testid="inspected-step">{step}</output><input aria-label="Inspect step" type="range" min="0" max={protocol.horizon} value={step} onChange={e => setStep(Number(e.target.value))} className="mt-3 w-full accent-stone-300" /></label>
      <div className="grid gap-4 md:grid-cols-3">{ARMS.map(arm => {
        const run = runs.find(r => r.arm === arm); if (!run) return null;
        const row = step > 0 ? run.resources[step - 1][0] : null;
        const previouslyCollapsed = step <= 1 ? run.initialResources[0].collapsed : run.resources[step - 2][0][1] === 1;
        return <article key={arm} className="border border-stone-700 p-5" data-testid={`detail-${arm}`}>
          <h2 className="text-xl" style={{ color: COLOR[arm] }}>{LABEL[arm]}</h2>
          <p className="mt-3 text-3xl font-mono">{number(stockAt(run, step) / capacity * 100)}%</p>
          <p className="text-xs text-stone-400">of capacity remaining at step {step}</p>
          {row && <dl className="mt-4 space-y-1 text-sm">
            <div className="flex justify-between"><dt>Credited harvest</dt><dd>{number(row[2])}</dd></div>
            <div className="flex justify-between"><dt>Withheld harvest</dt><dd>{number(row[3] - row[2])}</dd></div>
            <div className="flex justify-between"><dt>Resource</dt><dd>{row[1] ? "Collapsed" : "Active"}</dd></div>
            <div className="flex justify-between gap-4"><dt>Adverse-case stock</dt><dd>{number(row[4])}</dd></div>
            <div className="flex justify-between gap-4"><dt>Reserve target</dt><dd>{number(target)}</dd></div>
            <div className="flex justify-between gap-4"><dt>Adverse noise bounds</dt><dd>{previouslyCollapsed ? "Inactive after collapse" : row[5] ? "Satisfied" : "Exceeded"}</dd></div>
          </dl>}
        </article>;
      })}</div>
    </>}
    <section className="border-t border-stone-700 pt-7">
      <h2 className="text-2xl">All {protocol.seeds.length} seeds / {policy} / {scenario}</h2>
      <div className="mt-4 overflow-x-auto" tabIndex={0} role="region" aria-label="All-seed resource and population comparison"><table className="w-full text-left text-sm"><caption className="sr-only">Paired outcomes for all {protocol.seeds.length} seeds with {policy} policies and {scenario} noise.</caption><thead><tr className="border-b border-stone-700 text-stone-400"><th scope="col" className="py-3">Harvest rule</th><th scope="col">Runs with collapse</th><th scope="col">Mean credited harvest</th><th scope="col">Mean withheld harvest</th><th scope="col">Mean surviving-resource steps</th><th scope="col">Mean alive-species steps</th></tr></thead><tbody>
        {group.byArm.map(row => <tr key={row.arm} className="border-b border-stone-800"><th scope="row" className="py-3 font-normal" style={{ color: COLOR[row.arm] }}>{LABEL[row.arm]}</th><td>{row.collapsedRuns}/{row.runs}</td><td>{number(row.means.harvest)}</td><td>{number(row.means.withheld)}</td><td>{number(row.means.resourceSurvivalSteps)}</td><td>{number(row.means.aliveSpeciesSteps)}</td></tr>)}
      </tbody></table></div>
      <p className="mt-4 text-sm text-stone-400">Each seed uses the same physical disturbance tape across all three rules. Population and harvest can change because the intervention changes the trajectory. Species receive nominal harvest; execution noise changes physical depletion.</p>
    </section>
  </section>;
}
