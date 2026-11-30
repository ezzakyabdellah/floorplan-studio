import { useLayoutEffect, useMemo, useRef } from "react";
import { Matrix4, Vector3, type InstancedMesh } from "three";
import type { Beam3D } from "../../../domain/stairs/layout3d";
import { beamTransform } from "./beamMath";

/** One cylinder between two points. Use for the few long members (stringers, rails). */
export function Beam({ beam }: { beam: Beam3D }) {
  const { position, quaternion, length } = useMemo(() => beamTransform(beam), [beam]);
  if (length <= 0) return null;
  return (
    <mesh position={position} quaternion={quaternion} castShadow receiveShadow>
      <cylinderGeometry args={[beam.radius, beam.radius, length, 8]} />
      <meshStandardMaterial color={beam.color} roughness={0.7} />
    </mesh>
  );
}

/**
 * Many identical-looking cylinders (balusters, rungs) as a single draw call, so a four-turn spiral
 * with hundreds of balusters stays interactive. Each beam keeps its own length and radius.
 */
export function BeamInstances({ beams, color }: { beams: Beam3D[]; color?: string }) {
  const ref = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const matrix = new Matrix4();
    beams.forEach((beam, index) => {
      const { position, quaternion, length } = beamTransform(beam);
      // A zero-length beam collapses to nothing instead of producing NaNs.
      matrix.compose(new Vector3(...position), quaternion, new Vector3(beam.radius, length, beam.radius));
      mesh.setMatrixAt(index, matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [beams]);

  if (beams.length === 0) return null;
  return (
    // `key` rebuilds the instance buffer when the count changes (it cannot be resized in place).
    <instancedMesh key={beams.length} ref={ref} args={[undefined, undefined, beams.length]} castShadow receiveShadow>
      <cylinderGeometry args={[1, 1, 1, 8]} />
      <meshStandardMaterial color={color ?? beams[0].color} roughness={0.7} />
    </instancedMesh>
  );
}
