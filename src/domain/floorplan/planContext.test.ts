import { describe, expect, it } from "vitest";
import { describeAiError, isCancelled } from "../assistant/errorMessages";
import { offlineAuditText, runComplianceChecks } from "./compliance";
import { createDefaultScene } from "./defaultScene";
import { buildAuditPrompt, buildPlanContext, buildQuestionPrompt, buildSystemPrompt } from "./planContext";
import type { Opening, Wall } from "./types";

const wall = (i: number): Wall => ({ id: `w${i}`, x1: i, y1: 0, x2: i + 1, y2: 0, thickness: 0.5, height: 8 });
const opening = (i: number, wallId: string): Opening => ({ id: `o${i}`, wallId, type: i % 2 ? "door" : "window", positionOnWall: 0.5, width: 3 });

describe("buildPlanContext", () => {
  it("matches the documented format for the default scene", () => {
    const scene = createDefaultScene();
    expect(buildPlanContext(scene.walls, scene.openings)).toBe(
      [
        "Scene summary: 4 walls, 1 openings. Units are feet.",
        "Deterministic rule engine results:",
        "- [PASS] Doorway egress (EGRESS_OK): 1 doorway meet the 32 in minimum clear width.",
        "- [PASS] Wall connectivity (CONNECTIVITY_OK): 4 walls form a connected structure.",
        "- [PASS] Room reachability (REACH_OK): All 1 room can be reached by doors from the entrance.",
        "Rooms (detected from walls):",
        "- Room 1: ~274 sq ft, centre (10.0, 7.4), doors to outside",
        "Wall geometry:",
        "W1: (0.0, 0.0) -> (20.0, 0.0), length 20.0 ft, thickness 0.50 ft, height 8.0 ft",
        "W2: (20.0, 0.0) -> (20.0, 15.0), length 15.0 ft, thickness 0.50 ft, height 8.0 ft",
        "W3: (20.0, 15.0) -> (0.0, 15.0), length 20.0 ft, thickness 0.50 ft, height 8.0 ft",
        "W4: (0.0, 15.0) -> (0.0, 0.0), length 15.0 ft, thickness 0.50 ft, height 8.0 ft",
        "Openings:",
        "O1: door on W3, clear width 36.0 in, position 32% along the wall",
      ].join("\n"),
    );
  });

  it("puts the deterministic compliance results before the geometry", () => {
    const text = buildPlanContext(createDefaultScene().walls, []);
    expect(text.indexOf("Deterministic rule engine results:")).toBeLessThan(text.indexOf("Wall geometry:"));
    expect(text).toContain("[WARNING] Doorway egress");
  });

  it("describes an empty plan", () => {
    const text = buildPlanContext([], []);
    expect(text).toContain("0 walls, 0 openings. Units are feet.");
    expect(text).toContain("- No walls in the plan.");
    expect(text).toContain("- No doors or windows in the plan.");
  });

  it("truncates to 120 walls and 80 openings but still reports the true totals", () => {
    const walls = Array.from({ length: 150 }, (_, i) => wall(i));
    const openings = Array.from({ length: 100 }, (_, i) => opening(i, "w0"));
    const text = buildPlanContext(walls, openings);
    expect(text).toContain("Scene summary: 150 walls, 100 openings.");
    expect(text).toContain("W120:");
    expect(text).not.toContain("W121:");
    expect(text).toContain("O80:");
    expect(text).not.toContain("O81:");
  });

  it("indexes openings by their wall's position in the list", () => {
    const walls = [wall(0), wall(1)];
    const text = buildPlanContext(walls, [opening(1, "w1"), opening(2, "ghost")]);
    expect(text).toContain("O1: door on W2,");
    expect(text).toContain("O2: window on W0,"); // unknown wall -> W0, as in the legacy output
  });
});

