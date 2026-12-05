import { useRef, useState } from "react";
import { Loader2, Sparkles, Square, Trash2 } from "lucide-react";
import { furnish } from "../../services/furnitureService";
import { useFloorPlanStore } from "../../state/floorPlanStore";
import { useSettingsStore } from "../../state/settingsStore";
import { Button } from "../../shared/ui/Button";

/** AI furnishing with progress and cancel. A failed AI call falls back to a geometry plan, never an error. */
export function FurnishControl() {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);
  const count = useFloorPlanStore((s) => (s.doc.furniture ?? []).length);
  const hasWalls = useFloorPlanStore((s) => s.doc.walls.length > 0);
  const setFurniture = useFloorPlanStore((s) => s.setFurniture);
  const setPref = useSettingsStore((s) => s.set);

  const start = async () => {
    if (busy) return;
    const { walls, openings, areas } = useFloorPlanStore.getState().doc;
    controller.current = new AbortController();
    setBusy(true);
    setNote(null);
    const result = await furnish({ walls, openings, areas }, { signal: controller.current.signal });
    setBusy(false);
    controller.current = null;
    if (!result.ok) {
      setNote(result.error.code === "CANCELLED" ? "Cancelled. Your furniture was not changed." : result.error.message);
      return;
    }
    setFurniture(result.value.plan.furniture);
    void setPref("floorplan.showFurniture", true);
    setNote(result.value.note);
  };

  return (
    <section aria-label="Furnish" className="space-y-2">
      <div className="flex gap-1.5">
        {busy ? (
          <Button onClick={() => controller.current?.abort()} className="flex flex-1 items-center justify-center gap-1.5">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Asking AI…
            <Square className="h-3 w-3" aria-label="Cancel" />
          </Button>
        ) : (
          <Button onClick={() => void start()} disabled={!hasWalls} className="flex flex-1 items-center justify-center gap-1.5" title="Suggest furniture for every room; placements are checked locally">
            <Sparkles className="h-3.5 w-3.5" />
            {count > 0 ? "Regenerate" : "AI furnish"}
          </Button>
        )}
        {count > 0 && !busy ? (
          <Button onClick={() => setFurniture([])} aria-label="Remove all furniture" title="Remove all furniture">
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        ) : null}
      </div>
      {note ? <p className="text-[11px] leading-snug text-slate-400">{note}</p> : null}
    </section>
  );
}
