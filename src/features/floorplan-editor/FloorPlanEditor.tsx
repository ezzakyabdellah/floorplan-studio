import { lazy, Suspense, useEffect, useState } from "react";
import { useFloorPlanStore } from "../../state/floorPlanStore";
import { useProjectStore } from "../../state/projectStore";
import { Panel } from "../../shared/ui/Panel";
import { CompliancePanel } from "../compliance/CompliancePanel";
import { RevisionDrawer } from "../home/RevisionDrawer";
import { Canvas2D } from "./canvas/Canvas2D";
import { FileMenu } from "./FileMenu";
import { FurniturePalette } from "./FurniturePalette";
import { Inspector } from "./Inspector";
import { Toolbar } from "./Toolbar";

// three.js is only needed once the user opens the 3D view.
const Scene3D = lazy(() => import("../floorplan-3d/Scene3D").then((m) => ({ default: m.Scene3D })));

/** Loads the open floor-plan project into the editor store whenever a project is (re)loaded. */
export function FloorPlanEditor() {
  const current = useProjectStore((s) => s.current);
  const loadCount = useProjectStore((s) => s.loadCount);
  const load = useFloorPlanStore((s) => s.load);
  const projectId = useFloorPlanStore((s) => s.projectId);
  const activeView = useFloorPlanStore((s) => s.activeView);
  const panel = useFloorPlanStore((s) => s.panel);
  const [showRevisions, setShowRevisions] = useState(false);

  useEffect(() => {
    const project = useProjectStore.getState().current;
    if (project?.kind === "floorplan") load(project.summary.id, project.doc);
  }, [loadCount, load]);

  if (!current || current.kind !== "floorplan") {
    return <Panel>Open or create a floor plan from Home.</Panel>;
  }
  // Wait for the load effect so the canvas never shows another project's plan.
  if (projectId !== current.summary.id) return null;

  return (
    <div className="flex h-full min-h-[560px] flex-col overflow-hidden rounded-lg border border-line">
      <FileMenu onToggleRevisions={() => setShowRevisions((v) => !v)} />
      <Toolbar />
      <div className="flex min-h-0 flex-1">
        <FurniturePalette />
        <div className="min-w-0 flex-1">
          {activeView === "2d" ? (
            <Canvas2D />
          ) : (
            <Suspense fallback={<div className="flex h-full items-center justify-center text-sm text-slate-500">Loading 3D view…</div>}>
              <Scene3D />
            </Suspense>
          )}
        </div>
        {showRevisions ? <RevisionDrawer /> : null}
        {panel === "compliance" ? <CompliancePanel /> : null}
        <Inspector />
      </div>
    </div>
  );
}
