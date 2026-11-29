import { describe, expect, it } from "vitest";
import { z } from "zod";
import { AppError } from "../../domain/shared/errors";
import { call, toAppError } from "./client";

describe("toAppError", () => {
  it("maps wire errors", () => {
    const e = toAppError({ code: "RATE_LIMITED", message: "slow", retryAfterSeconds: 5 });
    expect(e).toBeInstanceOf(AppError);
    expect(e.code).toBe("RATE_LIMITED");
    expect(e.retryAfterSeconds).toBe(5);
  });
  it("maps strings and unknowns", () => {
    expect(toAppError("boom").message).toBe("boom");
    expect(toAppError(42).message).toBe("Unexpected error");
  });
});

describe("call", () => {
  it("parses a valid response", async () => {
    const v = await call("x", undefined, z.object({ a: z.number() }), async () => ({ a: 1 }));
    expect(v.a).toBe(1);
  });
  it("rejects an invalid response with VALIDATION", async () => {
    await expect(call("x", undefined, z.object({ a: z.number() }), async () => ({ a: "no" }))).rejects.toMatchObject({
      code: "VALIDATION",
    });
  });
  it("maps invoke failures", async () => {
    await expect(
      call("x", undefined, z.unknown(), async () => {
        throw { code: "NOT_FOUND", message: "gone" };
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND", message: "gone" });
  });
  it("uses the fake adapter outside Tauri", async () => {
    const v = await call("app_info", undefined, z.object({ schemaVersion: z.number() }));
    expect(v.schemaVersion).toBe(1);
  });
});
