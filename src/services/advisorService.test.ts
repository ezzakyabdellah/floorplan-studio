import { beforeEach, describe, expect, it } from "vitest";
import { ADVISOR_DISCLAIMER, sanitizeAdvice } from "../domain/production/advisors";
import { buildMaterialManifest } from "../domain/production/bom";
import { estimateIllustrativeMaterialCost } from "../domain/production/costEstimate";
import { applyParametersPatch, createDefaultProjectState } from "../domain/stairs/normalize";
import { aiLogList } from "../infra/ipc/ai";
import { resetFakes } from "../infra/ipc/fake";
import { setFakeAiBehavior, setFakeAiStatus } from "../infra/ipc/fakeAi";
import { costSourcing, structural } from "./advisorService";

const online = () => setFakeAiStatus({ provider: "ollama", online: true, models: ["llama3.2"], baseUrl: null });
const reply = (value: unknown) => () => ({ text: typeof value === "string" ? value : JSON.stringify(value), provider: "ollama" as const, model: "llama3.2" });

async function unwrap<T>(p: Promise<{ ok: true; value: T } | { ok: false; error: Error }>) {
  const r = await p;
  if (!r.ok) throw r.error;
  return r.value;
}

beforeEach(() => resetFakes());

describe("sanitizeAdvice", () => {
  it("trims, collapses whitespace, cuts to 300 chars, drops empties and keeps at most 8", () => {
    const advice = sanitizeAdvice({ advice: ["  a   b \n c ", "", "   ", "x".repeat(400), ...Array.from({ length: 12 }, (_, i) => `item ${i}`)] });
    expect(advice[0]).toBe("a b c");
    expect(advice[1]).toHaveLength(300);
    expect(advice).toHaveLength(8);
    expect(advice).not.toContain("");
  });

  it("rejects anything that is not {advice: string[]}", () => {
    for (const bad of [null, "x", [], {}, { advice: "x" }, { advice: [1] }, { advice: ["ok", null] }]) {
      expect(() => sanitizeAdvice(bad)).toThrow("The local model returned an invalid advisor response.");
    }
  });
});

describe("offline advice (no AI provider)", () => {
  it("structural: review prompts that never claim capacity calculations, and no AI call is made", async () => {
    let called = false;
    setFakeAiBehavior(() => ((called = true), reply({ advice: [] })()));
    const result = await unwrap(structural(createDefaultProjectState()));
    expect(called).toBe(false);
    expect(result.source).toBe("offline");
    expect(result.advice.join(" ")).toContain("qualified");
    expect(result.disclaimer).toBe(ADVISOR_DISCLAIMER);
  });

  it("ladder advice cites the calculated reach in project units", async () => {
    const ladder = applyParametersPatch(createDefaultProjectState(), { projectType: "ladder" });
    const result = await unwrap(structural(ladder));
    expect(result.advice[0]).toContain(`${ladder.calculatedMetrics.ladderRequiredLength} ${ladder.units}`);
  });

  it("cost: embeds the illustrative range from the BOM", async () => {
    const project = createDefaultProjectState();
    const lines = buildMaterialManifest(project);
    const estimate = estimateIllustrativeMaterialCost(lines);
    const result = await unwrap(costSourcing(project, lines));
    expect(result.source).toBe("offline");
    expect(result.advice[0]).toContain(`$${estimate.low}–$${estimate.high} USD`);
    expect(result.advice[0]).toContain("Illustrative");
  });
});

describe("with a model", () => {
  it("uses sanitized model advice and sends only project facts", async () => {
    online();
    let prompt = "";
    setFakeAiBehavior((request) => {
      prompt = JSON.stringify(request);
      return reply({ advice: ["  Ask a qualified engineer about span.  ", "Check bearing."] })();
    });
    const result = await unwrap(structural(createDefaultProjectState()));
    expect(result).toEqual({ source: "local-model", advice: ["Ask a qualified engineer about span.", "Check bearing."], disclaimer: ADVISOR_DISCLAIMER });
    expect(prompt).toContain("Verified project facts");
  });

  it("cost prompt carries the BOM lines and the deterministic range", async () => {
    online();
    let prompt = "";
    setFakeAiBehavior((request) => {
      prompt = JSON.stringify(request);
      return reply({ advice: ["Get local quotes."] })();
    });
    const project = createDefaultProjectState();
    const lines = buildMaterialManifest(project);
    expect((await unwrap(costSourcing(project, lines))).source).toBe("local-model");
    expect(prompt).toContain("deterministicIllustrativeRange");
    expect(prompt).toContain("materialLines");
  });

  it("falls back to offline advice and logs when the answer is invalid or empty", async () => {
    online();
    for (const bad of ["not json", { advice: "nope" }, { advice: [1, 2] }]) {
      setFakeAiBehavior(reply(bad));
      expect((await unwrap(structural(createDefaultProjectState()))).source).toBe("offline");
    }
    expect(JSON.stringify(await aiLogList(50))).toContain("stairs-structural-advisor-output-validation");
    setFakeAiBehavior(reply({ advice: ["", "  "] }));
    const empty = await unwrap(structural(createDefaultProjectState()));
    expect(empty.source).toBe("local-model");
    expect(empty.advice.length).toBeGreaterThan(0);
  });
});
