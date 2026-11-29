import type { AppError } from "../domain/shared/errors";
import type { Result } from "../domain/shared/result";

export const AUTOSAVE_DELAY_MS = 1000;

type SaveFn<T> = (doc: T, expectedUpdatedAt: string) => Promise<Result<{ updatedAt: string }>>;

/**
 * Debounced saver that tracks the optimistic-concurrency token.
 * Saves never overlap: a change made during a save is saved right after it.
 */
export class Autosaver<T> {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pending: { doc: T } | null = null;
  private inFlight: Promise<void> | null = null;
  private stopped = false;

  constructor(
    private readonly save: SaveFn<T>,
    private token: string,
    private readonly onError: (error: AppError) => void,
    private readonly onSaved: (updatedAt: string) => void = () => {},
    private readonly delayMs = AUTOSAVE_DELAY_MS,
  ) {}

  get updatedAt(): string {
    return this.token;
  }

  /** Replaces the token after an out-of-band change (rename excluded, restore, reload). */
  setToken(token: string): void {
    this.token = token;
  }

  schedule(doc: T): void {
    if (this.stopped) return;
    this.pending = { doc };
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), this.delayMs);
  }

  async flush(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.inFlight) {
      await this.inFlight;
      if (!this.pending) return;
    }
    const next = this.pending;
    if (!next) return;
    this.pending = null;
    this.inFlight = (async () => {
      const result = await this.save(next.doc, this.token);
      if (result.ok) {
        this.token = result.value.updatedAt;
        this.onSaved(this.token);
      } else {
        this.stopped = result.error.code === "CONFLICT"; // never overwrite a newer version
        this.onError(result.error);
      }
    })();
    await this.inFlight;
    this.inFlight = null;
    if (this.pending && !this.stopped) await this.flush();
  }

  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.pending = null;
    this.stopped = true;
  }
}
