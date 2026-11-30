import { useMemo } from "react";
import { AlertTriangle, CheckCircle2, Info, ShieldCheck } from "lucide-react";
import type { AuditFinding } from "../../domain/stairs/types";
import { useStairStore } from "../../state/stairStore";
import { cn } from "../../shared/ui/cn";

const GROUPS: Array<{ status: AuditFinding["status"]; label: string; icon: typeof CheckCircle2; tone: string }> = [
  { status: "fail", label: "Failed", icon: AlertTriangle, tone: "text-rose-400" },
  { status: "warning", label: "Warnings", icon: Info, tone: "text-amber-400" },
  { status: "pass", label: "Passed", icon: CheckCircle2, tone: "text-emerald-400" },
];

function Finding({ item, icon: Icon, tone }: { item: AuditFinding; icon: typeof CheckCircle2; tone: string }) {
  return (
    <li className="rounded-lg border border-line/70 bg-black/20 p-2.5">
      <div className="flex items-start gap-2">
        <Icon className={cn("mt-0.5 h-3.5 w-3.5 shrink-0", tone)} aria-hidden />
        <div className="min-w-0">
          <p className="text-[11px] font-semibold text-slate-200">{item.title}</p>
          <p className="mt-0.5 text-[10px] leading-relaxed text-slate-400">{item.detail}</p>
          <p className="mt-1 text-[9px] leading-relaxed text-slate-600">{item.citation}</p>
        </div>
      </div>
    </li>
  );
}

/** Deterministic, informational code audit. Recomputed live from the design; AI never produces these results. */
export function AuditPanel() {
  const design = useStairStore((s) => s.design);
  const audit = useStairStore((s) => s.auditBuildingCode);
  const report = useMemo(() => audit(), [audit, design]);

  const summary =
    report.failCount > 0
      ? { text: "One or more checks failed.", box: "border-rose-500/20 bg-rose-500/[0.06] text-rose-200" }
      : report.warningCount > 0
        ? { text: "Review the warnings and confirm site conditions.", box: "border-amber-500/20 bg-amber-500/[0.06] text-amber-100" }
        : { text: "All implemented checks pass.", box: "border-emerald-500/20 bg-emerald-500/[0.06] text-emerald-200" };

  return (
    <aside aria-label="Building code audit" className="flex flex-col rounded-xl border border-line bg-panel/70">
      <div className="flex items-center gap-2 border-b border-line px-3.5 py-3">
        <ShieldCheck className="h-4 w-4 text-accent" />
        <div>
          <h3 className="text-[11px] font-semibold text-slate-100">Deterministic code audit</h3>
          <p className="text-[9px] text-slate-500">
            {report.passCount} pass · {report.failCount} fail · {report.warningCount} warning{report.warningCount === 1 ? "" : "s"}
          </p>
        </div>
      </div>
      <div className="space-y-3 p-3">
        <div role="status" className={cn("rounded-lg border p-2.5 text-[10px]", summary.box)}>
          {summary.text}
        </div>
        {GROUPS.map(({ status, label, icon, tone }) => {
          const items = report.findings.filter((f) => f.status === status);
          if (items.length === 0) return null;
          return (
            <section key={status} aria-label={label} className="space-y-1.5">
              <h4 className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                {label} ({items.length})
              </h4>
              <ul className="space-y-1.5">
                {items.map((item) => (
                  <Finding key={item.id} item={item} icon={icon} tone={tone} />
                ))}
              </ul>
            </section>
          );
        })}
        <p className="rounded-lg border border-line/70 bg-black/20 p-2.5 text-[9px] leading-relaxed text-slate-500">{report.disclaimer}</p>
      </div>
    </aside>
  );
}
