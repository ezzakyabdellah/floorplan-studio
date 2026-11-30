import { useMemo } from "react";
import { buildLadder3DLayout } from "../../../domain/stairs/layout3d";
import { type ProjectState } from "../../../domain/stairs/types";
import { Beam, BeamInstances } from "./Beam";

export function LadderMesh({
  project,
  showRailing,
}: {
  project: ProjectState;
  showRailing: boolean;
}) {
  const layout = useMemo(() => buildLadder3DLayout(project), [project]);
  const wallHeight = layout.workingHeight + layout.roofExtension + 1;
  return (
    <group>
      <mesh position={[0.12, wallHeight / 2, 0]} receiveShadow>
        <boxGeometry args={[0.24, wallHeight, 3.4]} />
        <meshStandardMaterial
          color="#94a3b8"
          transparent
          opacity={0.24}
          roughness={0.95}
        />
      </mesh>
      {layout.rails.map((beam, index) => (
        <Beam key={`ladder-rail-${index}`} beam={beam} />
      ))}
      {showRailing ? <BeamInstances beams={layout.rungs} /> : null}
      <mesh position={[0, -0.12, 0]} receiveShadow>
        <boxGeometry args={[layout.baseSetback + 4, 0.24, 4]} />
        <meshStandardMaterial color="#b6a38d" roughness={0.96} />
      </mesh>
    </group>
  );
}
