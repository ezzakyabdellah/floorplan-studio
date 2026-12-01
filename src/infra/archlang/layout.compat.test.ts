import { describe, expect, it } from "vitest";
import { resolveLayout } from "../../domain/archlang/layout";
import { ARCHLANG_EXAMPLE } from "../../domain/archlang/prompts";
import { compileArch } from "./compiler";

// The layout report is advice built from our own resolver, so it must agree with the real compiler.
describe("resolveLayout agrees with the ArchLang compiler", () => {
  const sources: Array<[string, string]> = [
    ["the prompt example", ARCHLANG_EXAMPLE],
    ["off-grid sizes snapped to the grid", 'plan "x" {\n  units mm\n  grid 100\n  room id=a at (0,0) size 3333x3000 uses living\n  room id=b right-of a size 3334x3000 uses kitchen\n  walls from rooms exterior 200 partition 100\n  door on a.left at center width 900 swing into a\n}'],
    ["align and gap", 'plan "x" {\n  units mm\n  grid 100\n  room id=a at (0,0) size 4000x4000 uses living\n  room id=b right-of a align bottom size 2000x1500 uses kitchen\n  room id=c below a align right size 1500x1500 uses bath\n  walls from rooms exterior 200 partition 100\n  door on a.left at center width 900 swing into a\n}'],
  ];

  it.each(sources)("%s", async (_name, source) => {
    const compiled = await compileArch(source);
    if (!compiled.ok) throw new Error(`fixture must compile: ${compiled.errors[0]?.message}`);
    const mine = resolveLayout(source).rooms;
    expect(mine).toHaveLength(compiled.compiled.rooms.length);
    for (const theirs of compiled.compiled.rooms) {
      expect(mine.find((r) => r.id === theirs.id)).toEqual({ id: theirs.id, x: theirs.x, y: theirs.y, w: theirs.width, h: theirs.height });
    }
  });
});
