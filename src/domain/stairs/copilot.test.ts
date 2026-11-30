import { describe, expect, it } from "vitest";
import { constrainToExplicitRequest, formatDesignPatchSummary, interpretOfflineRequest, OFFLINE_HELP, parseOfflineDesignRequest, patchChips } from "./copilotParser";
import { DESIGN_TOOL_SCHEMAS, designResponseFormat, parseDesignToolCall } from "./copilotTools";
import { createDefaultProjectState } from "./normalize";

const imperial = { units: "imperial" as const };
const metric = { units: "metric" as const };

describe("design copilot parameter extraction", () => {
  it("exposes only parameter update and deterministic audit tools", () => {
    expect(DESIGN_TOOL_SCHEMAS.map((tool) => tool.name)).toEqual(["updateDesignParameters", "auditBuildingCode"]);
  });

  it("extracts natural-language stair dimensions and style", () => {
    const patch = parseOfflineDesignRequest("Set floor-to-floor rise to 108 inches, hallway length to 120 inches and use an L-shaped stair", imperial);
    expect(patch?.projectType).toBe("staircase");
    expect(patch?.stairParams).toMatchObject({ style: "l-shaped", totalRise: 108, totalRun: 120 });
  });

  it("converts stated dimensions into the selected project units", () => {
    const patch = parseOfflineDesignRequest("Set working height to 12 feet for an extension ladder", metric);
    expect(patch?.projectType).toBe("ladder");
    expect(patch?.ladderParams?.workingHeight).toBe(3658);
  });

  it("converts metric metre dimensions to millimetres", () => {
    const patch = parseOfflineDesignRequest("Set total rise to 2.8 meters and total run to 6 m", metric);
    expect(patch?.stairParams).toMatchObject({ totalRise: 2800, totalRun: 6000 });
  });

  it("formats copilot response dimensions in the selected project units", () => {
    expect(formatDesignPatchSummary({ stairParams: { totalRise: 2800, totalRun: 6000 } }, "metric")).toBe("Updated total rise: 2800 mm; total run: 6000 mm.");
    expect(formatDesignPatchSummary({ stairParams: { totalRise: 108 } }, "imperial")).toBe("Updated total rise: 108 in.");
    expect(formatDesignPatchSummary(undefined, "metric")).toBe("Project dimensions are in mm.");
  });

  it("uses a room height as stair rise and ignores room dimensions not requested for the stairs", () => {
    const patch = parseOfflineDesignRequest(
      "I have a room 3m x 6m and 2.8m height, I want a stair to the top room, use the longest side (6m) but use optimal run",
      metric,
    );
    expect(patch).toMatchObject({ projectType: "staircase", stairParams: { totalRise: 2800, totalRun: 6000 } });
    expect(patch?.stairParams).not.toHaveProperty("width");
    expect(patch?.stairParams).not.toHaveProperty("landingLength");
  });

  it("extracts fractional-inch measurements", () => {
    expect(parseOfflineDesignRequest("Set stair width to 3 1/2 inches", imperial)?.stairParams?.width).toBe(3.5);
  });

  it("extracts layout-specific landing and spiral parameters", () => {
    const patch = parseOfflineDesignRequest("Use an L-shaped stair with a 42 inch landing, or a spiral radius of 40 inches and 1.5 turns", imperial);
    expect(patch?.stairParams).toMatchObject({ style: "spiral", landingLength: 42, spiralRadius: 40, spiralTurns: 1.5 });
  });
});

