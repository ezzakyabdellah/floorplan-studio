import { FURNITURE_CATALOG } from "../../domain/furniture/catalog";
import { getSceneBounds } from "../../domain/floorplan/geometry";
import { useFloorPlanStore } from "../../state/floorPlanStore";
import { useSettingsStore } from "../../state/settingsStore";
import { FURNITURE_DRAG_TYPE } from "../../shared/dnd";
import { FurnitureIcon } from "../../shared/ui/FurnitureIcon";
import { ScaleSlider } from "../furniture/ScaleSlider";

const CATEGORIES = ["Bedroom", "Living", "Dining", "Office"] as const;

/** Drag onto the canvas, or click to place at the plan's centre. */
export function FurniturePalette() {
  const { addFurniture, setActiveTool } = useFloorPlanStore();
  const setPref = useSettingsStore((s) => s.set);

  const placeAtCenter = (kind: (typeof FURNITURE_CATALOG)[number]["kind"]) => {
    const bounds = getSceneBounds(useFloorPlanStore.getState().doc.walls);
    void setPref("floorplan.showFurniture", true);
    addFurniture(kind, bounds.centerX, bounds.centerY);
    setActiveTool("select");
  };

  return (
    <section aria-label="Furniture" className="flex min-h-0 flex-1 flex-col">
      <h3 className="px-3 pt-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">Furniture</h3>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        <ScaleSlider />
        {CATEGORIES.map((category) => (
          <div key={category} className="space-y-1.5">
            <h4 className="text-[11px] text-slate-500">{category}</h4>
            <div className="grid grid-cols-3 gap-1.5">
              {FURNITURE_CATALOG.filter((i) => i.category === category).map((item) => (
                <button
                  key={item.kind}
                  type="button"
                  draggable
                  title={item.description}
                  onClick={() => placeAtCenter(item.kind)}
                  onDragStart={(e) => {
                    e.dataTransfer.setData(FURNITURE_DRAG_TYPE, item.kind);
                    e.dataTransfer.effectAllowed = "copy";
                  }}
                  className="flex flex-col items-center gap-1 rounded-md border border-line bg-panel-raised px-1 py-2 text-[10px] leading-tight text-slate-300 transition hover:border-accent hover:text-slate-100"
                >
                  <FurnitureIcon kind={item.kind} className="h-5 w-5" style={{ color: item.color }} />
                  <span className="w-full truncate text-center">{item.label}</span>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
