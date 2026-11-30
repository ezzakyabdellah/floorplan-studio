import type { ProjectState } from "../../stairs/types";
import type { WorkshopNotes } from "./types";

/** Safety boundary for AI notes: bounded text, no code citations, and every number must come from the project. */
const numericTokenPattern =
  /\b\d+(?:\s+\d+\s*\/\s*\d+|\s*\/\s*\d+|(?:,\d{3})*(?:\.\d+)?)\b/g;

function parseNumericToken(token: string): number {
  const mixed = token.match(/^(\d+)\s+(\d+)\s*\/\s*(\d+)$/);
  if (mixed) return Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
  if (token.includes("/")) {
    const [numerator, denominator] = token.split("/").map(Number);
    return denominator ? numerator / denominator : Number.NaN;
  }
  return Number(token.replace(/,/g, ""));
}

function collectProjectNumbers(value: unknown, numbers = new Set<number>()) {
  if (typeof value === "number" && Number.isFinite(value)) {
    numbers.add(value);
    // The UI and shop sheet display computed dimensions rounded to at most
    // three decimal places; accept those exact display forms as verified data.
    for (let precision = 1; precision <= 3; precision += 1) {
      numbers.add(Number(value.toFixed(precision)));
    }
  } else if (Array.isArray(value)) {
    value.forEach((item) => collectProjectNumbers(item, numbers));
  } else if (value && typeof value === "object") {
    Object.values(value).forEach((item) => collectProjectNumbers(item, numbers));
  }
  return numbers;
}

export function validateWorkshopNotes(
  value: unknown,
  project: ProjectState,
): WorkshopNotes {
  if (!value || typeof value !== "object") {
    throw new Error("The local model returned invalid workshop notes.");
  }
  const candidate = value as Record<string, unknown>;
  const verifiedNumbers = collectProjectNumbers(project);
  const validateLines = (key: "assemblyNotes" | "cuttingInstructions") => {
    const lines = candidate[key];
    if (
      !Array.isArray(lines) ||
      lines.length < 3 ||
      lines.length > 5 ||
      lines.some(
        (line) =>
          typeof line !== "string" ||
          line.trim().length === 0 ||
          line.length > 360 ||
          /\b(?:IRC|IBC|OSHA|ANSI|ADA)\b/i.test(line) ||
          [
            ...line.matchAll(
              new RegExp(numericTokenPattern.source, "g"),
            ),
          ].some((match) => {
            const value = parseNumericToken(match[0]);
            return (
              !Number.isFinite(value) ||
              ![...verifiedNumbers].some(
                (verified) => Math.abs(verified - value) < 1e-9,
              )
            );
          }),
      )
    ) {
      throw new Error(`The local model returned invalid ${key}.`);
    }
    return lines.map((line) => line.trim());
  };
  return {
    assemblyNotes: validateLines("assemblyNotes"),
    cuttingInstructions: validateLines("cuttingInstructions"),
  };
}