describe("prompts", () => {
  const scene = createDefaultScene();

  it("system prompt keeps the advisory, no-invention rules", () => {
    const system = buildSystemPrompt();
    expect(system).toContain("Do not invent measurements");
    expect(system).toContain("INFO, WARNING, or CRITICAL");
  });

  it("audit prompt asks for 4 to 7 findings and a next step", () => {
    const prompt = buildAuditPrompt(scene.walls, scene.openings);
    expect(prompt.startsWith("Perform a full spatial compliance audit of this floor plan.")).toBe(true);
    expect(prompt.endsWith("Return 4 to 7 prioritized findings. End with one short recommended next step.")).toBe(true);
    expect(prompt).toContain("Units are feet.");
  });

  it("question prompt trims the question and tells the model to flag missing data", () => {
    const prompt = buildQuestionPrompt("  Is the hall wide enough?  ", scene.walls, scene.openings);
    expect(prompt.startsWith("User question: Is the hall wide enough?\n")).toBe(true);
    expect(prompt).toContain("If the plan does not contain enough information, say what is missing.");
  });
});

describe("offlineAuditText", () => {
  it("lists every check and summarises the result", () => {
    const passing = createDefaultScene();
    expect(offlineAuditText(runComplianceChecks(passing.walls, passing.openings))).toContain("Result: all deterministic checks are passing.");
    const failing = offlineAuditText(runComplianceChecks(passing.walls, [{ id: "d", wallId: "wall-south", type: "door", positionOnWall: 0.5, width: 2 }]));
    expect(failing).toContain("[FAIL] Doorway egress");
    expect(failing).toContain("Result: 1 failed and 0 warnings.");
    expect(failing.startsWith("Offline deterministic audit.")).toBe(true);
    expect(offlineAuditText(runComplianceChecks([], []))).toContain("Result: 0 failed and 2 warnings.");
  });
});

describe("describeAiError", () => {
  it("sends missing or rejected keys to Settings", () => {
    expect(describeAiError({ code: "NOT_CONFIGURED", message: "The Gemini API key is missing." })).toEqual({
      text: "The Gemini API key is missing. Add your key in Settings.",
      hint: { action: "open-settings" },
    });
    expect(describeAiError({ code: "UPSTREAM_AUTH", message: "Gemini rejected the configured API key." }).hint).toEqual({ action: "open-settings" });
  });

  it("carries the retry-after countdown for rate limits", () => {
    const d = describeAiError({ code: "RATE_LIMITED", message: "Gemini rate limit reached. Retry in about 7 seconds.", retryAfterSeconds: 7 });
    expect(d.text).toBe("Gemini rate limit reached. Retry in about 7 seconds.");
    expect(d.hint).toEqual({ retryAfterSeconds: 7 });
    expect(describeAiError({ code: "RATE_LIMITED", message: "slow down" }).hint).toEqual({});
  });

  it("adds a recovery hint without repeating guidance the message already has", () => {
    expect(describeAiError({ code: "UPSTREAM_UNAVAILABLE", message: "Could not reach Ollama." }).text).toBe("Could not reach Ollama. If you use Ollama, make sure it is running.");
    expect(describeAiError({ code: "UPSTREAM_UNAVAILABLE", message: "Could not reach Ollama. If you use Ollama, make sure it is running." }).text).toBe(
      "Could not reach Ollama. If you use Ollama, make sure it is running.",
    );
  });

  it("covers the other provider codes and falls back for blank messages", () => {
    for (const code of ["TIMEOUT", "CONTENT_BLOCKED", "EMPTY_RESPONSE", "MODEL_NOT_FOUND", "INVALID_MODEL"] as const) {
      expect(describeAiError({ code, message: "x" }).text.length).toBeGreaterThan(2);
    }
    expect(describeAiError({ code: "UPSTREAM_ERROR", message: "  " }).text).toBe("The AI request failed.");
    expect(describeAiError({ code: "UPSTREAM_ERROR", message: "boom" }).text).toBe("boom");
  });

  it("treats only CANCELLED as a cancel", () => {
    expect(isCancelled({ code: "CANCELLED" })).toBe(true);
    expect(isCancelled({ code: "TIMEOUT" })).toBe(false);
  });
});
