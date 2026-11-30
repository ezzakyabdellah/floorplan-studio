import { useEffect, useState } from "react";
import { startupError } from "../infra/ipc/app";
import { ConfigBanner } from "../features/settings/ConfigBanner";
import { SettingsPanel } from "../features/settings/SettingsPanel";
import { AiStatusChip } from "../features/ai/AiStatusChip";
import { AiLogViewer } from "../features/ai/AiLogViewer";
import { FloorPlanEditor } from "../features/floorplan-editor/FloorPlanEditor";
import { HomeScreen } from "../features/home/HomeScreen";
import { StairStudio } from "../features/stair-studio/StairStudio";
import { importLegacyAiLog } from "../services/ai/aiAdminService";
import { importLegacyInspections } from "../services/inspectionService";
import { importLegacyStairLibrary } from "../services/projectService";
import { useProjectStore } from "../state/projectStore";
import { useSettingsStore } from "../state/settingsStore";
import { useUiStore, type Screen } from "../state/uiStore";
import { Button } from "../shared/ui/Button";
import { ErrorBoundary } from "./ErrorBoundary";
import { FatalScreen } from "./FatalScreen";

const SCREEN_LABELS: Record<Screen, string> = {
  home: "Home",
  floorplan: "Floor plan",
  stairs: "Stairs",
  settings: "Settings",
};

export function App() {
  const screen = useUiStore((s) => s.screen);
  const setScreen = useUiStore((s) => s.setScreen);
  const [fatal, setFatal] = useState<string | null>(null);
  const loadSettings = useSettingsStore((s) => s.load);
  const refreshProjects = useProjectStore((s) => s.refresh);

  useEffect(() => {
    startupError()
      .then(async (message) => {
        setFatal(message);
        if (message) return;
        void loadSettings();
        await importLegacyStairLibrary();
        await importLegacyInspections();
        await importLegacyAiLog();
        await refreshProjects();
      })
      .catch((e: Error) => setFatal(e.message));
  }, [loadSettings, refreshProjects]);

  if (fatal) return <FatalScreen message={fatal} />;

  return (
    <ErrorBoundary>
      <div className="flex h-full flex-col">
        <ConfigBanner />
        <nav className="flex gap-2 border-b border-line p-2">
          {(Object.keys(SCREEN_LABELS) as Screen[]).map((s) => (
            <Button key={s} onClick={() => setScreen(s)} aria-current={screen === s}>
              {SCREEN_LABELS[s]}
            </Button>
          ))}
          <AiStatusChip />
        </nav>
        <main className="flex-1 overflow-auto p-6">
          {screen === "home" ? (
            <HomeScreen onOpened={(kind) => setScreen(kind === "floorplan" ? "floorplan" : "stairs")} />
          ) : screen === "settings" ? (
            <div className="space-y-4">
              <SettingsPanel />
              <AiLogViewer />
            </div>
          ) : screen === "floorplan" ? (
            <FloorPlanEditor />
          ) : (
            <StairStudio />
          )}
        </main>
      </div>
    </ErrorBoundary>
  );
}
