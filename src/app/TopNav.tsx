import { Box, Download, FileText, FolderOpen, History, ImagePlus, Layers, Redo2, RotateCcw, ShieldCheck, Sparkles, Undo2 } from "lucide-react";
import { exportPlanTextFile, exportSceneFile, readPlanTextFile } from "../services/projectService";
import { AiStatusChip } from "../features/ai/AiStatusChip";
import { useFloorPlanStore } from "../state/floorPlanStore";
import { useProjectStore } from "../state/projectStore";
import { useUiStore, type Screen } from "../state/uiStore";
import { cn } from "../shared/ui/cn";
import { Menu, type MenuItem } from "../shared/ui/Menu";

const SCREEN_LABELS: Record<Screen, string> = {
  home: "Home",
  floorplan: "Floor plan",
  stairs: "Stairs",
  settings: "Settings",
};

function useFloorPlanMenus(): Array<{ label: string; items: MenuItem[] }> {
  const { resetScene, replaceDoc, undo, redo, past, future, activeView, setActiveView, panel, togglePanel } = useFloorPlanStore();
  const current = useProjectStore((s) => s.current);
  const { toggleRevisions, setImporterOpen, setNotice } = useUiStore();
  const name = current?.summary.name ?? "plan";
  const doc = () => useFloorPlanStore.getState().doc;

  const report = (r: { ok: true; value: string | null | void } | { ok: false; error: { message: string } }) =>
    setNotice(!r.ok ? r.error.message : r.value ? `Exported to ${r.value}` : null);

  return [
    {
      label: "File",
      items: [
        { label: "Export JSON", Icon: Download, onSelect: () => void exportSceneFile(doc(), name).then(report) },
        { label: "Export text", Icon: FileText, onSelect: () => void exportPlanTextFile(doc(), name).then(report) },
        {
          label: "Import text…",
          Icon: FolderOpen,
          onSelect: () =>
            void readPlanTextFile().then((r) => {
              if (!r.ok) return setNotice(r.error.message);
              if (!r.value) return;
              if (!window.confirm("Replace the current plan with this plan text? You can undo this.")) return;
              replaceDoc(r.value);
              setNotice(`Imported ${r.value.walls.length} walls and ${r.value.openings.length} openings.`);
            }),
        },
        { label: "Import image…", Icon: ImagePlus, onSelect: () => setImporterOpen(true) },
        { separator: true },
        { label: "Revisions", Icon: History, onSelect: toggleRevisions },
        {
          label: "Reset to default plan",
          Icon: RotateCcw,
          onSelect: () => {
            if (window.confirm("Replace the plan with the default 20×15 ft room? You can undo this.")) resetScene();
          },
        },
      ],
    },
    {
      label: "Edit",
      items: [
        { label: "Undo", Icon: Undo2, shortcut: "Ctrl+Z", disabled: past.length === 0, onSelect: undo },
        { label: "Redo", Icon: Redo2, shortcut: "Ctrl+Y", disabled: future.length === 0, onSelect: redo },
      ],
    },
    {
      label: "View",
      items: [
        { label: "2D plan", Icon: Layers, checked: activeView === "2d", onSelect: () => setActiveView("2d") },
        { label: "3D view", Icon: Box, checked: activeView === "3d", onSelect: () => setActiveView("3d") },
        { separator: true },
        { label: "Compliance panel", Icon: ShieldCheck, checked: panel === "compliance", onSelect: () => togglePanel("compliance") },
        { label: "AI assistant", Icon: Sparkles, checked: panel === "ai", onSelect: () => togglePanel("ai") },
      ],
    },
  ];
}

export function TopNav() {
  const screen = useUiStore((s) => s.screen);
  const setScreen = useUiStore((s) => s.setScreen);
  const current = useProjectStore((s) => s.current);
  const menus = useFloorPlanMenus();

  return (
    <header className="flex h-11 shrink-0 items-center gap-1 border-b border-line bg-panel px-3">
      <div className="mr-3 flex items-center gap-2 text-sm font-semibold tracking-tight">
        <span className="grid h-6 w-6 place-items-center rounded-md bg-accent/15 text-accent">
          <Layers className="h-3.5 w-3.5" />
        </span>
        Floorplan Studio
      </div>

      <nav aria-label="Screens" className="flex h-full items-stretch">
        {(Object.keys(SCREEN_LABELS) as Screen[]).map((s) => (
          <button
            key={s}
            type="button"
            aria-current={screen === s ? "page" : undefined}
            onClick={() => setScreen(s)}
            className={cn(
              "relative px-3 text-xs transition",
              screen === s ? "text-accent after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-accent" : "text-slate-400 hover:text-slate-100",
            )}
          >
            {SCREEN_LABELS[s]}
          </button>
        ))}
      </nav>

      {screen === "floorplan" && current?.kind === "floorplan" ? (
        <div role="menubar" className="ml-3 flex items-center gap-0.5 border-l border-line pl-3">
          {menus.map((m) => (
            <Menu key={m.label} label={m.label} items={m.items} />
          ))}
        </div>
      ) : null}

      <div className="ml-auto flex items-center gap-3">
        {current ? (
          <input
            aria-label="Project name"
            defaultValue={current.summary.name}
            key={current.summary.id}
            onBlur={(e) => {
              if (e.target.value.trim() !== current.summary.name) void useProjectStore.getState().rename(current.summary.id, e.target.value);
            }}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            className="w-48 rounded-md border border-transparent bg-transparent px-2 py-1 text-right text-xs text-slate-300 hover:border-line focus:border-accent focus:bg-panel-raised focus:text-slate-100 focus:outline-none"
          />
        ) : null}
        <AiStatusChip />
      </div>
    </header>
  );
}
