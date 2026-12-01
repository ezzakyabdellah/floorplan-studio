import { describe, expect, it } from "vitest";
import { createDefaultScene } from "./defaultScene";
import { parsePlanText, serializePlanText } from "./planText";
import { addFurniture } from "./sceneOps";

let n = 0;
const ids = () => `gen-${(n += 1)}`;

describe("plan text", () => {
  it("serializes the default scene in a readable, stable form", () => {
    expect(serializePlanText(createDefaultScene())).toBe(
      [
        'floorplan v1 "Untitled Floor Plan"',
        "scale 1",
        "wall wall-north 0 0 20 0 t=0.5 h=8",
        "wall wall-east 20 0 20 15 t=0.5 h=8",
        "wall wall-south 20 15 0 15 t=0.5 h=8",
        "wall wall-west 0 15 0 0 t=0.5 h=8",
        "door opening-front-door on wall-south at=0.32 w=3",
        "",
      ].join("\n"),
    );
  });

  it("round-trips walls, openings and furniture", () => {
    const base = createDefaultScene();
    const doc = addFurniture(base, { kind: "bed", x: 5, y: 5, scaleFactor: 1 }, () => "bed-1").doc;
    const back = parsePlanText(serializePlanText(doc), ids);
    expect(back.walls).toEqual(doc.walls);
    expect(back.openings).toEqual(doc.openings);
    expect(back.furniture).toEqual(doc.furniture);
    expect(back.name).toBe(doc.name);
  });

  it("quotes ids that contain spaces", () => {
    const doc = createDefaultScene();
    doc.walls[0] = { ...doc.walls[0], id: "north wall" };
    doc.openings = [];
    const text = serializePlanText(doc);
    expect(text).toContain('wall "north wall" 0 0 20 0');
    expect(parsePlanText(text, ids).walls[0].id).toBe("north wall");
  });

  it("ignores comments and blank lines", () => {
    const doc = parsePlanText('# a box\nfloorplan v1 "T"\n\nwall a 0 0 10 0\nwall b 10 0 10 10\n', ids);
    expect(doc.walls.map((w) => w.id)).toEqual(["a", "b"]);
  });

  it("reports the line number for bad input", () => {
    expect(() => parsePlanText('floorplan v1 "T"\nwall a 0 0 x 0\n', ids)).toThrow(/line 2.*x2 must be a number/);
    expect(() => parsePlanText('floorplan v1 "T"\nsofa a\n', ids)).toThrow(/line 2.*unknown keyword/);
    expect(() => parsePlanText('floorplan v1 "T"\nwall a 0 0 1 1 t\n', ids)).toThrow(/key=value/);
    expect(() => parsePlanText("wall a 0 0 1 1\n", ids)).toThrow(/must start with/);
  });
});
