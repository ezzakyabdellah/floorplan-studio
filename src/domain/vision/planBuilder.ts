import { MIN_WALL_THICKNESS_FEET } from "./modelConfig";
import { scaleX, scaleY } from "./preprocess";
import { connectWallsAtCrossings } from "./sanitize";
import { dedupeParallelSegments, mergePixelSegments } from "./segments";
import { type ImageTransform, type Orientation, type PixelOpening, type PixelSegment, type PlanMeta } from "./types";
import { clamp } from "./utils";
import { DEFAULTS, type Opening, type Wall } from "../floorplan/types";
import { distanceToSegment, projectPointOnWall, wallLength } from "../floorplan/geometry";

export function distanceWallToBox(
  wall: Wall,
  boxMinX: number,
  boxMinY: number,
  boxMaxX: number,
  boxMaxY: number,
  centerX: number,
  centerY: number,
) {
  const horizontal = Math.abs(wall.y1 - wall.y2) < 1e-6;
  const vertical = Math.abs(wall.x1 - wall.x2) < 1e-6;

  if (!horizontal && !vertical) {
    return distanceToSegment({ x: centerX, y: centerY }, wall);
  }

  if (horizontal) {
    const x1 = Math.min(wall.x1, wall.x2);
    const x2 = Math.max(wall.x1, wall.x2);
    const perpendicular = Math.max(
      0,
      boxMinY - wall.y1,
      wall.y1 - boxMaxY,
    );
    const along = Math.max(0, x1 - boxMaxX, boxMinX - x2);
    return Math.hypot(perpendicular, along);
  }

  const y1 = Math.min(wall.y1, wall.y2);
  const y2 = Math.max(wall.y1, wall.y2);
  const perpendicular = Math.max(
    0,
    boxMinX - wall.x1,
    wall.x1 - boxMaxX,
  );
  const along = Math.max(0, y1 - boxMaxY, boxMinY - y2);
  return Math.hypot(perpendicular, along);
}

export function extendWallStubsToOpenings(
  walls: Wall[],
  pixelOpenings: PixelOpening[],
  feetPerPixel: number,
  offsetX: number,
  offsetY: number,
  margin: number,
) {
  for (const opening of pixelOpenings) {
    const centerX =
      ((opening.minX + opening.maxX) / 2 - offsetX) * feetPerPixel + margin;
    const centerY =
      ((opening.minY + opening.maxY) / 2 - offsetY) * feetPerPixel + margin;
    const boxMinX = (opening.minX - offsetX) * feetPerPixel + margin;
    const boxMaxX = (opening.maxX - offsetX) * feetPerPixel + margin;
    const boxMinY = (opening.minY - offsetY) * feetPerPixel + margin;
    const boxMaxY = (opening.maxY - offsetY) * feetPerPixel + margin;
    const horizontalOpening =
      opening.maxX - opening.minX >= opening.maxY - opening.minY;

    let bestWall: Wall | null = null;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const wall of walls) {
      const horizontal = Math.abs(wall.y1 - wall.y2) < 1e-6;
      if (horizontal !== horizontalOpening) continue;

      const distance = distanceWallToBox(
        wall,
        boxMinX,
        boxMinY,
        boxMaxX,
        boxMaxY,
        centerX,
        centerY,
      );
      const threshold = wall.thickness / 2 + 3;
      if (distance <= threshold && distance < bestDistance) {
        bestWall = wall;
        bestDistance = distance;
      }
    }

    if (!bestWall) continue;
    const threshold = bestWall.thickness / 2 + 3;
    if (horizontalOpening) {
      if (centerX < bestWall.x1 && bestWall.x1 - boxMaxX <= threshold) {
        bestWall.x1 = Math.min(bestWall.x1, boxMinX);
      } else if (
        centerX > bestWall.x2 &&
        boxMinX - bestWall.x2 <= threshold
      ) {
        bestWall.x2 = Math.max(bestWall.x2, boxMaxX);
      }
    } else if (centerY < bestWall.y1 && bestWall.y1 - boxMaxY <= threshold) {
      bestWall.y1 = Math.min(bestWall.y1, boxMinY);
    } else if (centerY > bestWall.y2 && boxMinY - bestWall.y2 <= threshold) {
      bestWall.y2 = Math.max(bestWall.y2, boxMaxY);
    }
  }
}

