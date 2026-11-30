import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { resetFakes } from "../../infra/ipc/fake";
import { setFakeAiBehavior } from "../../infra/ipc/fakeAi";
import { AppError } from "../../domain/shared/errors";
import { extractJson, generateJson, generateText } from "./aiClient";

beforeEach(() => resetFakes());
afterEach(() => {
  vi.useRealTimers();
  setFakeAiBehavior(null);
});

const reply = (text: string) => ({ text, provider: "ollama" as const, model: "m" });

describe("generateText", () => {
  it("returns the result and streams chunks", async () => {
    const chunks: string[] = [];
    const r = await generateText("hi", { onChunk: (c) => chunks.push(c) });
    expect(r.ok && r.value.text).toBe("(fake AI response)");
    expect(chunks).toEqual(["(fake AI response)"]);
  });

  it("sends operation as a label and the right wire fields", async () => {
    let seen: Record<string, unknown> = {};
    setFakeAiBehavior((req) => {
      seen = { ...req };
      return reply("ok");
    });
    await generateText("hello", { operation: "my-op", temperature: 0.3, systemInstruction: "sys" });
    expect(seen).toMatchObject({ operation: "my-op", prompt: "hello", temperature: 0.3, systemInstruction: "sys", timeoutMs: 90_000 });
    expect(seen.responseJsonSchema).toBeUndefined();
  });

  it("maps provider errors", async () => {
    setFakeAiBehavior(() => {
      throw new AppError("RATE_LIMITED", "slow down", { retryAfterSeconds: 5 });
    });
    const r = await generateText("x");
    expect(!r.ok && r.error.code).toBe("RATE_LIMITED");
    expect(!r.ok && r.error.retryAfterSeconds).toBe(5);
  });

  it("rejects immediately when the signal is already aborted", async () => {
    const c = new AbortController();
    c.abort();
    const r = await generateText("x", { signal: c.signal });
    expect(!r.ok && r.error.code).toBe("CANCELLED");
  });

  it("cancels an in-flight request through ai_cancel when the signal aborts", async () => {
    setFakeAiBehavior(() => new Promise(() => undefined)); // never resolves on its own
    const c = new AbortController();
    const pending = generateText("x", { signal: c.signal });
    await Promise.resolve();
    c.abort();
    const r = await pending;
    expect(!r.ok && r.error.code).toBe("CANCELLED");
  });
});

describe("timeout UX", () => {
  const never = () => new Promise<never>(() => undefined);

  it("cancels with TIMEOUT when the user declines to keep waiting", async () => {
    vi.useFakeTimers();
    setFakeAiBehavior(never);
    const onTimeout = vi.fn((respond: (v: boolean) => void) => respond(false));
    const pending = generateText("x", { timeoutMs: 1000, onTimeout });
    await vi.advanceTimersByTimeAsync(1001);
    const r = await pending;
    expect(onTimeout).toHaveBeenCalledTimes(1);
    expect(!r.ok && r.error.code).toBe("TIMEOUT");
  });

  it("cancels if nobody answers within 10 seconds", async () => {
    vi.useFakeTimers();
    setFakeAiBehavior(never);
    const pending = generateText("x", { timeoutMs: 1000, onTimeout: () => undefined });
    await vi.advanceTimersByTimeAsync(1000 + 9_999);
    let settled = false;
    void pending.then(() => (settled = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(2);
    const r = await pending;
    expect(!r.ok && r.error.code).toBe("TIMEOUT");
  });

  it("keeps waiting when the user says so", async () => {
    vi.useFakeTimers();
    let finish: () => void = () => undefined;
    setFakeAiBehavior(() => new Promise((resolve) => (finish = () => resolve(reply("late")))));
    const pending = generateText("x", { timeoutMs: 1000, onTimeout: (respond) => respond(true) });
    await vi.advanceTimersByTimeAsync(60_000);
    finish();
    const r = await pending;
    expect(r.ok && r.value.text).toBe("late");
  });
});

describe("generateJson", () => {
  const schema = z.object({ n: z.number() });
  const jsonSchema = { type: "object" };

  it("extracts JSON from fenced or chatty output and validates it", async () => {
    setFakeAiBehavior(() => reply('Sure!\n```json\n{"n": 3}\n```'));
    const r = await generateJson("x", schema, jsonSchema);
    expect(r.ok && r.value.value).toEqual({ n: 3 });
  });

  it("sends the JSON schema on the wire", async () => {
    let schemaSeen: unknown;
    setFakeAiBehavior((req) => {
      schemaSeen = req.responseJsonSchema;
      return reply('{"n":1}');
    });
    await generateJson("x", schema, jsonSchema);
    expect(schemaSeen).toEqual(jsonSchema);
  });

  it("retries malformed output within a batch", async () => {
    const outputs = ["not json", '{"n":"wrong"}', '{"n":2}'];
    let calls = 0;
    setFakeAiBehavior(() => reply(outputs[calls++]));
    const r = await generateJson("x", schema, jsonSchema, { maxAttempts: 3 });
    expect(r.ok && r.value.value.n).toBe(2);
    expect(calls).toBe(3);
  });

  it("fails after the batch when no retry-limit handler continues", async () => {
    setFakeAiBehavior(() => reply("nope"));
    const r = await generateJson("x", schema, jsonSchema, { maxAttempts: 2 });
    expect(!r.ok && r.error.code).toBe("UPSTREAM_ERROR");
    expect(!r.ok && r.error.message).toBe("The AI returned a response that did not match the expected format.");
  });

  it("asks onRetryLimit and runs another batch when it says yes", async () => {
    let calls = 0;
    setFakeAiBehavior(() => reply(calls++ < 2 ? "bad" : '{"n":9}'));
    const onRetryLimit = vi.fn(async () => true);
    const r = await generateJson("x", schema, jsonSchema, { maxAttempts: 2, onRetryLimit, operation: "stage-x" });
    expect(r.ok && r.value.value.n).toBe(9);
    expect(onRetryLimit).toHaveBeenCalledWith(expect.objectContaining({ stage: "stage-x", attempts: 2, batch: 1 }));
  });

  it("does not retry provider errors", async () => {
    let calls = 0;
    setFakeAiBehavior(() => {
      calls++;
      throw new AppError("UPSTREAM_UNAVAILABLE", "down");
    });
    const r = await generateJson("x", schema, jsonSchema);
    expect(!r.ok && r.error.code).toBe("UPSTREAM_UNAVAILABLE");
    expect(calls).toBe(1);
  });
});

describe("generateJson recover", () => {
  const schema = z.object({ rows: z.array(z.number()) });
  it("uses recover() when the output is not valid JSON", async () => {
    setFakeAiBehavior(() => reply('{"rows":[1,2,3'));
    const r = await generateJson("x", schema, {}, { recover: () => ({ rows: [1, 2] }) });
    expect(r.ok && r.value.value.rows).toEqual([1, 2]);
  });
  it("still fails when recover() finds nothing", async () => {
    setFakeAiBehavior(() => reply("garbage"));
    const r = await generateJson("x", schema, {}, { recover: () => undefined, maxAttempts: 1 });
    expect(!r.ok && r.error.code).toBe("UPSTREAM_ERROR");
  });
});

describe("extractJson", () => {
  it("handles plain, fenced, and prefixed JSON; throws otherwise", () => {
    expect(extractJson('{"a":1}')).toEqual({ a: 1 });
    expect(extractJson('```\n[1,2]\n```')).toEqual([1, 2]);
    expect(extractJson('Here you go: {"a":1}')).toEqual({ a: 1 });
    expect(() => extractJson("nothing here")).toThrow();
  });
});
