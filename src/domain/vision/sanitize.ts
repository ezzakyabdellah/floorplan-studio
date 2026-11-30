import { MIN_OPENING_COMPONENT_RATIO, MIN_WALL_THICKNESS_FEET } from "./modelConfig";
import { assignOpenings, buildPlanFromSegments, feetToModelPoint, modelPointToFeet, wallOrientation } from "./planBuilder";
import { modelToImageX, modelToImageY, scaleX, scaleY } from "./preprocess";
import { segClassRole } from "./segmentation";
import { collectMaskComponents, componentBoxes, dilateMaskSquare, drawLineMask, maskToSegments } from "./segments";
import { type ImageTransform, type PixelOpening, type VisionClassRole } from "./types";
import { clamp } from "./utils";
import { DEFAULTS, type Wall } from "../floorplan/types";

export const WALL_JUNCTION_TOLERANCE = 0.65;

export const MIN_WALL_PIECE_LENGTH = 0.05;

/**
 * Makes perpendicular intersections explicit in imported plans. Near-miss
 * endpoints are extended/snapped to the centerline crossing, and walls are
 * split there so each branch terminates at a shared junction endpoint.
 */
export function connectWallsAtCrossings(walls: Wall[]) {
  const cutsByWall = new Map<string, number[]>();
  const addCut = (wall: Wall, coordinate: number) => {
    const cuts = cutsByWall.get(wall.id) ?? [];
    cuts.push(coordinate);
    cutsByWall.set(wall.id, cuts);
  };

  for (let i = 0; i < walls.length; i += 1) {
    const first = walls[i];
    const firstOrientation = wallOrientation(first);
    if (!firstOrientation) continue;

    for (let j = i + 1; j < walls.length; j += 1) {
      const second = walls[j];
      const secondOrientation = wallOrientation(second);
      if (!secondOrientation || firstOrientation === secondOrientation) continue;

      const horizontal = firstOrientation === "h" ? first : second;
      const vertical = firstOrientation === "v" ? first : second;
      const crossingX = vertical.x1;
      const crossingY = horizontal.y1;
      const horizontalGap = Math.max(
        Math.min(horizontal.x1, horizontal.x2) - crossingX,
        0,
        crossingX - Math.max(horizontal.x1, horizontal.x2),
      );
      const verticalGap = Math.max(
        Math.min(vertical.y1, vertical.y2) - crossingY,
        0,
        crossingY - Math.max(vertical.y1, vertical.y2),
      );
      const tolerance = Math.min(
        WALL_JUNCTION_TOLERANCE,
        Math.max(
          0.2,
          (horizontal.thickness + vertical.thickness) / 2 + 0.15,
        ),
      );

      if (horizontalGap > tolerance || verticalGap > tolerance) continue;

      addCut(horizontal, crossingX);
      addCut(vertical, crossingY);
    }
  }

  if (cutsByWall.size === 0) return;

  const connected: Wall[] = [];
  for (const wall of walls) {
    const orientation = wallOrientation(wall);
    const cuts = cutsByWall.get(wall.id);
    if (!orientation || !cuts?.length) {
      connected.push(wall);
      continue;
    }

    const start = orientation === "h" ? wall.x1 : wall.y1;
    const end = orientation === "h" ? wall.x2 : wall.y2;
    const min = Math.min(start, end);
    const max = Math.max(start, end);
    const sortedCuts = [...cuts].sort((a, b) => a - b);
    const extendedMin = Math.min(min, sortedCuts[0]);
    const extendedMax = Math.max(max, sortedCuts[sortedCuts.length - 1]);
    const breakpoints = [extendedMin];

    for (const cut of sortedCuts) {
      const previous = breakpoints[breakpoints.length - 1];
      if (
        cut > extendedMin + MIN_WALL_PIECE_LENGTH &&
        cut < extendedMax - MIN_WALL_PIECE_LENGTH &&
        cut - previous > MIN_WALL_PIECE_LENGTH
      ) {
        breakpoints.push(cut);
      }
    }
    breakpoints.push(extendedMax);

    if (start > end) breakpoints.reverse();
    for (let index = 0; index < breakpoints.length - 1; index += 1) {
      const pieceStart = breakpoints[index];
      const pieceEnd = breakpoints[index + 1];
      if (Math.abs(pieceEnd - pieceStart) <= MIN_WALL_PIECE_LENGTH) continue;

      connected.push({
        ...wall,
        id: index === 0 ? wall.id : `${wall.id}-junction-${index}`,
        ...(orientation === "h"
          ? { x1: pieceStart, x2: pieceEnd }
          : { y1: pieceStart, y2: pieceEnd }),
      });
    }
  }

  walls.splice(0, walls.length, ...connected);
}

