import { DEFAULTS, type Opening, type Vec2, type Wall } from "./types";
import { distance, distanceToSegment } from "./geometry";
import { buildRoomGraph, roomName } from "./roomGraph";

export type ComplianceRule = "egress" | "connectivity" | "reachability";
export type ComplianceStatus = "pass" | "warning" | "fail";

/** Every code a check can carry, with its meaning. Kept here so docs and the `spec` tool cannot drift from the rules. */
export const COMPLIANCE_CODES = {
  EGRESS_OK: "Every door meets the 32 in minimum clear width.",
  EGRESS_NO_DOORS: "The plan has no doors, so egress cannot be verified.",
  EGRESS_DOOR_NARROW: "A door is narrower than 32 in.",
  CONNECTIVITY_OK: "Every wall meets another wall.",
  CONNECTIVITY_NO_WALLS: "The plan has no walls yet.",
  WALL_ISOLATED: "A wall touches no other wall at either end.",
  REACH_OK: "Every enclosed room is reachable by doors from an entrance.",
  REACH_NO_ENTRANCE: "Rooms exist but no door leads in from outside.",
  REACH_ROOM_UNREACHABLE: "A room has no door path from the entrance.",
} as const;
export type ComplianceCode = keyof typeof COMPLIANCE_CODES;

export type ComplianceCheck = {
  id: string;
  /** Stable machine-readable code, e.g. EGRESS_DOOR_NARROW. Safe to key AI repair prompts on. */
  code: ComplianceCode;
  /** Suggested remedy for non-passing checks; absent when the check passes. */
  fix?: string;
  rule: ComplianceRule;
  title: string;
  status: ComplianceStatus;
  detail: string;
  relatedId?: string;
};

export type ComplianceReport = {
  checks: ComplianceCheck[];
  passCount: number;
  failCount: number;
  warningCount: number;
  allPassing: boolean;
};

const CONNECT_TOLERANCE = 0.25;

function wallLabel(walls: Wall[], wallId: string) {
  const index = walls.findIndex((wall) => wall.id === wallId);
  return index >= 0 ? `Wall ${index + 1}` : "Wall";
}

function endpointsConnected(
  wall: Wall,
  endpoint: Vec2,
  walls: Wall[],
): boolean {
  for (const other of walls) {
    if (other.id === wall.id) continue;

    if (
      distance(endpoint, { x: other.x1, y: other.y1 }) <= CONNECT_TOLERANCE ||
      distance(endpoint, { x: other.x2, y: other.y2 }) <= CONNECT_TOLERANCE
    ) {
      return true;
    }

    if (distanceToSegment(endpoint, other) <= CONNECT_TOLERANCE) {
      return true;
    }
  }

  return false;
}

function evaluateEgress(
  openings: Opening[],
  walls: Wall[],
): ComplianceCheck[] {
  const doors = openings.filter((opening) => opening.type === "door");
  const minimumInches = DEFAULTS.minDoorWidthInches;

  if (doors.length === 0) {
    return [
      {
        id: "egress-none",
        code: "EGRESS_NO_DOORS",
        fix: "Add at least one door of 32 in or wider.",
        rule: "egress",
        title: "Doorway egress",
        status: "warning",
        detail: "No doors are present in the plan, so egress cannot be verified.",
      },
    ];
  }

  const failures = doors.filter((door) => door.width * 12 < minimumInches);

  if (failures.length === 0) {
    return [
      {
        id: "egress-pass",
        code: "EGRESS_OK",
        rule: "egress",
        title: "Doorway egress",
        status: "pass",
        detail: `${doors.length} doorway${doors.length === 1 ? "" : "s"} meet the ${minimumInches} in minimum clear width.`,
      },
    ];
  }

  return failures.map((door) => {
    const inches = door.width * 12;
    return {
      id: `egress-${door.id}`,
      code: "EGRESS_DOOR_NARROW",
      fix: `Widen this door to at least ${minimumInches} in (${(minimumInches / 12).toFixed(2)} ft).`,
      rule: "egress" as const,
      title: "Doorway egress",
      status: "fail" as const,
      detail: `${wallLabel(walls, door.wallId)} has a ${inches.toFixed(1)} in door. Minimum clear width is ${minimumInches} in.`,
      relatedId: door.id,
    };
  });
}

