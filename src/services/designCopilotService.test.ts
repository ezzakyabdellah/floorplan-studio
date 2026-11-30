import { beforeEach, describe, expect, it } from "vitest";
import { AppError } from "../domain/shared/errors";
import { applyParametersPatch, createDefaultProjectState } from "../domain/stairs/normalize";
import { resetFakes } from "../infra/ipc/fake";
import { setFakeAiBehavior, setFakeAiStatus } from "../infra/ipc/fakeAi";
import { aiLogList } from "../infra/ipc/ai";
import { runDesignCopilot } from "./designCopilotService";

const online = () => setFakeAiStatus({ provider: "ollama", online: true, models: ["llama3.2"], baseUrl: null });
const reply = (value: unknown) => () => ({ text: typeof value === "string" ? value : JSON.stringify(value), provider: "ollama" as const, model: "llama3.2" });
const metricState = () => applyParametersPatch(createDefaultProjectState(), { units: "metric" });

const room = "I have a room 3m x 6m and 2.8m height, I want a stair to the top room, use the longest side (6m) but use optimal run";

async function run(request: string, state = createDefaultProjectState(), options = {}) {
  const r = await runDesignCopilot(request, state, options);
  if (!r.ok) throw r.error;
  return r.value;
}

beforeEach(() => resetFakes());

describe("offline (no AI provider)", () => {
  it("audits deterministically without any model request", async () => {
    let called = false;
    setFakeAiBehavior(() => ((called = true), reply({})()));
    const result = await run("Run a safety audit");
    expect(called).toBe(false);
    expect(result.source).toBe("offline-parser");
    expect(result.audit?.findings.length).toBeGreaterThan(0);
    expect(result.response).toMatch(/^Deterministic audit complete: \d+ passed, \d+ failed, \d+ warnings\.$/);
  });

  it("extracts a patch and says to review the metrics", async () => {
    const result = await run("set rise to 100 inches, run to 120 inches, L-shaped");
    expect(result.patch).toMatchObject({ projectType: "staircase", stairParams: { style: "l-shaped", totalRise: 100, totalRun: 120 } });
    expect(result.response).toContain("I extracted a parameter update.");
  });

  it("gives a helpful message when nothing is recognised", async () => {
    const result = await run("make it nicer");
    expect(result.patch).toBeUndefined();
    expect(result.response).toContain("I couldn't identify a supported parameter.");
  });

  it("rejects an empty request", async () => {
    const r = await runDesignCopilot("   ", createDefaultProjectState());
    expect(!r.ok && r.error.message).toBe("Tell the copilot what to change first.");
  });
});

