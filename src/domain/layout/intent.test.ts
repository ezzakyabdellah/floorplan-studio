import { describe, expect, it } from "vitest";
import { checkIntent, extractIntent, gateMessage } from "./intent";

describe("extractIntent", () => {
  it("reads counts written as digits or words", () => {
    expect(extractIntent("a 2 bedroom flat with 1 bathroom")).toMatchObject({ bedrooms: 2, bathrooms: 1 });
    expect(extractIntent("three-bedroom house, two bathrooms")).toMatchObject({ bedrooms: 3, bathrooms: 2 });
  });

  it("asserts nothing from vague wording", () => {
    expect(extractIntent("a spacious home with a few bedrooms")).toEqual({});
  });

  it("does not mistake a room size for a count", () => {
    expect(extractIntent("25 m² living room and two connected rooms")).toEqual({});
  });

  it("reads a total area as a ±10% band, or a minimum for 'at least'", () => {
    const about = extractIntent("a flat of about 75 m²").totalAreaM2!;
    expect(about.min).toBeCloseTo(67.5);
    expect(about.max).toBeCloseTo(82.5);
    expect(extractIntent("an apartment, at least 60 m²").totalAreaM2).toEqual({ min: 60 });
    expect(extractIntent("100 m² house").totalAreaM2!.max).toBeCloseTo(110);
  });

  it("converts square feet", () => {
    expect(extractIntent("a 1000 sq ft apartment").totalAreaM2!.min).toBeCloseTo(83.6, 0);
  });
});

describe("checkIntent", () => {
  const program = (types: Array<[string, number]>) => ({ rooms: types.map(([type, area_m2]) => ({ type, area_m2 })) });

  it("passes a conforming program", () => {
    const intent = extractIntent("2 bedroom flat of about 50 m²");
    expect(checkIntent(intent, program([["living_room", 20], ["bedroom", 12], ["bedroom", 10], ["bathroom", 5], ["kitchen", 3]]))).toEqual([]);
  });

  it("gates wrong counts and total area, with a fixable message", () => {
    const intent = extractIntent("2 bedroom, 1 bathroom flat of about 50 m²");
    const findings = checkIntent(intent, program([["living_room", 30], ["bedroom", 20], ["bathroom", 5], ["bathroom", 5]]));
    expect(findings.map((f) => f.code)).toEqual(["intent-bedroom-count", "intent-bathroom-count", "intent-total-area"]);
    expect(gateMessage(findings)).toContain('exactly 2 room(s) with type "bedroom"');
  });

  it("returns null when nothing gates", () => {
    expect(gateMessage([])).toBeNull();
  });
});
