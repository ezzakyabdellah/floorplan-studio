import { Quaternion, Vector3 } from "three";
import type { Beam3D } from "../../../domain/stairs/layout3d";

export type BeamTransform = {
  position: [number, number, number];
  quaternion: Quaternion;
  length: number;
};

const UP = new Vector3(0, 1, 0);

/** A cylinder of `length` centred between the beam's endpoints, rotated from +Y onto its direction. */
export function beamTransform(beam: Beam3D): BeamTransform {
  const start = new Vector3(beam.start.x, beam.start.y, beam.start.z);
  const end = new Vector3(beam.end.x, beam.end.y, beam.end.z);
  const direction = end.clone().sub(start);
  const length = direction.length();
  const quaternion = length > 0 ? new Quaternion().setFromUnitVectors(UP, direction.normalize()) : new Quaternion();
  const center = start.add(end).multiplyScalar(0.5);
  return { position: [center.x, center.y, center.z], quaternion, length };
}
