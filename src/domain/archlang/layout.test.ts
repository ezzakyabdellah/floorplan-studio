import { describe, expect, it } from "vitest";
import { describeLayoutProblems, resolveLayout } from "./layout";
import { ARCHLANG_EXAMPLE } from "./prompts";

describe("resolveLayout", () => {
  it("snaps sizes to the plan grid like the compiler", () => {
    const rooms = resolveLayout('plan "x" {\n  grid 100\n  room id=a at (0,0) size 3333x3000\n  room id=b right-of a size 3334x3000\n}').rooms;
    expect(rooms[0].w).toBe(3300);
    expect(rooms[1]).toMatchObject({ x: 3300, w: 3300 });
  });

  it("resolves a room that names one declared later", () => {
    const rooms = resolveLayout('plan "x" {\n  room id=b right-of a size 1000x1000\n  room id=a at (0,0) size 2000x1000\n}').rooms;
    expect(rooms.find((r) => r.id === "b")).toMatchObject({ x: 2000, y: 0 });
  });

  it("applies align and gap", () => {
    const rooms = resolveLayout('plan "x" {\n  room id=a at (0,0) size 4000x4000\n  room id=b right-of a align bottom gap 500 size 2000x1000\n  room id=c below a align right size 1000x1000\n}').rooms;
    expect(rooms.find((r) => r.id === "b")).toMatchObject({ x: 4500, y: 3000 });
    expect(rooms.find((r) => r.id === "c")).toMatchObject({ x: 3000, y: 4000 });
  });

  it("reports overlaps with their size, and which rooms touch", () => {
    const report = resolveLayout('plan "x" {\n  room id=a at (0,0) size 4000x4000\n  room id=b at (3000,1000) size 4000x4000\n  room id=c right-of b size 2000x4000\n}');
    expect(report.overlaps).toEqual([{ a: "a", b: "b", width: 1000, height: 3000 }]);
    expect(report.touching).toEqual([["b", "c"]]);
  });

  it("lists rooms it cannot place instead of guessing", () => {
    const report = resolveLayout('plan "x" {\n  room id=a right-of ghost size 1000x1000\n  room id=b at (0,0)\n}');
    expect(report.unplaced.sort()).toEqual(["a", "b"]);
  });
});

describe("describeLayoutProblems", () => {
  it("shows coordinates and overlaps only when rooms overlap, and always the touching rooms", () => {
    const text = describeLayoutProblems(resolveLayout('plan "x" {\n  room id=a at (0,0) size 4000x4000\n  room id=b at (3000,1000) size 4000x4000\n  room id=c right-of b size 2000x4000\n}'))!;
    expect(text).toContain("- a: x 0..4000, y 0..4000");
    expect(text).toContain("a and b overlap by 1000 x 3000 mm");
    expect(text).toContain("- b: c");
    expect(text).toContain("- a: (touches no room)");
  });

  it("omits the overlap section for a clean layout", () => {
    const text = describeLayoutProblems(resolveLayout(ARCHLANG_EXAMPLE))!;
    expect(text).not.toContain("Overlaps to remove");
    expect(text).toContain("Rooms that touch");
  });

  it("returns null when no room could be placed", () => {
    expect(describeLayoutProblems(resolveLayout("nothing"))).toBeNull();
  });
});
