import { useEffect, useState } from "react";
import { startupError } from "../infra/ipc/app";
import { ConfigBanner } from "../features/settings/ConfigBanner";
import { SettingsPanel } from "../features/settings/SettingsPanel";
import { AiStatusChip } from "../features/ai/AiStatusChip";
import { AiLogViewer } from "../features/ai/AiLogViewer";
import { HomeScreen } from "../features/home/HomeScreen";
import { RevisionDrawer } from "../features/home/RevisionDrawer";
import { importLegacyAiLog } from "../services/ai/aiAdminService";
import { exportSceneFile, importLegacyStairLibrary } from "../services/projectService";
import { useProjectStore } from "../state/projectStore";
import { useSettingsStore } from "../state/settingsStore";
import { Button } from "../shared/ui/Button";
import { Panel } from "../shared/ui/Panel";
import { ErrorBoundary } from "./ErrorBoundary";
import { FatalScreen } from "./FatalScreen";

export type Screen = "home" | "floorplan" | "stairs" | "settings";

const SCREEN_LABELS: Record<Screen, string> = {
  home: "Home",
  floorplan: "Floor plan",
  stairs: "Stairs",
  settings: "Settings",
};

/** Placeholder until the editors land; shows the open project and its revisions. */
function WorkspacePlaceholder({ label }: { label: string }) {
  const current = useProjectStore((s) => s.current);
  if (!current) return <Panel>Open or create a project from Home. ({label})</Panel>;
  return (
    <div className="space-y-4">
      <Panel className="space-y-2">
        <p>
          {label} editor coming in a later plan step. Open project: <strong>{current.summary.name}</strong>
        </p>
        {current.kind === "floorplan" ? (
          <Button onClick={() => void exportSceneFile(current.doc, current.summary.name)}>Export scene JSON</Button>
        ) : null}
      </Panel>
      <RevisionDrawer />
    </div>
  );
}

export function App() {
  const [screen, setScreen] = useState<Screen>("home");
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
          ) : (
            <WorkspacePlaceholder label={SCREEN_LABELS[screen]} />
          )}
        </main>
      </div>
    </ErrorBoundary>
  );
}
