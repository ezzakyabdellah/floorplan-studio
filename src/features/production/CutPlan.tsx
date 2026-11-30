import { AlertTriangle } from "lucide-react";
import type { CutOptimization } from "../../domain/production/cutOptimizer";
import { formatLength } from "../../domain/stairs/units";
import type { ProjectState } from "../../domain/stairs/types";
import { cn } from "../../shared/ui/cn";

const COLORS = ["bg-cyan-300", "bg-emerald-300", "bg-amber-300", "bg-violet-300"];

/** One bar per stock piece, cuts drawn to scale; the grey tail is offcut plus kerf. */
export function CutPlan({ result, units, displayUnit }: { result: CutOptimization; units: ProjectState["units"]; displayUnit: ProjectState["displayUnit"] }) {
  const fmt = (value: number) => formatLength(value, units, displayUnit);
  return (
    <section aria-label="Stock cutting plan" className="rounded-xl border border-line/70 bg-black/15 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-[11px] font-semibold text-slate-200">Stock cutting plan</h3>
          <p className="mt-1 text-[9px] text-slate-500">Best-fit decreasing · kerf {fmt(result.kerf)} per cut</p>
        </div>
        <div className="text-right">
          <p className="font-mono text-[11px] text-slate-200">{result.totalWastePercent.toFixed(1)}% waste</p>
          <p className="text-[9px] text-slate-500">
            {fmt(result.totalStock)} stock · {fmt(result.totalCut)} cut
          </p>
        </div>
      </div>

      {result.oversizedCuts.length > 0 ? (
        <div role="alert" className="mt-3 flex items-start gap-2 rounded-lg border border-amber-500/25 bg-amber-500/[0.07] p-2.5 text-[10px] leading-relaxed text-amber-100">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <div>
            <p className="font-semibold">
              {result.oversizedCuts.length} cut{result.oversizedCuts.length === 1 ? " is" : "s are"} longer than the longest standard stock and need custom lengths:
            </p>
            <ul className="mt-1 list-disc pl-4">
              {result.oversizedCuts.map((cut) => (
                <li key={`${cut.stockProfile}-${cut.label}`}>
                  {cut.label} ({cut.stockProfile}) · {fmt(cut.length)}
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}

      <div className="mt-3 space-y-3">
        {result.groups.map((group) => (
          <div key={group.id}>
            <p className="mb-1 text-[9px] font-semibold uppercase tracking-wider text-slate-500">
              {group.stockProfile} · {group.material}
            </p>
            <div className="space-y-1.5">
              {group.patterns.map((pattern, index) => (
                <div key={`${group.id}-${index}`} className="flex items-center gap-2">
                  <span className="w-12 shrink-0 text-[9px] text-slate-500">Stock {index + 1}</span>
                  <div className="flex h-5 min-w-0 flex-1 overflow-hidden rounded border border-line/70 bg-black/30" role="img" aria-label={`Cut pattern ${index + 1}${pattern.customStock ? " (custom stock)" : ""}`}>
                    {pattern.cuts.map((cut, cutIndex) => (
                      <div
                        key={`${cut.label}-${cutIndex}`}
                        title={`${cut.label}: ${fmt(cut.length)}`}
                        className={cn("flex min-w-0 items-center justify-center overflow-hidden border-r border-black/30 px-0.5 text-[8px] text-slate-950", COLORS[cutIndex % COLORS.length])}
                        style={{ width: `${(cut.length / pattern.stockLength) * 100}%` }}
                      >
                        <span className="truncate">{cut.label.replace(/ \d+$/, "")}</span>
                      </div>
                    ))}
                    <div className="h-full min-w-0 flex-1 bg-slate-700/80" title={`Offcut and kerf: ${fmt(pattern.offcut + pattern.kerfWaste)}`} />
                  </div>
                  <span className={cn("w-24 shrink-0 text-right font-mono text-[8px]", pattern.customStock ? "text-amber-300" : "text-slate-500")}>
                    {fmt(pattern.stockLength)}
                    {pattern.customStock ? " custom" : ""}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ))}
        {result.groups.length === 0 ? <p className="text-[10px] text-slate-500">No stock-length cuts in this manifest.</p> : null}
      </div>

      <div className="mt-3 space-y-1 border-t border-line/60 pt-2">
        {result.assumptions.map((assumption) => (
          <p key={assumption} className="text-[9px] leading-relaxed text-slate-600">
            • {assumption}
          </p>
        ))}
      </div>
    </section>
  );
}
