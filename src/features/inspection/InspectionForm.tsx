import { FileDown, Save } from "lucide-react";
import { inspectionOutcome, MAX_INSPECTION_NOTE_CHARS, type InspectionAnswer, type InspectionItem } from "../../domain/stairs/inspection";
import { Button } from "../../shared/ui/Button";

const CONTROL = "rounded-lg border border-line bg-black/25 px-2 py-1.5 text-[10px] text-slate-100 outline-none focus:border-accent/50";

/** Pass / fail / N/A for every checklist item, with notes and the inspector name. */
export function InspectionForm({
  projectName,
  inspector,
  items,
  busy,
  onInspector,
  onItem,
  onSave,
}: {
  projectName: string;
  inspector: string;
  items: InspectionItem[];
  busy: boolean;
  onInspector: (value: string) => void;
  onItem: (id: string, patch: Partial<InspectionItem>) => void;
  onSave: (exportPdf: boolean) => void;
}) {
  const outcome = inspectionOutcome(items);
  return (
    <section aria-label="Pre-use inspection" className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="text-[9px] text-slate-500">
          Project
          <input readOnly value={projectName} className={`${CONTROL} mt-1 w-full`} />
        </label>
        <label className="text-[9px] text-slate-500">
          Inspector
          <input value={inspector} onChange={(event) => onInspector(event.currentTarget.value)} placeholder="Name (required)" className={`${CONTROL} mt-1 w-full`} />
        </label>
      </div>

      <div className="space-y-2">
        {items.map((item) => (
          <div key={item.id} className="grid gap-2 rounded-lg border border-line/70 bg-black/15 p-2.5 sm:grid-cols-[minmax(0,1fr)_120px]">
            <div>
              <p className="text-[10px] leading-relaxed text-slate-200">{item.label}</p>
              <p className="mt-1 text-[8px] text-slate-600">{item.citation}</p>
              <input
                value={item.note}
                maxLength={MAX_INSPECTION_NOTE_CHARS}
                onChange={(event) => onItem(item.id, { note: event.currentTarget.value })}
                placeholder="Inspector note (optional)"
                aria-label={`Note: ${item.label}`}
                className="mt-1.5 w-full border-b border-line/70 bg-transparent px-1 py-1 text-[9px] text-slate-300 outline-none placeholder:text-slate-700 focus:border-accent/50"
              />
            </div>
            <select value={item.answer} onChange={(event) => onItem(item.id, { answer: event.currentTarget.value as InspectionAnswer })} aria-label={`Inspection result: ${item.label}`} className={CONTROL}>
              <option value="unchecked">Not checked</option>
              <option value="pass">Pass</option>
              <option value="fail">Fail</option>
              <option value="na">Not applicable</option>
            </select>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button disabled={busy} onClick={() => onSave(false)}>
          <Save className="mr-1 inline h-3.5 w-3.5" />
          Save inspection
        </Button>
        <Button disabled={busy} onClick={() => onSave(true)} className="border-accent/25 bg-accent/10 text-accent">
          <FileDown className="mr-1 inline h-3.5 w-3.5" />
          {busy ? "Saving…" : "Save & export PDF"}
        </Button>
        <span className="text-[10px] text-slate-500" aria-live="polite">
          Current result: <strong className="text-slate-300">{outcome}</strong>
        </span>
      </div>

      <p className="rounded-lg border border-amber-500/20 bg-amber-500/[0.04] p-2.5 text-[9px] leading-relaxed text-amber-100/70">
        A failed item is not a pass. Remove unsafe equipment from service or restrict access and refer defects to a qualified person. Use &quot;Not applicable&quot; only when justified and documented.
      </p>
    </section>
  );
}