describe("offline parser fixtures", () => {
  const stair = (text: string, units: { units: "imperial" | "metric" } = imperial) => parseOfflineDesignRequest(text, units)?.stairParams;

  it("reads plain fractions, decimals, and feet marks", () => {
    expect(stair("stair width 1/2 inch")?.width).toBe(0.5);
    expect(stair("total rise 108.5 in")?.totalRise).toBe(108.5);
    expect(stair("total rise 9 ft")?.totalRise).toBe(108);
    expect(stair("total rise 9'")?.totalRise).toBe(108);
    expect(stair("total rise 9 feet")?.totalRise).toBe(108);
  });

  it("converts centimetres and millimetres, in both unit systems", () => {
    expect(stair("stair width 91.44 cm")?.width).toBe(36);
    expect(stair("stair width 914.4 mm")?.width).toBe(36);
    expect(stair("stair width 91 cm", metric)?.width).toBe(910);
    expect(stair("stair width 900 mm", metric)?.width).toBe(900);
  });

  it("assigns each number to the label nearest it", () => {
    const s = stair("rise 100 inches, width 40 inches, landing 44 inches");
    expect(s).toMatchObject({ totalRise: 100, width: 40, landingLength: 44 });
    const h = stair("headroom 80 in and ceiling height 96 in and baluster 4 in");
    expect(h).toMatchObject({ headroomClearance: 80, headroomCeilingHeight: 96, balusterSpacingMax: 4 });
  });

  it("does not guess when a number has no recognisable label", () => {
    expect(parseOfflineDesignRequest("make it 40 inches", imperial)).toBeNull();
    expect(parseOfflineDesignRequest("hello there", imperial)).toBeNull();
  });

  it("recognises ladders, their type and surface", () => {
    const patch = parseOfflineDesignRequest("extension ladder on concrete, working height 14 ft", imperial);
    expect(patch).toMatchObject({ projectType: "ladder", ladderParams: { ladderType: "extension", surfaceType: "concrete", workingHeight: 168 } });
    expect(parseOfflineDesignRequest("a step ladder on the ground", imperial)?.ladderParams).toMatchObject({ ladderType: "step", surfaceType: "soil" });
  });

  it("switches unit systems and converts later dimensions into the new system", () => {
    const patch = parseOfflineDesignRequest("switch to metric and set total rise to 2.8 m", imperial);
    expect(patch?.units).toBe("metric");
    expect(patch?.stairParams?.totalRise).toBe(2800);
    expect(parseOfflineDesignRequest("use imperial units", metric)?.units).toBe("imperial");
  });

  it("reads styles and turn counts", () => {
    expect(stair("make it a u shaped stair")?.style).toBe("u-shaped");
    expect(stair("spiral with 2 turns")).toMatchObject({ style: "spiral", spiralTurns: 2 });
  });

  it("interprets requests as audit, patch or nothing", () => {
    expect(interpretOfflineRequest("Run a safety audit", imperial)).toEqual({ kind: "audit" });
    expect(interpretOfflineRequest("code check please", imperial).kind).toBe("audit");
    expect(interpretOfflineRequest("total rise 100 in", imperial)).toMatchObject({ kind: "patch", patch: { stairParams: { totalRise: 100 } } });
    expect(interpretOfflineRequest("good morning", imperial)).toEqual({ kind: "none" });
    expect(OFFLINE_HELP).toContain("set rise to 108 inches");
  });
});

