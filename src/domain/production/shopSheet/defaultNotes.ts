import { calculateLadderGeometry } from "../../stairs/ladderGeometry";
import { maximumGuardOpening } from "../../stairs/railing";
import { calculateStairGeometry } from "../../stairs/stairGeometry";
import { formatLength } from "../../stairs/units";
import type { ProjectState } from "../../stairs/types";
import { WorkshopNotes } from "./types";

export function defaultWorkshopNotes(
  project: ProjectState,
): WorkshopNotes {
  const { units, stairParams, ladderParams } = project;
  if (project.projectType === "staircase") {
    const geometry = calculateStairGeometry(stairParams, units);
    return {
      assemblyNotes: [
        `Verify the ${formatLength(stairParams.totalRise, units, project.displayUnit)} floor-to-floor rise and ${formatLength(stairParams.totalRun, units, project.displayUnit)} aggregate run at the site before laying out.`,
        `Lay out ${geometry.stepCount} equal risers and ${geometry.treadCount} treads; use the side elevation and notch profile as a dimension reference.`,
        `Confirm stringer bearing, attachment, lumber grade, and handrail/guard details with the approved plan and local authority.`,
        "Dry-fit one stringer and verify level treads, plumb risers, and top/bottom bearing before cutting the remaining stock.",
      ],
      cuttingInstructions: [
        `Mark ${geometry.stepCount} riser positions over the full rise; average rise is ${formatLength(geometry.unitRiseExact, units, project.displayUnit)}.`,
        `Lay out ${geometry.treadCount} tread notches using the ${formatLength(geometry.unitRun, units, project.displayUnit)} unit run and ${geometry.pitchAngleDegrees}° pitch.`,
        `Distribute ${project.calculatedMetrics.balusterCount} balusters evenly over the railing run; configured maximum is ${formatLength(stairParams.balusterSpacingMax, units, project.displayUnit)}, rule cap is ${formatLength(maximumGuardOpening(units), units, project.displayUnit)}, calculated gap is ${formatLength(project.calculatedMetrics.balusterClearGap, units, project.displayUnit)}.`,
        `Allow extra stringer stock for end cuts and bearing; the ${formatLength(geometry.stringerLength, units, project.displayUnit)} stringer line is a geometric reference, not a final blank length.`,
        `Prepare ${geometry.treadCount} tread blanks to the project width of ${formatLength(stairParams.width, units, project.displayUnit)}; confirm overhang and finish dimensions before cutting.`,
      ],
    };
  }

  const ladder = calculateLadderGeometry(
    ladderParams.workingHeight,
    units,
    ladderParams.ladderType,
  );
  return {
    assemblyNotes: [
      `Set the ${ladderParams.ladderType} ladder on a firm, stable ${ladderParams.surfaceType} surface and inspect rails, feet, locks, and labels.`,
      `For leaning ladders, set the base ${formatLength(ladder.baseSetback, units, project.displayUnit)} from the support point (1:4 guidance); this does not apply to a step ladder.`,
      "Secure the ladder against movement and follow the ladder manufacturer's instructions for load rating and use.",
      "Keep access clear and maintain three-point contact while climbing; do not use the schematic as a substitute for a site inspection.",
    ],
    cuttingInstructions: [
      `Required ladder length is approximately ${formatLength(ladder.requiredLength, units, project.displayUnit)} including the access extension where applicable.`,
      ladder.minimumOverlap === null
        ? "Use the manufacturer's extension overlap specifications for this ladder length."
        : `Confirm at least ${formatLength(ladder.minimumOverlap, units, project.displayUnit)} overlap against the ladder label and manufacturer.`,
      `The setup diagram uses a ${ladder.ladderAngleDegrees}° angle and ${formatLength(ladder.roofExtension, units, project.displayUnit)} access extension.`,
    ],
  };
}
