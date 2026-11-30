import { validateSemanticFloorPlan, type RoomZone, type SemanticFloorPlan, type SemanticLink, type SemanticRoom } from "./solver";

export type ProgramRoom = Omit<SemanticRoom, "windows">;

export type RoomProgram = {
  grid_unit_m: number;
  entrance_room: string;
  rooms: ProgramRoom[];
};

export type RoomUpdate = {
  id: string;
  zone: RoomZone | null;
  area_m2: number | null;
};

export type RepairPatch = {
  room_updates: RoomUpdate[];
  link_updates: SemanticLink[];
  link_removals: Array<{ from: string; to: string }>;
};

export const ROOM_PROGRAM_SCHEMA = {
  type: "object",
  properties: {
    grid_unit_m: { type: "number", minimum: 0.1, maximum: 2 },
    entrance_room: { type: "string", minLength: 1 },
    rooms: {
      type: "array",
      minItems: 1,
      maxItems: 32,
      items: {
        type: "object",
        properties: {
          id: { type: "string", minLength: 1 },
          type: { type: "string", minLength: 1 },
          area_m2: { type: "number", exclusiveMinimum: 0, maximum: 1000 },
          zone: { type: "string", enum: ["front", "core", "private", "service"] },
        },
        required: ["id", "type", "area_m2", "zone"],
        additionalProperties: false,
      },
    },
  },
  required: ["grid_unit_m", "entrance_room", "rooms"],
  additionalProperties: false,
} as const;

export const LINKS_SCHEMA = {
  type: "object",
  properties: {
    links: {
      type: "array",
      maxItems: 128,
      items: {
        type: "object",
        properties: {
          from: { type: "string", minLength: 1 },
          to: { type: "string", minLength: 1 },
          connection: { type: "string", enum: ["door", "open", "arch"] },
        },
        required: ["from", "to", "connection"],
        additionalProperties: false,
      },
    },
  },
  required: ["links"],
  additionalProperties: false,
} as const;

export const WINDOWS_SCHEMA = {
  type: "object",
  properties: {
    windows: {
      type: "array",
      minItems: 1,
      maxItems: 32,
      items: {
        type: "object",
        properties: {
          room_id: { type: "string", minLength: 1 },
          count: { type: "integer", minimum: 0, maximum: 12 },
        },
        required: ["room_id", "count"],
        additionalProperties: false,
      },
    },
  },
  required: ["windows"],
  additionalProperties: false,
} as const;

export const REPAIR_PATCH_SCHEMA = {
  type: "object",
  properties: {
    room_updates: {
      type: "array",
      maxItems: 32,
      items: {
        type: "object",
        properties: {
          id: { type: "string", minLength: 1 },
          zone: {
            type: ["string", "null"],
            enum: ["front", "core", "private", "service", null],
          },
          area_m2: {
            type: ["number", "null"],
            exclusiveMinimum: 0,
            maximum: 1000,
          },
        },
        required: ["id", "zone", "area_m2"],
        additionalProperties: false,
      },
    },
    link_updates: {
      type: "array",
      maxItems: 128,
      items: {
        type: "object",
        properties: {
          from: { type: "string", minLength: 1 },
          to: { type: "string", minLength: 1 },
          connection: { type: "string", enum: ["door", "open", "arch"] },
        },
        required: ["from", "to", "connection"],
        additionalProperties: false,
      },
    },
    link_removals: {
      type: "array",
      maxItems: 128,
      items: {
        type: "object",
        properties: {
          from: { type: "string", minLength: 1 },
          to: { type: "string", minLength: 1 },
        },
        required: ["from", "to"],
        additionalProperties: false,
      },
    },
  },
  required: ["room_updates", "link_updates", "link_removals"],
  additionalProperties: false,
} as const;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function hasOnlyKeys(value: Record<string, unknown>, allowed: string[]) {
  return Object.keys(value).every((key) => allowed.includes(key));
}

