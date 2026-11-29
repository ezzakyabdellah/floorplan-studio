import ReactThreeTestRenderer from "@react-three/test-renderer";
import { describe, expect, it, vi } from "vitest";
import { createDefaultScene } from "../../domain/floorplan/defaultScene";
import { ExtrudedWall } from "./ExtrudedWall";
import { ModelErrorBoundary } from "./FurnitureModel";
import { ProceduralFurniture } from "./ProceduralFurniture";
import { FURNITURE_KINDS } from "../../domain/floorplan/types";

vi.mock("@react-three/drei", () => ({
  Edges: () => null, // visual-only outline
  useGLTF: () => {
    throw new Error("glTF loading needs WebGL/network");
  },
}));

/** Renders into three's scene graph without WebGL, so it proves the components build valid scenes. */
describe("3D smoke tests", () => {
  it("extrudes every default wall with its door cut-out", async () => {
    const scene = createDefaultScene();
    const meshCounts: number[] = [];
    for (const wall of scene.walls) {
      const renderer = await ReactThreeTestRenderer.create(<ExtrudedWall wall={wall} openings={scene.openings} />);
      meshCounts.push(renderer.scene.findAllByType("Mesh").length);
      await renderer.unmount();
    }
    // wall-south has the door: two solid runs + lintel + door slab. The others are one solid run.
    expect(meshCounts).toEqual([1, 1, 4, 1]);
  });

  it("cuts a window with sill, header and glass", async () => {
    const wall = { id: "w", x1: 0, y1: 0, x2: 12, y2: 0, thickness: 0.5, height: 8 };
    const renderer = await ReactThreeTestRenderer.create(
      <ExtrudedWall wall={wall} openings={[{ id: "o", wallId: "w", type: "window", positionOnWall: 0.5, width: 4 }]} selected />,
    );
    // 2 solid + sill + header + glass pane
    expect(renderer.scene.findAllByType("Mesh")).toHaveLength(5);
  });

  it("skips degenerate walls", async () => {
    const renderer = await ReactThreeTestRenderer.create(<ExtrudedWall wall={{ id: "z", x1: 0, y1: 0, x2: 0.01, y2: 0, thickness: 0.5, height: 8 }} openings={[]} />);
    expect(renderer.scene.findAllByType("Mesh")).toHaveLength(0);
  });

  it("builds a procedural stand-in for every furniture kind", async () => {
    for (const kind of FURNITURE_KINDS) {
      const renderer = await ReactThreeTestRenderer.create(<ProceduralFurniture kind={kind} width={3} depth={2} height={2.5} />);
      expect(renderer.scene.findAllByType("Mesh").length, kind).toBeGreaterThan(0);
      await renderer.unmount();
    }
  });

  it("falls back instead of crashing when a model fails to load", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    function Broken(): never {
      throw new Error("glTF 404");
    }
    const renderer = await ReactThreeTestRenderer.create(
      <ModelErrorBoundary fallback={<mesh name="fallback" />}>
        <Broken />
      </ModelErrorBoundary>,
    );
    expect(renderer.scene.findAllByType("Mesh")).toHaveLength(1);
    expect(renderer.scene.findAllByType("Mesh")[0].instance.name).toBe("fallback");
    warn.mockRestore();
    error.mockRestore();
  });
});
