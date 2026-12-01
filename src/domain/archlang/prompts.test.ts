import { describe, expect, it } from "vitest";
import { buildArchlangCorrection, buildArchlangPrompt, digestIssues, extractArchSource } from "./prompts";

// The shape of the errors Gemini's real replies produced: one overlap, then a cascade of opening errors.
const overlapRun = [
  { line: 15, message: '`walls from rooms` cannot derive walls between rooms that overlap: "kitchen" overlaps "bed1"' },
  { line: 21, message: 'Door "door_1" has no wall to stand in: no wall lies on the edge `on entry.left` names' },
  { line: 23, message: 'Door "door_3" cannot stand between "hall" and "bed2": the two rooms share no edge' },
  { line: 28, message: 'Window "window_1" has no wall to stand in: no wall lies on the edge `on living.right` names' },
];

describe("digestIssues", () => {
  it("keeps only the overlap when rooms overlap, and explains the rest", () => {
    const digest = digestIssues(overlapRun);
    expect(digest.issues).toHaveLength(1);
    expect(digest.issues[0].message).toContain("overlap");
    expect(digest.note).toContain("consequences");
  });

  it("drops cascade errors when a real root error is present", () => {
    const digest = digestIssues([{ message: "Unknown room id `x`" }, overlapRun[1]]);
    expect(digest.issues.map((i) => i.message)).toEqual(["Unknown room id `x`"]);
  });

  it("returns everything when there is nothing to collapse", () => {
    const only = [{ message: "Unknown room id `x`" }, { message: "Unexpected character" }];
    expect(digestIssues(only)).toEqual({ issues: only });
  });

  it("keeps 'share no edge' as a real error and explains how to fix it", () => {
    const digest = digestIssues([overlapRun[1], overlapRun[2]]);
    expect(digest.issues.map((i) => i.message)).toEqual([overlapRun[2].message]);
    expect(digest.note).toContain("touch along an edge");
  });
});

describe("prompts", () => {
  it("steers the model to non-overlapping row layouts", () => {
    const prompt = buildArchlangPrompt("a flat");
    expect(prompt).toContain("ONLY `right-of <room>` or `below <room>`");
    expect(prompt).toContain("Never use `above` or `left-of`");
    expect(prompt).toContain("`align top` (or `bottom`, `left`, `right`) comes BEFORE `size`");
    expect(prompt).toContain("no comments");
  });

  it("the correction prompt shows the overlap, not the cascade", () => {
    const prompt = buildArchlangCorrection("a flat", 'plan "x" {}', overlapRun, "errors");
    expect(prompt).toContain("overlaps");
    expect(prompt).not.toContain("door_1");
    expect(prompt).toContain("Fix the overlap first");
  });

  it("extracts source from fenced or bare replies", () => {
    expect(extractArchSource('Sure:\n```arch\nplan "a" { units mm }\n```')).toBe('plan "a" { units mm }');
    expect(extractArchSource('plan "a" { units mm }')).toBe('plan "a" { units mm }');
    expect(extractArchSource("nothing here")).toBeNull();
  });
});