function evaluateConnectivity(walls: Wall[]): ComplianceCheck[] {
  if (walls.length === 0) {
    return [
      {
        id: "connectivity-none",
        code: "CONNECTIVITY_NO_WALLS",
        fix: "Draw the first wall.",
        rule: "connectivity",
        title: "Wall connectivity",
        status: "warning",
        detail: "The plan has no walls yet. Draw a wall to begin.",
      },
    ];
  }

  const isolated = walls.filter((wall) => {
    const startConnected = endpointsConnected(
      wall,
      { x: wall.x1, y: wall.y1 },
      walls,
    );
    const endConnected = endpointsConnected(
      wall,
      { x: wall.x2, y: wall.y2 },
      walls,
    );
    return !startConnected && !endConnected;
  });

  if (isolated.length === 0) {
    return [
      {
        id: "connectivity-pass",
        code: "CONNECTIVITY_OK",
        rule: "connectivity",
        title: "Wall connectivity",
        status: "pass",
        detail: `${walls.length} wall${walls.length === 1 ? "" : "s"} form a connected structure.`,
      },
    ];
  }

  return isolated.map((wall) => ({
    id: `connectivity-${wall.id}`,
    code: "WALL_ISOLATED",
    fix: "Extend this wall so one endpoint meets another wall.",
    rule: "connectivity" as const,
    title: "Isolated wall",
    status: "fail" as const,
    detail: `${wallLabel(walls, wall.id)} (${wall.x1.toFixed(1)}, ${wall.y1.toFixed(1)}) to (${wall.x2.toFixed(1)}, ${wall.y2.toFixed(1)}) is not connected to another wall.`,
    relatedId: wall.id,
  }));
}

function evaluateReachability(walls: Wall[], openings: Opening[]): ComplianceCheck[] {
  const graph = buildRoomGraph(walls, openings);
  if (graph.rooms.length === 0) return [];

  if (graph.entranceRoomIds.length === 0) {
    return [
      {
        id: "reachability-no-entrance",
        code: "REACH_NO_ENTRANCE",
        rule: "reachability",
        title: "Room reachability",
        status: "warning",
        detail: `${graph.rooms.length} enclosed room${graph.rooms.length === 1 ? "" : "s"} found but no door leads in from outside.`,
        fix: "Place a door on an exterior wall to mark the entrance.",
      },
    ];
  }

  if (graph.unreachable.length === 0) {
    return [
      {
        id: "reachability-pass",
        code: "REACH_OK",
        rule: "reachability",
        title: "Room reachability",
        status: "pass",
        detail: `All ${graph.rooms.length} room${graph.rooms.length === 1 ? "" : "s"} can be reached by doors from the entrance.`,
      },
    ];
  }

  return graph.unreachable.map((id) => {
    const room = graph.rooms[id];
    return {
      id: `reachability-room-${id}`,
      code: "REACH_ROOM_UNREACHABLE",
      rule: "reachability" as const,
      title: "Unreachable room",
      status: "fail" as const,
      detail: `${roomName(room)} (${room.area.toFixed(0)} sq ft near ${room.centerX.toFixed(1)}, ${room.centerY.toFixed(1)}) has no door path from the entrance.`,
      fix: `Add a door on a wall that ${roomName(room)} shares with a reachable room.`,
    };
  });
}

export function runComplianceChecks(
  walls: Wall[],
  openings: Opening[],
): ComplianceReport {
  const checks = [
    ...evaluateEgress(openings, walls),
    ...evaluateConnectivity(walls),
    ...evaluateReachability(walls, openings),
  ];

  const passCount = checks.filter((check) => check.status === "pass").length;
  const failCount = checks.filter((check) => check.status === "fail").length;
  const warningCount = checks.filter(
    (check) => check.status === "warning",
  ).length;

  return {
    checks,
    passCount,
    failCount,
    warningCount,
    allPassing: failCount === 0 && warningCount === 0,
  };
}

/** What the editor should select when a check is clicked (egress → the door; connectivity → the wall). */
export function complianceFocus(check: ComplianceCheck): { kind: "wall" | "opening"; id: string } | null {
  if (!check.relatedId || check.rule === "reachability") return null;
  return { kind: check.rule === "egress" ? "opening" : "wall", id: check.relatedId };
}

/** Plain-text report used when no AI provider is reachable. */
export function offlineAuditText(report: ComplianceReport): string {
  return [
    "Offline deterministic audit. No AI provider is reachable, so the local rule engine produced this result.",
    "",
    ...report.checks.map((check) => `[${check.status.toUpperCase()}] ${check.title}: ${check.detail}${check.fix ? ` Fix: ${check.fix}` : ""}`),
    "",
    report.allPassing
      ? "Result: all deterministic checks are passing."
      : `Result: ${report.failCount} failed and ${report.warningCount} warning${report.warningCount === 1 ? "" : "s"}.`,
  ].join("\n");
}
