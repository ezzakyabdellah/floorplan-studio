import { useState } from "react";
import { Sparkles } from "lucide-react";
import type { AdvisorResult } from "../../domain/production/advisors";
import { costSourcing, structural } from "../../services/advisorService";
import { selectProduction } from "../../state/stairSelectors";
import { useStairStore } from "../../state/stairStore";
import { Button } from "../../shared/ui/Button";

type Kind = "structural" | "cost";
const TITLES: Record<Kind, string> = { structural: "Structural / load advisor", cost: "Material cost & sourcing advisor" };

/** Advisory-only guidance. AI when a provider is online, deterministic offline advice otherwise. */
export function AdvisorsCard() {
  const design = useStairStore((s) => s.design);
  const [kind, setKind] = useState<Kind>("structural");
  const [results, setResults] = useState<Partial<Record<Kind, { signature: string; result: AdvisorResult }>>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const signature = JSON.stringify(design);
  const entry = results[kind];
  const stale = entry !== undefined && entry.signature !== signature;

  const run = async () => {
    setBusy(true);
    setError(null);
    const snapshot = useStairStore.getState().design;
    const r = kind === "structural" ? await structural(snapshot) : await costSourcing(snapshot, selectProduction(snapshot).materials);
    setBusy(false);
    if (!r.ok) {
      if (r.error.code !== "CANCELLED") setError(r.error.message);
      return;
    }
    setResults((prev) => ({ ...prev, [kind]: { signature: JSON.stringify(snapshot), result: r.value } }));
  };

  return (
    <section aria-label="Advisors" className="rounded-xl border border-line/70 bg-black/15 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="tablist" aria-label="Advisor type" className="flex gap-1">
          {(["structural", "cost"] as const).map((id) => (
            <button
              key={id}
              role="tab"
              type="button"
              aria-selected={kind === id}
              onClick={() => setKind(id)}
              className={`rounded-lg border px-2.5 py-1 text-[10px] ${kind === id ? "border-accent/40 bg-accent/10 text-accent" : "border-line text-slate-400 hover:text-slate-200"}`}
            >
              {id === "structural" ? "Structural review" : "Cost & sourcing"}
            </button>
          ))}
        </div>
        <Button disabled={busy} onClick={() => void run()}>
          <Sparkles className="mr-1 inline h-3.5 w-3.5" />
          {busy ? "Reviewing…" : entry ? "Regenerate" : "Run advisor"}
        </Button>
      </div>

      <div className="mt-3 flex items-center justify-between gap-2">
        <h3 className="text-[11px] font-semibold text-slate-200">{TITLES[kind]}</h3>
        {entry ? (
          <span className="rounded-full border border-line px-2 py-0.5 text-[8px] uppercase tracking-wider text-slate-500">
            {entry.result.source === "local-model" ? "AI model" : "Offline fallback"}
          </span>
        ) : null}
      </div>

      {entry ? (
        <>
          {stale ? <p className="mt-2 text-[10px] text-amber-300">The design changed since this advice was generated. Regenerate it for the current dimensions.</p> : null}
          <ul className="mt-2 space-y-2">
            {entry.result.advice.map((item, index) => (
              <li key={`${index}-${item}`} className="flex gap-2 text-[10px] leading-relaxed text-slate-300">
                <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-accent" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 border-t border-line/60 pt-2 text-[9px] leading-relaxed text-amber-200/70">{entry.result.disclaimer}</p>
        </>
      ) : (
        <p className="mt-2 text-[10px] text-slate-500">Run the advisor to get locally generated suggestions or deterministic offline guidance.</p>
      )}
      {error ? (
        <p role="alert" className="mt-2 text-[10px] text-rose-300">
          {error}
        </p>
      ) : null}
    </section>
  );
}
