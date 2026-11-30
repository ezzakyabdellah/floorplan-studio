import { useMemo, useState } from "react";
import { rampSlopeFromDegrees, rampSlopeFromGrade, rampSlopeFromRatio } from "../../domain/stairs/ramp";
import { lengthUnitName } from "../../domain/stairs/units";
import type { EngineeringUnits, LengthUnit } from "../../domain/stairs/types";
import { cn } from "../../shared/ui/cn";

type Mode = "degrees" | "grade" | "ratio";

/** Converts between ramp angle, grade and rise-per-12 and checks the 2010 ADA 1:12 maximum. */
export function RampHelper({ units, displayUnit }: { units: EngineeringUnits; displayUnit: LengthUnit }) {
  const [mode, setMode] = useState<Mode>("degrees");
  const [value, setValue] = useState("4.76");

  const result = useMemo(() => {
    try {
      const n = Number(value);
      if (value.trim() === "") return null;
      if (mode === "degrees") return rampSlopeFromDegrees(n);
      if (mode === "grade") return rampSlopeFromGrade(n);
      return rampSlopeFromRatio(n, 12);
    } catch {
      return null;
    }
  }, [mode, value]);

  return (
    <section aria-label="Ramp pitch" className="rounded-xl border border-line/70 bg-panel-raised/50 p-3">
      <div className="flex items-center justify-between">
        <h3 className="text-[11px] font-semibold text-slate-200">Ramp pitch</h3>
        <span className="text-[9px] text-slate-500">ADA check</span>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <select
          value={mode}
          onChange={(e) => setMode(e.currentTarget.value as Mode)}
          aria-label="Ramp input format"
          className="rounded-lg border border-line bg-black/25 px-2 py-1.5 text-[10px] text-slate-200 outline-none"
        >
          <option value="degrees">Degrees</option>
          <option value="grade">Grade %</option>
          <option value="ratio">Rise per 12</option>
        </select>
        <input
          type="number"
          step="0.01"
          value={value}
          onChange={(e) => setValue(e.currentTarget.value)}
          aria-label="Ramp input value"
          className="min-w-0 rounded-lg border border-line bg-black/25 px-2 py-1.5 font-mono text-[11px] text-slate-100 outline-none focus:border-accent/50"
        />
      </div>
      {result ? (
        <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[10px] text-slate-400">
          <span>Angle</span>
          <span className="text-right font-mono text-slate-200">{result.degrees}°</span>
          <span>Pitch</span>
          <span className="text-right font-mono text-slate-200">1:{(12 / Math.max(result.risePer12Run, 0.0001)).toFixed(2)}</span>
          <span>Grade</span>
          <span className="text-right font-mono text-slate-200">{result.gradePercent}%</span>
          <span>2010 ADA 1:12</span>
          <span className={cn("text-right font-semibold", result.adaCompliant ? "text-emerald-300" : "text-rose-300")}>
            {result.adaCompliant ? "Within limit" : "Exceeds limit"}
          </span>
        </div>
      ) : (
        <p role="alert" className="mt-2 text-[10px] text-rose-300">
          Enter a valid slope.
        </p>
      )}
      <p className="mt-2 text-[9px] leading-relaxed text-slate-600">
        {result?.citation ?? "2010 ADA Standards for Accessible Design §405.2"}. Confirm applicable exceptions and adopted standards. Display units: {lengthUnitName(units, displayUnit)}.
      </p>
    </section>
  );
}
