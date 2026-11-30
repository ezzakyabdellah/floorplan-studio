import { type RepairPatch, type RoomUpdate, fail, hasOnlyKeys, isRecord, knownRoomIds, unexpectedKeys } from "./semanticPlan.schema";
import { validateSemanticFloorPlan, type RoomConnection, type SemanticFloorPlan, type SemanticLink, type SemanticRoom } from "./solver";
import { type LayoutDiagnostic } from "./critique";

export function validateRepairPatch(value: unknown, plan: SemanticFloorPlan): RepairPatch {
  const stage = "layout repair patch";
  const patchKeys = ["room_updates", "link_updates", "link_removals"];
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, patchKeys) ||
    !Array.isArray(value.room_updates) ||
    !Array.isArray(value.link_updates) ||
    !Array.isArray(value.link_removals)
  ) {
    return fail(stage, "expected room_updates, link_updates, and link_removals arrays only");
  }
  if (
    value.room_updates.length > 32 ||
    value.link_updates.length > 128 ||
    value.link_removals.length > 128
  ) {
    return fail(stage, "patch exceeds allowed item counts");
  }

  const roomIds = new Set(plan.rooms.map((room) => room.id));
  const updatedRooms = new Set<string>();
  const roomUpdates = value.room_updates.map((entry, index): RoomUpdate => {
    if (!isRecord(entry)) {
      return fail(stage, `room update ${index + 1} must be an object`);
    }
    const extraKeys = unexpectedKeys(entry, ["id", "zone", "area_m2"]);
    if (extraKeys.length > 0) {
      return fail(
        stage,
        `room update ${index + 1} has unexpected field(s): ${extraKeys.join(", ")}. Allowed fields: id, zone, area_m2`,
      );
    }
    if (typeof entry.id !== "string") {
      return fail(stage, `room update ${index + 1} must have a string "id"`);
    }
    if (!roomIds.has(entry.id)) {
      return fail(
        stage,
        `room update ${index + 1} references unknown room id "${entry.id}". Known room ids: ${knownRoomIds(roomIds)}`,
      );
    }
    if (updatedRooms.has(entry.id)) {
      return fail(stage, `room "${entry.id}" is updated more than once`);
    }
    updatedRooms.add(entry.id);
    const zone =
      entry.zone === null ||
      entry.zone === "front" ||
      entry.zone === "core" ||
      entry.zone === "private" ||
      entry.zone === "service"
        ? entry.zone
        : undefined;
    const area =
      entry.area_m2 === null ||
      (typeof entry.area_m2 === "number" &&
        Number.isFinite(entry.area_m2) &&
        entry.area_m2 > 0 &&
        entry.area_m2 <= 1000)
        ? entry.area_m2
        : undefined;
    if (zone === undefined || area === undefined || (zone === null && area === null)) {
      return fail(stage, `room update ${index + 1} has invalid or empty zone/area fields`);
    }
    return { id: entry.id, zone, area_m2: area };
  });

  const parsePatchLink = (entry: unknown, index: number, withConnection: boolean) => {
    const allowed = withConnection
      ? ["from", "to", "connection"]
      : ["from", "to"];
    const label = withConnection ? "link update" : "link removal";
    if (!isRecord(entry)) {
      return fail(stage, `${label} ${index + 1} must be an object`);
    }
    const extraKeys = unexpectedKeys(entry, allowed);
    if (extraKeys.length > 0) {
      return fail(
        stage,
        `${label} ${index + 1} has unexpected field(s): ${extraKeys.join(", ")}. Allowed fields: ${allowed.join(", ")}`,
      );
    }
    if (typeof entry.from !== "string" || typeof entry.to !== "string") {
      return fail(
        stage,
        `${label} ${index + 1} must have string "from" and "to" room ids`,
      );
    }
    const unknownIds = [...new Set([entry.from, entry.to])].filter(
      (id) => !roomIds.has(id),
    );
    if (unknownIds.length > 0) {
      return fail(
        stage,
        `${label} ${index + 1} (${entry.from} -> ${entry.to}) references unknown room id(s): ${unknownIds.join(", ")}. Known room ids: ${knownRoomIds(roomIds)}`,
      );
    }
    if (entry.from === entry.to) {
      return fail(stage, `${label} ${index + 1} connects a room to itself`);
    }
    if (
      withConnection &&
      entry.connection !== "door" &&
      entry.connection !== "open" &&
      entry.connection !== "arch"
    ) {
      return fail(
        stage,
        `${label} ${index + 1} has unsupported connection ${JSON.stringify(entry.connection)}; expected door, open, or arch`,
      );
    }
    return withConnection
      ? ({
          from: entry.from,
          to: entry.to,
          connection: entry.connection as RoomConnection,
        } satisfies SemanticLink)
      : { from: entry.from, to: entry.to };
  };
  const linkUpdates = value.link_updates.map((entry, index) =>
    parsePatchLink(entry, index, true) as SemanticLink,
  );
  const linkRemovals = value.link_removals.map((entry, index) =>
    parsePatchLink(entry, index, false) as { from: string; to: string },
  );
  return { room_updates: roomUpdates, link_updates: linkUpdates, link_removals: linkRemovals };
}

