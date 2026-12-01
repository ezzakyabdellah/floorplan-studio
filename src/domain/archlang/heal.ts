/**
 * Deterministic clean-up of model-written ArchLang before the model is asked to try again. A door, window or
 * opening that cannot stand where it was put does not make the rest of the plan wrong, so it is removed (and
 * reported) instead of costing a whole correction round. Anything that touches the rooms themselves, such as
 * an overlap or a parse error, is left alone for the model.
 */

export type HealIssue = { message: string; line?: number };

/** Errors about one opening that cannot be placed. Each is fixed by dropping that opening's line. */
const DROPPABLE = [
  /cannot stand between .* share no edge/i,
  /is refused, not moved: its span/i,
  /needs an exterior wall on/i,
  /has no wall to stand in/i,
];

/** Errors that mean the rooms or syntax are wrong: any of these and nothing is dropped. */
const ROOT = [/overlap/i, /^Unexpected/i, /^Unknown statement/i, /^Expected/i, /not a room this plan/i, /has no `size/i, /share no edge, so there is no partition/i];

/** `//` is not an ArchLang comment (`#` is); models write it anyway, often with characters the lexer rejects. */
export function stripSlashComments(source: string): string {
  return source.replace(/[ \t]*\/\/.*$/gm, "");
}

export type DropResult = { source: string; notes: string[] };

/** Removes the lines of openings the compiler refused. Returns null when that is not a safe fix for these errors. */
export function dropFailingOpenings(source: string, issues: HealIssue[]): DropResult | null {
  if (issues.length === 0) return null;
  if (issues.some((issue) => ROOT.some((pattern) => pattern.test(issue.message)))) return null;
  if (!issues.every((issue) => issue.line && DROPPABLE.some((pattern) => pattern.test(issue.message)))) return null;

  const lines = source.split("\n");
  const drop = new Map<number, string>();
  for (const issue of issues) drop.set(issue.line!, issue.message);
  const notes: string[] = [];
  for (const [line, message] of [...drop].sort((a, b) => a[0] - b[0])) {
    const text = lines[line - 1]?.trim();
    // Only ever delete a single opening statement.
    if (!text || !/^(door|window|opening)\b/.test(text)) return null;
    notes.push(`Removed \`${text}\`: ${message.replace(/\s+/g, " ").slice(0, 140)}`);
  }
  const kept = lines.filter((_, index) => !drop.has(index + 1));
  return { source: kept.join("\n"), notes };
}


/**
 * Models often write room clauses in the wrong order (`size 5000x4000 align top uses living`, or `uses` before
 * `size`). The grammar fixes the order: placement, then `align`/`gap`, then `size`, then `uses`/`label`/`floor`.
 * Reordering is purely mechanical, so do it here instead of spending a model round trip.
 */
const SIZE = /\bsize\s+\d+(?:\.\d+)?\s*x\s*\d+(?:\.\d+)?/;
const CROSS = /\s+(?:align\s+\w+|gap\s+\d+(?:\.\d+)?)/g;
const TRAILING = /\s+(?:uses\s+[A-Za-z_][\w]*(?:\s*,\s*[A-Za-z_][\w]*)*|label\s+"[^"]*"|floor\s+\w+)/g;

export function fixRoomClauseOrder(source: string): { source: string; changed: number } {
  let changed = 0;
  const lines = source.split("\n").map((line) => {
    if (!/^\s*room\b/.test(line)) return line;
    const size = SIZE.exec(line);
    if (!size) return line;
    const before = line.slice(0, size.index).trimEnd();
    const after = line.slice(size.index + size[0].length);

    const late = (after.match(CROSS) ?? []).map((clause) => clause.trim());
    const early = (before.match(TRAILING) ?? []).map((clause) => clause.trim());
    if (late.length === 0 && early.length === 0) return line;

    const head = before.replace(TRAILING, "").trimEnd();
    const rest = after.replace(CROSS, "");
    changed += 1;
    return [head, ...late, size[0], ...early].join(" ") + rest;
  });
  return { source: lines.join("\n"), changed };
}