export function unexpectedKeys(value: Record<string, unknown>, allowed: string[]) {
  return Object.keys(value).filter((key) => !allowed.includes(key));
}

export function knownRoomIds(ids: Iterable<string>) {
  const list = [...ids];
  return list.length > 0 ? list.join(", ") : "(none)";
}

export function fail(stage: string, message: string): never {
  const error = new Error(`Invalid ${stage}: ${message}.`);
  console.error(`[Floor plan ${stage}]`, error);
  throw error;
}

export function parseJson(text: string, stage: string): unknown {
  try {
    const cleaned = text
      .trim()
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/, "");
    return JSON.parse(cleaned) as unknown;
  } catch (cause) {
    const error = new Error(`The AI returned invalid JSON for ${stage}.`);
    console.error(`[Floor plan ${stage}]`, error, cause);
    throw error;
  }
}

export function validateRoomProgram(value: unknown): RoomProgram {
  const stage = "room program";
  if (!isRecord(value) || !hasOnlyKeys(value, ["grid_unit_m", "entrance_room", "rooms"])) {
    return fail(stage, "expected only grid_unit_m, entrance_room, and rooms");
  }
  if (
    typeof value.grid_unit_m !== "number" ||
    !Number.isFinite(value.grid_unit_m) ||
    value.grid_unit_m < 0.1 ||
    value.grid_unit_m > 2
  ) {
    return fail(stage, "grid_unit_m must be between 0.1 and 2 meters");
  }
  if (
    typeof value.entrance_room !== "string" ||
    !value.entrance_room.trim() ||
    value.entrance_room !== value.entrance_room.trim()
  ) {
    return fail(stage, "entrance_room must be a non-empty room id");
  }
  if (!Array.isArray(value.rooms) || value.rooms.length === 0 || value.rooms.length > 32) {
    return fail(stage, "rooms must contain between 1 and 32 entries");
  }

  const ids = new Set<string>();
  const rooms = value.rooms.map((entry, index): ProgramRoom => {
    if (!isRecord(entry) || !hasOnlyKeys(entry, ["id", "type", "area_m2", "zone"])) {
      return fail(stage, `room ${index + 1} must contain only id, type, area_m2, and zone`);
    }
    if (
      typeof entry.id !== "string" ||
      !entry.id.trim() ||
      entry.id !== entry.id.trim() ||
      typeof entry.type !== "string" ||
      !entry.type.trim()
    ) {
      return fail(stage, `room ${index + 1} needs non-empty id and type values`);
    }
    if (ids.has(entry.id)) return fail(stage, `room id "${entry.id}" is duplicated`);
    ids.add(entry.id);
    if (
      typeof entry.area_m2 !== "number" ||
      !Number.isFinite(entry.area_m2) ||
      entry.area_m2 <= 0 ||
      entry.area_m2 > 1000
    ) {
      return fail(stage, `room "${entry.id}" area_m2 must be positive and at most 1000`);
    }
    if (
      entry.zone !== "front" &&
      entry.zone !== "core" &&
      entry.zone !== "private" &&
      entry.zone !== "service"
    ) {
      return fail(stage, `room "${entry.id}" has an unsupported zone`);
    }
    return {
      id: entry.id,
      type: entry.type,
      area_m2: entry.area_m2,
      zone: entry.zone,
    };
  });
  if (!ids.has(value.entrance_room)) {
    return fail(stage, `entrance_room "${value.entrance_room}" does not exist`);
  }
  return {
    grid_unit_m: value.grid_unit_m,
    entrance_room: value.entrance_room,
    rooms,
  };
}

