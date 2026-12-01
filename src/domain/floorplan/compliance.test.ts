import { describe, expect, it } from "vitest";
import { complianceFocus, runComplianceChecks } from "./compliance";
import { createDefaultScene } from "./defaultScene";
import type { Opening, Wall } from "./types";

const wall = (id: string, x1: number, y1: number, x2: number, y2: number): Wall => ({ id, x1, y1, x2, y2, thickness: 0.5, height: 8 });
const door = (id: string, wallId: string, width: number): Opening => ({ id, wallId, type: "door", positionOnWall: 0.5, width });

const box = [wall("a", 0, 0, 10, 0), wall("b", 10, 0, 10, 10), wall("c", 10, 10, 0, 10), wall("d", 0, 10, 0, 0)];

describe("egress", () => {
  it("warns when there are no doors", () => {
    const r = runComplianceChecks(box, [{ id: "w1", wallId: "a", type: "window", positionOnWall: 0.5, width: 4 }]);
    expect(r.checks[0]).toEqual({
      id: "egress-none",
      code: "EGRESS_NO_DOORS",
      fix: "Add at least one door of 32 in or wider.",
      rule: "egress",
      title: "Doorway egress",
      status: "warning",
      detail: "No doors are present in the plan, so egress cannot be verified.",
    });
  });

  it("passes with one summary check, singular and plural wording", () => {
    const one = runComplianceChecks(box, [door("d1", "a", 3)]).checks[0];
    expect(one).toMatchObject({ id: "egress-pass", status: "pass", detail: "1 doorway meet the 32 in minimum clear width." });
    const two = runComplianceChecks(box, [door("d1", "a", 3), door("d2", "b", 2.7)]).checks[0]; // 32.4 in
    expect(two.detail).toBe("2 doorways meet the 32 in minimum clear width.");
  });

  it("treats exactly 32 in as passing and anything narrower as failing", () => {
    const exactly = 32 / 12;
    expect(runComplianceChecks(box, [door("d1", "a", exactly)]).checks[0].status).toBe("pass");
    expect(runComplianceChecks(box, [door("d1", "a", exactly - 0.01)]).checks[0].status).toBe("fail");
  });

  it("fails each narrow door, naming its 1-based wall number and width", () => {
    const r = runComplianceChecks(box, [door("n1", "c", 2.5), door("ok", "a", 3), door("n2", "b", 2)]);
    const egress = r.checks.filter((c) => c.rule === "egress");
    expect(egress.map((c) => c.id)).toEqual(["egress-n1", "egress-n2"]);
    expect(egress[0]).toMatchObject({ status: "fail", relatedId: "n1", detail: "Wall 3 has a 30.0 in door. Minimum clear width is 32 in." });
    expect(egress[1].detail).toBe("Wall 2 has a 24.0 in door. Minimum clear width is 32 in.");
  });

  it("falls back to a bare label when the door's wall is gone", () => {
    const r = runComplianceChecks(box, [door("n", "ghost", 2)]);
    expect(r.checks[0].detail).toBe("Wall has a 24.0 in door. Minimum clear width is 32 in.");
  });
});

describe("connectivity", () => {
  it("warns on an empty plan", () => {
    const r = runComplianceChecks([], []);
    expect(r.checks.map((c) => c.id)).toEqual(["egress-none", "connectivity-none"]);
    expect(r.checks[1]).toMatchObject({ status: "warning", detail: "The plan has no walls yet. Draw a wall to begin." });
    expect(r.allPassing).toBe(false);
  });

  it("passes for a closed room, with singular and plural wording", () => {
    expect(runComplianceChecks(box, []).checks.find((c) => c.rule === "connectivity")).toMatchObject({ id: "connectivity-pass", status: "pass", detail: "4 walls form a connected structure." });
    // A single wall has nothing to connect to, so it is isolated rather than "connected".
    expect(runComplianceChecks([box[0]], []).checks.find((c) => c.rule === "connectivity")?.id).toBe("connectivity-a");
    expect(runComplianceChecks([box[0], wall("x", 10, 0, 10, 5)], []).checks.find((c) => c.rule === "connectivity")?.detail).toBe("2 walls form a connected structure.");
  });

  it("flags an isolated wall with its coordinates", () => {
    const r = runComplianceChecks([...box, wall("far", 30, 30, 35, 30)], []);
    const fail = r.checks.find((c) => c.id === "connectivity-far");
    expect(fail).toMatchObject({
      rule: "connectivity",
      title: "Isolated wall",
      status: "fail",
      relatedId: "far",
      detail: "Wall 5 (30.0, 30.0) to (35.0, 30.0) is not connected to another wall.",
    });
  });

  it("counts a T-junction (endpoint touching another wall's body) as connected", () => {
    // The branch's endpoint lies on main's body, so the branch is connected.
    const r = runComplianceChecks([wall("main", 0, 0, 10, 0), wall("branch", 5, 0, 5, 6)], []);
    expect(r.checks.filter((c) => c.status === "fail").map((c) => c.relatedId)).not.toContain("branch");
  });

  it("a bare T leaves the through-wall isolated (legacy rule: only the touching wall's endpoint counts)", () => {
    const r = runComplianceChecks([wall("main", 0, 0, 10, 0), wall("branch", 5, 0, 5, 6)], []);
    expect(r.checks.filter((c) => c.status === "fail").map((c) => c.relatedId)).toEqual(["main"]);
    // Closing the room at main's ends resolves it.
    const closed = runComplianceChecks([wall("main", 0, 0, 10, 0), wall("branch", 5, 0, 5, 6), wall("left", 0, 0, 0, 6)], []);
    expect(closed.checks.some((c) => c.status === "fail")).toBe(false);
  });

  it("uses a 0.25 ft tolerance for endpoints", () => {
    const near = runComplianceChecks([wall("a", 0, 0, 10, 0), wall("b", 10.2, 0, 10.2, 5)], []);
    expect(near.checks.at(-1)?.status).toBe("pass");
    const gap = runComplianceChecks([wall("a", 0, 0, 10, 0), wall("b", 10.5, 3, 10.5, 8)], []);
    expect(gap.checks.filter((c) => c.status === "fail")).toHaveLength(2);
  });

  it("a wall is isolated only if neither endpoint connects", () => {
    // Wall b touches a at one end only: not isolated.
    const r = runComplianceChecks([wall("a", 0, 0, 10, 0), wall("b", 10, 0, 20, 10)], []);
    expect(r.checks.filter((c) => c.status === "fail")).toHaveLength(0);
  });
});

