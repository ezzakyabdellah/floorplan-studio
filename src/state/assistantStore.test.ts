import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "../domain/shared/errors";
import { createDefaultScene } from "../domain/floorplan/defaultScene";
import { resetFakes } from "../infra/ipc/fake";
import { setFakeAiBehavior, setFakeAiStatus } from "../infra/ipc/fakeAi";
import { askQuestion, auditWithAi } from "../services/planAssistantService";
import { useAssistantStore } from "./assistantStore";
import { useFloorPlanStore } from "./floorPlanStore";

const store = () => useAssistantStore.getState();
const online = () => setFakeAiStatus({ provider: "ollama", online: true, models: ["llama3.2"], baseUrl: null });
const reply = (text: string) => ({ text, provider: "ollama" as const, model: "llama3.2" });

beforeEach(() => {
  resetFakes();
  store().clear();
  useAssistantStore.setState({ busy: false, timeoutPrompt: null });
  useFloorPlanStore.getState().load("", createDefaultScene());
  useFloorPlanStore.setState({ projectId: null });
});
afterEach(() => vi.useRealTimers());

describe("planAssistantService", () => {
  it("rejects an empty question without calling the AI", async () => {
    let called = false;
    setFakeAiBehavior(() => {
      called = true;
      return reply("x");
    });
    const r = await askQuestion("   ", createDefaultScene());
    expect(!r.ok && r.error.message).toBe("Ask a question about the floor plan first.");
    expect(called).toBe(false);
  });

  it("sends the question with plan context and the inspector system prompt", async () => {
    let seen: Record<string, unknown> = {};
    setFakeAiBehavior((req) => {
      seen = { ...req };
      return reply("The door is 36 in wide.");
    });
    const r = await askQuestion("  How wide is the door? ", createDefaultScene());
    expect(r.ok && r.value).toEqual({ text: "The door is 36 in wide.", provider: "ollama", model: "llama3.2" });
    expect(seen.operation).toBe("floorplan-question");
    expect(String(seen.prompt)).toContain("User question: How wide is the door?");
    expect(String(seen.prompt)).toContain("Units are feet.");
    expect(String(seen.systemInstruction)).toContain("spatial-compliance inspector");
    expect(seen.temperature).toBe(0.2);
  });

  it("audits with the audit operation and prompt", async () => {
    let seen: Record<string, unknown> = {};
    setFakeAiBehavior((req) => {
      seen = { ...req };
      return reply("INFO: fine");
    });
    await auditWithAi(createDefaultScene());
    expect(seen.operation).toBe("floorplan-compliance-audit");
    expect(String(seen.prompt)).toContain("Return 4 to 7 prioritized findings.");
  });
});