export function linksKeepRoomsConnected(
  rooms: SemanticRoom[],
  links: SemanticLink[],
) {
  if (rooms.length === 0) return true;
  const adjacency = new Map<string, Set<string>>(
    rooms.map((room) => [room.id, new Set<string>()]),
  );
  for (const link of links) {
    adjacency.get(link.from)?.add(link.to);
    adjacency.get(link.to)?.add(link.from);
  }
  const reached = new Set([rooms[0].id]);
  const queue = [rooms[0].id];
  while (queue.length > 0) {
    const id = queue.shift()!;
    for (const neighbour of adjacency.get(id) ?? []) {
      if (reached.has(neighbour)) continue;
      reached.add(neighbour);
      queue.push(neighbour);
    }
  }
  return reached.size === rooms.length;
}

export function applyRepairPatch(
  plan: SemanticFloorPlan,
  patch: RepairPatch,
  warnings: string[] = [],
) {
  const rooms = plan.rooms.map((room) => {
    const update = patch.room_updates.find((candidate) => candidate.id === room.id);
    return update
      ? {
          ...room,
          ...(update.zone !== null ? { zone: update.zone } : {}),
          ...(update.area_m2 !== null ? { area_m2: update.area_m2 } : {}),
        }
      : room;
  });
  const pairKey = (from: string, to: string) => [from, to].sort().join("\u0000");
  const removedPairs = new Set(
    patch.link_removals.map((link) => pairKey(link.from, link.to)),
  );
  const removedLinks = plan.links.filter((link) =>
    removedPairs.has(pairKey(link.from, link.to)),
  );
  let links = plan.links.filter(
    (link) => !removedPairs.has(pairKey(link.from, link.to)),
  );
  for (const update of patch.link_updates) {
    const existingIndex = links.findIndex(
      (link) => pairKey(link.from, link.to) === pairKey(update.from, update.to),
    );
    if (existingIndex >= 0) links[existingIndex] = update;
    else links.push(update);
  }

  // Reverting removals is always enough to restore the original connectivity,
  // so a patch can no longer be discarded just because one removal was unsafe.
  for (let index = removedLinks.length - 1; index >= 0; index -= 1) {
    if (linksKeepRoomsConnected(rooms, links)) break;
    const restored = removedLinks[index];
    links = [
      ...links,
      restored,
    ];
    warnings.push(
      `Layout repair kept the link between "${restored.from}" and "${restored.to}" because removing it would disconnect the plan.`,
    );
  }

  return validateSemanticFloorPlan({
    grid_unit_m: plan.grid_unit_m,
    entrance_room: plan.entrance_room,
    rooms,
    links,
  });
}

export function patchChangesPlan(plan: SemanticFloorPlan, patch: RepairPatch) {
  const roomsById = new Map(plan.rooms.map((room) => [room.id, room]));
  const pairKey = (from: string, to: string) => [from, to].sort().join("\u0000");
  const existingLinks = new Map(
    plan.links.map((link) => [pairKey(link.from, link.to), link]),
  );
  const roomChanged = patch.room_updates.some((update) => {
    const room = roomsById.get(update.id);
    if (!room) return false;
    return (
      (update.zone !== null && update.zone !== room.zone) ||
      (update.area_m2 !== null && update.area_m2 !== room.area_m2)
    );
  });
  const linkRemoved = patch.link_removals.some((removal) =>
    existingLinks.has(pairKey(removal.from, removal.to)),
  );
  const linkChanged = patch.link_updates.some((update) => {
    const existing = existingLinks.get(pairKey(update.from, update.to));
    return !existing || existing.connection !== update.connection;
  });
  return roomChanged || linkRemoved || linkChanged;
}

export function diagnosticRoomContext(
  plan: SemanticFloorPlan,
  diagnostics: LayoutDiagnostic[],
) {
  const affectedIds = new Set(diagnostics.flatMap((diagnostic) => diagnostic.roomIds));
  return {
    rooms: plan.rooms
      .filter((room) => affectedIds.has(room.id))
      .map(({ id, type, area_m2, zone }) => ({ id, type, area_m2, zone })),
    links: plan.links.filter(
      (link) => affectedIds.has(link.from) || affectedIds.has(link.to),
    ),
  };
}
