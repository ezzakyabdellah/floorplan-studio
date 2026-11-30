import { lazy, Suspense, useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import type { LengthUnit } from "../../domain/stairs/types";
import { useProjectStore } from "../../state/projectStore";
import { useStairStore } from "../../state/stairStore";
import { Button } from "../../shared/ui/Button";
import { Panel } from "../../shared/ui/Panel";
import { cn } from "../../shared/ui/cn";
import { RevisionDrawer } from "../home/RevisionDrawer";
import { InspectionTab } from "../inspection/InspectionTab";
import { MaterialsTab } from "../production/MaterialsTab";
import { WorkshopDrawings } from "../production/WorkshopDrawings";
import { AuditPanel } from "./AuditPanel";
import { CopilotPanel } from "./CopilotPanel";
import { MetricsPanel } from "./MetricsPanel";
import { ParamsForm } from "./ParamsForm";
import { RampHelper } from "./RampHelper";

// three.js is only needed once the 3D tab is opened.
const StairViewport = lazy(() => import("./viewport/StairViewport").then((m) => ({ default: m.StairViewport })));

type Tab = "calculator" | "model" | "materials" | "drawings" | "inspection";

/** Loads the open stair project into the stair store whenever a project is (re)loaded. */
export function StairStudio() {
  const current = useProjectStore((s) => s.current);
  const loadCount = useProjectStore((s) => s.loadCount);
  const saveError = useProjectStore((s) => s.saveError);
  const projectId = useStairStore((s) => s.projectId);
  const load = useStairStore((s) => s.load);
  const { projectType, units, displayUnit } = useStairStore((s) => s.design);
  const update = useStairStore((s) => s.updateDesignParameters);
  const [error, setError] = useState<string | null>(null);
  const [showRevisions, setShowRevisions] = useState(false);
  const [tab, setTab] = useState<Tab>("calculator");
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    const project = useProjectStore.getState().current;
    if (project?.kind !== "stair") return;
    const r = load(project.summary.id, project.doc);
    setLoadError(r.ok ? null : r.error.message);
    setError(null);
  }, [loadCount, load]);

  if (!current || current.kind !== "stair") return <Panel>Open or create a stair project from Home.</Panel>;
  if (loadError) {
    return (
      <Panel role="alert" className="max-w-xl space-y-1">
        <h2 className="text-sm font-semibold">This project could not be opened</h2>
        <p className="text-xs text-rose-300">{loadError}</p>
      </Panel>
    );
  }
  // Wait for the load effect so the studio never shows another project's design.
  if (projectId !== current.summary.id) return null;

  const setType = (type: "staircase" | "ladder") => {
    const r = update({ projectType: type });
    setError(r.ok ? null : r.error.message);
  };
  const setUnit = (unit: LengthUnit) => {
    const r = update({ displayUnit: unit });
    setError(r.ok ? null : r.error.message);
  };

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-100">{current.summary.name}</h2>
          <p className="mt-1 text-[11px] text-slate-500">Changes recalculate geometry immediately.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Project type" className="flex rounded-lg border border-line bg-black/20 p-0.5">
            {(["staircase", "ladder"] as const).map((type) => (
              <button
                key={type}
                type="button"
                aria-pressed={projectType === type}
                onClick={() => setType(type)}
                className={cn("rounded-md px-3 py-1.5 text-[11px] font-medium capitalize", projectType === type ? "bg-accent/15 text-accent" : "text-slate-400 hover:text-slate-200")}
              >
                {type}
              </button>
            ))}
          </div>
          <select
            value={displayUnit}
            onChange={(e) => setUnit(e.currentTarget.value as LengthUnit)}
            aria-label="Project units"
            className="rounded-lg border border-line bg-black/25 px-2 py-1.5 text-[11px] text-slate-200 outline-none"
          >
            <option value="in">Imperial · in</option>
            <option value="mm">Metric · mm</option>
            <option value="cm">Metric · cm</option>
            <option value="m">Metric · m</option>
          </select>
          <Button onClick={() => setShowRevisions((v) => !v)}>Revisions</Button>
        </div>
      </div>

      <div role="tablist" aria-label="Studio sections" className="flex gap-1 border-b border-line">
        {([["calculator", "Calculator"], ["model", "3D model"], ["materials", "Materials & cuts"], ["drawings", "Shop drawings"], ["inspection", "Safety inspection"]] as const).map(([id, label]) => (
          <button
            key={id}
            role="tab"
            type="button"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={cn("border-b-2 px-3 py-2 text-xs font-medium", tab === id ? "border-accent text-accent" : "border-transparent text-slate-400 hover:text-slate-200")}
          >
            {label}
          </button>
        ))}
      </div>

      {error ? (
        <p role="alert" className="flex items-start gap-1.5 rounded border border-rose-500/20 bg-rose-500/[0.07] px-2.5 py-1.5 text-[11px] text-rose-200">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {error}
        </p>
      ) : null}
      {saveError ? <p className="text-xs text-red-300">{saveError}</p> : null}

      {tab === "inspection" ? (
        <div className="space-y-4">
          <InspectionTab />
          {showRevisions ? <RevisionDrawer /> : null}
        </div>
      ) : tab === "drawings" ? (
        <div className="space-y-4">
          <WorkshopDrawings />
          {showRevisions ? <RevisionDrawer /> : null}
        </div>
      ) : tab === "materials" ? (
        <div className="space-y-4">
          <MaterialsTab />
          {showRevisions ? <RevisionDrawer /> : null}
        </div>
      ) : tab === "model" ? (
        <div className="space-y-4">
          <Suspense fallback={<p className="text-sm text-slate-500">Loading 3D view…</p>}>
            <StairViewport />
          </Suspense>
          {showRevisions ? <RevisionDrawer /> : null}
        </div>
      ) : (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(300px,0.8fr)]">
          <div className="space-y-4">
            <ParamsForm onError={setError} />
            <MetricsPanel />
            <RampHelper units={units} displayUnit={displayUnit} />
          </div>
          <div className="space-y-4">
            <AuditPanel />
            <CopilotPanel />
            {showRevisions ? <RevisionDrawer /> : null}
          </div>
        </div>
      )}
    </div>
  );
}