export function validateLinks(value: unknown, program: RoomProgram): SemanticLink[] {
  const stage = "circulation links";
  if (!isRecord(value) || !hasOnlyKeys(value, ["links"]) || !Array.isArray(value.links)) {
    return fail(stage, "expected an object containing only a links array");
  }
  if (value.links.length > 128) return fail(stage, "links cannot exceed 128 entries");
  const ids = new Set(program.rooms.map((room) => room.id));
  const pairs = new Set<string>();
  const links: SemanticLink[] = [];
  value.links.forEach((entry, index) => {
    if (!isRecord(entry)) {
      return fail(stage, `link ${index + 1} must be an object`);
    }
    const extraKeys = unexpectedKeys(entry, ["from", "to", "connection"]);
    if (extraKeys.length > 0) {
      return fail(
        stage,
        `link ${index + 1} has unexpected field(s): ${extraKeys.join(", ")}. Allowed fields: from, to, connection`,
      );
    }
    if (typeof entry.from !== "string" || typeof entry.to !== "string") {
      return fail(
        stage,
        `link ${index + 1} must have string "from" and "to" room ids`,
      );
    }
    const unknownIds = [...new Set([entry.from, entry.to])].filter(
      (id) => !ids.has(id),
    );
    if (unknownIds.length > 0) {
      return fail(
        stage,
        `link ${index + 1} (${entry.from} -> ${entry.to}) references unknown room id(s): ${unknownIds.join(", ")}. Known room ids: ${knownRoomIds(ids)}`,
      );
    }
    if (entry.from === entry.to) {
      return fail(stage, `link ${index + 1} connects a room to itself`);
    }
    if (
      entry.connection !== "door" &&
      entry.connection !== "open" &&
      entry.connection !== "arch"
    ) {
      return fail(
        stage,
        `link ${index + 1} has unsupported connection ${JSON.stringify(entry.connection)}; expected door, open, or arch`,
      );
    }
    const key = [entry.from, entry.to].sort().join("\u0000");
    if (pairs.has(key)) {
      console.warn(
        `[Floor plan ${stage}] Dropped duplicate link ${index + 1} between "${entry.from}" and "${entry.to}".`,
      );
      return;
    }
    pairs.add(key);
    links.push({
      from: entry.from,
      to: entry.to,
      connection: entry.connection,
    });
  });

  // Reuse the shared semantic validator for the connectivity invariant.
  validateSemanticFloorPlan({
    grid_unit_m: program.grid_unit_m,
    entrance_room: program.entrance_room,
    rooms: program.rooms.map((room) => ({ ...room, windows: 0 })),
    links,
  });
  return links;
}

export function validateWindowAssignments(value: unknown, program: RoomProgram) {
  const stage = "window assignments";
  if (!isRecord(value) || !hasOnlyKeys(value, ["windows"]) || !Array.isArray(value.windows)) {
    return fail(stage, "expected an object containing only a windows array");
  }
  if (value.windows.length !== program.rooms.length) {
    return fail(stage, `expected one window count for each of the ${program.rooms.length} rooms`);
  }
  const validIds = new Set(program.rooms.map((room) => room.id));
  const assignments = new Map<string, number>();
  value.windows.forEach((entry, index) => {
    if (!isRecord(entry)) {
      return fail(stage, `window entry ${index + 1} must be an object`);
    }
    const extraKeys = unexpectedKeys(entry, ["room_id", "count"]);
    if (extraKeys.length > 0) {
      return fail(
        stage,
        `window entry ${index + 1} has unexpected field(s): ${extraKeys.join(", ")}. Allowed fields: room_id, count`,
      );
    }
    if (typeof entry.room_id !== "string") {
      return fail(
        stage,
        `window entry ${index + 1} must have a string "room_id"`,
      );
    }
    if (!validIds.has(entry.room_id)) {
      return fail(
        stage,
        `window entry ${index + 1} references unknown room id "${entry.room_id}". Known room ids: ${knownRoomIds(validIds)}`,
      );
    }
    if (
      typeof entry.count !== "number" ||
      !Number.isInteger(entry.count) ||
      entry.count < 0 ||
      entry.count > 12
    ) {
      return fail(
        stage,
        `window entry ${index + 1} count must be an integer from 0 to 12 (received ${JSON.stringify(entry.count)})`,
      );
    }
    if (assignments.has(entry.room_id)) {
      return fail(stage, `room "${entry.room_id}" has duplicate window assignments`);
    }
    assignments.set(entry.room_id, entry.count);
  });
  return program.rooms.map((room) => {
    const count = assignments.get(room.id);
    if (count === undefined) return fail(stage, `room "${room.id}" has no window assignment`);
    return { ...room, windows: count };
  });
}

