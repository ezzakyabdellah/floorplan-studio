import { type Result } from "../domain/shared/result";
import { layoutReferenceSize, rasterizeSvgToPng, renderLayoutSvg } from "../domain/room/layoutReference";
import type { RoomState } from "../domain/room/roomState";
import { createFrameCache } from "../infra/files/walkthroughCache";
import { createImageProvider, loadHfStatus, type ImageBackendId } from "./hfImageProvider";
import { loadSecretsStatus } from "./settingsService";
import { computeStops, type WalkthroughStopId } from "../domain/room/walkthrough";
import { dryRunWalkthrough, generateWalkthrough, promptFor, type DryRunReport, type FrameCache, type WalkthroughFrame, type WalkthroughResult } from "./walkthroughService";

export const IMAGE_BACKENDS: Array<{ id: ImageBackendId; label: string; note: string }> = [
  { id: "huggingface", label: "Hugging Face · Z-Image-Turbo", note: "Free (uses your Hugging Face GPU quota). Text only: the layout is described in the prompt, so furniture may drift between views." },
  { id: "gemini", label: "Gemini · image model", note: "Also receives the layout reference and the previous view, so views stay more consistent." },
];

export type BackendAvailability = Record<ImageBackendId, boolean>;

export async function loadBackendAvailability(): Promise<BackendAvailability> {
  const [hf, secrets] = await Promise.all([loadHfStatus(), loadSecretsStatus()]);
  return { huggingface: hf.ok && hf.value.configured, gemini: secrets.ok && secrets.value.geminiConfigured };
}

export async function renderReferencePng(state: RoomState): Promise<Uint8Array> {
  const { width, height } = layoutReferenceSize(state);
  return rasterizeSvgToPng(renderLayoutSvg(state), width, height);
}

/** Landscape image matching the room's shape, in multiples of 16 within 576..1024. */
export function imageSizeFor(state: RoomState): { width: number; height: number } {
  const w = state.bounds.maxX - state.bounds.minX;
  const d = state.bounds.maxY - state.bounds.minY;
  const height = Math.round(Math.min(1024, Math.max(576, 1024 * (d / Math.max(w, 0.1)))) / 16) * 16;
  return { width: 1024, height };
}

export type RoomRunConfig = {
  backend: ImageBackendId;
  style: string;
  maxSpendUsd?: number;
  /** The one view to generate (one image per run). */
  only?: WalkthroughStopId;
  refresh?: boolean;
  previousFrame?: Uint8Array;
  signal?: AbortSignal;
  onFrame?: (frame: WalkthroughFrame) => void;
  onStatus?: (message: string) => void;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  /** Test seams. */
  renderReference?: (state: RoomState) => Promise<Uint8Array>;
  cache?: FrameCache;
};

const deps = (state: RoomState, c: RoomRunConfig) => ({
  style: c.style,
  provider: createImageProvider(c.backend, imageSizeFor(state)),
  cache: c.cache ?? createFrameCache(),
  renderReference: c.renderReference ?? renderReferencePng,
  maxSpendUsd: c.maxSpendUsd,
  only: c.only,
  refresh: c.refresh,
});

export const dryRunRoom = (state: RoomState, c: RoomRunConfig): Promise<DryRunReport> => dryRunWalkthrough(state, deps(state, c));

export const runRoomWalkthrough = (state: RoomState, c: RoomRunConfig): Promise<Result<WalkthroughResult>> =>
  generateWalkthrough(state, { ...deps(state, c), previousFrame: c.previousFrame, signal: c.signal, onFrame: c.onFrame, onStatus: c.onStatus, sleep: c.sleep });


/** The exact prompt that would be sent for one view, for display. */
export function previewPrompt(state: RoomState, backend: ImageBackendId, style: string, stopId: WalkthroughStopId): string {
  const stop = computeStops(state).find((s) => s.id === stopId);
  return stop ? promptFor(state, { style, provider: createImageProvider(backend) }, stop) : "";
}
