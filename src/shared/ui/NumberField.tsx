import { useEffect, useState } from "react";
import { cn } from "./cn";

type Props = {
  label: string;
  value: number;
  onCommit: (value: number) => void;
  /** Text shown for the committed value. Defaults to `String(value)`. */
  format?: (value: number) => string;
  /** Converts what the user typed; return NaN to reject. Defaults to `Number`. */
  parse?: (text: string) => number;
  suffix?: string;
  className?: string;
};

/** Commits on blur or Enter; Escape or an invalid entry reverts to the current value. */
export function NumberField({ label, value, onCommit, format = String, parse = Number, suffix, className }: Props) {
  const shown = format(value);
  const [draft, setDraft] = useState(shown);
  useEffect(() => setDraft(shown), [shown]);

  const commit = () => {
    const n = draft.trim() === "" ? Number.NaN : parse(draft);
    if (Number.isFinite(n)) {
      if (format(n) !== shown) onCommit(n);
      else setDraft(shown);
    } else {
      setDraft(shown);
    }
  };

  return (
    <label className={cn("flex items-center justify-between gap-3 text-xs text-slate-400", className)}>
      {label}
      <span className="flex items-center gap-1">
        <input
          inputMode="decimal"
          value={draft}
          aria-label={label}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") {
              setDraft(shown);
              e.currentTarget.blur();
            }
          }}
          className="w-20 rounded border border-line bg-panel-raised px-2 py-1 text-right font-mono text-slate-100"
        />
        {suffix ? <span className="w-6 text-[10px] text-slate-500">{suffix}</span> : null}
      </span>
    </label>
  );
}