describe("with an AI provider", () => {
  it("constrains nested output, sends a schema-constrained prompt, and corrects explicit metric dimensions", async () => {
    online();
    let seen: Record<string, unknown> = {};
    setFakeAiBehavior((req) => {
      seen = { ...req };
      return reply({
        tool: "updateDesignParameters",
        arguments: { projectType: "staircase", stairParams: { totalRise: 2.8, totalRun: 6, width: 0.6, landingLength: 0.6, spiralRadius: 0, spiralTurns: 0, balusterSpacingMax: 0, untrustedMetric: 9999 } },
        message: "Parameters extracted.",
      })();
    });
    const result = await run(room, metricState());

    expect(result.source).toBe("local-model");
    expect(result.patch?.stairParams).toEqual({ totalRise: 2800, totalRun: 6000 });
    expect(result.provider).toBe("ollama");
    expect(result.model).toBe("llama3.2");
    expect(result.response).toContain("Geometry and compliance were recalculated by the deterministic engine.");

    const schema = seen.responseJsonSchema as { type: string; properties: { arguments: { properties: { stairParams: { properties: { totalRise: { type: string } } } } } } };
    expect(schema.type).toBe("object");
    expect(schema.properties.arguments.properties.stairParams.properties.totalRise.type).toBe("number");
    expect(seen.operation).toBe("stairs-design-copilot");
    expect(String(seen.prompt)).toContain("Do not calculate geometry");
    expect(String(seen.prompt)).toContain("using only mm");
    expect(String(seen.prompt)).toContain("Convert input measurements to this unit first");
    expect(String(seen.prompt)).toContain(`User request: ${room}`);
    expect(seen.numPredict as number).toBeGreaterThanOrEqual(512);
  });

  it("applies an AI-selected U-shaped style without its zero defaults", async () => {
    online();
    setFakeAiBehavior(
      reply({
        tool: "updateDesignParameters",
        arguments: { projectType: "staircase", units: "metric", stairParams: { style: "u-shaped", totalRise: 2.8, totalRun: 0, width: 0, landingLength: 0, spiralRadius: 0, spiralTurns: 0, headroomCeilingHeight: 0, balusterSpacingMax: 0 } },
        message: "Updated stair.",
      }),
    );
    const state = metricState();
    const result = await run("Set rise to 2.8 m and use U style for the stair", state);
    expect(result.patch).toEqual({ projectType: "staircase", stairParams: { totalRise: 2800, style: "u-shaped" } });
    // The patch is accepted by the normalizer.
    const next = applyParametersPatch(state, result.patch!);
    expect(next.stairParams).toMatchObject({ style: "u-shaped", totalRise: 2800 });
  });

  it("runs the deterministic audit when the model picks the audit tool", async () => {
    online();
    setFakeAiBehavior(reply({ tool: "auditBuildingCode", arguments: {}, message: "Auditing." }));
    const result = await run("Is this stair OK?");
    expect(result.source).toBe("local-model");
    expect(result.audit?.passCount).toBe(4);
    expect(result.patch).toBeUndefined();
  });

  it("extracts JSON from a fenced model reply", async () => {
    online();
    setFakeAiBehavior(reply('```json\n{"tool":"updateDesignParameters","arguments":{"stairParams":{"totalRise":100}},"message":"ok"}\n```'));
    const result = await run("rise 100 inches");
    expect(result.source).toBe("local-model");
    expect(result.patch?.stairParams).toEqual({ totalRise: 100 });
  });
});

describe("fallbacks", () => {
  const PREFIX = "AI provider unavailable for this request; used the offline parameter parser. ";

  it("invalid JSON falls back to the offline parser and logs the validation failure", async () => {
    online();
    setFakeAiBehavior(reply("I think you want a taller stair!"));
    const result = await run("set rise to 100 inches");
    expect(result.source).toBe("offline-parser");
    expect(result.response.startsWith(PREFIX)).toBe(true);
    expect(result.patch?.stairParams).toEqual({ totalRise: 100 });

    const log = await aiLogList(10);
    const entry = log.find((e) => e.operation === "stairs-design-copilot-output-validation");
    expect(entry).toMatchObject({ outcome: "error", provider: "ollama", model: "llama3.2" });
    expect(entry?.error).toBe("The local model returned an invalid design tool call.");
  });

  it("an invalid tool call (bad project type) is never applied: the offline parse is used instead", async () => {
    online();
    setFakeAiBehavior(reply({ tool: "updateDesignParameters", arguments: { projectType: "elevator", stairParams: { totalRise: 999 } }, message: "x" }));
    const result = await run("total rise 100 in");
    expect(result.source).toBe("offline-parser");
    expect(result.patch?.stairParams).toEqual({ totalRise: 100 });
    expect(JSON.stringify(result.patch)).not.toContain("999");
  });

  it("a provider error falls back too, with the offline help when nothing parses", async () => {
    online();
    setFakeAiBehavior(() => {
      throw new AppError("RATE_LIMITED", "slow down");
    });
    const result = await run("make it nicer");
    expect(result.source).toBe("offline-parser");
    expect(result.response.startsWith(PREFIX)).toBe(true);
    expect(result.response).toContain("I couldn't identify a supported parameter.");
  });

  it("a provider error still allows the offline audit", async () => {
    online();
    setFakeAiBehavior(() => {
      throw new AppError("UPSTREAM_UNAVAILABLE", "down");
    });
    const result = await run("compliance check");
    expect(result.audit).toBeDefined();
    expect(result.response.startsWith(PREFIX)).toBe(true);
  });

  it("a user cancel is an error, not a fallback", async () => {
    online();
    const controller = new AbortController();
    let calls = 0;
    setFakeAiBehavior(() => {
      calls += 1;
      controller.abort();
      throw new AppError("CANCELLED", "cancelled");
    });
    const r = await runDesignCopilot("set rise to 100 inches", createDefaultProjectState(), { signal: controller.signal });
    expect(!r.ok && r.error.code).toBe("CANCELLED");
    expect(calls).toBe(1);
  });
});
