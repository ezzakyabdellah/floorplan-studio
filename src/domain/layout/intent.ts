/**
 * Brief intent: what the user's text asked for, as checkable data.
 *
 * Conventions (borrowed from ArchLang's intent schema):
 * - assert a room count only when the brief states one ("2 bedrooms"), never from vague wording;
 * - "about/around/~N m²" is a ±10% band, "at least N m²" sets a minimum only, a bare "N m²" is ±10%;
 * - qualitative words ("spacious", "compact") assert nothing.
 * - room counts and the total area GATE (a miss is a real failure); the rest is advisory.
 */

export type AreaBand = { min?: number; max?: number };

export type BriefIntent = {
  bedrooms?: number;
  bathrooms?: number;
  /** Total floor area in m². */
  totalAreaM2?: AreaBand;
};

export type IntentFinding = {
  code: "intent-bedroom-count" | "intent-bathroom-count" | "intent-total-area";
  severity: "gate" | "advisory";
  message: string;
};

const NUMBER_WORDS: Record<string, number> = { a: 1, one: 1, single: 1, two: 2, double: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };
const COUNT = "(\\d{1,2}|a|one|single|two|double|three|four|five|six|seven|eight)";
const BAND = 0.1;
const SQFT_TO_M2 = 0.09290304;

const toCount = (token: string): number => (/^\d+$/.test(token) ? Number(token) : (NUMBER_WORDS[token.toLowerCase()] ?? 0));

function countOf(text: string, noun: string): number | undefined {
  // "2 bedrooms", "two-bedroom flat", "3 bed", but not "2 m² bedroom".
  const match = new RegExp(`\\b${COUNT}[\\s-]+${noun}s?\\b`, "i").exec(text);
  if (!match) return undefined;
  const value = toCount(match[1]);
  return value > 0 ? value : undefined;
}

const UNIT = "(m²|m2|sqm|sq\\.?\\s?m|square\\s+met(?:er|re)s?|sq\\.?\\s?ft|sqft|square\\s+feet|ft²)";
const WHOLE = "(?:flat|apartment|house|home|unit|plan|studio|bungalow|cabin|villa|total|overall|gross)";

function areaBand(text: string): AreaBand | undefined {
  const number = "(\\d{2,4}(?:\\.\\d+)?)";
  const lead = "(at\\s+least|minimum(?:\\s+of)?|min\\.?|over|about|around|approx(?:imately|\\.)?|roughly|~)?\\s*";
  // "about 75 m² flat", "75 m² total", "a flat of about 75 m²", "total of 75 m²"
  const patterns = [
    new RegExp(`${lead}${number}\\s*${UNIT}\\s*(?:in\\s+total\\s*)?${WHOLE}\\b`, "i"),
    new RegExp(`\\b${WHOLE}\\b[^.;\\d]{0,25}?${lead}${number}\\s*${UNIT}`, "i"),
    new RegExp(`${lead}${number}\\s*${UNIT}\\s+(?:in\\s+)?total\\b`, "i"),
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    if (!match) continue;
    const qualifier = (match[1] ?? "").toLowerCase();
    const unit = match[3].toLowerCase();
    const raw = Number(match[2]);
    const value = /ft|feet/.test(unit) ? raw * SQFT_TO_M2 : raw;
    if (/least|minimum|min|over/.test(qualifier)) return { min: value };
    return { min: value * (1 - BAND), max: value * (1 + BAND) };
  }
  return undefined;
}

export function extractIntent(brief: string): BriefIntent {
  const text = brief.replace(/\s+/g, " ");
  const intent: BriefIntent = {};
  const bedrooms = countOf(text, "bed(?:room)?");
  const bathrooms = countOf(text, "bath(?:room)?");
  const area = areaBand(text);
  if (bedrooms !== undefined) intent.bedrooms = bedrooms;
  if (bathrooms !== undefined) intent.bathrooms = bathrooms;
  if (area) intent.totalAreaM2 = area;
  return intent;
}

type ProgramLike = { rooms: Array<{ type: string; area_m2: number }> };

const isBedroom = (type: string) => /bed/i.test(type) && !/bath/i.test(type);
const isBathroom = (type: string) => /bath|toilet|wc|shower/i.test(type);

export function checkIntent(intent: BriefIntent, program: ProgramLike): IntentFinding[] {
  const findings: IntentFinding[] = [];
  const bedrooms = program.rooms.filter((room) => isBedroom(room.type)).length;
  const bathrooms = program.rooms.filter((room) => isBathroom(room.type)).length;

  if (intent.bedrooms !== undefined && bedrooms !== intent.bedrooms) {
    findings.push({
      code: "intent-bedroom-count",
      severity: "gate",
      message: `The brief asks for ${intent.bedrooms} bedroom${intent.bedrooms === 1 ? "" : "s"} but the program has ${bedrooms}. Use exactly ${intent.bedrooms} room(s) with type "bedroom".`,
    });
  }
  if (intent.bathrooms !== undefined && bathrooms !== intent.bathrooms) {
    findings.push({
      code: "intent-bathroom-count",
      severity: "gate",
      message: `The brief asks for ${intent.bathrooms} bathroom${intent.bathrooms === 1 ? "" : "s"} but the program has ${bathrooms}. Use exactly ${intent.bathrooms} room(s) with type "bathroom".`,
    });
  }
  if (intent.totalAreaM2) {
    const total = program.rooms.reduce((sum, room) => sum + room.area_m2, 0);
    const { min, max } = intent.totalAreaM2;
    if ((min !== undefined && total < min) || (max !== undefined && total > max)) {
      const wanted = [min !== undefined ? `at least ${min.toFixed(0)}` : "", max !== undefined ? `at most ${max.toFixed(0)}` : ""].filter(Boolean).join(" and ");
      findings.push({
        code: "intent-total-area",
        severity: "gate",
        message: `The room areas add up to ${total.toFixed(1)} m² but the brief implies ${wanted} m². Adjust area_m2 values so the total fits.`,
      });
    }
  }
  return findings;
}

/** Joins gating findings into one validation error message, or returns null when the program conforms. */
export function gateMessage(findings: IntentFinding[]): string | null {
  const gates = findings.filter((finding) => finding.severity === "gate");
  return gates.length === 0 ? null : gates.map((finding) => finding.message).join(" ");
}
