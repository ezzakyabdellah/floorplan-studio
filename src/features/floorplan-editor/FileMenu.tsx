import { useState } from "react";
import { Download, FileText, ImagePlus, RotateCcw } from "lucide-react";
import { exportPlanTextFile, exportSceneFile, readPlanTextFile } from "../../services/projectService";
import { useFloorPlanStore } from "../../state/floorPlanStore";
import { useProjectStore } from "../../state/projectStore";
import { Button } from "../../shared/ui/Button";

export function FileMenu({ onToggleRevisions, onImportImage }: { onToggleRevisions: () => void; onImportImage: () => void }) {
  const { resetScene, replaceDoc } = useFloorPlanStore();
  const current = useProjectStore((s) => s.current);
  const saveError = useProjectStore((s) => s.saveError);
  const rename = useProjectStore((s) => s.rename);
  const [message, setMessage] = useState<string | null>(null);

  if (!current) return null;

  const exportScene = async () => {
    const r = await exportSceneFile(useFloorPlanStore.getState().doc, current.summary.name);
    setMessage(!r.ok ? r.error.message : r.value ? `Exported to ${r.value}` : null);
  };

  const exportText = async () => {
    const r = await exportPlanTextFile(useFloorPlanStore.getState().doc, current.summary.name);
    setMessage(!r.ok ? r.error.message : r.value ? `Exported to ${r.value}` : null);
  };

  const importText = async () => {
    const r = await readPlanTextFile();
    if (!r.ok) return setMessage(r.error.message);
    if (!r.value) return;
    if (!window.confirm("Replace the current plan with this plan text? You can undo this.")) return;
    replaceDoc(r.value);
    setMessage(`Imported ${r.value.walls.length} walls and ${r.value.openings.length} openings.`);
  };

  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-line bg-panel px-3 py-2">
      <input
        aria-label="Project name"
        defaultValue={current.summary.name}
        key={current.summary.id}
        onBlur={(e) => {
          if (e.target.value.trim() !== current.summary.name) void rename(current.summary.id, e.target.value);
        }}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        className="w-56 rounded border border-line bg-panel-raised px-2 py-1 text-sm"
      />
      <Button onClick={() => void exportScene()}>
        <Download className="mr-1 inline h-3.5 w-3.5" />
        Export JSON
      </Button>
      <Button onClick={() => void exportText()}>
        <FileText className="mr-1 inline h-3.5 w-3.5" />
        Export text
      </Button>
      <Button onClick={() => void importText()}>
        <FileText className="mr-1 inline h-3.5 w-3.5" />
        Import text
      </Button>
      <Button onClick={onImportImage}>
        <ImagePlus className="mr-1 inline h-3.5 w-3.5" />
        Import image
      </Button>
      <Button onClick={onToggleRevisions}>Revisions</Button>
      <Button
        onClick={() => {
          if (window.confirm("Replace the plan with the default 20×15 ft room? You can undo this.")) resetScene();
        }}
      >
        <RotateCcw className="mr-1 inline h-3.5 w-3.5" />
        Reset
      </Button>
      {saveError ? <span className="text-xs text-red-300">{saveError}</span> : null}
      {message ? <span className="text-xs text-slate-400">{message}</span> : null}
    </div>
  );
}
