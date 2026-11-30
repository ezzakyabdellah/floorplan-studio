import type { ProjectType } from "./types";

export type InspectionAnswer = "unchecked" | "pass" | "fail" | "na";
export type InspectionOverall = "pass" | "fail" | "incomplete";

export type InspectionItem = {
  id: string;
  label: string;
  citation: string;
  answer: InspectionAnswer;
  note: string;
};

export type InspectionRecord = {
  id: string;
  projectName: string;
  projectType: ProjectType;
  inspector: string;
  inspectedAt: string;
  items: InspectionItem[];
  overall: InspectionOverall;
};

export const MAX_INSPECTION_NOTE_CHARS = 1000;

const ladderChecks: Array<[string, string, string]> = [
  ["rails", "Side rails, rungs/steps, feet, locks, and hardware have no visible damage or excessive wear.", "OSHA 29 CFR 1910.23(b)(7), (b)(9)-(10); manufacturer instructions"],
  ["rungs", "Rungs and steps are clean, sound, uniformly spaced, and free of slippery material.", "OSHA 29 CFR 1910.23(b)(1), (b)(9); manufacturer instructions"],
  ["labels", "Duty-rating labels and inspection markings are legible; ladder is used only as designed.", "OSHA 29 CFR 1910.23(b)(8)-(10); manufacturer instructions"],
  ["surface", "Base is on a stable, level surface; ladder is secured or stabilized where displacement is possible.", "OSHA 29 CFR 1910.23(c)(4), (c)(7), (c)(9)"],
  ["setup", "Leaning ladder placement, support, and extension overlap follow the ladder manufacturer's instructions and employer procedure.", "OSHA 29 CFR 1910.23(c)(4), (c)(10); manufacturer instructions"],
  ["access", "Portable ladder rails extend at least 3 ft above an upper landing when used for access.", "OSHA 29 CFR 1910.23(c)(11)"],
  ["area", "Area is clear of electrical hazards, traffic, doors, and other conditions that could cause injury or displacement.", "OSHA 29 CFR 1910.23(c)(7); site hazard assessment"],
  ["load", "Planned load, including the user and carried materials, does not exceed the ladder's maximum intended load.", "OSHA 29 CFR 1910.23(c)(3); ladder duty-rating label"],
];

const stairChecks: Array<[string, string, string]> = [
  ["treads", "Treads and risers are secure, uniform between landings, and free of damage or trip hazards.", "OSHA 29 CFR 1910.25(b)(3); site inspection"],
  ["handrail", "Required handrails and guards are secure, continuous where required, and free of sharp or loose parts.", "OSHA 29 CFR 1910.25(b)(1); 1910.28; 1910.29"],
  ["surface", "Walking surfaces are clean, dry, adequately lit, and unobstructed.", "OSHA 29 CFR 1910.22; 1910.25"],
  ["openings", "Stair openings, landings, and edges have required protection; access is not obstructed.", "OSHA 29 CFR 1910.28; 1910.29"],
  ["structure", "No visible movement, loose connections, cracked members, or deterioration is observed.", "Visual pre-use check; refer defects to a qualified person"],
  ["clearance", "Headroom is unobstructed; check the applicable standard for stair type and site.", "OSHA 29 CFR 1910.25(b)(2); for spiral stairs, 1910.25(d)(3)"],
];

export function createInspectionChecklist(projectType: ProjectType): InspectionItem[] {
  const rows = projectType === "ladder" ? ladderChecks : stairChecks;
  return rows.map(([id, label, citation]) => ({ id, label, citation, answer: "unchecked", note: "" }));
}

/** Any fail → fail. Else any unchecked, or no pass at all → incomplete. Else pass. */
export function inspectionOutcome(items: InspectionItem[]): InspectionOverall {
  if (items.some((item) => item.answer === "fail")) return "fail";
  if (items.some((item) => item.answer === "unchecked") || !items.some((item) => item.answer === "pass")) return "incomplete";
  return "pass";
}

/** Id and clock are injected so the domain stays deterministic. `overall` is always computed here (and again by the backend). */
export function makeInspectionRecord(input: {
  id: string;
  now: string;
  projectName: string;
  projectType: ProjectType;
  inspector: string;
  items: InspectionItem[];
  inspectedAt?: string;
}): InspectionRecord {
  const items = structuredClone(input.items);
  return {
    id: input.id,
    projectName: input.projectName,
    projectType: input.projectType,
    inspector: input.inspector.trim(),
    inspectedAt: input.inspectedAt ?? input.now,
    items,
    overall: inspectionOutcome(items),
  };
}

/** Returns the user-facing problem, or null when the record can be saved. */
export function inspectionProblem(record: Pick<InspectionRecord, "inspector" | "items">): string | null {
  if (!record.inspector.trim()) return "Enter the inspector name before saving.";
  if (record.items.some((item) => item.note.length > MAX_INSPECTION_NOTE_CHARS)) return "Inspection notes must be 1000 characters or fewer.";
  return null;
}
