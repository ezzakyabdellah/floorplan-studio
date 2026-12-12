import { DoorOpen, MousePointer2, Redo2, Ruler, ShieldCheck, Sparkles, Square, Tag, Undo2 } from "lucide-react";
import type { ComponentType } from "react";
import { FLOOR_PLAN_UNIT_OPTIONS } from "../../domain/floorplan/units";
import type { ActiveTool } from "../../domain/floorplan/types";
import { useFloorPlanStore } from "../../state/floorPlanStore";
import { useSettingsStore } from "../../state/settingsStore";
import { cn } from "../../shared/ui/cn";

const TOOLS: Array<{ tool: ActiveTool; label: string; Icon: ComponentType<{ className?: string }> }> = [
  { tool: "select", label: "Select", Icon: MousePointer2 },
  { tool: "wall", label: "Wall", Icon: Ruler },
  { tool: "door", label: "Door", Icon: DoorOpen },
  { tool: "window", label: "Window", Icon: Square },
  { tool: "label", label: "Name", Icon: Tag },
];

const button = "flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs transition disabled:opacity-40";

export function Toolbar() {
  const { activeTool, activeView, setActiveTool, setActiveView, undo, redo, past, future, setUnit, panel, togglePanel } = useFloorPlanStore();
  const unit = useSettingsStore((s) => s.settings["floorplan.displayUnit"]);

  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-line bg-panel px-3 py-2">
      <div role="group" aria-label="Tools" className="flex gap-1">
        {TOOLS.map(({ tool, label, Icon }) => (
          <button
            key={tool}
            type="button"
            aria-pressed={activeTool === tool}
            onClick={() => setActiveTool(tool)}
            className={cn(button, activeTool === tool ? "border-accent bg-accent/10 text-accent" : "border-line text-slate-300 hover:border-slate-500")}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </button>
        ))}
      </div>

      <div role="group" aria-label="History" className="flex gap-1">
        <button type="button" onClick={undo} disabled={past.length === 0} aria-label="Undo" className={cn(button, "border-line text-slate-300")}>
          <Undo2 className="h-3.5 w-3.5" />
        </button>
        <button type="button" onClick={redo} disabled={future.length === 0} aria-label="Redo" className={cn(button, "border-line text-slate-300")}>
          <Redo2 className="h-3.5 w-3.5" />
        </button>
      </div>

      <div role="group" aria-label="View" className="flex gap-1">
        {(["2d", "3d"] as const).map((v) => (
          <button
            key={v}
            type="button"
            aria-pressed={activeView === v}
            onClick={() => setActiveView(v)}
            className={cn(button, activeView === v ? "border-accent bg-accent/10 text-accent" : "border-line text-slate-300")}
          >
            {v.toUpperCase()}
          </button>
        ))}
      </div>

      <button
        type="button"
        aria-pressed={panel === "compliance"}
        onClick={() => togglePanel("compliance")}
        className={cn(button, panel === "compliance" ? "border-accent bg-accent/10 text-accent" : "border-line text-slate-300")}
      >
        <ShieldCheck className="h-3.5 w-3.5" />
        Compliance
      </button>

      <button
        type="button"
        aria-pressed={panel === "ai"}
        onClick={() => togglePanel("ai")}
        className={cn(button, panel === "ai" ? "border-accent bg-accent/10 text-accent" : "border-line text-slate-300")}
      >
        <Sparkles className="h-3.5 w-3.5" />
        AI
      </button>

      <label className="ml-auto flex items-center gap-2 text-xs text-slate-400">
        Units
        <select
          value={unit}
          onChange={(e) => setUnit(e.target.value as typeof unit)}
          className="rounded border border-line bg-panel-raised px-2 py-1 text-slate-100"
        >
          {FLOOR_PLAN_UNIT_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
