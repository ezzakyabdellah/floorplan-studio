import { beforeEach, describe, expect, it } from "vitest";
import { createDefaultScene } from "../domain/floorplan/defaultScene";
import { resetFakes } from "../infra/ipc/fake";
import { openProject } from "../services/projectService";
import { useFloorPlanStore } from "./floorPlanStore";
import { useProjectStore } from "./projectStore";
import { useSettingsStore } from "./settingsStore";

const store = () => useFloorPlanStore.getState();
const doc = () => store().doc;

beforeEach(async () => {
  resetFakes();
  await useProjectStore.getState().close();
  await useSettingsStore.getState().load();
  store().load("", createDefaultScene());
  useFloorPlanStore.setState({ projectId: null });
});

describe("furniture scale setting", () => {
  it("resizes existing furniture and applies the factor to future additions", () => {
    const firstId = store().addFurniture("bed", 4, 4);
    expect(doc().furniture?.[0].width).toBeCloseTo(5.2);

    store().setFurnitureScaleFactor(0.5);
    const scaled = doc().furniture?.[0];
    expect(scaled?.id).toBe(firstId);
    expect(scaled?.width).toBeCloseTo(2.6);
    expect(scaled?.depth).toBeCloseTo(3.4);
    expect(scaled?.height).toBeCloseTo(1.2);
    expect(doc().furnitureScaleFactor).toBe(0.5);

    store().addFurniture("bed", 8, 8);
    expect(doc().furniture?.[1].width).toBeCloseTo(2.6);
  });

  it("applies the factor to bulk-added furniture", () => {
    store().setFurnitureScaleFactor(0.75);
    store().setFurniture([
      { id: "ai-bed", roomId: 0, kind: "bed", source: "geometry", roomLabel: "Bedroom", x: 4, y: 4, width: 5.2, depth: 6.8, height: 2.4, rotation: 0, confidence: 1 },
    ]);
    const [f] = doc().furniture ?? [];
    expect(f.width).toBeCloseTo(3.9);
    expect(f.depth).toBeCloseTo(5.1);
    expect(f.height).toBeCloseTo(1.8);
  });

  it("loading rescales furniture from the file factor to the preference", () => {
    const file = { ...createDefaultScene(), furnitureScaleFactor: 2, furniture: [{ id: "f", roomId: 0, kind: "bed" as const, source: "geometry" as const, roomLabel: "R", x: 0, y: 0, width: 10, depth: 10, height: 4, rotation: 0, confidence: 1 }] };
    store().load("", file); // preference is 1
    expect(doc().furniture?.[0].width).toBe(5);
    expect(doc().furnitureScaleFactor).toBe(1);
  });
});

describe("view preferences", () => {
  it("toggles furniture visibility and environment without touching geometry", () => {
    const walls = doc().walls;
    const id = store().addFurniture("bed", 4, 4);
    expect(store().selection).toEqual({ kind: "furniture", id });
    store().toggleFurnitureVisibility();
    expect(useSettingsStore.getState().settings["floorplan.showFurniture"]).toBe(false);
    expect(store().selection).toBeNull();
    store().setEnvironment("night");
    expect(useSettingsStore.getState().settings["floorplan.environment"]).toBe("night");
    expect(doc().walls).toBe(walls);
  });

  it("changes the display unit without modifying stored geometry", () => {
    const walls = doc().walls;
    store().setUnit("m");
    expect(useSettingsStore.getState().settings["floorplan.displayUnit"]).toBe("m");
    expect(doc().walls).toBe(walls);
    // @ts-expect-error invalid unit is ignored
    store().setUnit("yd");
    expect(useSettingsStore.getState().settings["floorplan.displayUnit"]).toBe("m");
  });
});

describe("selection", () => {
  it("is exclusive and adding an item selects it", () => {
    const wallId = store().addWall(0, 0, 4, 0);
    expect(store().selection).toEqual({ kind: "wall", id: wallId });
    const opening = store().addOpening("wall-north", "window", 0.5);
    expect(store().selection).toEqual({ kind: "opening", id: opening });
    store().clearSelection();
    expect(store().selection).toBeNull();
  });

  it("a rejected opening leaves state untouched", () => {
    const before = doc();
    expect(store().addOpening("wall-south", "door", 0.33)).toBeNull(); // crowds the front door
    expect(doc()).toBe(before);
    expect(store().past).toHaveLength(0);
  });

  it("deleting a wall clears the selection that pointed at it or its openings", () => {
    store().select({ kind: "opening", id: "opening-front-door" });
    store().deleteWall("wall-south");
    expect(store().selection).toBeNull();
    expect(doc().openings).toHaveLength(0);

    store().select({ kind: "wall", id: "wall-north" });
    store().deleteWall("wall-east");
    expect(store().selection).toEqual({ kind: "wall", id: "wall-north" });
  });

  it("deleteSelection removes the selected item of any kind", () => {
    expect(store().deleteSelection()).toBe(false);
    store().select({ kind: "opening", id: "opening-front-door" });
    expect(store().deleteSelection()).toBe(true);
    expect(doc().openings).toHaveLength(0);
    store().select({ kind: "wall", id: "wall-west" });
    store().deleteSelection();
    expect(doc().walls.map((w) => w.id)).not.toContain("wall-west");
    const f = store().addFurniture("sofa", 3, 3);
    store().deleteSelection();
    expect(doc().furniture?.some((x) => x.id === f)).toBe(false);
  });
});

