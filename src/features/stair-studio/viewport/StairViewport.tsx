import { Suspense, useMemo, useRef, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { Box, Camera, Download, Footprints, LoaderCircle } from "lucide-react";
import { buildStair3DLayout, calculateHeadroomProfile } from "../../../domain/stairs/layout3d";
import { formatLength } from "../../../domain/stairs/units";
import { savePng } from "../../../services/exportService";
import { useStairStore } from "../../../state/stairStore";
import { cn } from "../../../shared/ui/cn";
import { CAMERA_PRESETS, type CameraPresetName } from "./cameraPresets";
import { SketchPanel } from "./SketchPanel";
import { StairScene } from "./StairScene";
import { WalkthroughPanel } from "./WalkthroughPanel";

type ViewMode = "orbit" | "walkthrough";

const LEGEND: Array<[string, string]> = [
  ["#a4774b", "Treads"],
  ["#d1b28e", "Risers"],
  ["#514235", "Stringers"],
  ["#245b78", "Handrails"],
  ["#0e7490", "Balusters"],
  ["#ef4444", "Low headroom zones"],
];

const toggle = "flex items-center gap-1.5 rounded-lg border border-line bg-panel px-2 py-1.5 text-[9px] text-slate-400";

/** Live 3D model of the open design. Everything is derived from the design; nothing here edits it (except Sketch-to-3D, on request). */
export function StairViewport() {
  const project = useStairStore((s) => s.design);
  const [mode, setMode] = useState<ViewMode>("orbit");
  const [preset, setPreset] = useState<CameraPresetName>("iso");
  const [presetNonce, setPresetNonce] = useState(0);
  const [progress, setProgress] = useState(0);
  const [showTreads, setShowTreads] = useState(true);
  const [showStringers, setShowStringers] = useState(true);
  const [showRailing, setShowRailing] = useState(true);
  const [showHeadroom, setShowHeadroom] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const layout = useMemo(() => buildStair3DLayout(project), [project]);
  const headroom = useMemo(() => calculateHeadroomProfile(project, layout, 40), [project, layout]);

  const exportView = async () => {
    if (!canvasRef.current || exporting) return;
    setExporting(true);
    setExportMessage(null);
    const r = await savePng(canvasRef.current, "stairs-ladders-3d-view.png");
    setExporting(false);
    // A cancelled dialog is not an error and says nothing.
    setExportMessage(!r.ok ? r.error.message : r.value ? `3D view exported to ${r.value}.` : null);
  };

  const summary =
    project.projectType === "staircase"
      ? `${project.stairParams.style} stair · ${project.calculatedMetrics.stepCount} risers · ${formatLength(project.stairParams.width, project.units, project.displayUnit)} wide`
      : `${project.ladderParams.ladderType} ladder · ${formatLength(project.ladderParams.workingHeight, project.units, project.displayUnit)} working height`;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-100">Parametric 3D model</h2>
          <p className="mt-1 text-[10px] text-slate-500">Live {project.projectType} geometry · orbit or walk the model</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => void exportView()} disabled={exporting} className="flex items-center gap-1.5 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-[10px] text-slate-300 hover:border-accent/30 hover:text-accent disabled:opacity-40">
            {exporting ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
            Export PNG
          </button>
          <div role="group" aria-label="Camera preset" className="flex rounded-lg border border-line bg-black/20 p-0.5">
            {CAMERA_PRESETS.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                aria-pressed={preset === id}
                onClick={() => {
                  setPreset(id);
                  setPresetNonce((n) => n + 1); // re-applies the preset even if it is already selected
                  setMode("orbit");
                }}
                className={cn("rounded-md px-2.5 py-1.5 text-[10px] transition", preset === id ? "bg-accent/15 text-accent" : "text-slate-400 hover:text-slate-200")}
              >
                {label}
              </button>
            ))}
          </div>
          <div role="group" aria-label="View mode" className="flex rounded-lg border border-line bg-black/20 p-0.5">
            {([["orbit", "Orbit"], ["walkthrough", "Walkthrough"]] as const).map(([next, label]) => (
              <button
                key={next}
                type="button"
                aria-pressed={mode === next}
                onClick={() => {
                  setMode(next);
                  if (next === "walkthrough") setShowHeadroom(true);
                }}
                className={cn("flex items-center gap-1 rounded-md px-2.5 py-1.5 text-[10px] transition", mode === next ? "bg-accent/15 text-accent" : "text-slate-400 hover:text-slate-200")}
              >
                {next === "walkthrough" ? <Footprints className="h-3 w-3" /> : <Camera className="h-3 w-3" />}
                {label}
              </button>
            ))}
          </div>
          <label className={toggle}>
            <input type="checkbox" checked={showTreads} onChange={(e) => setShowTreads(e.currentTarget.checked)} />
            Treads
          </label>
          {project.projectType === "staircase" ? (
            <label className={toggle}>
              <input type="checkbox" checked={showStringers} onChange={(e) => setShowStringers(e.currentTarget.checked)} />
              Stringers
            </label>
          ) : null}
          <label className={toggle}>
            <input type="checkbox" checked={showRailing} onChange={(e) => setShowRailing(e.currentTarget.checked)} />
            Rails / rungs
          </label>
        </div>
      </div>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_310px]">
        <section className="relative min-h-[460px] overflow-hidden rounded-xl border border-line bg-[#dbe7ef]">
          <Canvas
            shadows
            dpr={[1, 1.75]}
            camera={{ position: [16, 12, 20], fov: 48, near: 0.1, far: 500 }}
            // Needed so the canvas can be captured as a PNG after rendering.
            gl={{ antialias: true, alpha: false, preserveDrawingBuffer: true }}
            onCreated={({ gl }) => {
              canvasRef.current = gl.domElement;
            }}
          >
            <Suspense fallback={null}>
              <StairScene
                project={project}
                mode={mode}
                progress={progress}
                showTreads={showTreads}
                showStringers={showStringers}
                showRailing={showRailing}
                showHeadroom={showHeadroom}
                preset={preset}
                presetNonce={presetNonce}
              />
            </Suspense>
          </Canvas>
          <div className="pointer-events-none absolute left-3 top-3 rounded-lg border border-white/50 bg-white/75 px-2.5 py-2 text-[9px] text-slate-600 shadow backdrop-blur">
            <div className="flex items-center gap-1.5 font-semibold text-slate-700">
              <Box className="h-3 w-3 text-accent" />
              {summary}
            </div>
            <p className="mt-1">Drag to orbit · scroll to zoom · changes update live</p>
          </div>
          {exportMessage ? (
            <div role="status" className="absolute bottom-3 left-3 rounded-lg border border-white/50 bg-white/85 px-2.5 py-1.5 text-[9px] text-slate-700 shadow">
              {exportMessage}
            </div>
          ) : null}
        </section>

        <aside className="space-y-3">
          {mode === "walkthrough" ? (
            <WalkthroughPanel project={project} progress={progress} onProgress={setProgress} showHeadroom={showHeadroom} onShowHeadroom={setShowHeadroom} belowCode={headroom.belowCode} />
          ) : null}
          <SketchPanel />
          <section className="rounded-xl border border-line/70 bg-black/20 p-3 text-[9px] leading-relaxed text-slate-500">
            <div className="mb-1 flex items-center gap-1.5 font-semibold text-slate-400">
              <Box className="h-3 w-3" />
              Parametric model notes
            </div>
            {summary}
            <br />
            Mesh dimensions update directly from the design. This schematic model is not a structural design.
          </section>
          <section className="rounded-xl border border-line/70 bg-black/20 p-3">
            <h3 className="mb-2 text-[9px] font-semibold uppercase tracking-wider text-slate-400">Component colors</h3>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[9px] text-slate-500">
              {LEGEND.map(([color, label]) => (
                <div key={label} className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: color }} />
                  {label}
                </div>
              ))}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
