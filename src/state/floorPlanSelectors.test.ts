import { beforeEach, describe, expect, it } from "vitest";
import { createDefaultScene } from "../domain/floorplan/defaultScene";
import { addFurniture, addOpening, updateOpening } from "../domain/floorplan/sceneOps";
import { selectCompliance } from "./floorPlanSelectors";

let n = 0;
const ids = () => `id-${++n}`;
beforeEach(() => void (n = 0));

describe("selectCompliance", () => {
  it("is memoized while walls and openings keep their identity (furniture edits don't re-run checks)", () => {
    const doc = createDefaultScene();
    const first = selectCompliance(doc);
    const withFurniture = addFurniture(doc, { kind: "bed", x: 1, y: 1, scaleFactor: 1 }, ids).doc;
    expect(withFurniture).not.toBe(doc);
    expect(selectCompliance(withFurniture)).toBe(first);
  });

  it("recomputes when openings change", () => {
    const doc = createDefaultScene();
    const first = selectCompliance(doc);
    expect(first.allPassing).toBe(true);
    const narrow = updateOpening(doc, "opening-front-door", { width: 2 });
    const second = selectCompliance(narrow);
    expect(second).not.toBe(first);
    expect(second.failCount).toBe(1);
    const added = addOpening(narrow, { wallId: "wall-north", type: "door", positionOnWall: 0.5 }, ids)!.doc;
    expect(selectCompliance(added).failCount).toBe(1);
  });
});
