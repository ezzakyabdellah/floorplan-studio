import { type RoomProgram } from "./semanticPlan.schema";
import type { LayoutDiagnostic } from "./critique";
import { diagnosticRoomContext } from "./repair";
import type { SemanticFloorPlan, SemanticLink, SolvedFloorPlan } from "./solver";

const ROOM_PROGRAM_EXAMPLE = JSON.stringify({
  grid_unit_m: 0.5,
  entrance_room: "living",
  rooms: [
    { id: "living", type: "living_room", area_m2: 16, zone: "front" },
    { id: "kitchen", type: "kitchen", area_m2: 7, zone: "service" },
    { id: "bed_1", type: "bedroom", area_m2: 11, zone: "private" },
    { id: "bath", type: "bathroom", area_m2: 4, zone: "service" },
    { id: "hall", type: "hallway", area_m2: 2, zone: "core" },
  ],
});

const LINKS_EXAMPLE = JSON.stringify({
  links: [
    { from: "living", to: "kitchen", connection: "open" },
    { from: "living", to: "hall", connection: "door" },
    { from: "hall", to: "bed_1", connection: "door" },
    { from: "hall", to: "bath", connection: "door" },
  ],
});

export function buildRoomProgramPrompt(request: string) {
  return [
    "Pass 1/2 — define the room program only. Return one JSON object matching the supplied schema.",
    "Do not output links, windows, coordinates, walls, or extra properties.",
    "Use square meters. Use grid_unit_m 0.5 unless the user specifies another metric grid.",
    "Use unique short room IDs and positive practical target areas.",
    'Set "type" to the room function (living_room, kitchen, bedroom, bathroom, storage, hallway, dining_room).',
    "Set zone by function: front = entrance/living/foyer, core = hallway/circulation, private = bedroom/study, service = kitchen/bathroom/laundry/storage.",
    "Do not place unrelated rooms in the same zone; only true single-purpose plans should have one zone.",
    "entrance_room must exactly match an id in rooms. Prefer a front-zone living room, foyer, or entry.",
    "When the request states a number of bedrooms or bathrooms, include exactly that many rooms of that type.",
    "When the request states a total area, make the room areas add up to it (within 10%).",
    `Example output for "small 1-bedroom flat, about 40 m²": ${ROOM_PROGRAM_EXAMPLE}`,
    `User request: ${request}`,
  ].join("\n");
}

export function buildLinksPrompt(request: string, program: RoomProgram) {
  return [
    "Pass 2/2 — add only room-to-room circulation links for the locked room list below.",
    "Return one JSON object with a links array only. Include every room in one connected graph, avoid self-links and duplicate pairs, and use door/open/arch connections.",
    "Route circulation through halls, corridors, foyers, or the living room where possible.",
    "Never make a bedroom the only path to another room: a room that can only be reached by walking through a bedroom is rejected. Bedrooms and bathrooms connect to a hall, the living room, or the entrance room.",
    "Keep kitchens adjacent to living/dining and bathrooms adjacent to a hall or bedroom.",
    `Example output for a 1-bedroom flat: ${LINKS_EXAMPLE}`,
    `User request: ${request}`,
    `Locked rooms: ${JSON.stringify(program.rooms.map(({ id, type, zone }) => ({ id, type, zone })))}`,
    `Entrance room: ${program.entrance_room}`,
  ].join("\n");
}

export function buildWindowsPrompt(
  request: string,
  program: RoomProgram,
  links: SemanticLink[],
) {
  return [
    "Pass 3/3 — assign exterior window counts only.",
    "Return one JSON object containing a windows array with exactly one {room_id,count} entry per listed room. Use a non-negative integer count. Use 0 for interior-only bathrooms, closets, and utility rooms.",
    "Do not change rooms or links.",
    `User request: ${request}`,
    `Rooms: ${JSON.stringify(program.rooms.map(({ id, type, zone }) => ({ id, type, zone })))}`,
    `Links: ${JSON.stringify(links)}`,
  ].join("\n");
}

export function buildCorrectionPrompt(
  originalPrompt: string,
  existingOutput: string,
  error: string,
  stage: string,
) {
  const outputForPrompt =
    existingOutput.length > 6_000
      ? `${existingOutput.slice(0, 6_000)}\n…(output truncated for the retry)`
      : existingOutput || "(no output was returned)";
  return [
    originalPrompt,
    "",
    `CORRECTION REQUIRED for ${stage}: Fix the existing output; do not ignore the validation error or start a different design.`,
    `Validation/runtime error: ${error}`,
    `Existing output to repair: ${outputForPrompt}`,
    "Preserve all valid values. Correct only what is necessary, then return the complete JSON object matching the supplied schema.",
  ].join("\n");
}

export const BRIEF_MAX_LENGTH = 1200;

/** Trims the brief and enforces the length rules; throws a user-facing Error. */
export function validateBrief(request: string): string {
  const trimmed = request.trim();
  if (!trimmed) throw new Error("Describe the rooms and dimensions you want first.");
  if (trimmed.length > BRIEF_MAX_LENGTH) throw new Error("Keep the floor-plan description under 1,200 characters.");
  return trimmed;
}

/** Token budgets per pass (also used as the log operation suffix). */
export const PASS_TOKENS = { program: 2048, links: 1536, windows: 1024, repair: 1024 } as const;

export function buildRepairPrompt(retry: number, plan: SemanticFloorPlan, solved: SolvedFloorPlan, diagnostics: LayoutDiagnostic[]): string {
  return [
    `Repair iteration ${retry} of 2. Return a minimal JSON patch matching the supplied schema.`,
    "Only address the listed geometry issues. Do not repeat the full room program.",
    "Use room_updates to change only zone and/or area_m2 (use null for unchanged fields).",
    "Use link_updates to add or change a connection; link_removals only when a link itself prevents a valid adjacency.",
    "Keep the room-link graph connected. Use only IDs in the supplied context.",
    "Do not return a patch with values identical to the current plan; if no safe change applies, return empty arrays.",
    "When two linked rooms land in separate zone bands, move the smaller service room into the linked room's zone or connect it to a room in its own band.",
    `Affected room and link context: ${JSON.stringify(diagnosticRoomContext(plan, diagnostics))}`,
    `Current solved room rectangles in meters: ${JSON.stringify(
      solved.rooms.map(({ id, zone, x_m, y_m, width_m, height_m }) => ({ id, zone, x_m, y_m, width_m, height_m })),
    )}`,
    `Specific geometry issues: ${JSON.stringify(diagnostics)}`,
  ].join("\n");
}
