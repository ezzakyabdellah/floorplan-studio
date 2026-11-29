import { Moon, Sun } from "lucide-react";
import type { SceneEnvironment } from "../../domain/floorplan/types";
import { useFloorPlanStore } from "../../state/floorPlanStore";
import { useSettingsStore } from "../../state/settingsStore";
import { cn } from "../../shared/ui/cn";

const OPTIONS: Array<{ value: SceneEnvironment; label: string; title: string; Icon: typeof Sun; active: string }> = [
  { value: "sunny", label: "Sunny", title: "Sunny daylight", Icon: Sun, active: "border-amber-300/30 bg-amber-200/15 text-amber-100" },
  { value: "night", label: "Night", title: "Night lighting", Icon: Moon, active: "border-indigo-300/30 bg-indigo-400/15 text-indigo-100" },
];

/** Bound to the persisted `floorplan.environment` setting. */
export function EnvironmentToggle() {
  const environment = useSettingsStore((s) => s.settings["floorplan.environment"]);
  const setEnvironment = useFloorPlanStore((s) => s.setEnvironment);
  return (
    <div role="group" aria-label="Lighting" className="flex items-center gap-0.5 rounded-md border border-line/70 bg-black/20 p-0.5">
      {OPTIONS.map(({ value, label, title, Icon, active }) => (
        <button
          key={value}
          type="button"
          title={title}
          aria-pressed={environment === value}
          onClick={() => setEnvironment(value)}
          className={cn(
            "flex items-center gap-1 rounded border px-1.5 py-0.5 text-[9px] font-medium transition",
            environment === value ? active : "border-transparent text-slate-500 hover:bg-white/5 hover:text-slate-200",
          )}
        >
          <Icon className="h-3 w-3" />
          {label}
        </button>
      ))}
    </div>
  );
}
