import type { ReactNode } from "react";
import type { LadderParameters, StairParameters } from "../../domain/stairs/types";
import { defaultStairParameters } from "../../domain/stairs/stairGeometry";
import { useStairStore } from "../../state/stairStore";
import { NumberField } from "../../shared/ui/NumberField";
import { LengthField } from "./LengthField";

const select = "rounded-lg border border-line bg-black/25 px-2 py-1.5 text-[10px] text-slate-200 outline-none";
const note = "mt-3 rounded-lg border border-amber-500/15 bg-amber-500/[0.04] p-2.5 text-[10px] leading-relaxed text-amber-100/70";

function Card({ title, control, children }: { title: string; control: ReactNode; children: ReactNode }) {
  return (
    <div className="rounded-xl border border-line bg-panel/70 p-4">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-[12px] font-semibold text-slate-100">{title}</h3>
        {control}
      </div>
      {children}
    </div>
  );
}

/** Staircase or ladder inputs. Rejected edits keep the previous value and show the validator's message. */
export function ParamsForm({ onError }: { onError: (message: string | null) => void }) {
  const { projectType, units, displayUnit, stairParams: p, ladderParams: l } = useStairStore((s) => s.design);
  const update = useStairStore((s) => s.updateDesignParameters);

  const stair = (patch: Partial<StairParameters>) => {
    const r = update({ stairParams: patch });
    onError(r.ok ? null : r.error.message);
    return r.ok ? null : r.error.message;
  };
  const ladder = (patch: Partial<LadderParameters>) => {
    const r = update({ ladderParams: patch });
    onError(r.ok ? null : r.error.message);
    return r.ok ? null : r.error.message;
  };
  const length = (label: string, value: number, apply: (v: number) => string | null) => (
    <LengthField label={label} value={value} units={units} displayUnit={displayUnit} onCommit={apply} />
  );

  if (projectType === "ladder") {
    return (
      <Card
        title="Ladder parameters"
        control={
          <select aria-label="Ladder type" value={l.ladderType} onChange={(e) => ladder({ ladderType: e.target.value as LadderParameters["ladderType"] })} className={select}>
            <option value="extension">Extension</option>
            <option value="single">Single</option>
            <option value="step">Step ladder</option>
          </select>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          {length("Working height", l.workingHeight, (workingHeight) => ladder({ workingHeight }))}
          <label className="block">
            <span className="mb-1 block text-[10px] font-medium uppercase tracking-[0.12em] text-slate-500">Setup surface</span>
            <select
              aria-label="Setup surface"
              value={l.surfaceType}
              onChange={(e) => ladder({ surfaceType: e.target.value as LadderParameters["surfaceType"] })}
              className="w-full rounded-lg border border-line bg-black/25 px-2.5 py-2 text-[11px] text-slate-200 outline-none"
            >
              <option value="concrete">Concrete</option>
              <option value="wood">Wood</option>
              <option value="soil">Soil / ground</option>
              <option value="other">Other</option>
            </select>
          </label>
        </div>
        <p className={note}>
          Setback follows the 1:4 rule; extension allowance is included in required length. Use the ladder label or manufacturer instructions to select sections and confirm overlap.
        </p>
      </Card>
    );
  }

  const landing = p.style === "l-shaped" || p.style === "u-shaped";
  return (
    <Card
      title="Stair parameters"
      control={
        <select aria-label="Stair style" value={p.style} onChange={(e) => stair({ style: e.target.value as StairParameters["style"] })} className={select}>
          <option value="straight">Straight</option>
          <option value="l-shaped">L-shaped</option>
          <option value="u-shaped">U-shaped</option>
          <option value="spiral">Spiral</option>
        </select>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {length("Total rise", p.totalRise, (totalRise) => stair({ totalRise }))}
        {p.style !== "spiral" ? (
          length("Total run (treads)", p.totalRun, (totalRun) => stair({ totalRun }))
        ) : (
          <>
            {length("Spiral radius", p.spiralRadius, (spiralRadius) => stair({ spiralRadius }))}
            <NumberField label="Spiral turns" value={p.spiralTurns} suffix="turns" onCommit={(spiralTurns) => stair({ spiralTurns })} />
          </>
        )}
        {length("Stair width", p.width, (width) => stair({ width }))}
        {landing ? length("Landing length", p.landingLength, (landingLength) => stair({ landingLength })) : null}
        {length("Tread thickness", p.treadThickness, (treadThickness) => stair({ treadThickness }))}
        {length("Riser thickness", p.riserThickness, (riserThickness) => stair({ riserThickness }))}
        {length("Nosing", p.nosing, (nosing) => stair({ nosing }))}
        {length("Ceiling height", p.headroomCeilingHeight, (headroomCeilingHeight) => stair({ headroomCeilingHeight }))}
        <div className="space-y-1.5">
          {length("Measured headroom", p.headroomClearance ?? defaultStairParameters(units).headroomClearance ?? 0, (headroomClearance) => stair({ headroomClearance }))}
          <label className="flex items-center gap-1.5 text-[10px] text-slate-400">
            <input
              type="checkbox"
              checked={p.headroomClearance !== null}
              onChange={(e) => stair({ headroomClearance: e.target.checked ? (defaultStairParameters(units).headroomClearance ?? 0) : null })}
              className="accent-sky-400"
            />
            Headroom measured on site
          </label>
        </div>
        {length("Max baluster gap", p.balusterSpacingMax, (balusterSpacingMax) => stair({ balusterSpacingMax }))}
      </div>
      <p className={note}>
        Headroom is checked from the measured clearance above. Ceiling height alone cannot establish stair headroom without ceiling-location geometry.
        {landing
          ? " The shop sheet splits the aggregate rise/run into two flights and uses the editable landing length."
          : p.style === "spiral"
            ? " The plan view uses radial treads from the centerline radius and turn count; the elevation is a developed walkline profile."
            : ""}
      </p>
    </Card>
  );
}