describe("tool-call validation", () => {
  it("accepts a clean update and strips unknown keys", () => {
    const r = parseDesignToolCall({
      tool: "updateDesignParameters",
      arguments: { projectType: "staircase", extra: 1, stairParams: { totalRise: 100, untrustedMetric: 9999, style: "spiral" }, ladderParams: {} },
      message: "  Done.  ",
    });
    expect(r).toEqual({ toolCall: { tool: "updateDesignParameters", arguments: { projectType: "staircase", stairParams: { totalRise: 100, style: "spiral" } } }, message: "Done." });
  });

  it("drops bad fields individually but keeps the valid ones", () => {
    const r = parseDesignToolCall({
      tool: "updateDesignParameters",
      arguments: { stairParams: { totalRise: "tall", totalRun: Infinity, width: 40, style: "helix", headroomClearance: null, balusterSpacingMax: null } },
    });
    expect(r?.toolCall.arguments).toEqual({ stairParams: { width: 40, headroomClearance: null } });
  });

  it("allows null only for headroomClearance and railingRunOverride", () => {
    const r = parseDesignToolCall({ tool: "updateDesignParameters", arguments: { stairParams: { railingRunOverride: null, totalRise: null } } });
    expect(r?.toolCall.arguments).toEqual({ stairParams: { railingRunOverride: null } });
  });

  it("rejects the whole call for an invalid project type or unit system", () => {
    expect(parseDesignToolCall({ tool: "updateDesignParameters", arguments: { projectType: "elevator" } })).toBeNull();
    expect(parseDesignToolCall({ tool: "updateDesignParameters", arguments: { units: "cubits" } })).toBeNull();
  });

  it("rejects unknown tools and malformed envelopes", () => {
    for (const bad of [null, "text", 42, [], {}, { tool: "deleteEverything", arguments: {} }, { tool: "updateDesignParameters" }, { tool: "updateDesignParameters", arguments: [] }, { tool: "updateDesignParameters", arguments: "x" }]) {
      expect(parseDesignToolCall(bad), JSON.stringify(bad)).toBeNull();
    }
  });

  it("the audit tool ignores any arguments, and a missing message gets a default", () => {
    const r = parseDesignToolCall({ tool: "auditBuildingCode", arguments: { totalRise: 5 } });
    expect(r).toEqual({ toolCall: { tool: "auditBuildingCode", arguments: {} }, message: "I extracted the requested design update." });
  });

  it("the response format mirrors the tool schema and requires tool, arguments and message", () => {
    const f = designResponseFormat();
    expect(f.required).toEqual(["tool", "arguments", "message"]);
    expect(f.properties.tool.enum).toEqual(["updateDesignParameters", "auditBuildingCode"]);
    expect(f.properties.arguments.properties.stairParams.properties.totalRise.type).toBe("number");
    expect(f.properties.arguments.additionalProperties).toBe(false);
  });
});

describe("constrainToExplicitRequest", () => {
  it("without an explicit request, drops the zero-filled defaults a model tends to emit", () => {
    const out = constrainToExplicitRequest({ stairParams: { totalRise: 100, width: 0, spiralTurns: 0 }, ladderParams: { workingHeight: 0 } }, null, "a stair");
    expect(out.stairParams).toEqual({ totalRise: 100 });
    expect(out.ladderParams).toEqual({});
  });

  it("with an explicit request, keeps only what the user said plus the model's style/type/units when the words are present", () => {
    const explicit = { projectType: "staircase" as const, stairParams: { totalRise: 2800 } };
    const model = { projectType: "staircase" as const, units: "metric" as const, stairParams: { style: "u-shaped" as const, totalRise: 2.8, width: 0 } };
    expect(constrainToExplicitRequest(model, explicit, "rise 2.8 m, u style stair")).toEqual({
      projectType: "staircase",
      stairParams: { totalRise: 2800, style: "u-shaped" },
    });
    expect(constrainToExplicitRequest(model, explicit, "rise 2.8 m, metric")).toMatchObject({ units: "metric" });
  });

  it("the legacy default project state still audits offline (sanity)", () => {
    expect(createDefaultProjectState().projectType).toBe("staircase");
  });
});

describe("patchChips", () => {
  it("labels each applied field, formatting lengths in the project's unit", () => {
    expect(patchChips({ projectType: "staircase", stairParams: { style: "spiral", totalRise: 108.5, spiralTurns: 1.5, headroomClearance: null } }, "imperial")).toEqual([
      "type: staircase",
      "style: spiral",
      "total rise: 108 1/2 in",
      "spiral turns: 1.5",
      "headroom: not set",
    ]);
    expect(patchChips({ units: "metric", ladderParams: { workingHeight: 3658, ladderType: "step" } }, "metric", "m")).toEqual(["units: metric", "working height: 3.658 m", "ladder type: step"]);
    expect(patchChips(undefined, "imperial")).toEqual([]);
    expect(patchChips({}, "imperial")).toEqual([]);
  });
});
