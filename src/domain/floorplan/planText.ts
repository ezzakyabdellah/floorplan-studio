import { DomainError } from "../shared/errors";
import type { IdGenerator } from "../shared/ids";
import { sanitizeScene } from "./sceneFile";
import type { FloorPlanDoc } from "./types";

/**
 * Line-oriented text form of a scene: diffable in git and easy for an LLM to read or write.
 *
 *   floorplan v1 "Name"
 *   scale 1
 *   wall wall-north 0 0 20 0 t=0.5 h=8
 *   door opening-1 on wall-south at=0.32 w=3
 *   furniture {"id":"f1",...}
 *
 * Geometry is in feet, like the scene file. Parsing goes through `sanitizeScene`, so values are clamped
 * and bad rows are handled exactly as for a JSON import.
 */

const fail = (line: number, message: string) => new DomainError("VALIDATION", `Plan text line ${line}: ${message}`);

const needsQuote = (token: string) => token === "" || /[\s"]/.test(token);
const quote = (token: string) => (needsQuote(token) ? JSON.stringify(token) : token);
const num = (value: number) => String(Number(value.toFixed(4)));

export function serializePlanText(doc: FloorPlanDoc): string {
  const lines = [`floorplan v1 ${JSON.stringify(doc.name ?? "")}`, `scale ${num(doc.furnitureScaleFactor ?? 1)}`];
  for (const w of doc.walls) {
    lines.push(`wall ${quote(w.id)} ${num(w.x1)} ${num(w.y1)} ${num(w.x2)} ${num(w.y2)} t=${num(w.thickness)} h=${num(w.height)}`);
  }
  for (const o of doc.openings) {
    lines.push(`${o.type} ${quote(o.id)} on ${quote(o.wallId)} at=${num(o.positionOnWall)} w=${num(o.width)}`);
  }
  for (const f of doc.furniture ?? []) lines.push(`furniture ${JSON.stringify(f)}`);
  return `${lines.join("\n")}\n`;
}

function tokenize(text: string, lineNo: number): string[] {
  const tokens: string[] = [];
  let i = 0;
  while (i < text.length) {
    if (/\s/.test(text[i])) {
      i += 1;
    } else if (text[i] === '"') {
      let j = i + 1;
      while (j < text.length && (text[j] !== '"' || text[j - 1] === "\\")) j += 1;
      if (j >= text.length) throw fail(lineNo, "unterminated quoted string.");
      tokens.push(JSON.parse(text.slice(i, j + 1)) as string);
      i = j + 1;
    } else {
      let j = i;
      while (j < text.length && !/\s/.test(text[j])) j += 1;
      tokens.push(text.slice(i, j));
      i = j;
    }
  }
  return tokens;
}

function numberOf(token: string, lineNo: number, what: string): number {
  const value = Number(token);
  if (token === "" || !Number.isFinite(value)) throw fail(lineNo, `${what} must be a number, got "${token}".`);
  return value;
}

function options(tokens: string[], lineNo: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const token of tokens) {
    const eq = token.indexOf("=");
    if (eq <= 0) throw fail(lineNo, `expected key=value, got "${token}".`);
    out[token.slice(0, eq)] = numberOf(token.slice(eq + 1), lineNo, token.slice(0, eq));
  }
  return out;
}

export function parsePlanText(text: string, newId: IdGenerator): FloorPlanDoc {
  const walls: unknown[] = [];
  const openings: unknown[] = [];
  const furniture: unknown[] = [];
  let name: string | undefined;
  let scale = 1;
  let sawHeader = false;

  text.split(/\r?\n/).forEach((raw, index) => {
    const lineNo = index + 1;
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) return;

    if (line.startsWith("furniture ")) {
      try {
        furniture.push(JSON.parse(line.slice("furniture ".length)));
      } catch {
        throw fail(lineNo, "furniture needs a JSON object.");
      }
      return;
    }

    const [keyword, ...rest] = tokenize(line, lineNo);
    switch (keyword) {
      case "floorplan": {
        if (rest[0] !== "v1") throw fail(lineNo, `unsupported version "${rest[0] ?? ""}", expected v1.`);
        sawHeader = true;
        name = rest[1] || undefined;
        break;
      }
      case "scale":
        scale = numberOf(rest[0] ?? "", lineNo, "scale");
        break;
      case "wall": {
        if (rest.length < 5) throw fail(lineNo, "wall needs: id x1 y1 x2 y2 [t=] [h=].");
        const opts = options(rest.slice(5), lineNo);
        walls.push({
          id: rest[0],
          x1: numberOf(rest[1], lineNo, "x1"),
          y1: numberOf(rest[2], lineNo, "y1"),
          x2: numberOf(rest[3], lineNo, "x2"),
          y2: numberOf(rest[4], lineNo, "y2"),
          ...(opts.t !== undefined ? { thickness: opts.t } : {}),
          ...(opts.h !== undefined ? { height: opts.h } : {}),
        });
        break;
      }
      case "door":
      case "window": {
        if (rest.length < 3 || rest[1] !== "on") throw fail(lineNo, `${keyword} needs: id on wallId [at=] [w=].`);
        const opts = options(rest.slice(3), lineNo);
        openings.push({
          id: rest[0],
          wallId: rest[2],
          type: keyword,
          ...(opts.at !== undefined ? { positionOnWall: opts.at } : {}),
          ...(opts.w !== undefined ? { width: opts.w } : {}),
        });
        break;
      }
      default:
        throw fail(lineNo, `unknown keyword "${keyword}".`);
    }
  });

  if (!sawHeader) throw new DomainError("VALIDATION", 'Plan text must start with: floorplan v1 "Name".');
  return sanitizeScene({ version: 1, name, walls, openings, furniture, furnitureScaleFactor: scale }, newId);
}
