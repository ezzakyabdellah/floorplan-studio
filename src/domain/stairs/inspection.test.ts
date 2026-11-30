import { describe, expect, it } from "vitest";
import { buildInspectionReportPdf, formatInspectionDate, INSPECTION_DISCLAIMER } from "../production/inspectionPdf";
import { createInspectionChecklist, inspectionOutcome, inspectionProblem, makeInspectionRecord, type InspectionAnswer, type InspectionItem } from "./inspection";

const withAnswers = (answers: InspectionAnswer[]): InspectionItem[] =>
  answers.map((answer, i) => ({ id: `i${i}`, label: "l", citation: "c", answer, note: "" }));

describe("checklists", () => {
  it("has 8 ladder and 6 stair items with OSHA citations and unique ids", () => {
    const ladder = createInspectionChecklist("ladder");
    const stair = createInspectionChecklist("staircase");
    expect(ladder.map((i) => i.id)).toEqual(["rails", "rungs", "labels", "surface", "setup", "access", "area", "load"]);
    expect(stair.map((i) => i.id)).toEqual(["treads", "handrail", "surface", "openings", "structure", "clearance"]);
    for (const item of [...ladder, ...stair]) {
      expect(item.answer).toBe("unchecked");
      expect(item.note).toBe("");
      expect(item.citation).not.toBe("");
    }
    expect(ladder[5].citation).toBe("OSHA 29 CFR 1910.23(c)(11)");
    expect(stair[1].citation).toBe("OSHA 29 CFR 1910.25(b)(1); 1910.28; 1910.29");
  });

  it("returns a fresh copy each time", () => {
    const a = createInspectionChecklist("ladder");
    a[0].answer = "pass";
    expect(createInspectionChecklist("ladder")[0].answer).toBe("unchecked");
  });
});

describe("inspectionOutcome truth table", () => {
  const cases: Array<[InspectionAnswer[], string]> = [
    [["pass", "pass"], "pass"],
    [["pass", "na"], "pass"],
    [["pass", "fail", "unchecked"], "fail"],
    [["fail"], "fail"],
    [["pass", "unchecked"], "incomplete"],
    [["na", "na"], "incomplete"],
    [["unchecked", "unchecked"], "incomplete"],
    [[], "incomplete"],
  ];
  it.each(cases)("%j -> %s", (answers, expected) => {
    expect(inspectionOutcome(withAnswers(answers))).toBe(expected);
  });
});

describe("makeInspectionRecord", () => {
  it("injects id and clock, trims the inspector, copies the items and computes overall", () => {
    const items: InspectionItem[] = createInspectionChecklist("staircase").map((i) => ({ ...i, answer: "pass" }));
    const record = makeInspectionRecord({ id: "id-1", now: "2026-11-18T12:00:00.000Z", projectName: "P", projectType: "staircase", inspector: "  Sam ", items });
    expect(record).toMatchObject({ id: "id-1", inspector: "Sam", inspectedAt: "2026-11-18T12:00:00.000Z", overall: "pass" });
    items[0].answer = "fail";
    expect(record.items[0].answer).toBe("pass");
    expect(record.overall).toBe("pass");
  });

  it("reports the problems that block saving", () => {
    const items = createInspectionChecklist("ladder");
    expect(inspectionProblem({ inspector: "  ", items })).toBe("Enter the inspector name before saving.");
    expect(inspectionProblem({ inspector: "Sam", items: [{ ...items[0], note: "x".repeat(1001) }] })).toBe("Inspection notes must be 1000 characters or fewer.");
    expect(inspectionProblem({ inspector: "Sam", items })).toBeNull();
  });
});

describe("inspection PDF", () => {
  const record = () =>
    makeInspectionRecord({
      id: "id-1",
      now: "2026-11-18T12:00:00.000Z",
      projectName: "Deck (north) stair",
      projectType: "staircase",
      inspector: "Sam",
      items: createInspectionChecklist("staircase").map((i, n) => ({ ...i, answer: n === 1 ? ("fail" as const) : ("pass" as const), note: n === 1 ? "Loose (rail) bracket" : "" })),
    });

  it("is a valid PDF with a correct xref table and escaped text", () => {
    const text = new TextDecoder().decode(buildInspectionReportPdf(record()));
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text.endsWith("%%EOF")).toBe(true);
    const xref = Number(text.match(/startxref\n(\d+)/)?.[1]);
    expect(text.slice(xref).startsWith("xref")).toBe(true);
    expect(text).toContain(String.fromCharCode(40) + "Project: Deck " + String.fromCharCode(92) + "(north" + String.fromCharCode(92) + ") stair");
  });

  it("includes the date, inspector, items with answer, note, citation, the result and the disclaimer", () => {
    const text = new TextDecoder().decode(buildInspectionReportPdf(record()));
    expect(text).toContain("PRE-USE SAFETY INSPECTION");
    expect(text).toContain("Inspector: Sam");
    expect(text).toContain("2026-11-18 12:00 UTC");
    expect(text).toContain("Result: FAIL");
    expect(text).toContain("[FAIL] Required handrails");
    expect(text).toContain("[PASS] Treads and risers");
    expect(text).toContain("OSHA 29 CFR 1910.25");
    expect(text).toContain("Note: Loose ");
    for (const line of INSPECTION_DISCLAIMER) expect(text).toContain(line);
  });

  it("formats dates in UTC and leaves unparseable values alone", () => {
    expect(formatInspectionDate("2026-01-02T03:04:05Z")).toBe("2026-01-02 03:04 UTC");
    expect(formatInspectionDate("not a date")).toBe("not a date");
  });
});
