import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { AlertTriangle, Bug, FileImage, ImagePlus, Loader2, Sparkles, Upload, Wand2, X } from "lucide-react";
import type { ImageVectorOptions, PreviewStats, VisionModelAvailability, VisionSource } from "../../domain/vision/types";
import {
  ACCEPTED_IMAGE_TYPES,
  checkVisionModel,
  debugVisionPipeline,
  extractVectorsFromImage,
  importName,
  loadImage,
  renderPreview,
  visionModelUrl,
  type LoadedImage,
} from "../../services/imageImportService";
import { useFloorPlanStore } from "../../state/floorPlanStore";
import { useSettingsStore } from "../../state/settingsStore";
import { cn } from "../../shared/ui/cn";
import { DetectionPanel, EnginePanel, ModePanel, type VectorEngine } from "./ImporterPanels";

export type ImportInfo = { source: VisionSource; fallbackReason?: string };

type Props = {
  open: boolean;
  onClose: () => void;
  onImported: (wallCount: number, openingCount: number, name: string, info: ImportInfo) => void;
};

const MAX_DIMENSION = 1400;

export function ImageImporter({ open, onClose, onImported }: Props) {
  const importPlan = useFloorPlanStore((s) => s.importPlan);
  const unit = useSettingsStore((s) => s.settings["floorplan.displayUnit"]);

  const [file, setFile] = useState<File | null>(null);
  const [image, setImage] = useState<LoadedImage | null>(null);
  const [threshold, setThreshold] = useState(115);
  const [contrast, setContrast] = useState(100);
  const [invert, setInvert] = useState(false);
  const [feetPer100Pixels, setFeetPer100Pixels] = useState(10);
  const [replace, setReplace] = useState(true);
  const [engine, setEngine] = useState<VectorEngine>("vision");
  const [modelStatus, setModelStatus] = useState<VisionModelAvailability | null>(null);
  const [checkingModel, setCheckingModel] = useState(false);
  const [preview, setPreview] = useState<PreviewStats | null>(null);
  const [loadingImage, setLoadingImage] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [working, setWorking] = useState<"import" | "debug" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragDepth = useRef(0);
  const previewToken = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const busy = loadingImage || rendering || working !== null;
  const importing = working === "import";

  const options = useMemo<ImageVectorOptions>(
    () => ({ threshold, contrast, invert, feetPer100Pixels, maxDimension: MAX_DIMENSION }),
    [threshold, contrast, invert, feetPer100Pixels],
  );

  const cancelWork = useCallback(() => controller.current?.abort(), []);

  const reset = useCallback(() => {
    controller.current?.abort();
    setFile(null);
    setImage(null);
    setPreview(null);
    setError(null);
    setDragging(false);
    setLoadingImage(false);
    setRendering(false);
    setWorking(null);
    dragDepth.current = 0;
    previewToken.current += 1;
  }, []);

  useEffect(() => {
    if (!open) reset();
  }, [open, reset]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setCheckingModel(true);
    void checkVisionModel(true)
      .then((status) => !cancelled && setModelStatus(status))
      .finally(() => !cancelled && setCheckingModel(false));
    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (importing) cancelWork();
      else onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose, importing, cancelWork]);

  // Debounced live preview of the wall mask.
  useEffect(() => {
    if (!image || !open) return;
    const token = ++previewToken.current;
    setRendering(true);
    const timer = window.setTimeout(() => {
      const canvas = canvasRef.current;
      if (!canvas) return setRendering(false);
      renderPreview(image, options, canvas, 760)
        .then((stats) => {
          if (previewToken.current !== token) return;
          setPreview(stats);
          setError(null);
        })
        .catch((e: unknown) => {
          if (previewToken.current !== token) return;
          setPreview(null);
          setError(e instanceof Error ? e.message : "Could not build the preview.");
        })
        .finally(() => previewToken.current === token && setRendering(false));
    }, 140);
    return () => window.clearTimeout(timer);
  }, [image, open, options]);

  const handleFile = useCallback(async (next: File | null) => {
    if (!next) return;
    if (!ACCEPTED_IMAGE_TYPES.includes(next.type)) return setError("Choose a PNG or JPG image.");
    setError(null);
    setPreview(null);
    setLoadingImage(true);
    try {
      setImage(await loadImage(next));
      setFile(next);
    } catch (e) {
      setFile(null);
      setImage(null);
      setError(e instanceof Error ? e.message : "Could not read that image.");
    } finally {
      setLoadingImage(false);
    }
  }, []);

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    void handleFile(e.dataTransfer.files?.[0] ?? null);
  };

  const confirm = async () => {
    if (!file || busy) return;
    if (engine === "heuristic" && !preview) return;
    controller.current = new AbortController();
    setWorking("import");
    setError(null);
    const result = await extractVectorsFromImage(file, { ...options, preferHeuristic: engine === "heuristic", signal: controller.current.signal });
    controller.current = null;
    setWorking(null);
    if (!result.ok) {
      // A cancel is the user's choice, not an error to show.
      if (result.error.code !== "CANCELLED") setError(result.error.message);
      return;
    }
    const plan = result.value;
    const name = importName(file);
    const counts = importPlan(plan.walls, plan.openings, { replace, name: replace ? name : undefined });
    onImported(counts.wallCount, counts.openingCount, name, { source: plan.source, fallbackReason: plan.fallbackReason });
    onClose();
  };

  const debugOnnx = async () => {
    if (!file || busy) return;
    setWorking("debug");
    setError(null);
    const result = await debugVisionPipeline(file, options);
    setWorking(null);
    if (!result.ok) setError(result.error.message);
  };

  if (!open) return null;

  const coverage = preview && preview.width * preview.height > 0 ? (preview.wallPixels / (preview.width * preview.height)) * 100 : 0;
  const canImport = Boolean(file) && !busy && (engine === "vision" || Boolean(preview && preview.wallPixels > 0));
  const stage = engine === "vision" && modelStatus?.available ? "Running local ONNX vision model..." : "Vectorizing blueprint...";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Import blueprint"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onMouseDown={(e) => e.target === e.currentTarget && !importing && onClose()}
    >
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-line bg-panel shadow-2xl shadow-black/60">
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-accent/25 bg-accent/10">
              <ImagePlus className="h-5 w-5 text-accent" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-100">Import Blueprint</h2>
              <p className="mt-0.5 text-[11px] text-slate-500">Convert a PNG or JPG floor plan into editable walls. Nothing is uploaded.</p>
            </div>
          </div>
          <button type="button" onClick={onClose} disabled={importing} aria-label="Close blueprint importer" className="rounded-lg p-1.5 text-slate-500 hover:bg-white/5 hover:text-slate-200 disabled:opacity-40">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <div className="grid gap-4 md:grid-cols-[1.35fr_1fr]">
            <div className="space-y-3">
              <div
                onDragEnter={(e) => {
                  e.preventDefault();
                  dragDepth.current += 1;
                  setDragging(true);
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={(e) => {
                  e.preventDefault();
                  dragDepth.current = Math.max(0, dragDepth.current - 1);
                  if (dragDepth.current === 0) setDragging(false);
                }}
                onDrop={onDrop}
                className={cn("relative flex min-h-[236px] flex-col overflow-hidden rounded-xl border border-dashed transition", dragging ? "border-accent/60 bg-accent/[0.08]" : "border-line bg-black/25")}
              >
                {image ? (
                  <div className="flex h-[236px] items-center justify-center p-2">
                    <canvas ref={canvasRef} className="max-h-full max-w-full rounded-lg border border-line/60" />
                    {rendering ? (
                      <div className="absolute inset-0 flex items-center justify-center bg-black/45">
                        <span className="flex items-center gap-2 rounded-lg border border-line bg-panel/90 px-3 py-2 text-[11px] text-slate-300">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Rebuilding preview
                        </span>
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
                    <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-line bg-panel-raised">
                      {loadingImage ? <Loader2 className="h-5 w-5 animate-spin text-accent" /> : <FileImage className="h-5 w-5 text-slate-500" />}
                    </div>
                    <div>
                      <p className="text-[12px] font-medium text-slate-300">Drop a blueprint here</p>
                      <p className="mt-1 text-[10px] text-slate-500">PNG or JPG · processed locally on this machine</p>
                    </div>
                    <button type="button" onClick={() => inputRef.current?.click()} className="flex items-center gap-1.5 rounded-lg border border-accent/25 bg-accent/10 px-3 py-1.5 text-[11px] font-medium text-accent hover:bg-accent/20">
                      <Upload className="h-3.5 w-3.5" />
                      Choose image
                    </button>
                  </div>
                )}
              </div>

              <input
                ref={inputRef}
                type="file"
                accept="image/png,image/jpeg"
                aria-label="Choose image"
                className="hidden"
                onChange={(e) => {
                  void handleFile(e.currentTarget.files?.[0] ?? null);
                  e.currentTarget.value = "";
                }}
              />

              {file ? (
                <div className="flex items-center justify-between gap-3 rounded-lg border border-line/70 bg-black/20 px-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-[11px] font-medium text-slate-300">{file.name}</p>
                    <p className="text-[10px] text-slate-500">{preview ? `${preview.width} × ${preview.height} px · ${coverage.toFixed(1)}% wall coverage` : "Preparing preview…"}</p>
                  </div>
                  <button type="button" onClick={() => inputRef.current?.click()} disabled={busy} className="shrink-0 rounded-lg border border-line px-2 py-1 text-[10px] text-slate-400 hover:bg-white/5 hover:text-slate-200 disabled:opacity-40">
                    Change
                  </button>
                </div>
              ) : null}
            </div>

            <div className="space-y-4">
              <EnginePanel engine={engine} onEngine={setEngine} status={modelStatus} checking={checkingModel} modelUrl={visionModelUrl()} />
              <DetectionPanel
                threshold={threshold}
                contrast={contrast}
                invert={invert}
                feetPer100Pixels={feetPer100Pixels}
                unit={unit}
                onThreshold={setThreshold}
                onContrast={setContrast}
                onInvert={setInvert}
                onScale={setFeetPer100Pixels}
              />
              <ModePanel replace={replace} onReplace={setReplace} />
              {error ? (
                <div role="alert" className="flex items-start gap-2 rounded-lg border border-rose-500/20 bg-rose-500/[0.07] px-2.5 py-2 text-[10px] leading-relaxed text-rose-200">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  {error}
                </div>
              ) : null}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-line px-5 py-3">
          <p className="text-[10px] text-slate-500">
            {engine === "vision" && !modelStatus?.available ? "ONNX weights missing. The heuristic vectorizer will run instead." : "Wall gaps and symbols are detected as doors or windows."}
          </p>
          <div className="flex items-center gap-2">
            {import.meta.env.DEV ? (
              <button type="button" onClick={() => void debugOnnx()} disabled={!file || busy} title="Run the real ONNX model and log every stage (no heuristic fallback)" className="flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-[11px] font-medium text-slate-400 hover:bg-white/5 hover:text-slate-200 disabled:opacity-40">
                {working === "debug" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Bug className="h-3.5 w-3.5" />}
                Debug ONNX
              </button>
            ) : null}
            <button type="button" onClick={importing ? cancelWork : onClose} className="rounded-lg border border-line px-3 py-1.5 text-[11px] font-medium text-slate-400 hover:bg-white/5 hover:text-slate-200">
              {importing ? "Cancel extraction" : "Cancel"}
            </button>
            <button type="button" onClick={() => void confirm()} disabled={!canImport} className="flex items-center gap-1.5 rounded-lg border border-accent/30 bg-accent/15 px-3 py-1.5 text-[11px] font-semibold text-accent hover:bg-accent/25 disabled:cursor-not-allowed disabled:opacity-40">
              {importing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : engine === "vision" ? <Sparkles className="h-3.5 w-3.5" /> : <Wand2 className="h-3.5 w-3.5" />}
              {importing ? stage : engine === "vision" ? "Extract Vectors with AI" : "Process Blueprint"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
