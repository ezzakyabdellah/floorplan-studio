import { useEffect, useState } from "react";
import { startupError } from "../infra/ipc/app";
import { ConfigBanner } from "../features/settings/ConfigBanner";
import { SettingsPanel } from "../features/settings/SettingsPanel";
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

export function App() {
  const [screen, setScreen] = useState<Screen>("home");
  const [fatal, setFatal] = useState<string | null>(null);
  const loadSettings = useSettingsStore((s) => s.load);

  useEffect(() => {
    startupError()
      .then((message) => {
        setFatal(message);
        if (!message) void loadSettings();
      })
      .catch((e: Error) => setFatal(e.message));
  }, [loadSettings]);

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
        </nav>
        <main className="flex-1 overflow-auto p-6">
          {screen === "settings" ? (
            <SettingsPanel />
          ) : (
            <Panel>{SCREEN_LABELS[screen]} — coming in a later plan step.</Panel>
          )}
        </main>
      </div>
    </ErrorBoundary>
  );
}
