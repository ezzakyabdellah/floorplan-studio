import { describe, expect, it } from "vitest";
import { dropFailingOpenings, fixRoomClauseOrder, stripSlashComments } from "./heal";

const source = ["plan \"x\" {", "  room id=a at (0,0) size 3000x3000", "  door between a and b at center width 800", "  window on a.top width 1000", "}"].join("\n");

describe("dropFailingOpenings", () => {
  it("removes only the opening lines the compiler refused and reports them", () => {
    const result = dropFailingOpenings(source, [
      { line: 3, message: 'Door "door_1" cannot stand between "a" and "b": the two rooms share no edge' },
      { line: 4, message: 'Window "window_1" needs an exterior wall on `on a.top`, but none stands there' },
    ])!;
    expect(result.source).toBe(["plan \"x\" {", "  room id=a at (0,0) size 3000x3000", "}"].join("\n"));
    expect(result.notes).toHaveLength(2);
    expect(result.notes[0]).toContain("Removed `door between a and b at center width 800`");
  });

  it("refuses when the rooms or syntax are wrong, so the model fixes the cause", () => {
    expect(dropFailingOpenings(source, [{ line: 2, message: '`walls from rooms` cannot derive walls between rooms that overlap: "a" overlaps "b"' }, { line: 3, message: 'Door "door_1" has no wall to stand in' }])).toBeNull();
    expect(dropFailingOpenings(source, [{ line: 3, message: 'Unexpected character "~"' }])).toBeNull();
  });

  it("refuses an error it cannot place on an opening line", () => {
    expect(dropFailingOpenings(source, [{ line: 2, message: 'Door "d" cannot stand between "a" and "b": the two rooms share no edge' }])).toBeNull();
    expect(dropFailingOpenings(source, [{ message: 'Door "d" cannot stand between "a" and "b": the two rooms share no edge' }])).toBeNull();
    expect(dropFailingOpenings(source, [])).toBeNull();
  });
});

describe("stripSlashComments", () => {
  it("removes // comments, including ones with characters the lexer rejects", () => {
    expect(stripSlashComments("room a // ~70 m² total\n  window x // note")).toBe("room a\n  window x");
  });

  it("leaves # comments and ordinary lines alone", () => {
    expect(stripSlashComments("# keep\nroom a")).toBe("# keep\nroom a");
  });
});

describe("fixRoomClauseOrder", () => {
  const fix = (line: string) => fixRoomClauseOrder(`plan "x" {\n${line}\n}`).source.split("\n")[1];

  it("moves align and gap in front of size", () => {
    expect(fix("  room id=living below entry size 5000x4000 align top uses living")).toBe("  room id=living below entry align top size 5000x4000 uses living");
    expect(fix("  room id=b right-of a size 3000x3000 align bottom gap 200")).toBe("  room id=b right-of a align bottom gap 200 size 3000x3000");
  });

  it("moves uses behind size", () => {
    expect(fix("  room id=a uses living at (0,0) size 4000x4000")).toBe("  room id=a at (0,0) size 4000x4000 uses living");
  });

  it("leaves correctly ordered rooms and other statements alone", () => {
    const ok = "  room id=a right-of b align top size 3000x3000 uses kitchen";
    expect(fix(ok)).toBe(ok);
    expect(fix("  door between a and b at center width 800")).toBe("  door between a and b at center width 800");
  });

  it("reports how many lines it changed", () => {
    const result = fixRoomClauseOrder('room id=a size 1000x1000 align top\nroom id=b at (0,0) size 1000x1000');
    expect(result.changed).toBe(1);
  });
});
