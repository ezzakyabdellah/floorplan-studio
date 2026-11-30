import { useState } from "react";
import { Download, FileText, LoaderCircle, RefreshCw, Sparkles } from "lucide-react";
import { defaultWorkshopNotes } from "../../domain/production/shopSheet/defaultNotes";
import { createShopSheetDocument } from "../../domain/production/shopSheet/document";
import { buildShopSheetPdf } from "../../domain/production/shopSheet/pdf";
import { renderShopSheetSvg } from "../../domain/production/shopSheet/svg";
import type { WorkshopNotes } from "../../domain/production/shopSheet/types";
import { saveFile } from "../../services/exportService";
import { generateWorkshopNotes } from "../../services/workshopNotesService";
import { useStairStore } from "../../state/stairStore";
import { cn } from "../../shared/ui/cn";

type SavedNotes = { signature: string; notes: WorkshopNotes; source: "local-model" | "offline-default"; model?: string };

const BUTTON =
  "flex items-center gap-1.5 rounded-lg border border-line bg-panel px-2.5 py-2 text-[10px] text-slate-300 transition hover:border-accent/30 hover:text-accent disabled:opacity-40";

/** Printable shop sheet: live preview, AI (or default) notes, SVG/PDF export. */
export function WorkshopDrawings() {
  const design = useStairStore((s) => s.design);
  const signature = JSON.stringify(design);
  const [saved, setSaved] = useState<SavedNotes | null>(null);
  const [working, setWorking] = useState<"notes" | "svg" | "pdf" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fresh = saved !== null && saved.signature === signature;
  const notes = fresh ? saved.notes : defaultWorkshopNotes(design);
  const notesSource = !fresh
    ? saved
      ? "Parameters changed · refreshed offline notes"
      : "Deterministic offline notes"
    : saved.source === "local-model"
      ? `AI notes · ${saved.model ?? "local model"}`
      : "Deterministic offline notes";

  const svg = renderShopSheetSvg(createShopSheetDocument(design, notes));

  const generateNotes = async () => {
    const snapshot = useStairStore.getState().design;
    const snapshotSignature = JSON.stringify(snapshot);
    setWorking("notes");
    setError(null);
    setMessage(null);
    const r = await generateWorkshopNotes(snapshot);
    setWorking(null);
    if (!r.ok) {
      if (r.error.code !== "CANCELLED") setError(r.error.message);
      return;
    }
    if (JSON.stringify(useStairStore.getState().design) !== snapshotSignature) {
      setError("Design changed while notes were being generated. Generate them again for the current dimensions.");
      return;
    }
    setSaved({ signature: snapshotSignature, notes: r.value.notes, source: r.value.source, model: r.value.model });
    setMessage(
      r.value.source === "local-model"
        ? "AI generated notes from the verified project parameters and metrics."
        : "AI notes were unavailable or failed validation; deterministic project-specific notes were used instead.",
    );
  };

  const exportSheet = async (format: "svg" | "pdf") => {
    setWorking(format);
    setError(null);
    setMessage(null);
    const snapshot = useStairStore.getState().design;
    const drawing = createShopSheetDocument(snapshot, notes);
    const data = format === "svg" ? renderShopSheetSvg(drawing) : buildShopSheetPdf(drawing);
    const r = await saveFile(`stairs-ladders-shop-sheet.${format}`, format, data);
    setWorking(null);
    if (!r.ok) setError(r.error.message);
    else if (r.value) setMessage(`Shop sheet exported to ${r.value}.`);
  };

  const busy = working !== null;
  const spinner = <LoaderCircle className="h-3.5 w-3.5 animate-spin" />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-100">2D shop sheet</h2>
          <p className="mt-1 text-[11px] text-slate-500">
            Live orthographic projections from the project state. Drawing scale is schematic; labeled dimensions are calculated.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void generateNotes()}
            disabled={busy}
            className="flex items-center gap-1.5 rounded-lg border border-violet-400/25 bg-violet-500/10 px-2.5 py-2 text-[10px] font-medium text-violet-200 transition hover:bg-violet-500/20 disabled:opacity-40"
          >
            {working === "notes" ? spinner : <Sparkles className="h-3.5 w-3.5" />}
            Generate notes
          </button>
          <button type="button" onClick={() => void exportSheet("svg")} disabled={busy} className={BUTTON}>
            {working === "svg" ? spinner : <Download className="h-3.5 w-3.5" />}
            Export SVG
          </button>
          <button type="button" onClick={() => void exportSheet("pdf")} disabled={busy} className={BUTTON}>
            {working === "pdf" ? spinner : <FileText className="h-3.5 w-3.5" />}
            Export PDF
          </button>
        </div>
      </div>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 overflow-auto rounded-xl border border-line bg-[#e2e8f0] p-2">
          {/* The SVG is generated and XML-escaped by the domain renderer; it is the only innerHTML in the app. */}
          <div
            aria-label="Shop sheet preview"
            className={cn("mx-auto min-w-[920px] max-w-[1400px] overflow-hidden bg-white shadow-xl", "[&_svg]:block [&_svg]:h-auto [&_svg]:w-full")}
            dangerouslySetInnerHTML={{ __html: svg }}
          />
        </div>

        <aside className="space-y-3">
          <section className="rounded-xl border border-line bg-panel/70 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-[11px] font-semibold text-slate-100">Assembly notes</h3>
                <p className="mt-0.5 text-[9px] text-slate-500">{notesSource}</p>
              </div>
              <button
                type="button"
                onClick={() => void generateNotes()}
                disabled={busy}
                aria-label="Refresh assembly notes"
                title="Refresh notes for current dimensions"
                className="rounded-lg border border-line p-1.5 text-slate-400 hover:text-accent disabled:opacity-40"
              >
                <RefreshCw className={cn("h-3.5 w-3.5", working === "notes" && "animate-spin")} />
              </button>
            </div>
            <ol className="mt-3 list-decimal space-y-2 pl-4 text-[10px] leading-relaxed text-slate-300">
              {notes.assemblyNotes.map((note, index) => (
                <li key={`assembly-${index}`}>{note}</li>
              ))}
            </ol>
          </section>

          <section className="rounded-xl border border-line bg-panel/70 p-3.5">
            <h3 className="text-[11px] font-semibold text-slate-100">Cutting sequence</h3>
            <ol className="mt-3 list-decimal space-y-2 pl-4 text-[10px] leading-relaxed text-slate-300">
              {notes.cuttingInstructions.map((note, index) => (
                <li key={`cut-${index}`}>{note}</li>
              ))}
            </ol>
          </section>

          <p className="rounded-xl border border-amber-500/15 bg-amber-500/[0.04] p-3 text-[9px] leading-relaxed text-amber-100/70">
            Notes and drawings are workshop aids, not stamped construction documents. Verify all field measurements, structural design, adopted codes, and manufacturer requirements before building.
          </p>
          {message ? (
            <p role="status" className="rounded-lg border border-emerald-500/20 bg-emerald-500/[0.05] p-2.5 text-[10px] leading-relaxed text-emerald-200">
              {message}
            </p>
          ) : null}
          {error ? (
            <p role="alert" className="rounded-lg border border-rose-500/20 bg-rose-500/[0.05] p-2.5 text-[10px] leading-relaxed text-rose-200">
              {error}
            </p>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
