import type { InspectionRecord } from "../stairs/inspection";
import { buildShopSheetPdf } from "./shopSheet/pdf";
import type { SheetCommand } from "./shopSheet/types";

export const INSPECTION_DISCLAIMER = [
  "Checklist aid only. Follow current OSHA standards, site procedures, and manufacturer instructions.",
  "Remove unsafe equipment from service and refer defects to a qualified person.",
] as const;

const ANSWER_COLORS = { pass: "#047857", fail: "#be123c", na: "#475569", unchecked: "#a16207" } as const;

/** Stable, locale-independent timestamp for the report (UTC). */
export function formatInspectionDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : `${d.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

/** One Letter-proportioned page; all text is PDF-escaped by the shared writer. */
export function buildInspectionReportPdf(record: InspectionRecord): Uint8Array {
  const commands: SheetCommand[] = [
    { kind: "rect", x: 0, y: 0, width: 850, height: 1100, stroke: "#ffffff", fill: "#ffffff", lineWidth: 0 },
    { kind: "text", x: 44, y: 56, text: "PRE-USE SAFETY INSPECTION", size: 23, color: "#17212b", weight: "bold" },
    { kind: "text", x: 44, y: 86, text: `Project: ${record.projectName}`, size: 12 },
    { kind: "text", x: 44, y: 108, text: `Type: ${record.projectType} | Inspector: ${record.inspector}`, size: 11 },
    { kind: "text", x: 44, y: 130, text: `Inspected: ${formatInspectionDate(record.inspectedAt)} | Result: ${record.overall.toUpperCase()}`, size: 11, weight: "bold" },
    { kind: "line", x1: 44, y1: 145, x2: 806, y2: 145, color: "#64748b", width: 1 },
  ];
  let y = 174;
  for (const item of record.items) {
    const note = item.note.trim();
    commands.push(
      { kind: "text", x: 44, y, text: `[${item.answer.toUpperCase()}] ${item.label}`, size: 11, color: ANSWER_COLORS[item.answer], weight: "bold" },
      { kind: "text", x: 58, y: y + 17, text: item.citation, size: 8, color: "#475569" },
    );
    if (note) commands.push({ kind: "text", x: 58, y: y + 32, text: `Note: ${note.slice(0, 150)}`, size: 9, color: "#334155" });
    y += note ? 58 : 42;
  }
  commands.push(
    { kind: "line", x1: 44, y1: 1030, x2: 806, y2: 1030, color: "#cbd5e1", width: 1 },
    { kind: "text", x: 44, y: 1046, text: INSPECTION_DISCLAIMER[0], size: 8, color: "#475569" },
    { kind: "text", x: 44, y: 1062, text: INSPECTION_DISCLAIMER[1], size: 8, color: "#475569" },
  );
  return buildShopSheetPdf({ width: 850, height: 1100, commands });
}
