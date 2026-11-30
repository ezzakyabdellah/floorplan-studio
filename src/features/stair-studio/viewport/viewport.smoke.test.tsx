import ReactThreeTestRenderer from "@react-three/test-renderer";
import { describe, expect, it } from "vitest";
import { buildLadder3DLayout, buildStair3DLayout, type Beam3D } from "../../../domain/stairs/layout3d";
import { applyParametersPatch, createDefaultProjectState } from "../../../domain/stairs/normalize";
import { BeamInstances } from "./Beam";
import { beamTransform } from "./beamMath";
import { CAMERA_PRESETS, cameraPreset, type ModelBounds } from "./cameraPresets";
import { FlightMesh } from "./FlightMesh";
import { HeadroomOverlay } from "./HeadroomOverlay";
import { LadderMesh } from "./LadderMesh";
import { SpiralRailing } from "./SpiralMesh";

const beam = (sx: number, sy: number, sz: number, ex: number, ey: number, ez: number, radius = 0.05): Beam3D => ({
  start: { x: sx, y: sy, z: sz },
  end: { x: ex, y: ey, z: ez },
  radius,
  color: "#0e7490",
});

describe("beam math", () => {
  it("centres a vertical beam between its ends with no rotation", () => {
    const t = beamTransform(beam(1, 0, 2, 1, 3, 2));
    expect(t.position).toEqual([1, 1.5, 2]);
    expect(t.length).toBe(3);
    expect(t.quaternion.w).toBeCloseTo(1);
  });

  it("rotates +Y onto a horizontal direction", () => {
    const t = beamTransform(beam(0, 0, 0, 4, 0, 0));
    expect(t.length).toBe(4);
    expect(t.position).toEqual([2, 0, 0]);
    // Rotating (0,1,0) by the quaternion must give (±1,0,0).
    const v = { x: 0, y: 1, z: 0 };
    const q = t.quaternion;
    const ix = q.w * v.x + q.y * v.z - q.z * v.y;
    const iy = q.w * v.y + q.z * v.x - q.x * v.z;
    const iz = q.w * v.z + q.x * v.y - q.y * v.x;
    const iw = -q.x * v.x - q.y * v.y - q.z * v.z;
    const rx = ix * q.w + iw * -q.x + iy * -q.z - iz * -q.y;
    const ry = iy * q.w + iw * -q.y + iz * -q.x - ix * -q.z;
    expect(Math.abs(rx)).toBeCloseTo(1);
    expect(ry).toBeCloseTo(0);
  });

  it("a zero-length beam has zero length and no NaNs", () => {
    const t = beamTransform(beam(1, 1, 1, 1, 1, 1));
    expect(t.length).toBe(0);
    expect(Number.isNaN(t.quaternion.w)).toBe(false);
  });
});

describe("camera presets", () => {
  const bounds: ModelBounds = { minX: 0, maxX: 12, minZ: -2, maxZ: 2, maxY: 17, centerX: 6, centerZ: 0 };

  it("iso reproduces the legacy framing", () => {
    expect(cameraPreset(bounds, "iso")).toEqual({
      position: [6 + 12 * 1.25, 17 * 1.35, 12 * 1.55],
      target: [6, 17 * 0.4, 0],
    });
    expect(cameraPreset(bounds)).toEqual(cameraPreset(bounds, "iso"));
  });

  it("front looks along -z, side along -x, top from above", () => {
    const front = cameraPreset(bounds, "front");
    expect(front.position[2]).toBeGreaterThan(front.target[2]);
    expect(front.position[0]).toBe(6);
    const side = cameraPreset(bounds, "side");
    expect(side.position[0]).toBeGreaterThan(side.target[0]);
    expect(side.position[2]).toBe(0);
    const top = cameraPreset(bounds, "top");
    expect(top.position[1]).toBeGreaterThan(top.position[0]);
    expect(top.target[1]).toBe(0);
    expect(top.position[2]).not.toBe(top.target[2]); // never exactly vertical
  });

  it("every preset is finite, even for a tiny model", () => {
    const tiny: ModelBounds = { minX: 0, maxX: 0.1, minZ: 0, maxZ: 0.1, maxY: 0, centerX: 0.05, centerZ: 0.05 };
    for (const { id } of CAMERA_PRESETS) {
      const pose = cameraPreset(tiny, id);
      expect([...pose.position, ...pose.target].every(Number.isFinite)).toBe(true);
    }
  });
});

type Found = { instance: unknown };
const isInstanced = (m: Found) => Boolean((m.instance as { isInstancedMesh?: boolean }).isInstancedMesh);
/** The test renderer reports InstancedMesh as type "Mesh", so tell them apart by flag. */
const split = (meshes: Found[]) => ({ plain: meshes.filter((m) => !isInstanced(m)), instanced: meshes.filter(isInstanced) });

