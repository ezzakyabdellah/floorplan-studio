import { AppError } from "../domain/shared/errors";
import { err, ok, type Result } from "../domain/shared/result";
import { buildImagePrompt } from "../domain/room/imagePrompt";
import type { RoomState } from "../domain/room/roomState";
import { cameraIssues, computeStops, type CameraStop, type WalkthroughStopId } from "../domain/room/walkthrough";

export type ImageRequest = { prompt: string; references: Uint8Array[]; signal?: AbortSignal };

/** Image backend (Hugging Face in the app). Cost is an estimate per image. */
export type ImageProvider = {
  id: string;
  model: string;
  estimatedCostUsd: number;
  /** False for prompt-only models: references are not sent and the prompt does not mention them. */
  acceptsReferences?: boolean;
  generate(req: ImageRequest): Promise<Result<Uint8Array>>;
};

export type FrameCache = {
  get(key: string): Promise<Uint8Array | null>;
  set(key: string, bytes: Uint8Array): Promise<void>;
};

export type WalkthroughOptions = {
  style: string;
  provider: ImageProvider;
  cache?: FrameCache;
  /** Renders the layout reference PNG. */
  renderReference: (state: RoomState) => Promise<Uint8Array>;
  maxSpendUsd?: number;
  signal?: AbortSignal;
  onFrame?: (frame: WalkthroughFrame) => void;
  /** Generate just this view instead of all four. */
  only?: WalkthroughStopId;
  /** Ignore a cached image for the requested view and generate a fresh one. */
  refresh?: boolean;
  /** An earlier view, sent as an extra reference (reference-capable models only) to keep the look consistent. */
  previousFrame?: Uint8Array;
  /** Progress text, for example while waiting out a rate limit. */
  onStatus?: (message: string) => void;
  /** Test seam: waits `ms`, finishing early when aborted. */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
};

const MAX_RATE_LIMIT_RETRIES = 3;
const MAX_RATE_LIMIT_WAIT_S = 60;

function realSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener("abort", done);
  });
}

export type WalkthroughFrame = { stop: WalkthroughStopId; bytes: Uint8Array; cached: boolean; prompt: string };

export type DryRunReport = {
  ok: boolean;
  issues: string[];
  stops: CameraStop[];
  uncachedViews: number;
  estimatedCostUsd: number;
};

export type WalkthroughResult = {
  frames: WalkthroughFrame[];
  spentUsd: number;
  /** Set when the budget stopped the run early. */
  stoppedForBudget: boolean;
  failed?: { stop: WalkthroughStopId; error: AppError };
};

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The exact prompt sent for a view; it already encodes the room, style and camera. */
export function promptFor(state: RoomState, opts: Pick<WalkthroughOptions, "style" | "provider">, stop: CameraStop): string {
  return buildImagePrompt(state, opts.style, stop, { hasReference: opts.provider.acceptsReferences !== false });
}

/** Cache key: the prompt (so any prompt change misses), the provider and model, and whether references are sent. */
export async function frameCacheKey(prompt: string, provider: ImageProvider): Promise<string> {
  return sha256Hex(JSON.stringify([provider.id, provider.model, provider.acceptsReferences !== false, prompt]));
}

type DryRunOptions = Pick<WalkthroughOptions, "style" | "provider" | "cache" | "renderReference" | "maxSpendUsd" | "only" | "refresh">;

