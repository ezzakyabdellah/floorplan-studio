import { useEffect, useMemo, useRef } from "react";
import { Canvas, useThree } from "@react-three/fiber";
import { ContactShadows, Grid, OrbitControls } from "@react-three/drei";
import { Plane, Raycaster, Vector2, Vector3, type DirectionalLight } from "three";
import { Box, Eye, EyeOff, Move3D } from "lucide-react";
import { FURNITURE_CATALOG } from "../../domain/furniture/catalog";
import { getSceneBounds, type SceneBounds } from "../../domain/floorplan/geometry";
import { cameraFraming, fogRange, SCENE_PALETTES } from "../../domain/floorplan/sceneEnvironment";
import type { FurnitureKind, SceneEnvironment } from "../../domain/floorplan/types";
import { useFloorPlanStore } from "../../state/floorPlanStore";
import { useSettingsStore } from "../../state/settingsStore";
import { FURNITURE_DRAG_TYPE } from "../../shared/dnd";
import { cn } from "../../shared/ui/cn";
import { EnvironmentToggle } from "./EnvironmentToggle";
import { ExtrudedWall } from "./ExtrudedWall";
import { FurnitureModel } from "./FurnitureModel";

/** Refits only when `revision` changes (load/import/reset), never on ordinary edits. */
function CameraRig() {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as unknown as { target: Vector3; update: () => void } | null;
  const revision = useFloorPlanStore((s) => s.revision);

  useEffect(() => {
    const { position, target } = cameraFraming(getSceneBounds(useFloorPlanStore.getState().doc.walls));
    camera.position.set(...position);
    camera.lookAt(...target);
    if (controls) {
      controls.target.set(...target);
      controls.update();
    }
  }, [camera, controls, revision]);

  return null;
}

function Floor({ bounds, environment }: { bounds: SceneBounds; environment: SceneEnvironment }) {
  const palette = SCENE_PALETTES[environment];
  return (
    <group>
      <mesh position={[bounds.centerX, -0.08, bounds.centerY]} receiveShadow>
        <boxGeometry args={[bounds.width + 3, 0.16, bounds.height + 3]} />
        <meshStandardMaterial color={palette.floorBase} roughness={0.96} />
      </mesh>
      <mesh position={[bounds.centerX, -0.005, bounds.centerY]} receiveShadow>
        <boxGeometry args={[bounds.width, 0.01, bounds.height]} />
        <meshStandardMaterial color={palette.floorTop} roughness={0.94} />
      </mesh>
    </group>
  );
}

function SunRig({ bounds, environment }: { bounds: SceneBounds; environment: SceneEnvironment }) {
  const light = useRef<DirectionalLight>(null);
  const span = Math.max(bounds.width, bounds.height, 10);

  useEffect(() => {
    const directional = light.current;
    if (!directional) return;
    directional.target.position.set(bounds.centerX, 0, bounds.centerY);
    directional.target.updateMatrixWorld();
  }, [bounds.centerX, bounds.centerY]);

  const shadow = {
    "shadow-mapSize-width": 2048,
    "shadow-mapSize-height": 2048,
    "shadow-camera-near": 1,
    "shadow-camera-far": span * 3,
    "shadow-camera-left": -span * 0.8,
    "shadow-camera-right": span * 0.8,
    "shadow-camera-top": span * 0.8,
    "shadow-camera-bottom": -span * 0.8,
    "shadow-bias": -0.00035,
  };

  if (environment === "night") {
    return (
      <>
        <hemisphereLight args={["#22344f", "#04070d", 0.5]} />
        <ambientLight intensity={0.2} color="#7f9bd6" />
        <directionalLight ref={light} castShadow position={[bounds.centerX + span * 0.7, span * 1.35, bounds.centerY + span * 0.55]} intensity={0.85} color="#9cb8ff" {...shadow} />
        <pointLight position={[bounds.centerX, Math.max(4, span * 0.28), bounds.centerY]} intensity={Math.max(80, span * span * 0.8)} distance={span * 2.4} decay={2} color="#ffd7a1" />
        <pointLight position={[bounds.centerX - span * 0.28, Math.max(3, span * 0.18), bounds.centerY + span * 0.24]} intensity={Math.max(30, span * span * 0.3)} distance={span * 1.8} decay={2} color="#ffc17a" />
      </>
    );
  }

  return (
    <>
      <hemisphereLight args={["#f5faff", "#a38b6d", 1.15]} />
      <ambientLight intensity={0.42} color="#fff6e8" />
      <directionalLight ref={light} castShadow position={[bounds.centerX - span * 0.8, span * 1.5, bounds.centerY - span * 0.55]} intensity={2.8} color="#fff0cf" {...shadow} />
      <directionalLight position={[bounds.centerX + span * 0.55, span * 0.8, bounds.centerY + span * 0.7]} intensity={0.58} color="#c3dcff" />
    </>
  );
}

/** Dropping a palette item on the canvas places it on the floor plane under the cursor. */
function FurnitureDropTarget() {
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);

  useEffect(() => {
    const canvas = gl.domElement;
    const raycaster = new Raycaster();
    const pointer = new Vector2();
    const ground = new Plane(new Vector3(0, 1, 0), 0);
    const onDragOver = (e: DragEvent) => {
      if (!Array.from(e.dataTransfer?.types ?? []).includes(FURNITURE_DRAG_TYPE)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    };
    const onDrop = (e: DragEvent) => {
      const kind = e.dataTransfer?.getData(FURNITURE_DRAG_TYPE) ?? "";
      if (!FURNITURE_CATALOG.some((i) => i.kind === kind)) return;
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(pointer, camera);
      const point = raycaster.ray.intersectPlane(ground, new Vector3());
      if (!point) return;
      const store = useFloorPlanStore.getState();
      store.setShowFurniture(true);
      store.addFurniture(kind as FurnitureKind, point.x, point.z);
    };
    canvas.addEventListener("dragover", onDragOver);
    canvas.addEventListener("drop", onDrop);
    return () => {
      canvas.removeEventListener("dragover", onDragOver);
      canvas.removeEventListener("drop", onDrop);
    };
  }, [camera, gl]);

  return null;
}

