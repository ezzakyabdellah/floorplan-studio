import { useCallback, useEffect, useState } from "react";
import { ClipboardCheck } from "lucide-react";
import { createInspectionChecklist, type InspectionItem, type InspectionRecord } from "../../domain/stairs/inspection";
import { deleteInspection, exportInspectionPdf, listInspections, saveInspection } from "../../services/inspectionService";
import { useProjectStore } from "../../state/projectStore";
import { useStairStore } from "../../state/stairStore";
import { InspectionForm } from "./InspectionForm";
import { InspectionHistory } from "./InspectionHistory";

/** Pre-use checklist for the open stair/ladder project. Records are stored per project. */
export function InspectionTab() {
  const projectId = useStairStore((s) => s.projectId);
  const projectType = useStairStore((s) => s.design.projectType);
  const projectName = useProjectStore((s) => s.current?.summary.name) ?? "Untitled project";

  const [inspector, setInspector] = useState("");
  const [items, setItems] = useState<InspectionItem[]>(() => createInspectionChecklist(projectType));
  const [records, setRecords] = useState<InspectionRecord[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // A different project type is a different checklist. Saved records keep their own item set.
  useEffect(() => {
    setItems(createInspectionChecklist(projectType));
  }, [projectType]);

  const refresh = useCallback(async () => {
    if (!projectId) return setRecords([]);
    const r = await listInspections(projectId);
    if (r.ok) setRecords(r.value);
    else setError(r.error.message);
  }, [projectId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const updateItem = (id: string, patch: Partial<InspectionItem>) => setItems((current) => current.map((item) => (item.id === id ? { ...item, ...patch } : item)));

  const exportPdf = async (record: InspectionRecord) => {
    const r = await exportInspectionPdf(record);
    if (!r.ok) setError(r.error.message);
    else if (r.value) setMessage(`Saved ${record.overall} inspection report: ${r.value}`);
  };

  const save = async (withPdf: boolean) => {
    if (!projectId) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    const r = await saveInspection(projectId, { projectName, projectType, inspector, items });
    if (!r.ok) {
      setBusy(false);
      setError(r.error.message);
      return;
    }
    setMessage(`Saved ${r.value.overall} inspection.`);
    setItems(createInspectionChecklist(projectType));
    await refresh();
    if (withPdf) await exportPdf(r.value);
    setBusy(false);
  };

  const remove = async (record: InspectionRecord) => {
    setBusy(true);
    setError(null);
    const r = await deleteInspection(record.id);
    if (!r.ok) setError(r.error.message);
    await refresh();
    setBusy(false);
  };

  if (!projectId) return <p className="text-sm text-slate-500">Open or create a stair project to record an inspection.</p>;

  return (
    <div className="space-y-3">
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 rounded-lg border border-accent/20 bg-accent/10 p-2 text-accent">
          <ClipboardCheck className="h-4 w-4" />
        </span>
        <div>
          <h2 className="text-[13px] font-semibold text-slate-100">Pre-use safety inspection</h2>
          <p className="mt-0.5 text-[10px] leading-relaxed text-slate-500">Timestamped checklist saved with this project, with a printable PDF record. Checklist aid only; follow the applicable OSHA standard and site procedure.</p>
        </div>
      </div>
      <InspectionForm projectName={projectName} inspector={inspector} items={items} busy={busy} onInspector={setInspector} onItem={updateItem} onSave={(withPdf) => void save(withPdf)} />
      {error ? (
        <p role="alert" className="text-[10px] text-rose-300">
          {error}
        </p>
      ) : null}
      {message ? (
        <p role="status" className="text-[10px] text-emerald-300">
          {message}
        </p>
      ) : null}
      <InspectionHistory records={records} busy={busy} onExport={(record) => void exportPdf(record)} onDelete={(record) => void remove(record)} />
    </div>
  );
}
