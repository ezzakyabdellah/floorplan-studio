import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetFakes } from "../infra/ipc/fake";
import { setFakeAiBehavior, setFakeAiStatus } from "../infra/ipc/fakeAi";
import { useCopilotStore } from "./copilotStore";
import { useProjectStore } from "./projectStore";
import { useStairStore } from "./stairStore";

const copilot = () => useCopilotStore.getState();
const stair = () => useStairStore.getState();
const last = () => copilot().messages.at(-1)!;
const online = () => setFakeAiStatus({ provider: "ollama", online: true, models: ["llama3.2"], baseUrl: null });

beforeEach(async () => {
  resetFakes();
  await useProjectStore.getState().close();
  useStairStore.setState({ projectId: null });
  stair().reset();
  useCopilotStore.setState({ messages: [], busy: false });
});

describe("applying copilot patches", () => {
  it("applies an offline patch through the stair store and records chips and a summary", async () => {
    expect(await copilot().submit("set rise to 100 inches and use an L-shaped stair")).toBe(true);
    expect(stair().design.stairParams).toMatchObject({ totalRise: 100, style: "l-shaped" });
    expect(last()).toMatchObject({ status: "done", source: "offline-parser", summary: "Updated total rise: 100 in." });
    expect(last().chips).toEqual(expect.arrayContaining(["type: staircase", "style: l-shaped", "total rise: 100 in"]));
    // Metrics are recomputed by the deterministic engine, not by the copilot.
    expect(stair().design.calculatedMetrics.stepCount).toBe(13);
  });

  it("a normalizer rejection leaves the design exactly as it was and says so", async () => {
    const before = stair().design;
    // A spiral whose radius is not larger than half the stair width is invalid.
    expect(await copilot().submit("spiral stair with a spiral radius of 10 inches")).toBe(false);
    expect(stair().design).toBe(before);
    expect(last()).toMatchObject({ status: "error" });
    expect(last().response).toBe("Spiral radius must exceed half the stair width. The design was not changed.");
    expect(last().undo).toBeUndefined();
  });

  it("an audit request changes nothing and reports counts (the Audit panel renders the details)", async () => {
    const before = stair().design;
    await copilot().submit("run a safety audit");
    expect(stair().design).toBe(before);
    expect(last().auditCounts).toEqual({ passed: 4, failed: 0, warnings: 0 });
    expect(last().chips).toEqual([]);
  });

  it("an unrecognised request is a done message with the help text and no change", async () => {
    const before = stair().design;
    await copilot().submit("make it nicer");
    expect(stair().design).toBe(before);
    expect(last().status).toBe("done");
    expect(last().response).toContain("I couldn't identify a supported parameter.");
  });

  it("applies an AI patch and labels the model", async () => {
    online();
    setFakeAiBehavior(() => ({
      text: JSON.stringify({ tool: "updateDesignParameters", arguments: { stairParams: { totalRise: 96 } }, message: "ok" }),
      provider: "ollama",
      model: "llama3.2",
    }));
    await copilot().submit("rise 96 inches");
    expect(stair().design.stairParams.totalRise).toBe(96);
    expect(last()).toMatchObject({ source: "local-model", provider: "ollama", model: "llama3.2" });
  });

  it("formats the summary in the project's units after a unit switch", async () => {
    await copilot().submit("switch to metric and set total rise to 2.8 m");
    expect(stair().design.units).toBe("metric");
    expect(last().summary).toBe("Updated total rise: 2800 mm.");
    expect(last().chips).toContain("total rise: 2800 mm");
  });
});

describe("undo", () => {
  it("restores the design from before the patch, once", async () => {
    const before = stair().design;
    await copilot().submit("rise 100 inches");
    expect(copilot().canUndo()).toBe(true);
    expect(copilot().undoLast()).toBe(true);
    expect(stair().design.stairParams.totalRise).toBe(before.stairParams.totalRise);
    expect(stair().design).toBe(before);
    expect(last().summary).toContain("(undone)");
    expect(copilot().canUndo()).toBe(false);
    expect(copilot().undoLast()).toBe(false);
  });

  it("is unavailable once the design was edited by hand, so manual work is never lost", async () => {
    await copilot().submit("rise 100 inches");
    stair().updateDesignParameters({ stairParams: { width: 40 } });
    expect(copilot().canUndo()).toBe(false);
    expect(copilot().undoLast()).toBe(false);
    expect(stair().design.stairParams.width).toBe(40);
  });

  it("only the newest applied patch can be undone", async () => {
    await copilot().submit("rise 100 inches");
    await copilot().submit("rise 90 inches");
    expect(copilot().undoLast()).toBe(true);
    expect(stair().design.stairParams.totalRise).toBe(100);
    expect(copilot().canUndo()).toBe(true); // the earlier patch is now the newest undoable one
    expect(copilot().undoLast()).toBe(true);
    expect(stair().design.stairParams.totalRise).toBe(108);
  });

  it("a rejected patch leaves nothing to undo", async () => {
    await copilot().submit("spiral radius of 10 inches in a spiral stair");
    expect(copilot().canUndo()).toBe(false);
  });
});

describe("conversation state", () => {
  it("ignores empty requests and refuses a second request while busy", async () => {
    online();
    let release: (() => void) | null = null;
    setFakeAiBehavior(() => new Promise((resolve) => (release = () => resolve({ text: '{"tool":"auditBuildingCode","arguments":{},"message":"x"}', provider: "ollama", model: "m" }))));
    expect(await copilot().submit("   ")).toBe(false);
    const first = copilot().submit("audit it");
    await vi.waitFor(() => expect(release).not.toBeNull()); // the model call has started
    expect(copilot().busy).toBe(true);
    expect(await copilot().submit("rise 100 inches")).toBe(false);
    expect(copilot().messages).toHaveLength(1);
    (release as unknown as () => void)();
    await first;
    expect(copilot().busy).toBe(false);
  });

  it("cancel marks the message cancelled and changes nothing", async () => {
    online();
    setFakeAiBehavior(() => new Promise(() => undefined));
    const before = stair().design;
    let started = false;
    setFakeAiBehavior(() => ((started = true), new Promise(() => undefined)));
    const pending = copilot().submit("rise 100 inches");
    await vi.waitFor(() => expect(started).toBe(true));
    copilot().cancel();
    await pending;
    expect(last().status).toBe("cancelled");
    expect(stair().design).toBe(before);
    expect(copilot().busy).toBe(false);
  });

  it("clear empties the history", async () => {
    await copilot().submit("rise 100 inches");
    copilot().clear();
    expect(copilot().messages).toEqual([]);
  });
});
