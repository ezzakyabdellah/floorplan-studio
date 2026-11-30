import { type Beam3D, type Stair3DLayout } from "../../../domain/stairs/layout3d";
import { calculateBalusterSpacing } from "../../../domain/stairs/railing";
import { feetToProjectUnits, projectUnitsToFeet } from "../../../domain/stairs/units";
import { type ProjectState } from "../../../domain/stairs/types";
import { Beam, BeamInstances } from "./Beam";

export function FlightMesh({
  flight,
  project,
  showTreads,
  showStringers,
  showRailing,
}: {
  flight: Stair3DLayout["flights"][number];
  project: ProjectState;
  showTreads: boolean;
  showStringers: boolean;
  showRailing: boolean;
}) {
  const { stairParams } = project;
  const treadThickness = projectUnitsToFeet(stairParams.treadThickness, project.units);
  const balusterWidth = projectUnitsToFeet(stairParams.balusterThickness, project.units);
  const yaw = Math.atan2(-flight.direction.z, flight.direction.x);
  const stepRun = flight.run / Math.max(1, flight.treadCount);
  const stepRise = flight.rise / Math.max(1, flight.riserCount);
  const treads = Array.from({ length: flight.treadCount }, (_, index) => {
    const distance = (index + 0.5) * stepRun;
    return {
      x: flight.start.x + flight.direction.x * distance,
      y: flight.start.y + (index + 1) * stepRise - treadThickness / 2,
      z: flight.start.z + flight.direction.z * distance,
      key: index,
    };
  });
  const risers = Array.from({ length: flight.riserCount }, (_, index) => {
    const distance = Math.min(index, flight.treadCount) * stepRun;
    return {
      x: flight.start.x + flight.direction.x * distance,
      y: flight.start.y + (index + 0.5) * stepRise,
      z: flight.start.z + flight.direction.z * distance,
      key: index,
    };
  });
  const sideVector = { x: -flight.direction.z, z: flight.direction.x };
  const beamSets: Beam3D[] = [];
  const sideOffsets = [-flight.width / 2, flight.width / 2];
  for (const sideOffset of sideOffsets) {
    const start = {
      x: flight.start.x + sideVector.x * sideOffset,
      y: flight.start.y + 0.12,
      z: flight.start.z + sideVector.z * sideOffset,
    };
    const end = {
      x: flight.start.x + flight.direction.x * flight.run + sideVector.x * sideOffset,
      y: flight.start.y + flight.rise + 0.12,
      z: flight.start.z + flight.direction.z * flight.run + sideVector.z * sideOffset,
    };
    beamSets.push({ start, end, radius: 0.12, color: "#5b5144" });
  }

  const railHeight = 3;
  const railBeams: Beam3D[] = [];
  const balusterBeams: Beam3D[] = [];
  if (showRailing) {
    const railLength = Math.hypot(flight.run, flight.rise);
    const railLengthInProjectUnits = feetToProjectUnits(railLength, project.units);
    const spacing = calculateBalusterSpacing(
      Math.max(railLengthInProjectUnits, 0.0625),
      stairParams.balusterSpacingMax,
      stairParams.balusterThickness,
      project.units,
    );
    const gapFeet = projectUnitsToFeet(spacing.clearGapExact, project.units);
    const balusterWidthFeet = balusterWidth;
    for (const sideOffset of sideOffsets) {
      const railStart = {
        x: flight.start.x + sideVector.x * sideOffset,
        y: flight.start.y + railHeight,
        z: flight.start.z + sideVector.z * sideOffset,
      };
      const railEnd = {
        x: flight.start.x + flight.direction.x * flight.run + sideVector.x * sideOffset,
        y: flight.start.y + flight.rise + railHeight,
        z: flight.start.z + flight.direction.z * flight.run + sideVector.z * sideOffset,
      };
      railBeams.push({
        start: railStart,
        end: railEnd,
        radius: 0.075,
        color: "#7b4b2a",
      });
      const count = spacing.balusterCount;
      const spacingFeet = gapFeet + balusterWidthFeet;
      for (let index = 0; index < count; index += 1) {
        const distance =
          gapFeet + balusterWidthFeet / 2 + index * spacingFeet;
        const t = Math.max(0, Math.min(1, distance / Math.max(railLength, 0.001)));
        const step = Math.min(
          flight.riserCount,
          Math.floor(t * flight.treadCount) + 1,
        );
        const foot = {
          x: flight.start.x + flight.direction.x * t * flight.run + sideVector.x * sideOffset,
          y: flight.start.y + step * stepRise,
          z: flight.start.z + flight.direction.z * t * flight.run + sideVector.z * sideOffset,
        };
        const top = {
          x: railStart.x + (railEnd.x - railStart.x) * t,
          y: railStart.y + (railEnd.y - railStart.y) * t,
          z: railStart.z + (railEnd.z - railStart.z) * t,
        };
        if (top.y > foot.y) {
          balusterBeams.push({
            start: foot,
            end: top,
            radius: 0.025,
            color: "#0e7490",
          });
        }
      }
    }
  }

  return (
    <group>
      {showTreads
        ? (
          <group>
            {treads.map((tread) => (
              <mesh
                key={`${flight.id}-tread-${tread.key}`}
                position={[tread.x, tread.y, tread.z]}
                rotation={[0, yaw, 0]}
                castShadow
                receiveShadow
              >
                <boxGeometry
                  args={[
                    stepRun + projectUnitsToFeet(stairParams.nosing, project.units),
                    treadThickness,
                    flight.width,
                  ]}
                />
                <meshStandardMaterial color="#a4774b" roughness={0.84} />
              </mesh>
            ))}
            {risers.map((riser) => (
              <mesh
                key={`${flight.id}-riser-${riser.key}`}
                position={[riser.x, riser.y, riser.z]}
                rotation={[0, yaw, 0]}
                castShadow
              >
                <boxGeometry args={[0.06, stepRise, flight.width]} />
                <meshStandardMaterial color="#d1b28e" roughness={0.92} />
              </mesh>
            ))}
          </group>
        )
        : null}
      {showStringers ? beamSets.map((beam, index) => <Beam key={`${flight.id}-stringer-${index}`} beam={beam} />) : null}
      {railBeams.map((beam, index) => <Beam key={`${flight.id}-rail-${index}`} beam={beam} />)}
      <BeamInstances beams={balusterBeams} />
    </group>
  );
}
