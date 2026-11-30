import { Eye } from "lucide-react";
import { formatLength } from "../../../domain/stairs/units";
import type { ProjectState } from "../../../domain/stairs/types";
import { cn } from "../../../shared/ui/cn";

type HeadroomState = "clear" | "low" | "unknown";

const BADGE: Record<HeadroomState, { text: string; tone: string }> = {
  clear: { text: "Clear", tone: "border-emerald-500/20 text-emerald-300" },
  low: { text: "Low clearance", tone: "border-rose-500/20 text-rose-300" },
  unknown: { text: "Not measured", tone: "border-amber-500/20 text-amber-300" },
};

type Props = {
  project: ProjectState;
  /** 0..1 position along the walking path. */
  progress: number;
  onProgress: (value: number) => void;
  showHeadroom: boolean;
  onShowHeadroom: (show: boolean) => void;
  belowCode: boolean;
};

/** An unmeasured headroom is shown as such, never as a derived pass. */
export function WalkthroughPanel({ project, progress, onProgress, showHeadroom, onShowHeadroom, belowCode }: Props) {
  const measured = project.stairParams.headroomClearance;
  const state: HeadroomState = measured === null ? "unknown" : belowCode ? "low" : "clear";
  const badge = BADGE[state];
  return (
    <section aria-label="Headroom walkthrough" className="rounded-xl border border-line bg-panel/70 p-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Eye className="h-4 w-4 text-accent" />
          <div>
            <h3 className="text-[11px] font-semibold text-slate-100">Headroom walkthrough</h3>
            <p className="text-[9px] text-slate-500">Camera at eye height</p>
          </div>
        </div>
        <span className={cn("rounded-full border px-2 py-1 text-[8px] uppercase", badge.tone)}>{badge.text}</span>
      </div>
      <label className="mt-3 block">
        <span className="mb-1 flex justify-between text-[9px] text-slate-500">
          <span>Walk position</span>
          <span>{Math.round(progress * 100)}%</span>
        </span>
        <input type="range" aria-label="Walk position" min={0} max={1} step={0.01} value={progress} onChange={(e) => onProgress(e.currentTarget.valueAsNumber)} className="w-full" />
      </label>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <div className="rounded-lg border border-line/70 bg-black/20 p-2">
          <p className="text-[8px] uppercase tracking-wider text-slate-500">Measured minimum</p>
          <p className="mt-1 font-mono text-[11px] text-slate-100">{measured === null ? "Not measured" : formatLength(measured, project.units, project.displayUnit)}</p>
        </div>
        <div className="rounded-lg border border-line/70 bg-black/20 p-2">
          <p className="text-[8px] uppercase tracking-wider text-slate-500">Code reference</p>
          <p className="mt-1 font-mono text-[11px] text-slate-100">80 in · IRC R311.7.2</p>
        </div>
      </div>
      <label className="mt-2 flex items-center gap-2 text-[9px] text-slate-400">
        <input type="checkbox" checked={showHeadroom} onChange={(e) => onShowHeadroom(e.currentTarget.checked)} />
        Show ceiling / clearance envelope
      </label>
      <p className="mt-2 text-[8px] leading-relaxed text-slate-600">
        The visualization treats the entered measured minimum as the upper-landing reference for a flat ceiling. Confirm actual ceiling location and headroom onsite.
      </p>
    </section>
  );
}
