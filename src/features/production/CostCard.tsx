import { Coins } from "lucide-react";
import type { CostEstimate } from "../../domain/production/costEstimate";

const usd = (value: number) => `$${value.toLocaleString("en-US")}`;

/** An illustrative planning range. It is never presented as a quote. */
export function CostCard({ estimate }: { estimate: CostEstimate }) {
  return (
    <section aria-label="Illustrative material cost" className="rounded-xl border border-line/70 bg-black/15 p-3">
      <div className="flex items-start gap-2.5">
        <Coins className="mt-0.5 h-4 w-4 text-amber-300" />
        <div>
          <h3 className="text-[11px] font-semibold text-slate-200">Illustrative planning range</h3>
          <p className="mt-1 font-mono text-lg font-semibold text-slate-100">
            {usd(estimate.low)} – {usd(estimate.high)} <span className="text-[10px] font-normal text-slate-500">{estimate.currency}, materials only</span>
          </p>
        </div>
      </div>
      <ul className="mt-2 space-y-1">
        {estimate.assumptions.map((assumption) => (
          <li key={assumption} className="text-[9px] leading-relaxed text-slate-500">
            • {assumption}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[9px] font-medium text-amber-200/80">Not a quote. Get local supplier pricing before ordering.</p>
    </section>
  );
}
