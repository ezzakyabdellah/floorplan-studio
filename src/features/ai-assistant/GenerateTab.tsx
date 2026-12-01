import { useRef, useState } from "react";
import { AlertTriangle, ClipboardPaste, Loader2, Sparkles, Square } from "lucide-react";
import { describeAiError } from "../../domain/assistant/errorMessages";
import type { GeneratedFloorPlan } from "../../domain/layout/generatedPlan";
import type { RetryLimitDetails } from "../../services/ai/aiClient";
import { generateFloorPlanFromArchlang, generateFloorPlanHybrid } from "../../services/archlangGenerationService";
import { BRIEF_MAX_LENGTH, generateFloorPlanFromPrompt, parsePastedPlan } from "../../services/floorPlanGenerationService";
import { useFloorPlanStore } from "../../state/floorPlanStore";
import { Button } from "../../shared/ui/Button";
import { cn } from "../../shared/ui/cn";

type Mode = "describe" | "paste";
/**
 * structured = JSON passes + layout solver; hybrid = the same, then drawn and checked through the ArchLang compiler;
 * archlang = the model writes ArchLang itself and the compiler checks it.
 */
type Engine = "structured" | "hybrid" | "archlang";
const ENGINES: Record<Engine, { label: string; hint: string }> = {
  structured: { label: "Room solver", hint: "The model plans rooms and links; a solver draws the layout" },
  hybrid: { label: "Solver + ArchLang", hint: "The solver lays out the rooms, then ArchLang draws and checks the plan" },
  archlang: { label: "ArchLang", hint: "The model writes ArchLang; its compiler checks and draws the plan" },
};
type Retry = { details: RetryLimitDetails; resolve: (keepTrying: boolean) => void };

const MAX_LOG_LINES = 8;

