import { DEFAULTS, type FloorPlanDoc, type Opening, type Wall } from "./types";

/** New-project scene: a 20×15 ft rectangle with one front door on the south wall. */
export function createDefaultScene(): FloorPlanDoc {
  const base = { thickness: DEFAULTS.wallThickness, height: DEFAULTS.wallHeight };
  const walls: Wall[] = [
    { id: "wall-north", x1: 0, y1: 0, x2: 20, y2: 0, ...base },
    { id: "wall-east", x1: 20, y1: 0, x2: 20, y2: 15, ...base },
    { id: "wall-south", x1: 20, y1: 15, x2: 0, y2: 15, ...base },
    { id: "wall-west", x1: 0, y1: 15, x2: 0, y2: 0, ...base },
  ];
  const openings: Opening[] = [
    { id: "opening-front-door", wallId: "wall-south", type: "door", positionOnWall: 0.32, width: DEFAULTS.doorWidth },
  ];
  return { version: 1, name: "Untitled Floor Plan", walls, openings, furniture: [], furnitureScaleFactor: 1 };
}
