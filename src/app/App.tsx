import { useEffect, useState } from "react";
import { startupError } from "../infra/ipc/app";
import { ConfigBanner } from "../features/settings/ConfigBanner";
import { SettingsPanel } from "../features/settings/SettingsPanel";
import { FloorPlanEditor } from "../features/floorplan-editor/FloorPlanEditor";
import { HomeScreen } from "../features/home/HomeScreen";
import { StairStudio } from "../features/stair-studio/StairStudio";
import { importLegacyAiLog } from "../services/ai/aiAdminService";
import { importLegacyInspections } from "../services/inspectionService";
import { importLegacyStairLibrary } from "../services/projectService";
import { useProjectStore } from "../state/projectStore";
import { useSettingsStore } from "../state/settingsStore";
import { useUiStore } from "../state/uiStore";
import { TopNav } from "./TopNav";
import { ErrorBoundary } from "./ErrorBoundary";
import { FatalScreen } from "./FatalScreen";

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
        <TopNav />
        <main className={screen === "floorplan" ? "min-h-0 flex-1 overflow-hidden" : "min-h-0 flex-1 overflow-auto p-6"}>
          {screen === "home" ? (
            <HomeScreen onOpened={(kind) => setScreen(kind === "floorplan" ? "floorplan" : "stairs")} />
          ) : screen === "settings" ? (
            <SettingsPanel />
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