export function assignOpenings(
  walls: Wall[],
  pixelOpenings: PixelOpening[],
  feetPerPixel: number,
  offsetX: number,
  offsetY: number,
  margin: number,
) {
  const openings: Opening[] = [];
  const timestamp = Date.now();
  let index = 0;

  extendWallStubsToOpenings(
    walls,
    pixelOpenings,
    feetPerPixel,
    offsetX,
    offsetY,
    margin,
  );
  connectWallsAtCrossings(walls);

  for (const opening of pixelOpenings) {
    const centerX =
      ((opening.minX + opening.maxX) / 2 - offsetX) * feetPerPixel + margin;
    const centerY =
      ((opening.minY + opening.maxY) / 2 - offsetY) * feetPerPixel + margin;
    const boxMinX = (opening.minX - offsetX) * feetPerPixel + margin;
    const boxMaxX = (opening.maxX - offsetX) * feetPerPixel + margin;
    const boxMinY = (opening.minY - offsetY) * feetPerPixel + margin;
    const boxMaxY = (opening.maxY - offsetY) * feetPerPixel + margin;

    let bestWall: Wall | null = null;
    let bestDistance = Number.POSITIVE_INFINITY;

    for (const wall of walls) {
      const distance = distanceWallToBox(
        wall,
        boxMinX,
        boxMinY,
        boxMaxX,
        boxMaxY,
        centerX,
        centerY,
      );
      const threshold = wall.thickness / 2 + Math.max(1.5, 3);
      if (distance <= threshold && distance < bestDistance) {
        bestWall = wall;
        bestDistance = distance;
      }
    }

    if (!bestWall) continue;

    const length = wallLength(bestWall);
    if (length <= 0.5) continue;

    const projection = projectPointOnWall(
      { x: centerX, y: centerY },
      bestWall,
    );
    const boxWidth = (opening.maxX - opening.minX) * feetPerPixel;
    const boxHeight = (opening.maxY - opening.minY) * feetPerPixel;
    const width = clamp(
      Math.max(boxWidth, boxHeight),
      1.5,
      Math.min(12, length * 0.9),
    );

    const halfNormalized = Math.min(0.45, width / length / 2);
    const positionOnWall = clamp(
      projection.t,
      halfNormalized,
      1 - halfNormalized,
    );

    const overlaps = openings.some((existing) => {
      if (existing.wallId !== bestWall?.id) return false;
      const distanceInFeet =
        Math.abs(existing.positionOnWall - positionOnWall) * length;
      return distanceInFeet < (existing.width + width) / 2 + 0.2;
    });
    if (overlaps) continue;

    openings.push({
      id: `vision-opening-${timestamp}-${index}`,
      wallId: bestWall.id,
      type: opening.type,
      positionOnWall,
      width,
    });
    index += 1;
  }

  return openings;
}

// Segmentation masks omit wall pixels at doors and windows, so a single wall
// arrives as two collinear stubs. Bridge those stubs back into one wall and let
// the detected opening cut the hole again.
export function bridgeOpenings(
  segments: PixelSegment[],
  openings: PixelOpening[],
): PixelSegment[] {
  let result = [...segments];

  for (const opening of openings) {
    const width = opening.maxX - opening.minX;
    const height = opening.maxY - opening.minY;
    const orientation: Orientation = width >= height ? "h" : "v";
    const main =
      orientation === "h"
        ? (opening.minX + opening.maxX) / 2
        : (opening.minY + opening.maxY) / 2;
    const perp =
      orientation === "h"
        ? (opening.minY + opening.maxY) / 2
        : (opening.minX + opening.maxX) / 2;
    const span = Math.max(8, orientation === "h" ? width : height);
    const cross = Math.max(8, orientation === "h" ? height : width);
    const tolerance = Math.max(16, cross * 0.8);
    const openingStart = orientation === "h" ? opening.minX : opening.minY;
    const openingEnd = orientation === "h" ? opening.maxX : opening.maxY;

    const candidates = result.filter(
      (segment) =>
        segment.orientation === orientation &&
        Math.abs(segment.center - perp) <= tolerance,
    );
    const left = candidates
      .filter((segment) => segment.end <= main + span * 0.5)
      .sort((a, b) => b.end - a.end)[0];
    const right = candidates
      .filter((segment) => segment.start >= main - span * 0.5)
      .sort((a, b) => a.start - b.start)[0];

    const attachTolerance = Math.max(8, cross * 0.8);
    if (left && right) {
      if (right.start - left.end <= span * 2) {
        const merged: PixelSegment = {
          orientation,
          start: Math.min(left.start, right.start),
          end: Math.max(left.end, right.end),
          center:
            (left.center * (left.end - left.start) +
              right.center * (right.end - right.start)) /
            Math.max(1, left.end - left.start + (right.end - right.start)),
          thickness: Math.max(left.thickness, right.thickness),
        };
        result = result.filter((segment) => segment !== left && segment !== right);
        result.push(merged);
        continue;
      }

      // If the class mask touches only one wall stub, extend that stub through
      // the opening. Otherwise snapping clamps the opening to the stub's end.
      const leftGap = Math.max(0, openingStart - left.end);
      const rightGap = Math.max(0, right.start - openingEnd);
      if (leftGap <= attachTolerance && leftGap < rightGap) {
        left.end = Math.max(left.end, openingEnd);
      } else if (rightGap <= attachTolerance && rightGap < leftGap) {
        right.start = Math.min(right.start, openingStart);
      }
    } else if (left && openingStart - left.end <= attachTolerance) {
      left.end = Math.max(left.end, openingEnd);
    } else if (right && right.start - openingEnd <= attachTolerance) {
      right.start = Math.min(right.start, openingStart);
    }
  }

  return mergePixelSegments(result);
}