describe("viewport meshes render without WebGL", () => {
  /** Counts plain meshes ("Mesh") or instanced meshes ("InstancedMesh") in a rendered node. */
  const meshCount = async (node: React.ReactElement, type: "Mesh" | "InstancedMesh") => {
    const renderer = await ReactThreeTestRenderer.create(node);
    const { plain, instanced } = split(renderer.scene.findAllByType("Mesh"));
    await renderer.unmount();
    return type === "Mesh" ? plain.length : instanced.length;
  };

  it("BeamInstances draws any number of beams as one instanced mesh", async () => {
    const many = Array.from({ length: 300 }, (_, i) => beam(i, 0, 0, i, 3, 0));
    const renderer = await ReactThreeTestRenderer.create(<BeamInstances beams={many} />);
    const { plain, instanced } = split(renderer.scene.findAllByType("Mesh"));
    expect(instanced).toHaveLength(1);
    expect((instanced[0].instance as { count: number }).count).toBe(300);
    expect(plain).toHaveLength(0);
    await renderer.unmount();
    expect(await meshCount(<BeamInstances beams={[]} />, "InstancedMesh")).toBe(0);
  });

  it("a straight flight has one tread and riser per step, two stringers, two rails, and instanced balusters", async () => {
    const project = createDefaultProjectState();
    const [flight] = buildStair3DLayout(project).flights;
    const node = <FlightMesh flight={flight} project={project} showTreads showStringers showRailing />;
    // treads + risers + 2 stringers + 2 rails
    expect(await meshCount(node, "Mesh")).toBe(flight.treadCount + flight.riserCount + 2 + 2);
    expect(await meshCount(node, "InstancedMesh")).toBe(1);
  });

  it("the visibility toggles remove treads, stringers and railing independently", async () => {
    const project = createDefaultProjectState();
    const [flight] = buildStair3DLayout(project).flights;
    const only = async (t: boolean, s: boolean, r: boolean) => meshCount(<FlightMesh flight={flight} project={project} showTreads={t} showStringers={s} showRailing={r} />, "Mesh");
    expect(await only(false, false, false)).toBe(0);
    expect(await only(true, false, false)).toBe(flight.treadCount + flight.riserCount);
    expect(await only(false, true, false)).toBe(2);
    expect(await only(false, false, true)).toBe(2);
  });

  it("a four-turn spiral keeps balusters to a single instanced mesh capped at 120 per side", async () => {
    const project = applyParametersPatch(createDefaultProjectState(), { stairParams: { style: "spiral", spiralTurns: 4, spiralRadius: 60 } });
    expect(project.calculatedMetrics.balusterCount).toBeGreaterThan(120); // genuinely large
    const layout = buildStair3DLayout(project);
    const renderer = await ReactThreeTestRenderer.create(<SpiralRailing layout={layout} project={project} />);
    const { plain, instanced } = split(renderer.scene.findAllByType("Mesh"));
    expect(instanced).toHaveLength(1);
    expect((instanced[0].instance as { count: number }).count).toBe(240);
    expect(plain).toHaveLength(2); // the two handrail tubes
    await renderer.unmount();
  });

  it("the ladder draws its rails plus instanced rungs; rungs hide with the rails toggle", async () => {
    const project = applyParametersPatch(createDefaultProjectState(), { projectType: "ladder" });
    const layout = buildLadder3DLayout(project);
    const withRungs = <LadderMesh project={project} showRailing />;
    expect(await meshCount(withRungs, "InstancedMesh")).toBe(1);
    const base = layout.rails.length + 2; // rails + wall + ground
    expect(await meshCount(withRungs, "Mesh")).toBe(base);
    expect(await meshCount(<LadderMesh project={project} showRailing={false} />, "InstancedMesh")).toBe(0);
  });

  it("the headroom overlay shows only when asked and only for staircases", async () => {
    const project = createDefaultProjectState();
    const layout = buildStair3DLayout(project);
    expect(await meshCount(<HeadroomOverlay project={project} layout={layout} visible={false} />, "Mesh")).toBe(0);
    expect(await meshCount(<HeadroomOverlay project={project} layout={layout} visible />, "Mesh")).toBeGreaterThan(1);
    const ladder = applyParametersPatch(project, { projectType: "ladder" });
    expect(await meshCount(<HeadroomOverlay project={ladder} layout={layout} visible />, "Mesh")).toBe(0);
  });

  it("an unmeasured headroom draws the envelope at the ceiling height, with no red low-clearance markers", async () => {
    const project = applyParametersPatch(createDefaultProjectState(), { stairParams: { headroomClearance: null } });
    const layout = buildStair3DLayout(project);
    const renderer = await ReactThreeTestRenderer.create(<HeadroomOverlay project={project} layout={layout} visible />);
    const meshes = renderer.scene.findAllByType("Mesh");
    const alerts = meshes.filter((m) => (m.instance as unknown as { material: { color: { getHexString(): string } } }).material.color.getHexString() === "ef4444");
    expect(alerts).toHaveLength(0);
    await renderer.unmount();
  });
});
