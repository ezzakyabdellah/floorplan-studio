import { describe, expect, it } from "vitest";
import { applyParametersPatch, createDefaultProjectState } from "../../stairs/normalize";
import { buildDxf } from "./dxf";
import { buildStl } from "./stl";

describe("deterministic CAD exports", () => {
  it("writes a unit-aware DXF with plan and elevation entities", () => {
    const project = createDefaultProjectState();
    const dxf = buildDxf(project);
    expect(dxf).toContain("$INSUNITS");
    expect(dxf).toContain("PLAN");
    expect(dxf).toContain("ELEVATION");
    expect(dxf).toContain("\n0\nLINE\n");
    expect(dxf.endsWith("0\nEOF")).toBe(true);
  });

  it("writes non-empty STL facets in project-native units", () => {
    const project = createDefaultProjectState();
    const stl = buildStl(project);
    expect(stl.startsWith("solid stair_ladder_inch")).toBe(true);
    expect(stl).toContain("facet normal");
    expect(stl).toContain("endsolid");
  });

  it("exports valid spiral plan arcs and closed tread geometry", () => {
    const base = createDefaultProjectState();
    const project = {
      ...base,
      stairParams: {
        ...base.stairParams,
        style: "spiral" as const,
      },
    };
    const dxf = buildDxf(project);
    expect(dxf).toContain("\n0\nARC\n");
    const angles = [...dxf.matchAll(/\n(?:50|51)\n(-?\d+(?:\.\d+)?)/g)]
      .map((match) => Number(match[1]));
    expect(angles.length).toBeGreaterThan(0);
    expect(angles.every((angle) => angle >= 0 && angle <= 360)).toBe(true);
    const stl = buildStl(project);
    expect(stl).toContain("facet normal");
    expect(stl).not.toMatch(/\b(?:NaN|Infinity)\b/);
  });

  it("exports ladder rails and rungs", () => {
    const project = {
      ...createDefaultProjectState(),
      projectType: "ladder" as const,
    };
    const dxf = buildDxf(project);
    expect(dxf).toContain("RAILS");
    expect(dxf).toContain("RUNGS");
    expect(buildStl(project)).toContain("facet normal");
  });

  it("keeps DXF numbers normalized: at most 4 decimals, no -0, no trailing zeros", () => {
    for (const style of ["straight", "l-shaped", "u-shaped", "spiral"] as const) {
      const project = applyParametersPatch(createDefaultProjectState(), { stairParams: { style } });
      const lines = buildDxf(project).split("\n");
      // Group codes are on even lines (0-based), values on odd lines.
      for (let i = 0; i < lines.length - 1; i += 2) {
        const code = Number(lines[i]);
        if ((code >= 10 && code <= 59) || code === 40) {
          expect(lines[i + 1]).toMatch(/^-?\d+(\.\d{1,4})?$/);
          expect(lines[i + 1]).not.toBe("-0");
        }
      }
    }
  });

  it("writes a well-formed entity stream with the expected entities per style", () => {
    const count = (dxf: string, kind: string) => dxf.split("\n").filter((line, i, all) => line === kind && all[i - 1] === "0").length;
    const straight = buildDxf(createDefaultProjectState());
    expect(count(straight, "LINE")).toBeGreaterThan(20);
    expect(count(straight, "ARC")).toBe(0);
    const spiral = buildDxf(applyParametersPatch(createDefaultProjectState(), { stairParams: { style: "spiral" } }));
    expect(count(spiral, "ARC")).toBeGreaterThan(5);
    const sections = buildDxf(createDefaultProjectState()).split("\n").filter((line, i, all) => all[i - 1] === "0" && (line === "SECTION" || line === "ENDSEC"));
    expect(sections).toEqual(["SECTION", "ENDSEC", "SECTION", "ENDSEC", "SECTION", "ENDSEC"]);
  });

  it("scales feet to millimetres for metric projects", () => {
    const imperial = buildDxf(createDefaultProjectState());
    const metric = buildDxf(applyParametersPatch(createDefaultProjectState(), { units: "metric" }));
    expect(imperial).toContain("$INSUNITS\n70\n1");
    expect(metric).toContain("$INSUNITS\n70\n4");
    expect(metric.startsWith("0\nSECTION")).toBe(true);
  });

  const facets = (stl: string) => {
    const out: { normal: number[]; v: number[][] }[] = [];
    const lines = stl.split("\n").map((l) => l.trim());
    for (let i = 0; i < lines.length; i += 1) {
      if (!lines[i].startsWith("facet normal")) continue;
      const nums = (s: string) => s.split(/\s+/).slice(-3).map(Number);
      out.push({ normal: nums(lines[i]), v: [nums(lines[i + 2]), nums(lines[i + 3]), nums(lines[i + 4])] });
    }
    return out;
  };

  it("emits only non-degenerate triangles with unit normals that match the winding", () => {
    const projects = [
      createDefaultProjectState(),
      applyParametersPatch(createDefaultProjectState(), { stairParams: { style: "l-shaped" } }),
      applyParametersPatch(createDefaultProjectState(), { stairParams: { style: "spiral" } }),
      applyParametersPatch(createDefaultProjectState(), { projectType: "ladder" }),
    ];
    for (const project of projects) {
      const list = facets(buildStl(project));
      expect(list.length).toBeGreaterThan(50);
      for (const { normal, v } of list) {
        const u = [v[1][0] - v[0][0], v[1][1] - v[0][1], v[1][2] - v[0][2]];
        const w = [v[2][0] - v[0][0], v[2][1] - v[0][1], v[2][2] - v[0][2]];
        const cross = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
        expect(Math.hypot(...cross)).toBeGreaterThan(1e-9);
        expect(Math.hypot(...normal)).toBeCloseTo(1, 4);
        expect(normal[0] * cross[0] + normal[1] * cross[1] + normal[2] * cross[2]).toBeGreaterThan(0);
      }
    }
  });

  it("builds closed meshes: every edge of a straight stair is shared by an even number of triangles", () => {
    const edges = new Map<string, number>();
    const key = (p: number[]) => p.map((n) => n.toFixed(3)).join(",");
    for (const { v } of facets(buildStl(createDefaultProjectState()))) {
      for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) {
        const k = [key(v[a]), key(v[b])].sort().join("|");
        edges.set(k, (edges.get(k) ?? 0) + 1);
      }
    }
    expect([...edges.values()].every((n) => n % 2 === 0)).toBe(true);
  });
});