export function buildPlanFromSegments(
  rawSegments: PixelSegment[],
  pixelOpenings: PixelOpening[],
  feetPerPixel: number,
) {
  const cleaned = dedupeParallelSegments(rawSegments, feetPerPixel);
  const merged = dedupeParallelSegments(
    bridgeOpenings(mergePixelSegments(cleaned), pixelOpenings),
    feetPerPixel,
  );
  const segments = merged.filter(
    (segment) =>
      (segment.end - segment.start) * feetPerPixel >= 0.75 &&
      segment.thickness * feetPerPixel <= 8 &&
      segment.thickness * feetPerPixel >= MIN_WALL_THICKNESS_FEET,
  );

  if (segments.length === 0) {
    throw new Error("The vision model did not return any usable wall geometry.");
  }

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const segment of segments) {
    const half = segment.thickness / 2;
    if (segment.orientation === "h") {
      minX = Math.min(minX, segment.start);
      maxX = Math.max(maxX, segment.end);
      minY = Math.min(minY, segment.center - half);
      maxY = Math.max(maxY, segment.center + half);
    } else {
      minY = Math.min(minY, segment.start);
      maxY = Math.max(maxY, segment.end);
      minX = Math.min(minX, segment.center - half);
      maxX = Math.max(maxX, segment.center + half);
    }
  }

  const margin = 0.5;
  const timestamp = Date.now();
  const walls: Wall[] = segments.map((segment, index) => {
    // The mask paints walls wider than their architectural thickness, so use
    // the detected thickness only as a hint and clamp it to a sane range.
    const thickness = clamp(segment.thickness * feetPerPixel, 0.25, 0.75);
    const wallId = `vision-wall-${timestamp}-${index}`;

    if (segment.orientation === "h") {
      return {
        id: wallId,
        x1: (segment.start - minX) * feetPerPixel + margin,
        y1: (segment.center - minY) * feetPerPixel + margin,
        x2: (segment.end - minX) * feetPerPixel + margin,
        y2: (segment.center - minY) * feetPerPixel + margin,
        thickness,
        height: DEFAULTS.wallHeight,
      };
    }

    return {
      id: wallId,
      x1: (segment.center - minX) * feetPerPixel + margin,
      y1: (segment.start - minY) * feetPerPixel + margin,
      x2: (segment.center - minX) * feetPerPixel + margin,
      y2: (segment.end - minY) * feetPerPixel + margin,
      thickness,
      height: DEFAULTS.wallHeight,
    };
  });

  const openings = assignOpenings(
    walls,
    pixelOpenings,
    feetPerPixel,
    minX,
    minY,
    margin,
  );

  return {
    walls,
    openings,
    worldWidth: (maxX - minX) * feetPerPixel + margin * 2,
    worldHeight: (maxY - minY) * feetPerPixel + margin * 2,
    meta: { minX, minY, margin, feetPerPixel },
  };
}

export function feetToModelPoint(
  x: number,
  y: number,
  transform: ImageTransform,
  meta: PlanMeta,
) {
  const imageX = (x - meta.margin) / meta.feetPerPixel + meta.minX;
  const imageY = (y - meta.margin) / meta.feetPerPixel + meta.minY;
  return {
    x: imageX * scaleX(transform) + transform.padX,
    y: imageY * scaleY(transform) + transform.padY,
  };
}

export function modelPointToFeet(
  x: number,
  y: number,
  transform: ImageTransform,
  meta: PlanMeta,
) {
  const imageX = (x - transform.padX) / scaleX(transform);
  const imageY = (y - transform.padY) / scaleY(transform);
  return {
    x: (imageX - meta.minX) * meta.feetPerPixel + meta.margin,
    y: (imageY - meta.minY) * meta.feetPerPixel + meta.margin,
  };
}

export function wallOrientation(wall: Wall): Orientation | null {
  if (Math.abs(wall.y1 - wall.y2) < 1e-6) return "h";
  if (Math.abs(wall.x1 - wall.x2) < 1e-6) return "v";
  return null;
}