describe("report", () => {
  it("orders egress before connectivity and counts statuses", () => {
    const r = runComplianceChecks([...box, wall("far", 30, 30, 35, 30)], [door("n", "a", 2)]);
    expect(r.checks.map((c) => c.rule)).toEqual(["egress", "connectivity", "reachability"]);
    expect({ pass: r.passCount, fail: r.failCount, warn: r.warningCount, ok: r.allPassing }).toEqual({ pass: 1, fail: 2, warn: 0, ok: false });
  });

  it("the default scene passes everything", () => {
    const scene = createDefaultScene();
    const r = runComplianceChecks(scene.walls, scene.openings);
    expect(r.allPassing).toBe(true);
    expect(r.passCount).toBe(3);
  });

  it("handles 500 walls quickly", () => {
    const walls = Array.from({ length: 500 }, (_, i) => wall(`w${i}`, i, 0, i + 1, 0));
    const started = performance.now();
    const r = runComplianceChecks(walls, []);
    expect(performance.now() - started).toBeLessThan(1500);
    expect(r.allPassing).toBe(false); // no doors
    expect(r.checks.find((c) => c.rule === "connectivity")?.status).toBe("pass");
  });
});

describe("complianceFocus", () => {
  it("targets the door for egress failures and the wall for connectivity failures", () => {
    const r = runComplianceChecks([...box, wall("far", 30, 30, 35, 30)], [door("n", "a", 2)]);
    const [egress, connectivity] = r.checks;
    expect(complianceFocus(egress)).toEqual({ kind: "opening", id: "n" });
    expect(complianceFocus(connectivity)).toEqual({ kind: "wall", id: "far" });
  });

  it("has no target for summary checks", () => {
    const r = runComplianceChecks([], []);
    expect(r.checks.map(complianceFocus)).toEqual([null, null]);
  });
});

describe("reachability", () => {
  // Two 10x10 rooms side by side sharing the wall x=10; front door on the south wall of the left room.
  const twoRooms = [
    wall("n1", 0, 0, 10, 0), wall("n2", 10, 0, 20, 0),
    wall("s1", 10, 10, 0, 10), wall("s2", 20, 10, 10, 10),
    wall("w", 0, 10, 0, 0), wall("e", 20, 0, 20, 10),
    wall("mid", 10, 0, 10, 10),
  ];
  const front = door("front", "s1", 3);
  const inner = door("inner", "mid", 3);

  it("passes when every room is reachable from an exterior door", () => {
    const r = runComplianceChecks(twoRooms, [front, inner]);
    expect(r.checks.find((c) => c.rule === "reachability")).toMatchObject({ id: "reachability-pass", code: "REACH_OK", status: "pass" });
  });

  it("fails the room that has no door path, with a code and a fix", () => {
    const r = runComplianceChecks(twoRooms, [front]);
    const failed = r.checks.filter((c) => c.rule === "reachability");
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({ code: "REACH_ROOM_UNREACHABLE", status: "fail" });
    expect(failed[0].fix).toContain("Add a door");
    expect(complianceFocus(failed[0])).toBeNull();
  });

  it("warns when rooms exist but nothing leads in from outside", () => {
    const r = runComplianceChecks(twoRooms, [inner]);
    expect(r.checks.find((c) => c.rule === "reachability")).toMatchObject({ code: "REACH_NO_ENTRANCE", status: "warning" });
  });
});
