import { useEffect, useState } from "react";
import { displayLength, displayLengthStep, lengthUnitLabel, projectLengthFromDisplay } from "../../domain/stairs/units";
import type { EngineeringUnits, LengthUnit } from "../../domain/stairs/types";
import { cn } from "../../shared/ui/cn";

type Props = {
  label: string;
  /** Stored length: inches (imperial) or millimetres (metric). */
  value: number;
  units: EngineeringUnits;
  displayUnit: LengthUnit;
  /** Return an error message to reject the value (shown under the field), or null to accept it. */
  onCommit: (stored: number) => string | null;
};

const shown = (value: number, units: EngineeringUnits, displayUnit: LengthUnit) => String(Number(displayLength(value, units, displayUnit).toFixed(4)));

/**
 * A length shown in the display unit and stored in the project's unit. Edits commit on blur or Enter,
 * so half-typed numbers never reach the validator; Escape (or a rejected value) restores the stored value.
 */
export function LengthField({ label, value, units, displayUnit, onCommit }: Props) {
  const current = shown(value, units, displayUnit);
  const [draft, setDraft] = useState(current);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setDraft(current);
    setError(null);
  }, [current]);

  const commit = () => {
    if (draft === current) return setError(null);
    const typed = Number(draft);
    if (draft.trim() === "" || !Number.isFinite(typed)) {
      setError("Enter a number.");
      return;
    }
    const message = onCommit(projectLengthFromDisplay(typed, units, displayUnit));
    setError(message);
    if (message) setDraft(current);
  };

  return (
    <label className="block">
      <span className="mb-1 flex items-center justify-between text-[10px] font-medium uppercase tracking-[0.12em] text-slate-500">
        <span>{label}</span>
        <span className="normal-case tracking-normal">{lengthUnitLabel(units, displayUnit)}</span>
      </span>
      <input
        inputMode="decimal"
        aria-label={label}
        aria-invalid={error ? true : undefined}
        value={draft}
        step={displayLengthStep(units, displayUnit)}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            setDraft(current);
            setError(null);
            e.currentTarget.blur();
          }
        }}
        className={cn(
          "w-full rounded-lg border bg-black/25 px-2.5 py-2 font-mono text-[12px] text-slate-100 outline-none transition focus:ring-2 focus:ring-accent/10",
          error ? "border-rose-500/60" : "border-line focus:border-accent/50",
        )}
      />
      {error ? <span role="alert" className="mt-1 block text-[10px] text-rose-300">{error}</span> : null}
    </label>
  );
}
