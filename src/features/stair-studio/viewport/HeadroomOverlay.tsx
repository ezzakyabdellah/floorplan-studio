import * as THREE from "three";
import { useMemo } from "react";
import { calculateHeadroomProfile, type Stair3DLayout } from "../../../domain/stairs/layout3d";
import { projectUnitsToFeet } from "../../../domain/stairs/units";
import { type ProjectState } from "../../../domain/stairs/types";
export function HeadroomOverlay({
  project,
  layout,
  visible,
}: {
  project: ProjectState;
  layout: Stair3DLayout;
  visible: boolean;
}) {
  const profile = useMemo(
    () => calculateHeadroomProfile(project, layout, 40),
    [project, layout],
  );
  if (!visible || project.projectType !== "staircase") return null;
  const planeY =
    profile.ceilingY ??
    projectUnitsToFeet(project.stairParams.headroomCeilingHeight, project.units);
  const width = Math.max(layout.bounds.maxX - layout.bounds.minX + 1.5, 3);
  const depth = Math.max(layout.bounds.maxZ - layout.bounds.minZ + 1.5, 3);
  const centerX = (layout.bounds.minX + layout.bounds.maxX) / 2;
  const centerZ = (layout.bounds.minZ + layout.bounds.maxZ) / 2;
  const dangerPoints = profile.samples
    .filter((sample) => sample.belowCode)
    .filter((_, index) => index % 2 === 0);
  return (
    <group>
      <mesh position={[centerX, planeY, centerZ]} receiveShadow>
        <boxGeometry args={[width, 0.1, depth]} />
        <meshStandardMaterial
          color="#67e8f9"
          transparent
          opacity={0.2}
          side={THREE.DoubleSide}
        />
      </mesh>
      {Array.from({ length: Math.max(2, Math.floor(width / 2)) }, (_, index) => {
        const x =
          centerX - width / 2 + (width * (index + 0.5)) / Math.max(2, Math.floor(width / 2));
        return (
          <mesh key={`joist-${index}`} position={[x, planeY - 0.1, centerZ]}>
            <boxGeometry args={[0.08, 0.15, depth]} />
            <meshStandardMaterial color="#64748b" />
          </mesh>
        );
      })}
      {dangerPoints.map((sample, index) => (
        <mesh
          key={`headroom-alert-${index}`}
          position={[sample.point.x, planeY - 0.18, sample.point.z]}
        >
          <boxGeometry args={[0.42, 0.2, Math.min(layout.width, 2.4)]} />
          <meshStandardMaterial color="#ef4444" emissive="#991b1b" emissiveIntensity={0.3} />
        </mesh>
      ))}
    </group>
  );
}
