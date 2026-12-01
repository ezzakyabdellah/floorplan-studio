import type { ArchCompiled } from "../../domain/archlang/convert";

/**
 * Thin, lazy wrapper over the ArchLang compiler (~3 MB, loaded on first use). It is the only module that
 * imports the package; everything else sees plain data.
 */

export type ArchIssue = { message: string; line?: number; code?: string; fix?: string };

export type ArchCompileResult =
  | { ok: true; compiled: ArchCompiled; warnings: ArchIssue[] }
  | { ok: false; errors: ArchIssue[] };

type RawIssue = { message?: string; line?: number; code?: string; fix?: string };
const issue = (raw: RawIssue): ArchIssue => ({ message: String(raw.message ?? "Unknown problem"), line: raw.line, code: raw.code, fix: raw.fix });

let library: Promise<typeof import("@chanmeng666/archlang")> | null = null;
const load = () => (library ??= import("@chanmeng666/archlang"));

/** Compiles `.arch` source. Errors mean the plan cannot be drawn; warnings are advisory lint findings. */
export async function compileArch(source: string): Promise<ArchCompileResult> {
  const arch = await load();
  const result = arch.compile(source) as unknown as { errors: RawIssue[]; warnings: RawIssue[]; scene?: { walls?: ArchCompiled["walls"] } };
  if (result.errors.length > 0) return { ok: false, errors: result.errors.map(issue) };

  const planJson = arch.planToJson(source) as unknown as { json?: { rooms?: ArchCompiled["rooms"]; openings?: ArchCompiled["openings"] } };
  const lint = (arch.lint(source) as unknown as RawIssue[]) ?? [];

  return {
    ok: true,
    compiled: {
      walls: result.scene?.walls ?? [],
      openings: planJson.json?.openings ?? [],
      rooms: planJson.json?.rooms ?? [],
    },
    warnings: [...result.warnings, ...lint].map(issue),
  };
}

/**
 * Applies ArchLang's own machine-applicable fixes (for example `below … align top` -> `align left`). These are the
 * edits the compiler itself marks as safe; anything uncertain is left for the model.
 */
export async function applyArchFixes(source: string): Promise<{ source: string; applied: string[] }> {
  const arch = await load();
  const diagnostics = ((arch.planToJson(source) as unknown as { diagnostics?: Array<{ fixes?: unknown[] }> }).diagnostics ?? []) as Array<{ fixes?: unknown[] }>;
  const suggestions = diagnostics.flatMap((diagnostic) => diagnostic.fixes ?? []);
  if (suggestions.length === 0) return { source, applied: [] };
  const report = arch.applyFixes(source, suggestions as Parameters<typeof arch.applyFixes>[1]);
  return { source: report.output, applied: report.applied.map((fix) => fix.title) };
}
