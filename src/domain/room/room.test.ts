import { describe, expect, it } from "vitest";
import { createDefaultScene } from "../floorplan/defaultScene";
import type { FloorPlanDoc } from "../floorplan/types";
import { applySuggestion, buildAdvisorPrompt, layoutSuggestionSchema } from "./advisor";
import { formatConstraints } from "./constraints";
import { buildImagePrompt } from "./imagePrompt";
import { renderLayoutSvg } from "./layoutReference";
import { roomStateFromScene, type RoomState } from "./roomState";
import { cameraIssues, computeStops } from "./walkthrough";

function sceneWithBed(): FloorPlanDoc {
  const doc = createDefaultScene();
  doc.openings.push({ id: "opening-win", wallId: "wall-north", type: "window", positionOnWall: 0.5, width: 4 });
  doc.furniture = [
    { id: "bed-1", roomId: 0, kind: "bed", source: "geometry", roomLabel: "Bedroom", x: 10, y: 6, width: 5.2, depth: 6.8, height: 2.4, rotation: 0, confidence: 1 },
  ];
  return doc;
}

export function testState(): RoomState {
  const doc = sceneWithBed();
  return roomStateFromScene(doc, 0);
}

describe("roomStateFromScene", () => {
  it("collects walls, openings with world centers, and furniture", () => {
    const s = testState();
    expect(s.walls).toHaveLength(4);
    expect(s.openings.map((o) => o.id).sort()).toEqual(["opening-front-door", "opening-win"]);
    const win = s.openings.find((o) => o.id === "opening-win")!;
    expect(win.x).toBeCloseTo(10);
    expect(win.y).toBeCloseTo(0);
    expect(s.items[0]).toMatchObject({ id: "bed-1", label: "Bed", mustAppear: true });
  });

  it("rejects an unknown room", () => {
    expect(() => roomStateFromScene(sceneWithBed(), 99)).toThrow(/not found/);
  });
});

describe("formatConstraints", () => {
  it("is deterministic and independent of input order", () => {
    const a = testState();
    const b: RoomState = { ...a, openings: [...a.openings].reverse() };
    expect(formatConstraints(a)).toBe(formatConstraints(b));
    expect(formatConstraints(a)).toMatchSnapshot();
  });

  it("states the solid-wall rule and must-appear items", () => {
    const text = formatConstraints(testState());
    expect(text).toContain("SOLID_WALLS");
    expect(text).toContain("MUST_APPEAR: Bed (bed-1)");
  });
});

describe("layout reference and prompt", () => {
  it("renders a stable SVG", () => {
    const svg = renderLayoutSvg(testState());
    expect(svg).toBe(renderLayoutSvg(testState()));
    expect(svg).toContain("<svg");
    expect(svg).toContain("Bed");
    expect(svg).toMatchSnapshot();
  });

  it("combines dimensions, openings, walls, furniture and style", () => {
    const s = testState();
    const stop = computeStops(s)[0]!;
    const prompt = buildImagePrompt(s, "scandinavian", stop);
    for (const part of ["scandinavian", "19.3 ft wide", "FIXED_OPENINGS", "SOLID_WALLS", "bed-1", "CAMERA"]) expect(prompt).toContain(part);
  });
});

describe("walkthrough stops", () => {
  it("produces the four stops inside the room with no issues", () => {
    const s = testState();
    const stops = computeStops(s);
    expect(stops.map((x) => x.id)).toEqual(["entrance", "center_pan", "window_angle", "corner_return"]);
    expect(cameraIssues(s, stops)).toEqual([]);
  });

  it("flags a camera inside furniture", () => {
    const s = testState();
    const stops = computeStops(s).map((c) => (c.id === "center_pan" ? { ...c, position: { ...c.position, x: s.items[0]!.x, y: s.items[0]!.y } } : c));
    expect(cameraIssues(s, stops).some((i) => i.includes("center_pan"))).toBe(true);
  });

  it("moves the center camera out of furniture placed at the room center", () => {
    const s = testState();
    s.items[0]!.x = 9.6;
    s.items[0]!.y = 7.1;
    expect(cameraIssues(s, computeStops(s))).toEqual([]);
  });
});

describe("advisor", () => {
  it("parses a lenient suggestion", () => {
    expect(layoutSuggestionSchema.parse({ moves: [{ id: "bed-1", x: 5, y: 5 }] }).moves[0]!.reason).toBe("");
  });

  it("includes the goal and constraints in the prompt", () => {
    expect(buildAdvisorPrompt(testState(), "cozy reading nook")).toContain("cozy reading nook");
  });

  it("applies legal moves and rejects illegal ones", () => {
    const s = testState();
    const out = applySuggestion(s, {
      summary: "",
      circulationNotes: [],
      lighting: [],
      materials: [],
      moves: [
        { id: "bed-1", x: 14, y: 6, rotationDeg: 90, reason: "" },
        { id: "ghost", x: 5, y: 5, reason: "" },
      ],
    });
    expect(out.applied).toHaveLength(1);
    expect(out.state.items[0]).toMatchObject({ x: 14, y: 6, rotationDeg: 90 });
    expect(out.rejected[0]!.reason).toBe("unknown item");
    expect(s.items[0]!.x).toBe(10);

    const outside = applySuggestion(s, { summary: "", circulationNotes: [], lighting: [], materials: [], moves: [{ id: "bed-1", x: 1, y: 1, reason: "" }] });
    expect(outside.rejected[0]!.reason).toBe("outside the room");

    const door = s.openings.find((o) => o.type === "door")!;
    const blocked = applySuggestion(s, { summary: "", circulationNotes: [], lighting: [], materials: [], moves: [{ id: "bed-1", x: door.x, y: door.y - 4, reason: "" }] });
    expect(blocked.rejected[0]!.reason).toBe("blocks a door");
  });
});
