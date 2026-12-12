import { AlertTriangle, CheckCircle2, CircleAlert, Info, ShieldCheck, X } from "lucide-react";
import { complianceFocus, type ComplianceCheck, type ComplianceStatus } from "../../domain/floorplan/compliance";
import { useFloorPlanStore } from "../../state/floorPlanStore";
import { selectCompliance } from "../../state/floorPlanSelectors";
import { cn } from "../../shared/ui/cn";

const STATUS: Record<ComplianceStatus, { icon: typeof CheckCircle2; iconClass: string; badge: string }> = {
  pass: { icon: CheckCircle2, iconClass: "text-emerald-400", badge: "bg-emerald-500/10 text-emerald-300 border-emerald-500/20" },
  warning: { icon: Info, iconClass: "text-amber-400", badge: "bg-amber-500/10 text-amber-300 border-amber-500/20" },
  fail: { icon: AlertTriangle, iconClass: "text-rose-400", badge: "bg-rose-500/10 text-rose-300 border-rose-500/20" },
};

function CheckRow({ check }: { check: ComplianceCheck }) {
  const styles = STATUS[check.status];
  const Icon = styles.icon;
  const select = useFloorPlanStore((s) => s.select);
  const setActiveTool = useFloorPlanStore((s) => s.setActiveTool);

  const focus = () => {
    const target = complianceFocus(check);
    if (!target) return;
    setActiveTool("select");
    select(target);
  };

  return (
    <button
      type="button"
      onClick={focus}
      className={cn(
        "w-full rounded-xl border border-line/70 bg-panel-raised/60 p-3 text-left transition",
        check.relatedId ? "hover:border-accent/40 hover:bg-panel-raised" : "cursor-default",
      )}
    >
      <div className="flex items-start gap-2.5">
        <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", styles.iconClass)} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[12px] font-semibold tracking-wide text-slate-100">{check.title}</p>
            <span className={cn("rounded-full border px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider", styles.badge)}>{check.status}</span>
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-400">{check.detail}</p>
          {check.fix && <p className="mt-1 text-[11px] leading-relaxed text-slate-300">Fix: {check.fix}</p>}
        </div>
      </div>
    </button>
  );
}

export function CompliancePanel() {
  const walls = useFloorPlanStore((s) => s.doc.walls);
  const openings = useFloorPlanStore((s) => s.doc.openings);
  const setPanel = useFloorPlanStore((s) => s.setPanel);
  const report = selectCompliance({ walls, openings });

  const issues = report.failCount + report.warningCount;
  const tone = report.allPassing ? "ok" : report.failCount > 0 ? "fail" : "warn";
  const SummaryIcon = tone === "ok" ? CheckCircle2 : tone === "fail" ? AlertTriangle : CircleAlert;
  const toneBox = { ok: "border-emerald-500/20 bg-emerald-500/[0.06]", fail: "border-rose-500/20 bg-rose-500/[0.06]", warn: "border-amber-500/20 bg-amber-500/[0.06]" }[tone];
  const toneIcon = { ok: "text-emerald-400", fail: "text-rose-400", warn: "text-amber-400" }[tone];

  return (
    <aside aria-label="Spatial compliance" className="flex w-80 shrink-0 flex-col border-l border-line bg-panel">
      <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-accent/20 bg-accent/10">
            <ShieldCheck className="h-4 w-4 text-accent" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-100">Spatial Compliance</h2>
            <p className="mt-0.5 text-[10px] uppercase tracking-[0.14em] text-slate-500">Live rule checking</p>
          </div>
        </div>
        <button type="button" onClick={() => setPanel(null)} aria-label="Close compliance panel" className="rounded-lg p-1.5 text-slate-500 hover:bg-white/5 hover:text-slate-200">
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
        <div role="status" className={cn("rounded-xl border p-3.5", toneBox)}>
          <div className="flex items-center gap-3">
            <SummaryIcon className={cn("h-6 w-6", toneIcon)} />
            <div>
              <p className="text-sm font-semibold text-slate-100">{report.allPassing ? "All checks passing" : `${issues} issue${issues === 1 ? "" : "s"} found`}</p>
              <p className="text-[11px] text-slate-400">
                {report.passCount} passed · {report.failCount} failed · {report.warningCount} warning{report.warningCount === 1 ? "" : "s"}
              </p>
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">Checks</p>
          {report.checks.map((check) => (
            <CheckRow key={check.id} check={check} />
          ))}
        </div>

        <div className="rounded-xl border border-line/70 bg-black/20 p-3">
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">Active rules</p>
          <ul className="mt-2 space-y-2 text-[11px] leading-relaxed text-slate-400">
            <li>Doorways must be at least 32 in (0.81 m) clear width for egress.</li>
            <li>Every wall must connect to another wall at one of its endpoints.</li>
            <li>Every enclosed room must be reachable by doors from an entrance.</li>
          </ul>
        </div>
      </div>

      <div className="border-t border-line px-4 py-3 text-[10px] text-slate-500">Select an issue to focus the related wall or opening in the plan.</div>
    </aside>
  );
}
