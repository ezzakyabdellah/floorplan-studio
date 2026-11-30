import type { ProjectState } from "../stairs/types";
import type { CostEstimate } from "./costEstimate";

export type AdvisorResult = {
  source: "local-model" | "offline";
  advice: string[];
  disclaimer: string;
};

export const ADVISOR_DISCLAIMER = "Advisory only; not a structural design, stamped calculation, code approval, quote, or purchasing recommendation.";

export const INVALID_ADVISOR_RESPONSE = "The local model returned an invalid advisor response.";

/** JSON schema sent to the model as the response format. */
export const ADVISOR_SCHEMA = {
  type: "object",
  properties: { advice: { type: "array", items: { type: "string" } } },
  required: ["advice"],
  additionalProperties: false,
} as const;

/** Must be `{advice: string[]}`. Trim, collapse whitespace, cut to 300 chars, drop empties, keep at most 8. */
export function sanitizeAdvice(value: unknown): string[] {
  if (typeof value !== "object" || value === null || !("advice" in value) || !Array.isArray(value.advice) || !value.advice.every((item) => typeof item === "string")) {
    throw new Error(INVALID_ADVISOR_RESPONSE);
  }
  return (value.advice as string[])
    .map((item) => item.trim().replace(/\s+/g, " ").slice(0, 300))
    .filter(Boolean)
    .slice(0, 8);
}

export function offlineStructuralAdvice(project: ProjectState): string[] {
  const metrics = project.calculatedMetrics;
  if (project.projectType === "ladder") {
    return [
      `Verify the ladder's duty rating, maximum load, rail condition, feet, locks, and required overlap against the maker's label before use; the calculated reach is ${metrics.ladderRequiredLength} ${project.units}.`,
      "Use the deterministic setback and angle as a setup reference only; confirm the actual support point, surface, tie-off, and site hazards.",
      "Do not repair or use damaged equipment; remove it from service and follow the employer's inspection procedure.",
    ];
  }
  const advice = [
    `The calculated stringer line is ${metrics.stringerLength} ${project.units}. A qualified designer should verify member species/grade, unsupported span, bearing, connections, and deflection for the actual loads.`,
    "Confirm tread/riser dimensions, guards, handrails, landings, and headroom against the locally adopted code and field measurements.",
  ];
  if (metrics.stringerLength > (project.units === "imperial" ? 120 : 3048)) {
    advice.push(
      "The geometric stringer line is relatively long; ask a qualified structural professional whether intermediate support or a different framing scheme is appropriate. No load capacity is calculated here.",
    );
  }
  if (project.stairParams.style === "spiral") {
    advice.push("Spiral stair support, center-post connections, tread cantilevers, and guard attachment require project-specific structural design.");
  }
  return advice;
}

export function offlineCostAdvice(estimate: CostEstimate): string[] {
  return [
    `Illustrative material-only planning range: $${estimate.low}–$${estimate.high} USD before tax, delivery, labor, finishes, waste, and engineered hardware. Replace the placeholder rates with local supplier quotes.`,
    "Compare grade-stamped structural stock and manufacturer-listed connectors; do not substitute a lower grade based only on price.",
    "Ask suppliers about standard lengths, availability, treatment, moisture condition, lead time, and return policy; keep the approved design's material specification.",
  ];
}