describe("assistant store: questions", () => {
  it("adds the user message, streams into an assistant message, then settles with provider and model", async () => {
    online();
    const snapshots: string[] = [];
    setFakeAiBehavior(async (_req, emit) => {
      emit("The door ");
      snapshots.push(store().messages.at(-1)?.text ?? "");
      emit("is 36 in.");
      return reply("The door is 36 in.");
    });
    expect(await store().ask("  How wide is the door?  ")).toBe(true);
    const [user, assistant] = store().messages;
    expect(user).toMatchObject({ role: "user", text: "How wide is the door?", status: "done" });
    expect(assistant).toMatchObject({ role: "assistant", status: "done", text: "The door is 36 in.", provider: "ollama", model: "llama3.2", kind: "question" });
    expect(snapshots).toEqual(["The door "]);
    expect(store().busy).toBe(false);
  });

  it("ignores empty questions and refuses a second request while busy", async () => {
    online();
    let release: () => void = () => undefined;
    setFakeAiBehavior(() => new Promise((resolve) => (release = () => resolve(reply("done")))));
    expect(await store().ask("   ")).toBe(false);
    const first = store().ask("first");
    await Promise.resolve();
    expect(store().busy).toBe(true);
    expect(await store().ask("second")).toBe(false);
    expect(store().messages.filter((m) => m.role === "user")).toHaveLength(1);
    release();
    await first;
    expect(store().busy).toBe(false);
  });

  it("shows provider errors as messages with follow-up hints", async () => {
    online();
    setFakeAiBehavior(() => {
      throw new AppError("NOT_CONFIGURED", "The Gemini API key is missing.");
    });
    await store().ask("hello");
    expect(store().messages.at(-1)).toMatchObject({
      status: "error",
      kind: "error",
      text: "The Gemini API key is missing. Add your key in Settings.",
      hint: { action: "open-settings" },
    });

    setFakeAiBehavior(() => {
      throw new AppError("RATE_LIMITED", "Gemini rate limit reached. Retry in about 9 seconds.", { retryAfterSeconds: 9 });
    });
    await store().ask("again");
    expect(store().messages.at(-1)?.hint).toEqual({ retryAfterSeconds: 9 });
  });

  it("cancelling keeps the streamed text and marks the message cancelled", async () => {
    online();
    setFakeAiBehavior((_req, emit) => {
      emit("Partial answer");
      return new Promise(() => undefined);
    });
    const pending = store().ask("long one");
    await vi.waitFor(() => expect(store().messages.at(-1)?.text).toBe("Partial answer"));
    store().cancel();
    await pending;
    expect(store().messages.at(-1)).toMatchObject({ status: "cancelled", text: "Partial answer" });
    expect(store().busy).toBe(false);
  });

  it("clear empties the history", async () => {
    online();
    setFakeAiBehavior(() => reply("ok"));
    await store().ask("hi");
    expect(store().messages).toHaveLength(2);
    store().clear();
    expect(store().messages).toEqual([]);
  });
});

describe("assistant store: audit", () => {
  it("falls back to the offline deterministic audit when no provider is reachable (no AI call)", async () => {
    let called = false;
    setFakeAiBehavior(() => {
      called = true;
      return reply("x");
    });
    await store().audit(); // the fake status defaults to offline
    expect(called).toBe(false);
    const last = store().messages.at(-1);
    expect(last).toMatchObject({ kind: "offline-audit", provider: "local rules", status: "done" });
    expect(last?.text).toContain("Offline deterministic audit.");
    expect(last?.text).toContain("Result: all deterministic checks are passing.");
  });

  it("uses the AI when a provider is online", async () => {
    online();
    setFakeAiBehavior(() => reply("1. INFO: egress is fine"));
    await store().audit();
    expect(store().messages.at(-1)).toMatchObject({ kind: "audit", status: "done", text: "1. INFO: egress is fine" });
  });
});

describe("assistant store: timeout prompt", () => {
  const slowThenAnswer = () => {
    let finish: () => void = () => undefined;
    setFakeAiBehavior(() => new Promise((resolve) => (finish = () => resolve(reply("late answer")))));
    return () => finish();
  };

  it("offers to keep waiting when the soft timeout elapses, and keeps going on yes", async () => {
    vi.useFakeTimers();
    online();
    const finish = slowThenAnswer();
    const pending = store().ask("slow question");
    await vi.advanceTimersByTimeAsync(90_001); // the AI client's default soft timeout
    expect(store().timeoutPrompt).not.toBeNull();
    store().answerTimeout(true);
    expect(store().timeoutPrompt).toBeNull();
    finish();
    await pending;
    expect(store().messages.at(-1)).toMatchObject({ status: "done", text: "late answer" });
  });

  it("cancels with a timeout message when the user says stop", async () => {
    vi.useFakeTimers();
    online();
    slowThenAnswer();
    const pending = store().ask("slow question");
    await vi.advanceTimersByTimeAsync(90_001);
    store().answerTimeout(false);
    await pending;
    expect(store().messages.at(-1)).toMatchObject({ status: "error" });
    expect(store().messages.at(-1)?.text).toContain("took too long");
  });

  it("an explicit cancel while the prompt is showing is a cancel, not a timeout", async () => {
    vi.useFakeTimers();
    online();
    slowThenAnswer();
    const pending = store().ask("slow question");
    await vi.advanceTimersByTimeAsync(90_001);
    store().cancel();
    expect(store().timeoutPrompt).toBeNull();
    await pending;
    expect(store().messages.at(-1)?.status).toBe("cancelled");
  });
});