export function assembleSemanticPlan(
  program: RoomProgram,
  links: SemanticLink[],
  rooms: SemanticRoom[],
): SemanticFloorPlan {
  return validateSemanticFloorPlan({
    grid_unit_m: program.grid_unit_m,
    entrance_room: program.entrance_room,
    rooms,
    links,
  });
}

export function roomIsEntryLike(room: Record<string, unknown>) {
  return (
    typeof room.id === "string" &&
    /entrance|entry|foyer|living|hall/i.test(
      `${room.id} ${typeof room.type === "string" ? room.type : ""}`,
    )
  );
}

export const FUNCTION_ZONE_RULES: Array<[RegExp, RoomZone]> = [
  [
    /bath|toilet|wc|shower|laundry|utility|storage|store|closet|wardrobe|kitchen|pantry/i,
    "service",
  ],
  [/hall|corridor|landing|stairs|passage/i, "core"],
  [
    /living|lounge|dining|foyer|entry|entrance|vestibule|great.?room|family/i,
    "front",
  ],
  [/bed|sleep|study|office|nursery|guest/i, "private"],
];

export function inferRoomZone(room: ProgramRoom): RoomZone | null {
  const label = `${room.id} ${room.type}`;
  return FUNCTION_ZONE_RULES.find(([pattern]) => pattern.test(label))?.[1] ?? null;
}

/**
 * Small local models occasionally copy a single zone onto every room (for
 * example all rooms end up "private"). That collapses the layout into one long
 * row, so recover the zoning from the room names/types when it is safe.
 */
export function normalizeCollapsedZones(program: RoomProgram): RoomProgram {
  if (program.rooms.length < 2) return program;
  if (new Set(program.rooms.map((room) => room.zone)).size > 1) return program;

  let changed = false;
  const rooms = program.rooms.map((room) => {
    const inferred = inferRoomZone(room);
    if (!inferred || inferred === room.zone) return room;
    changed = true;
    return { ...room, zone: inferred };
  });
  if (!changed) return program;
  console.warn(
    `[Floor plan] The AI assigned every room to zone "${program.rooms[0].zone}"; reassigned zones from room names.`,
  );
  return { ...program, rooms };
}

export function parseMergedPlanWithEntranceFallback(
  text: string,
): { plan: SemanticFloorPlan; warnings: string[] } {
  const value = parseJson(text, "pasted floor plan");
  if (!isRecord(value) || !Array.isArray(value.rooms)) {
    return { plan: validateSemanticFloorPlan(value), warnings: [] };
  }
  const roomRecords = value.rooms.filter(isRecord);
  const roomIds = roomRecords
    .map((room) => room.id)
    .filter((id): id is string => typeof id === "string");
  if (typeof value.entrance_room === "string" && roomIds.includes(value.entrance_room)) {
    return { plan: validateSemanticFloorPlan(value), warnings: [] };
  }

  const preferredRoom =
    roomRecords.find((room) => room.zone === "front" && roomIsEntryLike(room)) ??
    roomRecords.find((room) => room.zone === "front") ??
    roomRecords.find(roomIsEntryLike) ??
    roomRecords[0];
  if (typeof preferredRoom?.id !== "string") {
    return { plan: validateSemanticFloorPlan(value), warnings: [] };
  }
  const warning =
    `Pasted JSON selected nonexistent entrance_room "${String(value.entrance_room)}"; ` +
    `using existing room "${preferredRoom.id}" instead.`;
  console.warn(`[Floor plan paste] ${warning}`);
  return {
    plan: validateSemanticFloorPlan({
      ...value,
      entrance_room: preferredRoom.id,
    }),
    warnings: [warning],
  };
}
