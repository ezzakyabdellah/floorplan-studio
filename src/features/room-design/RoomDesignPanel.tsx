import { useEffect, useMemo } from "react";
import { Check, Loader2, Sparkles, Square, Undo2 } from "lucide-react";
import { renderLayoutSvg } from "../../domain/room/layoutReference";
import { designSpaces } from "../../domain/furniture/roomInference";
import { WALKTHROUGH_STOP_IDS, computeStops } from "../../domain/room/walkthrough";
import { IMAGE_BACKENDS, previewPrompt } from "../../services/roomDesignService";
import { currentRoomState, useRoomDesignStore } from "../../state/roomDesignStore";
import { useFloorPlanStore } from "../../state/floorPlanStore";
import { useUiStore } from "../../state/uiStore";
import { Button } from "../../shared/ui/Button";

const svgUrl = (svg: string) => `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;

function useFrameUrls(frames: Array<{ bytes: Uint8Array }>) {
  const urls = useMemo(() => frames.map((f) => URL.createObjectURL(new Blob([f.bytes as BlobPart], { type: "image/png" }))), [frames]);
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);
  return urls;
}

const field = "w-full rounded border border-slate-600 bg-slate-900 px-2 py-1 text-xs";

/** Room Design tab: AI layout ideas, a deterministic layout reference, and a guarded multi-view walkthrough. */
export function RoomDesignPanel() {
  const s = useRoomDesignStore();
  const doc = useFloorPlanStore((d) => d.doc);
  const setScreen = useUiStore((u) => u.setScreen);
  const rooms = useMemo(() => designSpaces(doc.walls, doc.openings, doc.areas).filter((r) => r.kind !== "circulation" || r.named), [doc.walls, doc.openings, doc.areas]);
  const state = useMemo(() => currentRoomState(s.roomId), [s.roomId, doc]);
  const frameUrls = useFrameUrls(s.frames);
  const busy = s.busy !== "idle";

  useEffect(() => void s.refreshAvailability(), []);

  if (!state) {
    return <p className="text-xs text-slate-400">Draw a closed room first. Room Design works on one detected room at a time.</p>;
  }
  const hasSelectedFrame = s.frames.some((f) => f.stop === s.selectedStop);
  const stopInfo = computeStops(state).find((c) => c.id === s.selectedStop);
  const promptText = previewPrompt(state, s.backend, s.style, s.selectedStop);
  const backend = IMAGE_BACKENDS.find((b) => b.id === s.backend)!;
  const configured = s.availability?.[s.backend];

  return (
    <section aria-label="Room design" className="space-y-5 text-xs">
      <label className="block space-y-1">
        <span className="text-slate-400">Room</span>
        <select className={field} value={state.roomId} onChange={(e) => s.patch({ roomId: Number(e.target.value) })} disabled={busy}>
          {rooms.map((r) => (
            <option key={r.id} value={r.id}>{r.zone ? `${r.label} (zone)` : r.label}</option>
          ))}
        </select>
      </label>

      <div className="space-y-2">
        <h3 className="font-medium text-slate-200">Layout reference</h3>
        <img alt={`Top-down layout of ${state.name}`} src={svgUrl(renderLayoutSvg(state))} className="w-full rounded border border-line bg-white" />
        <p className="text-[11px] text-slate-500">{state.items.length} furniture item{state.items.length === 1 ? "" : "s"}, {state.openings.length} opening{state.openings.length === 1 ? "" : "s"}. This drawing is built from your plan and is what the image prompts describe.</p>
      </div>

      <div className="space-y-2">
        <h3 className="font-medium text-slate-200">Imagine how it can be</h3>
        <textarea className={field} rows={2} placeholder="Optional goal, e.g. cozy reading corner, more open walkway" value={s.goal} onChange={(e) => s.patch({ goal: e.target.value })} disabled={busy} aria-label="Layout goal" />
        {s.busy === "suggesting" ? (
          <Button onClick={s.cancel} className="flex w-full items-center justify-center gap-1.5"><Loader2 className="h-3.5 w-3.5 animate-spin" />Asking AI… <Square className="h-3 w-3" aria-label="Cancel" /></Button>
        ) : (
          <Button onClick={() => void s.suggest()} disabled={busy || state.items.length === 0} className="flex w-full items-center justify-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5" />Suggest layout
          </Button>
        )}
        {state.items.length === 0 ? <p className="text-slate-500">Add furniture (or use the Furnish tab) first.</p> : null}
        {s.suggestionNote ? <p className="text-slate-400">{s.suggestionNote}</p> : null}
        {s.suggestion?.summary ? <p className="text-slate-200">{s.suggestion.summary}</p> : null}
        {s.preview ? (
          <div className="space-y-2 rounded border border-line p-2">
            <p className="font-medium text-slate-200">Preview: {s.preview.applied.length} move{s.preview.applied.length === 1 ? "" : "s"} possible</p>
            <img alt="Preview of the suggested layout" src={svgUrl(renderLayoutSvg(s.preview.state))} className="w-full rounded border border-line bg-white" />
            <ul className="list-disc space-y-0.5 pl-4 text-slate-300">
              {s.preview.applied.map((m) => (
                <li key={m.id}>{state.items.find((i) => i.id === m.id)?.label ?? m.id}: {m.reason || "moved"}</li>
              ))}
            </ul>
            {s.preview.rejected.length > 0 ? (
              <p className="text-slate-500">Skipped: {s.preview.rejected.map((r) => `${r.move.id} (${r.reason})`).join(", ")}</p>
            ) : null}
            <div className="flex gap-2">
              <Button onClick={s.applyPreview} disabled={s.preview.applied.length === 0} className="flex flex-1 items-center justify-center gap-1.5"><Check className="h-3.5 w-3.5" />Apply</Button>
              <Button onClick={s.discardPreview} className="flex flex-1 items-center justify-center gap-1.5"><Undo2 className="h-3.5 w-3.5" />Discard</Button>
            </div>
          </div>
        ) : null}
        {s.suggestion && (s.suggestion.circulationNotes.length + s.suggestion.lighting.length + s.suggestion.materials.length > 0) ? (
          <dl className="space-y-1 text-slate-300">
            {([["Circulation", s.suggestion.circulationNotes], ["Lighting", s.suggestion.lighting], ["Materials", s.suggestion.materials]] as const).map(([title, list]) =>
              list.length ? (
                <div key={title}>
                  <dt className="font-medium text-slate-200">{title}</dt>
                  {list.map((t, i) => <dd key={i}>{t}</dd>)}
                </div>
              ) : null,
            )}
          </dl>
        ) : null}
      </div>

      <div className="space-y-2">
        <h3 className="font-medium text-slate-200">Walkthrough images</h3>
        <label className="block space-y-1">
          <span className="text-slate-400">Image model</span>
          <select className={field} value={s.backend} onChange={(e) => s.patch({ backend: e.target.value as typeof s.backend })} disabled={busy} aria-label="Image model">
            {IMAGE_BACKENDS.map((b) => (
              <option key={b.id} value={b.id}>{b.label}{s.availability && !s.availability[b.id] ? " (not set up)" : ""}</option>
            ))}
          </select>
        </label>
        <p className="text-[11px] text-slate-500">{backend.note}</p>
        {s.availability && !configured ? (
          <p role="status" className="text-amber-300">
            {s.backend === "huggingface" ? "Add a Hugging Face token" : "Add a Gemini API key"} in <button type="button" onClick={() => setScreen("settings")} className="underline">Settings</button> to use this model.
          </p>
        ) : null}
        <label className="block space-y-1">
          <span className="text-slate-400">Style</span>
          <input className={field} value={s.style} onChange={(e) => s.patch({ style: e.target.value })} disabled={busy} />
        </label>
        <label className="block space-y-1">
          <span className="text-slate-400">Max spend (USD estimate). Leave empty for no limit</span>
          <input className={field} inputMode="decimal" value={s.maxSpend} onChange={(e) => s.patch({ maxSpend: e.target.value })} disabled={busy} aria-label="Max spend in USD" placeholder="no limit" />
        </label>
        <fieldset className="space-y-1">
          <legend className="text-slate-400">View (one image per run)</legend>
          <div className="grid grid-cols-2 gap-1.5">
            {WALKTHROUGH_STOP_IDS.map((id) => (
              <button
                key={id}
                type="button"
                disabled={busy}
                aria-pressed={s.selectedStop === id}
                onClick={() => s.patch({ selectedStop: id })}
                className={`rounded border px-2 py-1 text-left ${s.selectedStop === id ? "border-accent text-accent" : "border-line text-slate-300 hover:border-slate-500"}`}
              >
                {id.replace("_", " ")}
                {s.frames.some((f) => f.stop === id) ? " ✓" : ""}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-slate-500">{stopInfo?.framing}</p>
        </fieldset>
        <div className="flex gap-2">
          <Button onClick={() => void s.dryRun()} disabled={busy} className="flex-1">{s.busy === "checking" ? "Checking…" : "Dry run"}</Button>
          {s.busy === "generating" ? (
            <Button onClick={s.cancel} className="flex flex-1 items-center justify-center gap-1.5"><Loader2 className="h-3.5 w-3.5 animate-spin" />Cancel</Button>
          ) : (
            <Button onClick={() => void s.run(hasSelectedFrame)} disabled={busy || !configured} className="flex-1">
              {hasSelectedFrame ? "Regenerate this view" : "Generate this view"}
            </Button>
          )}
        </div>
        <details className="rounded border border-line p-2">
          <summary className="cursor-pointer text-slate-400">Show prompt</summary>
          <pre className="mt-2 whitespace-pre-wrap wrap-break-word text-[11px] text-slate-300">{promptText}</pre>
        </details>
        {s.report ? (
          <div role="status" className={s.report.ok ? "text-slate-300" : "text-red-300"}>
            <p>{s.report.ok ? `Ready: ${s.report.uncachedViews === 0 ? "this view is already generated (Regenerate makes a new one)" : "1 image to generate"}, about $${s.report.estimatedCostUsd.toFixed(3)}.` : "Not ready:"}</p>
            {s.report.issues.map((i) => <p key={i}>• {i}</p>)}
          </div>
        ) : null}
        {s.error ? <p role="alert" className="text-red-300">{s.error}</p> : null}
        {s.runNote ? <p className="text-slate-300">{s.runNote}{s.busy === "idle" ? ` Spent about $${s.spentUsd.toFixed(3)} (estimate).` : ""}</p> : null}
        {s.frames.length > 0 ? (
          <div className="grid grid-cols-2 gap-2">
            {s.frames.map((f, i) => (
              <figure key={f.stop} className="space-y-1">
                <img src={frameUrls[i]} alt={`${f.stop.replace("_", " ")} view`} className="w-full rounded border border-line" />
                <figcaption className="text-[11px] text-slate-500">{f.stop.replace("_", " ")}{f.cached ? " (cached)" : ""}</figcaption>
              </figure>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}