export function wallAlreadyCovered(candidate: Wall, walls: Wall[]) {
  const orientation = wallOrientation(candidate);
  if (!orientation) return false;

  const [candidateStart, candidateEnd, candidateCenter] =
    orientation === "h"
      ? [candidate.x1, candidate.x2, candidate.y1]
      : [candidate.y1, candidate.y2, candidate.x1];

  for (const wall of walls) {
    if (wallOrientation(wall) !== orientation) continue;
    const [start, end, center] =
      orientation === "h"
        ? [wall.x1, wall.x2, wall.y1]
        : [wall.y1, wall.y2, wall.x1];

    const overlap =
      Math.min(candidateEnd, end) - Math.max(candidateStart, start);
    const shortest = Math.min(
      candidateEnd - candidateStart,
      end - start,
    );
    if (overlap < shortest * 0.5) continue;

    if (
      Math.abs(candidateCenter - center) <=
      Math.max(1.5, (wall.thickness + candidate.thickness) / 2 + 0.5)
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Reconciles the final plan with the raw class masks (the colored overlay's
 * source): adds missing wall runs and re-assigns openings against the cleaned
 * wall set.
 */
export function sanitizePlanWithMasks(
  plan: ReturnType<typeof buildPlanFromSegments>,
  referenceMasks: Uint8Array[],
  channels: number,
  width: number,
  height: number,
  transform: ImageTransform,
  classRoles?: Record<number, VisionClassRole>,
) {
  const meta = plan.meta;
  const plane = width * height;
  const wallMask = new Uint8Array(plane);
  const doorMask = new Uint8Array(plane);
  const windowMask = new Uint8Array(plane);

  for (let channel = 0; channel < channels; channel += 1) {
    const role = segClassRole(channel, channels, classRoles);
    if (!role) continue;
    const target =
      role === "wall" ? wallMask : role === "door" ? doorMask : windowMask;
    const mask = referenceMasks[channel];
    for (let index = 0; index < plane; index += 1) {
      if (mask[index]) target[index] = 1;
    }
  }

  const planCenterline = new Uint8Array(plane);
  for (const wall of plan.walls) {
    const a = feetToModelPoint(wall.x1, wall.y1, transform, meta);
    const b = feetToModelPoint(wall.x2, wall.y2, transform, meta);
    drawLineMask(planCenterline, width, height, a.x, a.y, b.x, b.y, 1.5);
  }

  const supportedByPlan = dilateMaskSquare(planCenterline, width, height, 14);
  const missing = new Uint8Array(plane);
  for (let index = 0; index < plane; index += 1) {
    if (wallMask[index] && !supportedByPlan[index]) missing[index] = 1;
  }

  const walls = [...plan.walls];
  const timestamp = Date.now();
  let recoveredWalls = 0;

  for (const component of collectMaskComponents(missing, width, height, 40)) {
    for (const segment of maskToSegments(component, width, height)) {
      const alongScale =
        segment.orientation === "h"
          ? scaleX(transform)
          : scaleY(transform);
      const acrossScale =
        segment.orientation === "h"
          ? scaleY(transform)
          : scaleX(transform);
      const lengthFeet =
        ((segment.end - segment.start) / alongScale) * meta.feetPerPixel;
      const thicknessFeet =
        (segment.thickness / acrossScale) * meta.feetPerPixel;
      if (
        lengthFeet < 0.75 ||
        thicknessFeet < MIN_WALL_THICKNESS_FEET ||
        thicknessFeet > 8
      ) {
        continue;
      }

      const a =
        segment.orientation === "h"
          ? modelPointToFeet(
              segment.start,
              segment.center,
              transform,
              meta,
            )
          : modelPointToFeet(
              segment.center,
              segment.start,
              transform,
              meta,
            );
      const b =
        segment.orientation === "h"
          ? modelPointToFeet(segment.end, segment.center, transform, meta)
          : modelPointToFeet(segment.center, segment.end, transform, meta);

      const candidate: Wall = {
        id: `vision-recovered-${timestamp}-${recoveredWalls}`,
        x1: a.x,
        y1: a.y,
        x2: b.x,
        y2: b.y,
        thickness: clamp(thicknessFeet, 0.25, 0.75),
        height: DEFAULTS.wallHeight,
      };

      if (wallAlreadyCovered(candidate, walls)) continue;
      walls.push(candidate);
      recoveredWalls += 1;
    }
  }

  const pixelOpenings: PixelOpening[] = [];
  const minArea = Math.max(
    24,
    Math.round(width * height * MIN_OPENING_COMPONENT_RATIO),
  );
  for (let channel = 0; channel < channels; channel += 1) {
    const role = segClassRole(channel, channels, classRoles);
    if (role !== "door" && role !== "window") continue;
    const mask = role === "door" ? doorMask : windowMask;
    for (const component of componentBoxes(
      mask,
      width,
      height,
      minArea,
      0.75,
    )) {
      pixelOpenings.push({
        ...component,
        type: role,
        minX: modelToImageX(component.minX, transform),
        maxX: modelToImageX(component.maxX, transform),
        minY: modelToImageY(component.minY, transform),
        maxY: modelToImageY(component.maxY, transform),
      });
    }
  }

  const openings = assignOpenings(
    walls,
    pixelOpenings,
    meta.feetPerPixel,
    meta.minX,
    meta.minY,
    meta.margin,
  );

  let maxWallX = 0;
  let maxWallY = 0;
  for (const wall of walls) {
    maxWallX = Math.max(maxWallX, wall.x1, wall.x2);
    maxWallY = Math.max(maxWallY, wall.y1, wall.y2);
  }

  return {
    ...plan,
    walls,
    openings,
    worldWidth: Math.max(plan.worldWidth, maxWallX + meta.margin),
    worldHeight: Math.max(plan.worldHeight, maxWallY + meta.margin),
    recoveredWalls,
  };
}
