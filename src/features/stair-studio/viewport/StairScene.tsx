import { useMemo } from "react";
import { Grid, OrbitControls } from "@react-three/drei";
import { buildLadder3DLayout, buildStair3DLayout, type Stair3DLayout } from "../../../domain/stairs/layout3d";
import { projectUnitsToFeet } from "../../../domain/stairs/units";
import { type ProjectState } from "../../../domain/stairs/types";
import { FlightMesh } from "./FlightMesh";
import { HeadroomOverlay } from "./HeadroomOverlay";
import { LadderMesh } from "./LadderMesh";
import { SpiralRailing, SpiralRiser, SpiralStringers, SpiralTread } from "./SpiralMesh";
import { ViewCamera, WalkthroughCamera } from "./cameras";
import type { CameraPresetName, ModelBounds } from "./cameraPresets";

export type ViewMode = "orbit" | "walkthrough";

export function StaircaseModel({
  project,
  layout,
  showTreads,
  showStringers,
  showRailing,
}: {
  project: ProjectState;
  layout: Stair3DLayout;
  showTreads: boolean;
  showStringers: boolean;
  showRailing: boolean;
}) {
  const landingThickness = projectUnitsToFeet(
    project.stairParams.treadThickness,
    project.units,
  );
  const centerX = (layout.bounds.minX + layout.bounds.maxX) / 2;
  const centerZ = (layout.bounds.minZ + layout.bounds.maxZ) / 2;
  return (
    <group>
      {layout.flights.map((flight) => (
        <FlightMesh
          key={flight.id}
          flight={flight}
          project={project}
          showTreads={showTreads}
          showStringers={showStringers}
          showRailing={showRailing}
        />
      ))}
      {showTreads
        ? layout.landings.map((landing, index) => (
            <mesh
              key={`landing-${index}`}
              position={[
                landing.center.x,
                landing.center.y - landingThickness / 2,
                landing.center.z,
              ]}
              receiveShadow
              castShadow
            >
              <boxGeometry args={[landing.length, landingThickness, landing.width]} />
              <meshStandardMaterial color="#9b7149" roughness={0.86} />
            </mesh>
          ))
        : null}
      {showTreads
        ? layout.spiralTreads.map((tread, index) => (
            <group key={`spiral-step-${index}`}>
              <SpiralTread tread={tread} thickness={landingThickness} />
              <SpiralRiser tread={tread} />
            </group>
          ))
        : null}
      {showStringers && layout.style === "spiral" ? (
        <group>
          <mesh position={[0, layout.totalRise / 2, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.16, 0.16, layout.totalRise + 0.25, 24]} />
            <meshStandardMaterial color="#8f7761" />
          </mesh>
          <SpiralStringers layout={layout} />
        </group>
      ) : null}
      {showRailing && layout.style === "spiral" ? (
        <SpiralRailing layout={layout} project={project} />
      ) : null}
      <mesh position={[centerX, -0.12, centerZ]} receiveShadow>
        <boxGeometry
          args={[
            Math.max(layout.bounds.maxX - layout.bounds.minX + 2, 3),
            0.24,
            Math.max(layout.bounds.maxZ - layout.bounds.minZ + 2, 3),
          ]}
        />
        <meshStandardMaterial color="#b6a38d" roughness={0.96} />
      </mesh>
    </group>
  );
}

export function StairScene({
  project,
  mode,
  progress,
  showTreads,
  showStringers,
  showRailing,
  showHeadroom,
  preset,
  presetNonce,
}: {
  project: ProjectState;
  mode: ViewMode;
  progress: number;
  showTreads: boolean;
  showStringers: boolean;
  showRailing: boolean;
  showHeadroom: boolean;
  preset: CameraPresetName;
  presetNonce: number;
}) {
  const stairLayout = useMemo(
    () => buildStair3DLayout(project),
    [project],
  );
  const ladderLayout = useMemo(
    () => buildLadder3DLayout(project),
    [project],
  );
  const walkPath =
    project.projectType === "staircase"
      ? stairLayout.walkPath
      : ladderLayout.walkPath;
  const bounds = useMemo<ModelBounds>(
    () =>
      project.projectType === "staircase"
        ? {
            ...stairLayout.bounds,
            maxY: stairLayout.totalRise + 8,
            centerX:
              (stairLayout.bounds.minX + stairLayout.bounds.maxX) / 2,
            centerZ:
              (stairLayout.bounds.minZ + stairLayout.bounds.maxZ) / 2,
          }
        : {
            ...ladderLayout.bounds,
            maxY: ladderLayout.workingHeight + ladderLayout.roofExtension,
            centerX:
              (ladderLayout.bounds.minX + ladderLayout.bounds.maxX) / 2,
            centerZ: 0,
          },
    [ladderLayout, project.projectType, stairLayout],
  );
  const span = Math.max(
    bounds.maxX - bounds.minX,
    bounds.maxZ - bounds.minZ,
    4,
  );

  return (
    <>
      <color attach="background" args={["#dbe7ef"]} />
      <fog attach="fog" args={["#dbe7ef", span * 2.5, span * 6]} />
      <ambientLight intensity={0.72} />
      <hemisphereLight args={["#eff8ff", "#78614a", 1.1]} />
      <directionalLight
        position={[bounds.centerX - span, bounds.maxY + span, bounds.centerZ + span]}
        intensity={2}
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
      />
      <mesh
        position={[bounds.centerX, -0.16, bounds.centerZ]}
        receiveShadow
      >
        <boxGeometry args={[span * 2 + 5, 0.3, span * 2 + 5]} />
        <meshStandardMaterial color="#b9a993" roughness={0.95} />
      </mesh>
      <Grid
        position={[bounds.centerX, 0.01, bounds.centerZ]}
        args={[span * 2 + 8, span * 2 + 8]}
        cellSize={1}
        cellThickness={0.25}
        cellColor="#9a9a90"
        sectionSize={5}
        sectionThickness={0.65}
        sectionColor="#74756f"
        fadeDistance={span * 2.4}
        fadeStrength={1.2}
        infiniteGrid
      />
      {project.projectType === "staircase" ? (
        <>
          <StaircaseModel
            project={project}
            layout={stairLayout}
            showTreads={showTreads}
            showStringers={showStringers}
            showRailing={showRailing}
          />
          <HeadroomOverlay
            project={project}
            layout={stairLayout}
            visible={showHeadroom}
          />
        </>
      ) : (
        <LadderMesh project={project} showRailing={showRailing} />
      )}
      <ViewCamera bounds={bounds} preset={preset} nonce={presetNonce} />
      <WalkthroughCamera
        active={mode === "walkthrough"}
        progress={progress}
        path={walkPath}
      />
      <OrbitControls
        makeDefault
        enabled={mode === "orbit"}
        enableDamping
        dampingFactor={0.08}
        minDistance={2}
        maxDistance={Math.max(55, span * 5)}
        maxPolarAngle={Math.PI / 2 - 0.02}
        enablePan
      />
    </>
  );
}
