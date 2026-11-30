import { MAX_FURNITURE_SCALE_FACTOR, MIN_FURNITURE_SCALE_FACTOR } from "../../domain/floorplan/furnitureScale";
import { useFloorPlanStore } from "../../state/floorPlanStore";
import { useSettingsStore } from "../../state/settingsStore";

/** Global furniture size multiplier. Changing it rescales existing pieces by next/previous. */
export function ScaleSlider() {
  const factor = useSettingsStore((s) => s.settings["floorplan.furnitureScaleFactor"]);
  const setFurnitureScaleFactor = useFloorPlanStore((s) => s.setFurnitureScaleFactor);
  return (
    <label className="block space-y-1 text-[11px] text-slate-400">
      <span className="flex justify-between">
        Furniture scale <span className="font-mono text-slate-300">{factor.toFixed(2)}×</span>
      </span>
      <input
        type="range"
        min={MIN_FURNITURE_SCALE_FACTOR}
        max={MAX_FURNITURE_SCALE_FACTOR}
        step={0.05}
        value={factor}
        aria-label="Furniture scale"
        onChange={(e) => setFurnitureScaleFactor(Number(e.target.value))}
        className="w-full accent-sky-400"
      />
    </label>
  );
}
