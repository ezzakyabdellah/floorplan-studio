import { Component, Suspense, useEffect, useMemo, useRef, type ReactNode } from "react";
import { Box3, Plane, Vector3, type Mesh } from "three";
import { useGLTF } from "@react-three/drei";
import type { ThreeEvent } from "@react-three/fiber";
import { furnitureAsset } from "../../domain/furniture/catalog";
import { uniformFurnitureModelScale } from "../../domain/floorplan/furnitureScale";
import type { Furniture } from "../../domain/floorplan/types";
import { useFloorPlanStore } from "../../state/floorPlanStore";
import { ProceduralFurniture } from "./ProceduralFurniture";

const groundPlane = new Plane(new Vector3(0, 1, 0), 0);

type AssetProps = { url: string; width: number; depth: number; height: number };

/** Loads a glTF and fits it uniformly inside the catalog bounds, standing on the floor and centred. */
function ImportedAsset({ url, width, depth, height }: AssetProps) {
  // Draco/meshopt decoders would be fetched from a CDN; the bundled assets need neither (CSP allows `self` only).
  const { scene } = useGLTF(url, false, false);
  const fitted = useMemo(() => {
    const object = scene.clone(true);
    object.updateMatrixWorld(true);
    const bounds = new Box3().setFromObject(object);
    const size = bounds.getSize(new Vector3());
    const center = bounds.getCenter(new Vector3());
    const s = uniformFurnitureModelScale(
      { x: Math.max(size.x, 0.001), y: Math.max(size.y, 0.001), z: Math.max(size.z, 0.001) },
      { x: width, y: height, z: depth },
    );
    object.traverse((child) => {
      if ((child as Mesh).isMesh) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });
    return { object, scale: s, position: [-center.x * s, -bounds.min.y * s, -center.z * s] as [number, number, number] };
  }, [depth, height, scene, width]);

  return <primitive object={fitted.object} position={fitted.position} scale={[fitted.scale, fitted.scale, fitted.scale]} />;
}

/** A failed model load must not take down the scene: fall back to the procedural stand-in. */
export class ModelErrorBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.warn("Furniture model failed to load; using a simple stand-in.", error);
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export function FurnitureModel({ furniture, selected = false }: { furniture: Furniture; selected?: boolean }) {
  const { kind, x, y, width, depth, height, rotation } = furniture;
  const gltf = furnitureAsset(kind).gltf;
  const dragOffset = useRef<{ x: number; z: number } | null>(null);
  const select = useFloorPlanStore((s) => s.select);
  const checkpoint = useFloorPlanStore((s) => s.checkpoint);
  const setFurnitureDragging = useFloorPlanStore((s) => s.setFurnitureDragging);
  const updateFurniture = useFloorPlanStore((s) => s.updateFurniture);

  useEffect(
    () => () => {
      if (dragOffset.current) setFurnitureDragging(false);
    },
    [setFurnitureDragging],
  );

  const groundPoint = (e: ThreeEvent<PointerEvent>) => e.ray.intersectPlane(groundPlane, new Vector3());

  const onPointerDown = (e: ThreeEvent<PointerEvent>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    select({ kind: "furniture", id: furniture.id });
    const point = groundPoint(e);
    if (!point) return;
    checkpoint(); // one undo step per drag
    dragOffset.current = { x: x - point.x, z: y - point.z };
    setFurnitureDragging(true);
    (e.target as unknown as { setPointerCapture?: (id: number) => void }).setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: ThreeEvent<PointerEvent>) => {
    const offset = dragOffset.current;
    if (!offset || e.buttons === 0) return;
    e.stopPropagation();
    const point = groundPoint(e);
    if (point) updateFurniture(furniture.id, { x: point.x + offset.x, y: point.z + offset.z }, false);
  };
  const onPointerUp = (e: ThreeEvent<PointerEvent>) => {
    if (!dragOffset.current) return;
    e.stopPropagation();
    dragOffset.current = null;
    setFurnitureDragging(false);
    (e.target as unknown as { releasePointerCapture?: (id: number) => void }).releasePointerCapture?.(e.pointerId);
  };

  const stand = <ProceduralFurniture kind={kind} width={width} depth={depth} height={height} />;

  return (
    <group
      position={[x, 0, y]}
      rotation={[0, -rotation, 0]}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onPointerOver={(e) => {
        e.stopPropagation();
        document.body.style.cursor = "grab";
      }}
      onPointerOut={() => {
        document.body.style.cursor = "";
      }}
    >
      {selected ? (
        <mesh position={[0, Math.max(height, 1) / 2, 0]} raycast={() => null}>
          <boxGeometry args={[width + 0.18, Math.max(height, 1) + 0.18, depth + 0.18]} />
          <meshBasicMaterial color="#38bdf8" wireframe transparent opacity={0.82} depthTest={false} />
        </mesh>
      ) : null}
      {gltf ? (
        <ModelErrorBoundary fallback={stand}>
          <Suspense fallback={stand}>
            <ImportedAsset url={gltf} width={width} depth={depth} height={height} />
          </Suspense>
        </ModelErrorBoundary>
      ) : (
        stand
      )}
    </group>
  );
}