function Scene() {
  const doc = useFloorPlanStore((s) => s.doc);
  const selection = useFloorPlanStore((s) => s.selection);
  const isFurnitureDragging = useFloorPlanStore((s) => s.isFurnitureDragging);
  const environment = useSettingsStore((s) => s.settings["floorplan.environment"]);
  const showFurniture = useSettingsStore((s) => s.settings["floorplan.showFurniture"]);
  const bounds = useMemo(() => getSceneBounds(doc.walls), [doc.walls]);
  const span = Math.max(bounds.width, bounds.height);
  const palette = SCENE_PALETTES[environment];
  const fog = fogRange(span, environment);

  return (
    <>
      <color attach="background" args={[palette.sky]} />
      <fog attach="fog" args={[palette.fog, fog.near, fog.far]} />
      <SunRig bounds={bounds} environment={environment} />
      <Floor bounds={bounds} environment={environment} />
      <ContactShadows
        position={[bounds.centerX, 0.012, bounds.centerY]}
        scale={[bounds.width, bounds.height]}
        opacity={palette.shadowOpacity}
        blur={2.4}
        far={Math.max(8, span * 0.18)}
        resolution={512}
        color={palette.shadow}
      />
      <Grid
        position={[bounds.centerX, 0.02, bounds.centerY]}
        args={[Math.max(120, bounds.width + 20), Math.max(120, bounds.height + 20)]}
        cellSize={1}
        cellThickness={0.22}
        cellColor={palette.gridCell}
        sectionSize={5}
        sectionThickness={0.5}
        sectionColor={palette.gridSection}
        fadeDistance={span * 1.6}
        fadeStrength={1.2}
        infiniteGrid
        followCamera={false}
      />

      {doc.walls.map((wall) => (
        <ExtrudedWall key={wall.id} wall={wall} openings={doc.openings} selected={selection?.kind === "wall" && selection.id === wall.id} />
      ))}
      {showFurniture
        ? (doc.furniture ?? []).map((item) => (
            <FurnitureModel key={item.id} furniture={item} selected={selection?.kind === "furniture" && selection.id === item.id} />
          ))
        : null}

      <CameraRig />
      <FurnitureDropTarget />
      <OrbitControls
        makeDefault
        enabled={!isFurnitureDragging}
        enableDamping
        dampingFactor={0.08}
        minDistance={7}
        maxDistance={95}
        maxPolarAngle={Math.PI / 2 - 0.02}
        enablePan
      />
    </>
  );
}

export function Scene3D() {
  const furniture = useFloorPlanStore((s) => s.doc.furniture ?? []);
  const clearSelection = useFloorPlanStore((s) => s.clearSelection);
  const toggleFurnitureVisibility = useFloorPlanStore((s) => s.toggleFurnitureVisibility);
  const showFurniture = useSettingsStore((s) => s.settings["floorplan.showFurniture"]);

  return (
    <div className="relative h-full w-full overflow-hidden">
      <Canvas
        shadows
        onPointerMissed={() => clearSelection()}
        dpr={[1, 2]}
        camera={{ position: [20, 16, 26], fov: 45, near: 0.1, far: 400 }}
        gl={{ antialias: true, alpha: false }}
        style={{ width: "100%", height: "100%" }}
      >
        <Scene />
      </Canvas>

      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-3 p-3">
        <div className="flex items-center gap-2 rounded-lg border border-line bg-panel/90 px-2.5 py-1.5 text-[10px] text-slate-300 shadow-lg shadow-black/30">
          <Box className="h-3.5 w-3.5 text-accent" />
          <span className="font-medium">3D View</span>
          <span className="h-3 w-px bg-line" />
          <span className="text-slate-500">Auto-extruded walls</span>
        </div>
        <div className="pointer-events-auto flex items-center gap-1.5 rounded-lg border border-line bg-panel/90 p-1 shadow-lg shadow-black/30">
          <span className="px-1.5 text-[10px] text-slate-500">
            {furniture.length === 0 ? "No furniture yet" : `${furniture.length} pieces${showFurniture ? "" : " · hidden"}`}
          </span>
          <button
            type="button"
            onClick={toggleFurnitureVisibility}
            className={cn("rounded-md p-1 transition hover:bg-white/10", showFurniture ? "text-slate-400 hover:text-slate-100" : "text-amber-200")}
            aria-pressed={showFurniture}
            aria-label={showFurniture ? "Hide furniture" : "Show furniture"}
            title={showFurniture ? "Hide furniture" : "Show furniture"}
          >
            {showFurniture ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
          </button>
          <span className="mx-0.5 h-4 w-px bg-line" />
          <EnvironmentToggle />
        </div>
      </div>

      <div className="pointer-events-none absolute bottom-3 left-3 flex items-center gap-2 rounded-lg border border-line bg-panel/90 px-2.5 py-1.5 text-[9px] text-slate-500 shadow-lg shadow-black/30">
        <Move3D className="h-3.5 w-3.5 text-slate-400" />
        <span>Left-drag orbit · drag furniture to move</span>
        <span className="h-3 w-px bg-line" />
        <span>Scroll zoom</span>
        <span className="h-3 w-px bg-line" />
        <span>Right-drag pan</span>
      </div>
    </div>
  );
}