/** Generate tab: brief → three validated AI passes → deterministic layout → imported plan. Or paste a semantic plan as JSON. */
export function GenerateTab() {
  const importPlan = useFloorPlanStore((s) => s.importPlan);
  const [mode, setMode] = useState<Mode>("describe");
  const [engine, setEngine] = useState<Engine>("structured");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [retry, setRetry] = useState<Retry | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ plan: GeneratedFloorPlan; summary: string } | null>(null);
  const controller = useRef<AbortController | null>(null);

  const apply = (plan: GeneratedFloorPlan) => {
    const counts = importPlan(plan.walls, plan.openings, { replace: true, name: plan.name });
    setResult({ plan, summary: `Imported ${counts.wallCount} walls and ${counts.openingCount} openings across ${plan.rooms.length} rooms.` });
  };

  const generate = async () => {
    if (busy) return;
    controller.current = new AbortController();
    setBusy(true);
    setError(null);
    setResult(null);
    setLog([]);
    const onChunk = (chunk: string) => setLog((lines) => [...lines, ...chunk.split("\n").filter((l) => l.trim())].slice(-MAX_LOG_LINES));
    // After five failed attempts the user decides whether to keep going.
    const solverOptions = {
      signal: controller.current.signal,
      onChunk,
      onRetryLimit: (details: RetryLimitDetails) => new Promise<boolean>((resolve) => setRetry({ details, resolve })),
    };
    const response =
      engine === "archlang"
        ? await generateFloorPlanFromArchlang(text, { signal: controller.current.signal, onChunk })
        : engine === "hybrid"
          ? await generateFloorPlanHybrid(text, solverOptions)
          : await generateFloorPlanFromPrompt(text, solverOptions);
    controller.current = null;
    setRetry(null);
    setBusy(false);
    if (response.ok) apply(response.value);
    else if (response.error.code !== "CANCELLED") setError(describeAiError(response.error).text);
  };

  const build = () => {
    setError(null);
    setResult(null);
    const response = parsePastedPlan(text);
    if (response.ok) apply(response.value);
    else setError(response.error.message);
  };

  const cancel = () => {
    controller.current?.abort();
    retry?.resolve(false);
    setRetry(null);
  };

  const tooLong = mode === "describe" && text.trim().length > BRIEF_MAX_LENGTH;

  return (
    <section aria-label="Generate floor plan" className="space-y-3">
      <div role="group" aria-label="Input mode" className="grid grid-cols-2 gap-1 rounded-lg border border-line bg-black/25 p-0.5">
        {(["describe", "paste"] as const).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            disabled={busy}
            onClick={() => setMode(m)}
            className={cn("flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-[11px] font-medium", mode === m ? "bg-accent/15 text-accent" : "text-slate-400 hover:text-slate-200")}
          >
            {m === "describe" ? <Sparkles className="h-3.5 w-3.5" /> : <ClipboardPaste className="h-3.5 w-3.5" />}
            {m === "describe" ? "Describe" : "Paste JSON"}
          </button>
        ))}
      </div>

      {mode === "describe" ? (
        <div role="group" aria-label="Generation engine" className="grid grid-cols-3 gap-1 rounded-lg border border-line bg-black/25 p-0.5">
          {(Object.keys(ENGINES) as Engine[]).map((e) => (
            <button
              key={e}
              type="button"
              aria-pressed={engine === e}
              disabled={busy}
              onClick={() => setEngine(e)}
              title={ENGINES[e].hint}
              className={cn("rounded-md px-2 py-1 text-[11px] font-medium", engine === e ? "bg-accent/15 text-accent" : "text-slate-400 hover:text-slate-200")}
            >
              {ENGINES[e].label}
            </button>
          ))}
        </div>
      ) : null}

      <label className="block space-y-1 text-[11px] text-slate-400">
        {mode === "describe" ? "Describe the rooms and dimensions you want" : "Semantic floor plan (JSON)"}
        <textarea
          value={text}
          disabled={busy}
          onChange={(e) => setText(e.target.value)}
          rows={mode === "describe" ? 5 : 9}
          placeholder={mode === "describe" ? "A 3-bedroom home: 25 m² living room, kitchen next to it, two baths…" : '{"grid_unit_m":0.5,"entrance_room":"living","rooms":[…],"links":[…]}'}
          className={cn("w-full rounded border bg-panel-raised px-2 py-1.5 text-xs text-slate-100", mode === "paste" && "font-mono", tooLong ? "border-rose-500/60" : "border-line")}
        />
        {mode === "describe" ? (
          <span className={cn("block text-right font-mono", tooLong ? "text-rose-300" : "text-slate-500")}>
            {text.trim().length}/{BRIEF_MAX_LENGTH}
          </span>
        ) : null}
      </label>

      <div className="flex gap-2">
        {busy ? (
          <Button onClick={cancel} className="flex flex-1 items-center justify-center gap-1.5">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Generating…
            <Square className="h-3 w-3" aria-label="Cancel generation" />
          </Button>
        ) : mode === "describe" ? (
          <Button onClick={() => void generate()} disabled={!text.trim() || tooLong} className="flex flex-1 items-center justify-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5" />
            Generate floor plan
          </Button>
        ) : (
          <Button onClick={build} disabled={!text.trim()} className="flex flex-1 items-center justify-center gap-1.5">
            <ClipboardPaste className="h-3.5 w-3.5" />
            Build from JSON
          </Button>
        )}
      </div>

      {busy && log.length > 0 ? (
        <pre aria-label="Generation progress" className="max-h-32 overflow-auto whitespace-pre-wrap rounded border border-line/70 bg-black/30 p-2 font-mono text-[10px] leading-relaxed text-slate-400">
          {log.join("\n")}
        </pre>
      ) : null}

      {retry ? (
        <div role="alertdialog" aria-label="Retry limit reached" className="space-y-2 rounded-lg border border-amber-500/30 bg-amber-500/[0.07] p-3 text-xs text-amber-100">
          <p>
            <strong>{retry.details.stage}</strong> failed {retry.details.attempts} attempts. Last error: {retry.details.error}
          </p>
          <div className="flex gap-2">
            <Button onClick={() => (retry.resolve(true), setRetry(null))}>Keep trying</Button>
            <Button onClick={() => (retry.resolve(false), setRetry(null))}>Stop</Button>
          </div>
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="flex items-start gap-1.5 rounded border border-rose-500/20 bg-rose-500/[0.07] px-2 py-1.5 text-[11px] text-rose-200">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {error}
        </p>
      ) : null}

      {result ? (
        <div role="status" className="space-y-1.5 text-[11px] text-slate-300">
          <p>{result.summary}</p>
          {result.plan.warnings.length > 0 ? (
            <div>
              <p className="font-medium text-amber-200">
                {result.plan.warnings.length} warning{result.plan.warnings.length === 1 ? "" : "s"}
              </p>
              <ul className="list-disc space-y-0.5 pl-4 text-slate-400">
                {result.plan.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
