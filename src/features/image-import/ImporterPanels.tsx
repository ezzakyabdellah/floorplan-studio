import { AlertTriangle, CheckCircle2, Loader2, Replace, ScanLine, SlidersHorizontal, Sparkles, Wand2 } from "lucide-react";
import { displayLengthToFeet, feetToDisplayLength, floorPlanInputStep, formatFeetNumber } from "../../domain/floorplan/units";
import type { FloorPlanUnit } from "../../domain/floorplan/types";
import type { VisionModelAvailability } from "../../domain/vision/types";
import { cn } from "../../shared/ui/cn";

export type VectorEngine = "vision" | "heuristic";

const heading = "mb-2 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500";
const card = "rounded-xl border border-line/70 bg-black/20 p-3";
const segButton = (active: boolean) =>
  cn("flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-[11px] font-medium transition", active ? "bg-accent/15 text-accent" : "text-slate-400 hover:text-slate-200");

export function EnginePanel({
  engine,
  onEngine,
  status,
  checking,
  modelUrl,
}: {
  engine: VectorEngine;
  onEngine: (engine: VectorEngine) => void;
  status: VisionModelAvailability | null;
  checking: boolean;
  modelUrl: string;
}) {
  const ready = Boolean(status?.available);
  return (
    <div className={card}>
      <p className={heading}>
        <ScanLine className="h-3.5 w-3.5" />
        Vector engine
      </p>
      <div className="grid grid-cols-2 gap-1 rounded-lg border border-line bg-black/25 p-0.5">
        <button type="button" onClick={() => onEngine("vision")} aria-pressed={engine === "vision"} className={segButton(engine === "vision")}>
          <Sparkles className="h-3.5 w-3.5" />
          AI Vision
        </button>
        <button type="button" onClick={() => onEngine("heuristic")} aria-pressed={engine === "heuristic"} className={segButton(engine === "heuristic")}>
          <Wand2 className="h-3.5 w-3.5" />
          Heuristic
        </button>
      </div>
      <div
        role="status"
        className={cn(
          "mt-2 flex items-start gap-1.5 rounded-lg border px-2 py-1.5 text-[10px] leading-relaxed",
          checking ? "border-line bg-panel/60 text-slate-400" : ready ? "border-emerald-500/20 bg-emerald-500/[0.06] text-emerald-200" : "border-amber-500/20 bg-amber-500/[0.06] text-amber-200",
        )}
      >
        {checking ? <Loader2 className="mt-0.5 h-3 w-3 shrink-0 animate-spin" /> : ready ? <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0" /> : <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />}
        <span>
          {checking ? "Checking for a local ONNX model..." : ready ? "ONNX model ready - inference runs offline." : "No ONNX model found - the heuristic fallback will be used."}
        </span>
      </div>
      {!checking && !ready ? <p className="mt-2 break-all font-mono text-[9px] leading-relaxed text-slate-500">Add weights at {modelUrl}</p> : null}
    </div>
  );
}

type DetectionProps = {
  threshold: number;
  contrast: number;
  invert: boolean;
  feetPer100Pixels: number;
  unit: FloorPlanUnit;
  onThreshold: (v: number) => void;
  onContrast: (v: number) => void;
  onInvert: (v: boolean) => void;
  onScale: (feet: number) => void;
};

const label = "mb-1 flex items-center justify-between text-[10px] font-medium uppercase tracking-[0.12em] text-slate-500";
const value = "font-mono normal-case tracking-normal text-slate-400";

export function DetectionPanel(p: DetectionProps) {
  return (
    <div className={card}>
      <p className={cn(heading, "mb-3")}>
        <SlidersHorizontal className="h-3.5 w-3.5" />
        Detection
      </p>
      <label className="block">
        <span className={label}>
          <span>Threshold</span>
          <span className={value}>{p.threshold}</span>
        </span>
        <input type="range" aria-label="Threshold" min={40} max={220} step={1} value={p.threshold} onChange={(e) => p.onThreshold(e.currentTarget.valueAsNumber)} className="w-full" />
      </label>
      <label className="mt-3 block">
        <span className={label}>
          <span>Contrast</span>
          <span className={value}>{p.contrast}%</span>
        </span>
        <input type="range" aria-label="Contrast" min={50} max={220} step={1} value={p.contrast} onChange={(e) => p.onContrast(e.currentTarget.valueAsNumber)} className="w-full" />
      </label>
      <label className="mt-3 flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-line/70 bg-panel/60 px-2.5 py-2">
        <span className="text-[11px] text-slate-300">Light lines on dark</span>
        <input type="checkbox" checked={p.invert} onChange={(e) => p.onInvert(e.currentTarget.checked)} className="h-3.5 w-3.5 accent-sky-400" />
      </label>
      <label className="mt-3 block">
        <span className={label}>
          <span>Scale</span>
          <span className={value}>
            {formatFeetNumber(p.feetPer100Pixels, p.unit)} {p.unit} / 100 px
          </span>
        </span>
        <input
          type="number"
          aria-label="Scale"
          min={feetToDisplayLength(1, p.unit)}
          max={feetToDisplayLength(100, p.unit)}
          step={floorPlanInputStep(p.unit)}
          value={Number(feetToDisplayLength(p.feetPer100Pixels, p.unit).toFixed(3))}
          onChange={(e) => {
            const next = e.currentTarget.valueAsNumber;
            // The scale is shown in the display unit but always stored in feet.
            if (Number.isFinite(next)) p.onScale(Math.max(1, Math.min(100, displayLengthToFeet(next, p.unit))));
          }}
          className="w-full rounded-lg border border-line bg-black/25 px-2.5 py-1.5 font-mono text-[12px] text-slate-100 outline-none focus:border-accent/50"
        />
      </label>
    </div>
  );
}

export function ModePanel({ replace, onReplace }: { replace: boolean; onReplace: (replace: boolean) => void }) {
  return (
    <div className={card}>
      <p className={heading}>Import mode</p>
      <div className="grid grid-cols-2 gap-1 rounded-lg border border-line bg-black/25 p-0.5">
        <button type="button" onClick={() => onReplace(true)} aria-pressed={replace} className={segButton(replace)}>
          <Replace className="h-3.5 w-3.5" />
          Replace
        </button>
        <button type="button" onClick={() => onReplace(false)} aria-pressed={!replace} className={segButton(!replace)}>
          <Wand2 className="h-3.5 w-3.5" />
          Append
        </button>
      </div>
      <p className="mt-2 text-[10px] leading-relaxed text-slate-500">
        {replace ? "Replace clears the current walls and openings before importing." : "Append keeps the current scene and adds the detected walls and openings."}
      </p>
    </div>
  );
}