describe("undo / redo", () => {
  it("steps through edits and clears redo on a new edit", () => {
    const start = doc();
    store().addWall(0, 0, 3, 0);
    store().updateWall("wall-north", { height: 9 });
    expect(doc().walls.find((w) => w.id === "wall-north")?.height).toBe(9);

    store().undo();
    expect(doc().walls.find((w) => w.id === "wall-north")?.height).toBe(8);
    store().undo();
    expect(doc()).toBe(start);
    store().redo();
    expect(doc().walls).toHaveLength(5);

    store().undo();
    store().addWall(1, 1, 4, 1);
    expect(store().future).toHaveLength(0);
  });

  it("a drag records one checkpoint however many updates it makes", () => {
    store().checkpoint();
    for (let i = 1; i <= 5; i++) store().updateWall("wall-north", { x2: 20 + i }, false);
    expect(store().past).toHaveLength(1);
    store().undo();
    expect(doc().walls.find((w) => w.id === "wall-north")?.x2).toBe(20);
  });

  it("caps history at 100 snapshots", () => {
    for (let i = 0; i < 120; i++) store().updateWall("wall-north", { height: 8 + (i % 3) });
    expect(store().past.length).toBe(100);
  });
});

describe("import and reset", () => {
  it("imports with remapped ids, switches to 3D, resets the tool, and bumps the revision", () => {
    store().setActiveTool("wall");
    const rev = store().revision;
    const r = store().importPlan(
      [{ id: "x", x1: 0, y1: 0, x2: 5, y2: 0, thickness: 0.5, height: 8 }],
      [{ id: "o", wallId: "x", type: "door", positionOnWall: 0.5, width: 3 }],
      { name: "Scan" },
    );
    expect(r).toEqual({ wallCount: 1, openingCount: 1 });
    expect(doc().name).toBe("Scan");
    expect(doc().walls[0].id).not.toBe("x");
    expect(store().activeView).toBe("3d");
    expect(store().activeTool).toBe("select");
    expect(store().revision).toBe(rev + 1);
  });

  it("reset restores the default scene and bumps the revision", () => {
    store().addWall(0, 0, 1, 1);
    const rev = store().revision;
    store().resetScene();
    expect(doc().walls).toHaveLength(4);
    expect(store().revision).toBe(rev + 1);
  });

  it("opening the compliance panel closes AI and vice versa", () => {
    store().togglePanel("ai");
    expect(store().panel).toBe("ai");
    store().togglePanel("compliance");
    expect(store().panel).toBe("compliance");
    store().togglePanel("compliance");
    expect(store().panel).toBeNull();
  });
});

describe("autosave wiring", () => {
  it("persists edits to the project through projectService", async () => {
    const projects = useProjectStore.getState();
    expect(await projects.create("floorplan", "Plan")).toBe(true);
    const current = useProjectStore.getState().current;
    if (!current) throw new Error("no project");
    store().load(current.summary.id, createDefaultScene());
    store().addWall(0, 0, 6, 0);
    await useProjectStore.getState().close(); // flushes the debounced save

    const reopened = await openProject(current.summary.id);
    expect(reopened.ok && reopened.value.kind === "floorplan" && reopened.value.doc.walls).toHaveLength(5);
  });
});

describe("guarded edits", () => {
  const lockWalls = (d: ReturnType<typeof doc>) => ({ wallIds: d.walls.map((w) => w.id), openingIds: [], furnitureIds: [] });

  it("applies an edit that leaves locked elements alone and records undo", () => {
    const violations = store().applyGuarded((d) => ({ ...d, name: "Renamed" }), lockWalls);
    expect(violations).toEqual([]);
    expect(doc().name).toBe("Renamed");
    store().undo();
    expect(doc().name).toBe("Untitled Floor Plan");
  });

  it("rejects an edit that changes a locked wall and leaves the scene untouched", () => {
    const before = doc();
    const violations = store().applyGuarded((d) => ({ ...d, walls: d.walls.map((w) => (w.id === "wall-east" ? { ...w, x1: 99 } : w)) }), lockWalls);
    expect(violations).toEqual([{ kind: "wall", id: "wall-east", change: "changed" }]);
    expect(doc()).toBe(before);
  });

  it("replaceDoc swaps the whole document, bumps the revision and can be undone", () => {
    const rev = store().revision;
    store().replaceDoc({ ...createDefaultScene(), name: "From text", walls: [] , openings: [] });
    expect(doc().name).toBe("From text");
    expect(store().revision).toBe(rev + 1);
    store().undo();
    expect(doc().walls).toHaveLength(4);
  });
});
