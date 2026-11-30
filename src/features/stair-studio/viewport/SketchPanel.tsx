import { useRef, useState } from "react";
import { LoaderCircle, ScanLine, Upload } from "lucide-react";
import { estimateStairBoundsFromSketch } from "../../../domain/stairs/layout3d";
import { feetToProjectUnits } from "../../../domain/stairs/units";
import type { VisionSource } from "../../../domain/vision/types";
import { extractVectorsFromImage } from "../../../services/imageImportService";
import { useStairStore } from "../../../state/stairStore";

type Proposal = { runFeet: number; widthFeet: number; walls: number; source: VisionSource; fallbackReason?: string };

/** Estimates the stair space from a sketch or floor plan, on this device. The user reviews before anything is applied. */
export function SketchPanel() {
  const units = useStairStore((s) => s.design.units);
  const update = useStairStore((s) => s.updateDesignParameters);
  const [file, setFile] = useState<File | null>(null);
  const [scale, setScale] = useState(10);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [applied, setApplied] = useState(false);
  const input = useRef<HTMLInputElement | null>(null);

  const analyze = async () => {
    if (!file || busy) return;
    setBusy(true);
    setError(null);
    setProposal(null);
    setApplied(false);
    const result = await extractVectorsFromImage(file, { threshold: 115, contrast: 100, invert: false, feetPer100Pixels: scale, maxDimension: 1400, allowFallback: true });
    setBusy(false);
    if (!result.ok) return setError(result.error.message);
    try {
      const bounds = estimateStairBoundsFromSketch(result.value.walls);
      setProposal({ ...bounds, walls: result.value.walls.length, source: result.value.source, fallbackReason: result.value.fallbackReason });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not parse the sketch.");
    }
  };

  const apply = () => {
    if (!proposal) return;
    const r = update({
      projectType: "staircase",
      stairParams: { style: "straight", totalRun: feetToProjectUnits(proposal.runFeet, units), width: feetToProjectUnits(proposal.widthFeet, units) },
    });
    if (r.ok) setApplied(true);
    else setError(r.error.message);
  };

  return (
    <section aria-label="Sketch to 3D" className="rounded-xl border border-line bg-panel/70 p-3.5">
      <div className="flex items-center gap-2">
        <ScanLine className="h-4 w-4 text-violet-300" />
        <div>
          <h3 className="text-[11px] font-semibold text-slate-100">Sketch-to-3D</h3>
          <p className="text-[9px] text-slate-500">Local image parsing · review before applying</p>
        </div>
      </div>
      <input ref={input} type="file" aria-label="Choose sketch" accept="image/png,image/jpeg" className="hidden" onChange={(e) => setFile(e.currentTarget.files?.[0] ?? null)} />
      <button type="button" onClick={() => input.current?.click()} className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg border border-line bg-black/20 px-3 py-2 text-[10px] text-slate-300 hover:border-accent/35">
        <Upload className="h-3.5 w-3.5" />
        {file ? file.name : "Choose sketch / floor plan"}
      </button>
      <label className="mt-2 block">
        <span className="mb-1 flex items-center justify-between text-[9px] text-slate-500">
          <span>Scale calibration</span>
          <span>feet per 100 px</span>
        </span>
        <input
          type="number"
          aria-label="Scale calibration"
          min={1}
          max={100}
          step={0.5}
          value={scale}
          onChange={(e) => {
            const v = e.currentTarget.valueAsNumber;
            if (Number.isFinite(v) && v >= 1 && v <= 100) setScale(v);
          }}
          className="w-full rounded-lg border border-line bg-black/25 px-2 py-1.5 font-mono text-[10px] text-slate-100 outline-none"
        />
      </label>
      <button type="button" onClick={() => void analyze()} disabled={!file || busy} className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg border border-violet-400/25 bg-violet-500/10 px-3 py-2 text-[10px] font-medium text-violet-200 hover:bg-violet-500/15 disabled:opacity-40">
        {busy ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <ScanLine className="h-3.5 w-3.5" />}
        Analyze local sketch
      </button>
      {proposal ? (
        <div className="mt-2 rounded-lg border border-accent/20 bg-accent/[0.05] p-2.5">
          <p className="text-[9px] font-semibold text-slate-200">Estimated space bounds · {proposal.source}</p>
          <p className="mt-1 text-[9px] text-slate-400">
            Run {proposal.runFeet.toFixed(2)} ft · width {proposal.widthFeet.toFixed(2)} ft · {proposal.walls} wall segments
          </p>
          {proposal.fallbackReason ? <p className="mt-1 text-[8px] text-amber-300">{proposal.fallbackReason}</p> : null}
          <button type="button" onClick={apply} className="mt-2 w-full rounded-md bg-accent/15 px-2 py-1.5 text-[9px] font-medium text-accent hover:bg-accent/20">
            Apply bounds to straight stair
          </button>
        </div>
      ) : null}
      {applied ? <p className="mt-2 text-[9px] text-emerald-300">Bounds applied; 3D geometry updated. Verify measurements before use.</p> : null}
      {error ? (
        <p role="alert" className="mt-2 text-[9px] leading-relaxed text-rose-300">
          {error}
        </p>
      ) : null}
      <p className="mt-2 text-[8px] leading-relaxed text-slate-600">Images stay on this device. Wall extents are scale-calibrated estimates, not OCR or construction dimensions.</p>
    </section>
  );
}
