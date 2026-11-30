import { FileDown, Trash2 } from "lucide-react";
import { formatInspectionDate } from "../../domain/production/inspectionPdf";
import type { InspectionRecord } from "../../domain/stairs/inspection";
import { Button } from "../../shared/ui/Button";

const OVERALL_COLOR = { pass: "text-emerald-300", fail: "text-rose-300", incomplete: "text-amber-300" } as const;

/** Saved inspections of the open project, newest first. Each keeps its own item set. */
export function InspectionHistory({
  records,
  busy,
  onExport,
  onDelete,
}: {
  records: InspectionRecord[];
  busy: boolean;
  onExport: (record: InspectionRecord) => void;
  onDelete: (record: InspectionRecord) => void;
}) {
  return (
    <section aria-label="Inspection history" className="rounded-xl border border-line/70 p-3">
      <h3 className="text-[10px] font-semibold text-slate-300">Saved inspections</h3>
      {records.length ? (
        <ul className="mt-2 space-y-1.5">
          {records.map((record) => {
            const fails = record.items.filter((item) => item.answer === "fail").length;
            return (
              <li key={record.id} className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                <span className="text-slate-400">
                  {formatInspectionDate(record.inspectedAt)} · {record.inspector} · {record.projectType}
                  {fails ? ` · ${fails} failed` : ""}
                </span>
                <span className="flex items-center gap-2">
                  <span className={OVERALL_COLOR[record.overall]}>{record.overall}</span>
                  <Button disabled={busy} aria-label={`Export PDF for inspection ${record.id}`} onClick={() => onExport(record)} className="px-2 py-1 text-[10px]">
                    <FileDown className="h-3 w-3" />
                  </Button>
                  <Button disabled={busy} aria-label={`Delete inspection ${record.id}`} onClick={() => onDelete(record)} className="px-2 py-1 text-[10px]">
                    <Trash2 className="h-3 w-3" />
                  </Button>
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-1 text-[10px] text-slate-600">No inspections saved for this project yet.</p>
      )}
    </section>
  );
}
