import * as THREE from "three";
import { useMemo } from "react";
import { buildSpiralStringerPath, spiralPlanPoint, type Point3, type Stair3DLayout } from "../../../domain/stairs/layout3d";
import { type ProjectState } from "../../../domain/stairs/types";
import { BeamInstances } from "./Beam";
import { walkPointAt } from "./cameras";

export function SpiralTread({
  tread,
  thickness,
}: {
  tread: Stair3DLayout["spiralTreads"][number];
  thickness: number;
}) {
  const shape = useMemo(() => {
    const result = new THREE.Shape();
    const segments = 10;
    for (let index = 0; index <= segments; index += 1) {
      const angle =
        tread.startAngle +
        ((tread.endAngle - tread.startAngle) * index) / segments;
      const point = spiralPlanPoint(tread.outerRadius, angle);
      if (index === 0) result.moveTo(point.x, point.z);
      else result.lineTo(point.x, point.z);
    }
    for (let index = segments; index >= 0; index -= 1) {
      const angle =
        tread.startAngle +
        ((tread.endAngle - tread.startAngle) * index) / segments;
      const point = spiralPlanPoint(tread.innerRadius, angle);
      result.lineTo(point.x, point.z);
    }
    result.closePath();
    return result;
  }, [tread]);
  return (
    <mesh
      position={[0, tread.elevation, 0]}
      rotation={[Math.PI / 2, 0, 0]}
      castShadow
      receiveShadow
    >
      <extrudeGeometry args={[shape, { depth: thickness, bevelEnabled: false, steps: 1 }]} />
      <meshStandardMaterial
        color="#a4774b"
        roughness={0.84}
        side={THREE.DoubleSide}
      />
    </mesh>
  );
}

export function SpiralRiser({ tread }: { tread: Stair3DLayout["spiralTreads"][number] }) {
  const geometry = useMemo(() => {
    const innerStart = spiralPlanPoint(tread.innerRadius, tread.startAngle);
    const outerStart = spiralPlanPoint(tread.outerRadius, tread.startAngle);
    const vertices = [
      innerStart.x,
      tread.lowerElevation,
      innerStart.z,
      outerStart.x,
      tread.lowerElevation,
      outerStart.z,
      outerStart.x,
      tread.elevation,
      outerStart.z,
      innerStart.x,
      tread.elevation,
      innerStart.z,
    ];
    const result = new THREE.BufferGeometry();
    result.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(vertices, 3),
    );
    result.setIndex([0, 1, 2, 0, 2, 3]);
    result.computeVertexNormals();
    return result;
  }, [tread]);
  return (
    <mesh geometry={geometry} castShadow>
      <meshStandardMaterial
        color="#d1b28e"
        roughness={0.9}
        side={THREE.DoubleSide}
      />
    </mesh>
  );
}

export function CurveRail({
  points,
  color = "#7b4b2a",
  radius = 0.07,
}: {
  points: Point3[];
  color?: string;
  radius?: number;
}) {
  const geometry = useMemo(() => {
    const curve = new THREE.CatmullRomCurve3(
      points.map((point) => new THREE.Vector3(point.x, point.y, point.z)),
    );
    return new THREE.TubeGeometry(curve, Math.max(points.length * 3, 32), radius, 8, false);
  }, [points, radius]);
  return (
    <mesh geometry={geometry} castShadow>
      <meshStandardMaterial color={color} roughness={0.65} />
    </mesh>
  );
}

export function SpiralStringers({ layout }: { layout: Stair3DLayout }) {
  const stringerPaths = useMemo(
    () =>
      [-layout.width / 2, layout.width / 2].map((offset) =>
        buildSpiralStringerPath(layout, offset),
      ),
    [layout],
  );
  return (
    <group>
      {stringerPaths.map((points, index) => (
        <CurveRail
          key={`spiral-stringer-${index}`}
          points={points}
          color="#514235"
          radius={0.12}
        />
      ))}
    </group>
  );
}

export function SpiralRailing({
  layout,
  project,
}: {
  layout: Stair3DLayout;
  project: ProjectState;
}) {
  const halfWidth = layout.width / 2;
  const railHeight = 3;
  const railPaths = useMemo(
    () =>
      [-1, 1].map((side) =>
        layout.walkPath.map((point) => {
          const radial = Math.hypot(point.x, point.z) || 1;
          const scale = (radial + side * halfWidth) / radial;
          return {
            x: point.x * scale,
            y: point.y + railHeight,
            z: point.z * scale,
          };
        }),
      ),
    [halfWidth, layout.walkPath],
  );
  const balusters = useMemo(() => {
    const run = project.calculatedMetrics.balusterRailRun;
    const count = project.calculatedMetrics.balusterCount;
    if (count <= 0 || run <= 0) return [];
    const thickness = project.stairParams.balusterThickness;
    const gap = Math.max(
      0,
      (run - count * thickness) / (count + 1),
    );
    const drawCount = Math.min(count, 120);
    return [-1, 1].flatMap((side) =>
      Array.from({ length: drawCount }, (_, index) => {
        const actualIndex =
          count <= drawCount
            ? index
            : Math.round((index * (count - 1)) / Math.max(1, drawCount - 1));
        const distance =
          gap + thickness / 2 + actualIndex * (gap + thickness);
        const t = Math.max(0, Math.min(1, distance / run));
        const center = walkPointAt(layout.walkPath, t);
        const radial = Math.hypot(center.x, center.z) || 1;
        const scale = (radial + side * halfWidth) / radial;
        const foot = {
          x: center.x * scale,
          y: center.y,
          z: center.z * scale,
        };
        return {
          start: foot,
          end: { ...foot, y: foot.y + railHeight },
        };
      }),
    );
  }, [
    halfWidth,
    layout.walkPath,
    project.calculatedMetrics.balusterCount,
    project.calculatedMetrics.balusterRailRun,
    project.stairParams.balusterThickness,
  ]);
  return (
    <group>
      {railPaths.map((points, index) => (
        <CurveRail
          key={`spiral-rail-${index}`}
          points={points}
          color="#245b78"
        />
      ))}
      <BeamInstances beams={balusters.map((beam) => ({ ...beam, radius: 0.025, color: "#0e7490" }))} />
    </group>
  );
}
