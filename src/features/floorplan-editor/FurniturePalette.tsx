import { FURNITURE_CATALOG } from "../../domain/furniture/catalog";
import { getSceneBounds } from "../../domain/floorplan/geometry";
import { useFloorPlanStore } from "../../state/floorPlanStore";
import { useSettingsStore } from "../../state/settingsStore";
import { FURNITURE_DRAG_TYPE } from "../../shared/dnd";
import { FurnishControl } from "../furniture/FurnishControl";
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
    <aside className="w-52 shrink-0 space-y-3 overflow-y-auto border-r border-line bg-panel p-3">
      <h3 className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">Furniture</h3>
      <FurnishControl />
      <ScaleSlider />
      {CATEGORIES.map((category) => (
        <section key={category} className="space-y-1">
          <h4 className="text-[11px] text-slate-500">{category}</h4>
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
              className="flex w-full items-center gap-2 rounded-md border border-line bg-panel-raised px-2 py-1.5 text-left text-xs hover:border-accent"
            >
              <span className="h-3 w-3 shrink-0 rounded-sm" style={{ background: item.color }} />
              {item.label}
            </button>
          ))}
        </section>
      ))}
    </aside>
  );
}
