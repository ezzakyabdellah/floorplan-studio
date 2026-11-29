import { useMemo } from "react";
import { Edges } from "@react-three/drei";
import { wallPieces } from "../../domain/floorplan/extrusion";
import { wallAngle, wallLength } from "../../domain/floorplan/geometry";
import type { Opening, Wall } from "../../domain/floorplan/types";

const WALL = "#e8e0d3";
const WALL_SELECTED = "#5fc4ed";

export function ExtrudedWall({ wall, openings, selected = false }: { wall: Wall; openings: Opening[]; selected?: boolean }) {
  const thickness = Math.max(0.08, wall.thickness);
  const { pieces, fills } = useMemo(() => wallPieces(wall, openings), [wall, openings]);
  if (wallLength(wall) <= 0.05) return null;

  const color = selected ? WALL_SELECTED : WALL;
  return (
    <group position={[(wall.x1 + wall.x2) / 2, 0, (wall.y1 + wall.y2) / 2]} rotation={[0, -wallAngle(wall), 0]}>
      {pieces.map((piece, i) => (
        <mesh key={`${piece.kind}-${i}`} position={[piece.x, piece.y, 0]} castShadow receiveShadow>
          <boxGeometry args={[piece.width, piece.height, thickness]} />
          <meshStandardMaterial color={color} roughness={0.82} metalness={0.04} />
          <Edges threshold={20} color={selected ? "#38bdf8" : "#5b6b7e"} />
        </mesh>
      ))}

      {fills.map((fill, i) =>
        fill.kind === "door" ? (
          <mesh key={`door-${i}`} position={[fill.x, fill.y, 0]} castShadow receiveShadow>
            <boxGeometry args={[Math.max(0.1, fill.width - 0.14), fill.height - 0.1, 0.14]} />
            <meshStandardMaterial color="#6b4f3a" roughness={0.68} metalness={0.06} />
          </mesh>
        ) : (
          <mesh key={`window-${i}`} position={[fill.x, fill.y, 0]}>
            <boxGeometry args={[Math.max(0.1, fill.width - 0.14), fill.height, 0.08]} />
            <meshStandardMaterial color="#7dd3fc" transparent opacity={0.32} roughness={0.08} metalness={0.15} depthWrite={false} />
          </mesh>
        ),
      )}
    </group>
  );
}
