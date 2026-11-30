import { runComplianceChecks, type ComplianceReport } from "../domain/floorplan/compliance";
import type { FloorPlanDoc, Opening, Wall } from "../domain/floorplan/types";

let last: { walls: Wall[]; openings: Opening[]; report: ComplianceReport } | null = null;

/**
 * Compliance for a document, memoized on the walls/openings arrays. Furniture edits create a new doc
 * but keep these arrays, so dragging furniture never re-runs the checks.
 */
export function selectCompliance(doc: Pick<FloorPlanDoc, "walls" | "openings">): ComplianceReport {
  if (last && last.walls === doc.walls && last.openings === doc.openings) return last.report;
  const report = runComplianceChecks(doc.walls, doc.openings);
  last = { walls: doc.walls, openings: doc.openings, report };
  return report;
}