/** Validates everything that can be checked before spending money. Makes no image API calls. */
export async function dryRunWalkthrough(state: RoomState, opts: DryRunOptions): Promise<DryRunReport> {
  const issues: string[] = [];
  if (state.items.length === 0) issues.push("The room has no furniture to show.");
  if (state.walls.length === 0) issues.push("The room has no walls.");
  if (state.bounds.maxX - state.bounds.minX < 3 || state.bounds.maxY - state.bounds.minY < 3) issues.push("The room is too small to place cameras.");
  const stops = computeStops(state).filter((s) => !opts.only || s.id === opts.only);
  if (stops.length === 0) issues.push("No camera stops were produced.");
  issues.push(...cameraIssues(state, stops));
  try {
    const ref = await opts.renderReference(state);
    if (ref.length === 0) issues.push("The layout reference image is empty.");
  } catch (e) {
    issues.push(`The layout reference could not be rendered: ${e instanceof Error ? e.message : String(e)}`);
  }
  let uncached = 0;
  for (const s of stops) {
    const hit = opts.cache && !opts.refresh ? await opts.cache.get(await frameCacheKey(promptFor(state, opts, s), opts.provider)) : null;
    if (!hit) uncached++;
  }
  const estimatedCostUsd = Math.round(uncached * opts.provider.estimatedCostUsd * 1e6) / 1e6;
  const blocking = issues.length === 0;
  // A budget overrun is a warning, not a blocker: the run still makes progress and can resume.
  if (opts.maxSpendUsd !== undefined && estimatedCostUsd > opts.maxSpendUsd) {
    issues.push(`Warning: estimated cost $${estimatedCostUsd.toFixed(3)} exceeds max_spend_usd $${opts.maxSpendUsd.toFixed(3)}; the run will stop early and can resume later.`);
  }
  return { ok: blocking, issues, stops, uncachedViews: uncached, estimatedCostUsd };
}

/** Generates the requested view (or all four, in order). Cached views are free; the budget is checked before every paid call. */
export async function generateWalkthrough(state: RoomState, opts: WalkthroughOptions): Promise<Result<WalkthroughResult>> {
  const report = await dryRunWalkthrough(state, opts);
  if (!report.ok) return err(new AppError("VALIDATION", `Walkthrough validation failed: ${report.issues.join(" ")}`));

  const reference = await opts.renderReference(state);
  const frames: WalkthroughFrame[] = [];
  let spent = 0;
  for (const stop of report.stops) {
    if (opts.signal?.aborted) return err(new AppError("CANCELLED", "The walkthrough was cancelled."));
    const useRefs = opts.provider.acceptsReferences !== false;
    const prompt = promptFor(state, opts, stop);
    const key = await frameCacheKey(prompt, opts.provider);
    const hit = opts.cache && !opts.refresh ? await opts.cache.get(key) : null;
    if (hit) {
      const frame = { stop: stop.id, bytes: hit, cached: true, prompt };
      frames.push(frame);
      opts.onFrame?.(frame);
      continue;
    }
    if (opts.maxSpendUsd !== undefined && spent + opts.provider.estimatedCostUsd > opts.maxSpendUsd + 1e-9) {
      return ok({ frames, spentUsd: spent, stoppedForBudget: true });
    }
    // The previous frame goes along as a second reference to keep materials and lighting consistent.
    const previous = frames.length > 0 ? frames[frames.length - 1]!.bytes : opts.previousFrame;
    const references = !useRefs ? [] : previous ? [reference, previous] : [reference];
    let res = await opts.provider.generate({ prompt, references, signal: opts.signal });
    // Short rate limits (per-minute quotas) are waited out; the provider says how long.
    for (let retry = 0; !res.ok && res.error.code === "RATE_LIMITED" && retry < MAX_RATE_LIMIT_RETRIES; retry++) {
      const wait = res.error.retryAfterSeconds;
      if (wait === undefined || wait > MAX_RATE_LIMIT_WAIT_S || opts.signal?.aborted) break;
      opts.onStatus?.(`Rate limited. Waiting ${wait + 1} s before retrying "${stop.id}"…`);
      await (opts.sleep ?? realSleep)((wait + 1) * 1000, opts.signal);
      if (opts.signal?.aborted) return err(new AppError("CANCELLED", "The walkthrough was cancelled."));
      res = await opts.provider.generate({ prompt, references, signal: opts.signal });
    }
    if (!res.ok) {
      if (res.error.code === "CANCELLED") return err(res.error);
      return ok({ frames, spentUsd: spent, stoppedForBudget: false, failed: { stop: stop.id, error: res.error } });
    }
    spent += opts.provider.estimatedCostUsd;
    await opts.cache?.set(key, res.value);
    const frame = { stop: stop.id, bytes: res.value, cached: false, prompt };
    frames.push(frame);
    opts.onFrame?.(frame);
  }
  return ok({ frames, spentUsd: Math.round(spent * 1e6) / 1e6, stoppedForBudget: false });
}
