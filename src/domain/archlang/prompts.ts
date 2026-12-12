/**
 * Prompts for the ArchLang authoring backend. ArchLang's own spec is ~30 KB, too large for the 8k context of a
 * small local model, so this is a condensed version: the rules that cause most compile errors, plus one worked
 * example. The compiler's error messages carry the rest of the teaching during correction rounds.
 */

export const ARCHLANG_EXAMPLE = `plan "Flat" {
  units mm
  grid 100
  room id=living at (0,0) size 5000x4000 uses living
  room id=kitchen right-of living size 3000x4000 uses kitchen
  room id=hall below living size 5000x1500 uses hall
  room id=bed right-of hall align top size 3000x3500 uses bedroom
  room id=bath below hall size 2000x2000 uses bath
  walls from rooms exterior 200 partition 100 { open between living and kitchen open between living and hall }
  door on living.top at center width 900 swing into living
  door between hall and bed at center width 800 swing into bed
  door between hall and bath at center width 800 swing into bath
  window on living.left width 1500
  window on kitchen.top width 1000
  window on bed.right width 1200
}`;

export function buildArchlangPrompt(brief: string): string {
  return [
    "Write a floor plan as ArchLang source. Reply with ONE ```arch code block and nothing else.",
    "Rules:",
    "- Units are millimetres (4 m = 4000). Origin is top-left; +x goes right, +y goes DOWN.",
    "- Write rooms first (a corridor is a room), then `walls from rooms exterior 200 partition 100`; walls are derived.",
    "- Place the first room `at (0,0)`; place every other room with ONLY `right-of <room>` or `below <room>`, plus `size WxH`. Never use `above` or `left-of`: they push rooms onto earlier ones and rooms must never overlap.",
    "- Build the plan in ROWS. Row 1: rooms side by side with `right-of` the previous room. Each next row starts `below` the first room of the row above and continues with `right-of`. Make every row the same total width and rooms in a row the same height, so edges line up and nothing overlaps.",
    "- Clause order for a room is fixed: `room id=NAME right-of OTHER align top size WxH uses TYPE`. `align top` (or `bottom`, `left`, `right`) comes BEFORE `size`, never after; `uses` comes last. After `right-of`/`left-of` use `align top|middle|bottom`; after `below`/`above` use `align left|center|right`.",
    "- Write plain ASCII only and no comments (no //, ~ or m² characters).",
    "- A door `between A and B` needs A and B to touch along an edge in your layout: only add doors between rooms that are neighbours.",
    "- Give every room `id=` and `uses` (living, kitchen, dining, bedroom, bath, wc, hall, circulation, storage, utility, office, entry).",
    "- Doors and windows must sit on a wall: `door between A and B at center width 800 swing into B`, `door on hall.bottom at center width 900 swing into hall`, `window on living.left width 1500`.",
    "- Every room needs a door path from the entrance; a bedroom must not be the only way into another room.",
    "- Match any room counts and total area the request states.",
    "Example:",
    "```arch",
    ARCHLANG_EXAMPLE,
    "```",
    `Request: ${brief}`,
  ].join("\n");
}

export type PromptIssue = { message: string; line?: number; code?: string; fix?: string };

const OVERLAP = /overlap/i;
/** Door/window errors that follow from the walls not being derivable, or from rooms not touching. */
const CASCADE = /no wall to stand in/i;

/**
 * One root cause can produce a dozen door and window errors. When rooms overlap, no walls are derived and every
 * opening then fails, so show only the overlap (the real problem) and say what the rest means.
 */
export function digestIssues(issues: PromptIssue[]): { issues: PromptIssue[]; note?: string } {
  const overlaps = issues.filter((i) => OVERLAP.test(i.message));
  if (overlaps.length > 0) {
    return {
      issues: overlaps,
      note: "Rooms overlap, so no walls can be derived and every door/window then fails: those errors are consequences, not separate mistakes. Fix the overlap first by giving each room its own space: use only `right-of`/`below`, keep each row the same total width, and change sizes so rooms sit edge to edge.",
    };
  }
  const roots = issues.filter((i) => !CASCADE.test(i.message));
  const shareNoEdge = roots.some((i) => /share no edge/i.test(i.message));
  const adjacency = shareNoEdge ? " A door needs the two rooms to touch along an edge: either move the rooms so they touch, or remove that door and connect the room through a neighbour." : "";
  if (roots.length > 0 && roots.length < issues.length) {
    return { issues: roots, note: `Other door/window errors follow from these; fix these first.${adjacency}` };
  }
  return adjacency ? { issues, note: adjacency.trim() } : { issues };
}

export function buildArchlangCorrection(brief: string, source: string, allIssues: PromptIssue[], kind: "errors" | "warnings", layoutReport?: string): string {
  const { issues, note } = digestIssues(allIssues);
  const lines = issues.slice(0, 8).map((i) => `- ${i.line ? `line ${i.line}: ` : ""}${i.code ? `[${i.code}] ` : ""}${i.message}${i.fix ? ` Fix: ${i.fix}` : ""}`);
  return [
    buildArchlangPrompt(brief),
    "",
    `Your previous source had compiler ${kind}. Fix them and return the complete corrected source in ONE \`\`\`arch block.`,
    "Keep everything that was correct.",
    "Previous source:",
    "```arch",
    source,
    "```",
    `Compiler ${kind}:`,
    ...lines,
    ...(note ? [note] : []),
    ...(layoutReport ? ["", "Layout computed from your source:", layoutReport] : []),
  ].join("\n");
}

/** Pulls the source out of a model reply: a fenced block if present, else the plan itself. */
export function extractArchSource(reply: string): string | null {
  const fenced = /```(?:arch|archlang)?\s*\n([\s\S]*?)```/i.exec(reply);
  const body = (fenced ? fenced[1] : reply).trim();
  const start = body.search(/\bplan\s+"/);
  if (start < 0) return null;
  return body.slice(start).trim();
}
