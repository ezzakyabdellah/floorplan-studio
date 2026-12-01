import type { RoomProgram } from "./semanticPlan.schema";
import type { SemanticLink, SemanticRoom } from "./solver";
import { DomainError } from "../shared/errors";

/** Layout rules that used to live only in prompts. Enforced in code so a small model cannot ignore them. */

const isBedroom = (type: string) => /bed/i.test(type) && !/bath/i.test(type);
const NO_WINDOW = /bath|toilet|wc|shower|closet|wardrobe|storage|utility|laundry|pantry|hall|corridor|passage|landing|stair|foyer|vestibule/i;

/**
 * Windows per room, derived from function and size: wet rooms, storage and circulation get none; other rooms
 * get one, and large rooms (20 m² and up) two. The solver still caps this by the available exterior wall.
 */
export function defaultWindowCounts(program: RoomProgram): SemanticRoom[] {
  return program.rooms.map((room) => ({
    ...room,
    windows: NO_WINDOW.test(`${room.id} ${room.type}`) ? 0 : room.area_m2 >= 20 ? 2 : 1,
  }));
}

/**
 * Circulation must not force a walk through a bedroom: starting from the entrance, a bedroom may be
 * entered but not passed through. Throws a correction-friendly error naming the rooms that break the rule.
 */
export function assertCirculationRules(program: RoomProgram, links: SemanticLink[]): void {
  const byId = new Map(program.rooms.map((room) => [room.id, room]));
  const adjacency = new Map<string, string[]>(program.rooms.map((room) => [room.id, []]));
  for (const link of links) {
    adjacency.get(link.from)?.push(link.to);
    adjacency.get(link.to)?.push(link.from);
  }

  const reached = new Set([program.entrance_room]);
  const queue = [program.entrance_room];
  while (queue.length > 0) {
    const id = queue.shift()!;
    const room = byId.get(id);
    // A bedroom is a dead end unless it is the entrance itself.
    if (room && isBedroom(room.type) && id !== program.entrance_room) continue;
    for (const next of adjacency.get(id) ?? []) {
      if (reached.has(next)) continue;
      reached.add(next);
      queue.push(next);
    }
  }

  const stranded = program.rooms.filter((room) => !reached.has(room.id)).map((room) => room.id);
  if (stranded.length > 0) {
    throw new DomainError(
      "VALIDATION",
      `circulation links: room(s) ${stranded.map((id) => `"${id}"`).join(", ")} can only be reached by walking through a bedroom. Connect them to a hall, the living room, or the entrance room instead.`,
    );
  }
}
