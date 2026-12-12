import { useState } from "react";
import { Download, FileText, Sparkles, X } from "lucide-react";
import { useAiStore } from "../../state/aiStore";
import { useFloorPlanStore } from "../../state/floorPlanStore";
import { useUiStore } from "../../state/uiStore";
import { cn } from "../../shared/ui/cn";
import { ChatTab } from "./ChatTab";
import { FurnishTab } from "./FurnishTab";
import { GenerateTab } from "./GenerateTab";
import { ProviderPicker } from "./ProviderPicker";
import { RoomDesignPanel } from "../room-design/RoomDesignPanel";

type Tab = "chat" | "generate" | "furnish" | "room";
const TABS: Array<{ id: Tab; label: string }> = [
  { id: "chat", label: "Chat" },
  { id: "generate", label: "Generate" },
  { id: "furnish", label: "Furnish" },
  { id: "room", label: "Room" },
];

/** The AI side panel. Opening it closes the compliance panel (they share the slot). */
export function AssistantPanel() {
  const setPanel = useFloorPlanStore((s) => s.setPanel);
  const setScreen = useUiStore((s) => s.setScreen);
  const exportLog = useAiStore((s) => s.exportLog);
  const [tab, setTab] = useState<Tab>("chat");
  const [exported, setExported] = useState<string | null>(null);

  return (
    <aside aria-label="AI assistant" className="flex w-96 shrink-0 flex-col border-l border-line bg-panel">
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
          <Sparkles className="h-4 w-4 text-accent" />
          AI Assistant
        </h2>
        <button type="button" onClick={() => setPanel(null)} aria-label="Close AI assistant" className="rounded-lg p-1.5 text-slate-500 hover:bg-white/5 hover:text-slate-200">
          <X className="h-4 w-4" />
        </button>
      </div>

      <ProviderPicker />

      <div role="tablist" aria-label="Assistant sections" className="flex border-b border-line px-2">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            type="button"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cn("border-b-2 px-3 py-2 text-xs font-medium", tab === t.id ? "border-accent text-accent" : "border-transparent text-slate-400 hover:text-slate-200")}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        {tab === "chat" ? <ChatTab /> : tab === "generate" ? <GenerateTab /> : tab === "furnish" ? <FurnishTab /> : <RoomDesignPanel />}
      </div>

      <div className="flex items-center gap-2 border-t border-line px-4 py-2 text-[11px]">
        <button type="button" onClick={() => setScreen("settings")} className="flex items-center gap-1 text-slate-400 hover:text-slate-100">
          <FileText className="h-3 w-3" />
          Open AI log
        </button>
        <button type="button" onClick={async () => setExported(await exportLog())} className="flex items-center gap-1 text-slate-400 hover:text-slate-100">
          <Download className="h-3 w-3" />
          Export AI log
        </button>
        {exported ? <span className="truncate text-slate-500">Saved to {exported}</span> : null}
      </div>
    </aside>
  );
}
