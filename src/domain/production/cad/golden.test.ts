import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { applyParametersPatch, createDefaultProjectState } from "../../stairs/normalize";
import type { ProjectState, StairStyle } from "../../stairs/types";
import { buildDxf } from "./dxf";
import { buildStl } from "./stl";

/**
 * Golden tests: exports are pure, so the same project must always produce the same bytes.
 * A snapshot change here means the CAD output changed; review it before updating.
 */

const fingerprint = (text: string) => ({
  lines: text.split("\n").length,
  sha256: createHash("sha256").update(text).digest("hex").slice(0, 16),
});

const projects: Array<[string, () => ProjectState]> = [
  ["default staircase", () => createDefaultProjectState()],
  ["default staircase, metric", () => createDefaultProjectState("metric")],
  ...(["straight", "l-shaped", "u-shaped", "spiral"] as StairStyle[]).map(
    (style): [string, () => ProjectState] => [`${style} stair`, () => applyParametersPatch(createDefaultProjectState(), { stairParams: { style } })],
  ),
  ["ladder", () => ({ ...createDefaultProjectState(), projectType: "ladder" as const })],
];

describe.each(projects)("CAD export golden: %s", (_name, make) => {
  it("DXF is deterministic and unchanged", () => {
    const first = buildDxf(make());
    expect(buildDxf(make())).toBe(first);
    expect(fingerprint(first)).toMatchSnapshot();
  });

  it("STL is deterministic and unchanged", () => {
    const first = buildStl(make());
    expect(buildStl(make())).toBe(first);
    expect(fingerprint(first)).toMatchSnapshot();
  });
});
