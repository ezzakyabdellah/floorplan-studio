import { Ruler } from "lucide-react";
import { formatLength } from "../../domain/stairs/units";
import { useStairStore } from "../../state/stairStore";

function Metric({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="lift rounded-xl border border-line/70 bg-black/20 p-3">
      <p className="text-[9px] font-semibold uppercase tracking-[0.14em] text-slate-500">{label}</p>
      <p className="mt-1 font-mono text-lg font-semibold text-slate-100">{value}</p>
      {note ? <p className="mt-0.5 text-[10px] text-slate-500">{note}</p> : null}
    </div>
  );
}

/** Derived values only: everything here is recomputed from the inputs on every change and load. */
export function MetricsPanel() {
  const { projectType, units, displayUnit, stairParams: p, ladderParams: l, calculatedMetrics: m } = useStairStore((s) => s.design);
  const fmt = (value: number | null) => (value === null ? "Not measured" : formatLength(value, units, displayUnit));

  return (
    <section aria-label="Calculated metrics">
      <div className="mb-2 flex items-center gap-2">
        <Ruler className="h-3.5 w-3.5 text-accent" />
        <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">Calculated metrics</h3>
      </div>
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {projectType === "staircase" ? (
          <>
            <Metric label="Risers / treads" value={`${m.stepCount} / ${m.treadCount}`} />
            <Metric label="Unit rise" value={fmt(m.unitRise)} />
            <Metric label="Unit run" value={fmt(m.unitRun)} />
            <Metric label="Stringer length" value={fmt(m.stringerLength)} />
            <Metric label="Pitch angle" value={`${m.pitchAngleDegrees}°`} />
            {p.style === "spiral" ? (
              <Metric label="Walking-line development" value={fmt(m.totalWalkingRun)} note={`${p.spiralTurns} turn${p.spiralTurns === 1 ? "" : "s"} at centerline radius`} />
            ) : null}
            <Metric label="Plumb / level cuts" value={`${m.plumbCutAngleDegrees}° / ${m.levelCutAngleDegrees}°`} />
            <Metric label="Balusters" value={`${m.balusterCount}`} note={`${fmt(m.balusterClearGap)} max clear gap along ${fmt(m.balusterRailRun)} railing`} />
            <Metric label="Measured headroom" value={fmt(m.headroomClearance)} />
          </>
        ) : (
          <>
            <Metric label="Base setback" value={fmt(m.ladderBaseSetback)} note="1 unit out per 4 units up" />
            <Metric label="Setup angle" value={`${m.ladderAngleDegrees}°`} note="Approx. 75.5° target" />
            <Metric label="Required ladder length" value={fmt(m.ladderRequiredLength)} note="Includes 3 ft landing extension" />
            <Metric label="Minimum overlap" value={m.ladderOverlap === null ? "Manufacturer guide" : fmt(m.ladderOverlap)} />
            <Metric label="Extension sections" value={`${m.ladderSectionCount} section${m.ladderSectionCount === 1 ? "" : "s"}`} />
            <Metric label="Roof extension" value={fmt(m.ladderRoofExtension)} note={l.ladderType === "extension" ? "At least 3 ft for access" : "Not applicable to this type"} />
          </>
        )}
      </div>
    </section>
  );
}
