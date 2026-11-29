import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "../domain/shared/errors";
import { err, ok } from "../domain/shared/result";
import { Autosaver } from "./autosave";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("Autosaver", () => {
  it("debounces rapid changes into one save with the latest doc and advances the token", async () => {
    const save = vi.fn(async (_doc: number, token: string) => ok({ updatedAt: token + "+" }));
    const saved = vi.fn();
    const a = new Autosaver<number>(save, "t0", vi.fn(), saved, 1000);
    a.schedule(1);
    a.schedule(2);
    a.schedule(3);
    await vi.advanceTimersByTimeAsync(999);
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(3, "t0");
    expect(a.updatedAt).toBe("t0+");
    expect(saved).toHaveBeenCalledWith("t0+");
  });

  it("flush saves immediately", async () => {
    const save = vi.fn(async () => ok({ updatedAt: "t1" }));
    const a = new Autosaver<number>(save, "t0", vi.fn());
    a.schedule(1);
    await a.flush();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("stops saving after a CONFLICT so a newer version is never overwritten", async () => {
    const save = vi.fn(async () => err(new AppError("CONFLICT", "changed elsewhere")));
    const onError = vi.fn();
    const a = new Autosaver<number>(save, "t0", onError);
    a.schedule(1);
    await a.flush();
    expect(onError).toHaveBeenCalledTimes(1);
    a.schedule(2);
    await a.flush();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("saves a change made during an in-flight save afterwards, in order", async () => {
    const docs: number[] = [];
    let release: () => void = () => {};
    const save = vi.fn(async (doc: number) => {
      docs.push(doc);
      if (docs.length === 1) await new Promise<void>((r) => (release = r));
      return ok({ updatedAt: `t${docs.length}` });
    });
    const a = new Autosaver<number>(save, "t0", vi.fn());
    a.schedule(1);
    const first = a.flush();
    await Promise.resolve();
    a.schedule(2);
    release();
    await first;
    await a.flush();
    expect(docs).toEqual([1, 2]);
    expect(a.updatedAt).toBe("t2");
  });

  it("dispose cancels pending work", async () => {
    const save = vi.fn(async () => ok({ updatedAt: "x" }));
    const a = new Autosaver<number>(save, "t0", vi.fn());
    a.schedule(1);
    a.dispose();
    await vi.advanceTimersByTimeAsync(5000);
    expect(save).not.toHaveBeenCalled();
  });
});
