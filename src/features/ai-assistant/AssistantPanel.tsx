import { Sparkles, X } from "lucide-react";
import { useFloorPlanStore } from "../../state/floorPlanStore";
import { GeneratePanel } from "./GeneratePanel";

/** The AI side panel. Closing it frees the slot for the compliance panel (they are mutually exclusive). */
export function AssistantPanel() {
  const setPanel = useFloorPlanStore((s) => s.setPanel);
  return (
    <aside aria-label="AI assistant" className="flex w-80 shrink-0 flex-col border-l border-line bg-panel">
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
          <Sparkles className="h-4 w-4 text-accent" />
          AI Assistant
        </h2>
        <button type="button" onClick={() => setPanel(null)} aria-label="Close AI assistant" className="rounded-lg p-1.5 text-slate-500 hover:bg-white/5 hover:text-slate-200">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        <GeneratePanel />
      </div>
    </aside>
  );
}
