import { MAX_PARALLEL_WALL_GAP_FEET, MIN_PARALLEL_OVERLAP } from "./modelConfig";
import { scaleX, scaleY } from "./preprocess";
import { type ImageTransform, type Orientation, type PixelOpening, type PixelSegment } from "./types";

export function findRowRuns(
  mask: Uint8Array,
  width: number,
  y: number,
  minRun: number,
) {
  const runs: Array<{ start: number; end: number }> = [];
  let start = -1;
  let end = -1;
  let gap = 0;
  const maxGap = 3;
  const offset = y * width;

  for (let x = 0; x < width; x += 1) {
    if (mask[offset + x]) {
      if (start < 0) start = x;
      end = x + 1;
      gap = 0;
    } else if (start >= 0) {
      gap += 1;
      if (gap > maxGap) {
        if (end - start >= minRun) runs.push({ start, end });
        start = -1;
        end = -1;
        gap = 0;
      }
    }
  }

  if (start >= 0 && end - start >= minRun) {
    runs.push({ start, end });
  }

  return runs;
}

export function findColumnRuns(
  mask: Uint8Array,
  width: number,
  height: number,
  x: number,
  minRun: number,
) {
  const runs: Array<{ start: number; end: number }> = [];
  let start = -1;
  let end = -1;
  let gap = 0;
  const maxGap = 3;

  for (let y = 0; y < height; y += 1) {
    if (mask[y * width + x]) {
      if (start < 0) start = y;
      end = y + 1;
      gap = 0;
    } else if (start >= 0) {
      gap += 1;
      if (gap > maxGap) {
        if (end - start >= minRun) runs.push({ start, end });
        start = -1;
        end = -1;
        gap = 0;
      }
    }
  }

  if (start >= 0 && end - start >= minRun) {
    runs.push({ start, end });
  }

  return runs;
}

export type Band = {
  start: number;
  end: number;
  first: number;
  last: number;
  lastStep: number;
};

export function finishBand(
  band: Band,
  orientation: Orientation,
  segments: PixelSegment[],
) {
  const length = band.end - band.start;
  const thickness = band.last - band.first + 1;
  // A wall is elongated: reject the perpendicular pass, which can mistake a
  // thick wall's cross-section (e.g. 20 px) for a long segment.
  if (length < 8 || thickness > 96 || length < thickness * 1.5) return;
  segments.push({
    orientation,
    start: band.start,
    end: band.end,
    center: (band.first + band.last) / 2,
    thickness,
  });
}

export function maskToSegments(mask: Uint8Array, width: number, height: number) {
  const horizontal: PixelSegment[] = [];
  let active: Band[] = [];

  for (let y = 0; y < height; y += 1) {
    const runs = findRowRuns(mask, width, y, 8);
    const matched = new Set<number>();

    for (const run of runs) {
      let bestIndex = -1;
      let bestOverlap = 0;
      for (let index = 0; index < active.length; index += 1) {
        if (matched.has(index)) continue;
        const band = active[index];
        if (y - band.lastStep > 3) continue;
        const bandLength = band.end - band.start;
        const runLength = run.end - run.start;
        const overlap =
          Math.min(band.end, run.end) - Math.max(band.start, run.start);
        const shortest = Math.min(bandLength, runLength);
        const longest = Math.max(bandLength, runLength);
        if (
          shortest >= longest * 0.5 &&
          overlap >= Math.max(2, shortest * 0.55) &&
          overlap > bestOverlap
        ) {
          bestIndex = index;
          bestOverlap = overlap;
        }
      }

      if (bestIndex >= 0) {
        const band = active[bestIndex];
        band.start = Math.min(band.start, run.start);
        band.end = Math.max(band.end, run.end);
        band.last = y;
        band.lastStep = y;
        matched.add(bestIndex);
      } else {
        active.push({
          start: run.start,
          end: run.end,
          first: y,
          last: y,
          lastStep: y,
        });
        matched.add(active.length - 1);
      }
    }

    active = active.filter((band) => {
      if (y - band.lastStep <= 3) return true;
      finishBand(band, "h", horizontal);
      return false;
    });
  }

  for (const band of active) finishBand(band, "h", horizontal);

  const vertical: PixelSegment[] = [];
  active = [];

  for (let x = 0; x < width; x += 1) {
    const runs = findColumnRuns(mask, width, height, x, 8);
    const matched = new Set<number>();

    for (const run of runs) {
      let bestIndex = -1;
      let bestOverlap = 0;
      for (let index = 0; index < active.length; index += 1) {
        if (matched.has(index)) continue;
        const band = active[index];
        if (x - band.lastStep > 3) continue;
        const bandLength = band.end - band.start;
        const runLength = run.end - run.start;
        const overlap =
          Math.min(band.end, run.end) - Math.max(band.start, run.start);
        const shortest = Math.min(bandLength, runLength);
        const longest = Math.max(bandLength, runLength);
        if (
          shortest >= longest * 0.5 &&
          overlap >= Math.max(2, shortest * 0.55) &&
          overlap > bestOverlap
        ) {
          bestIndex = index;
          bestOverlap = overlap;
        }
      }

      if (bestIndex >= 0) {
        const band = active[bestIndex];
        band.start = Math.min(band.start, run.start);
        band.end = Math.max(band.end, run.end);
        band.last = x;
        band.lastStep = x;
        matched.add(bestIndex);
      } else {
        active.push({
          start: run.start,
          end: run.end,
          first: x,
          last: x,
          lastStep: x,
        });
        matched.add(active.length - 1);
      }
    }

    active = active.filter((band) => {
      if (x - band.lastStep <= 3) return true;
      finishBand(band, "v", vertical);
      return false;
    });
  }

  for (const band of active) finishBand(band, "v", vertical);

  return [...horizontal, ...vertical];
}

export function drawLineMask(
  mask: Uint8Array,
  width: number,
  height: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  thickness: number,
) {
  const radius = Math.max(0.75, thickness / 2);
  const radiusSq = radius * radius;
  const steps = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1)));

  for (let step = 0; step <= steps; step += 1) {
    const t = step / steps;
    const cx = x1 + (x2 - x1) * t;
    const cy = y1 + (y2 - y1) * t;
    const minX = Math.max(0, Math.floor(cx - radius));
    const maxX = Math.min(width - 1, Math.ceil(cx + radius));
    const minY = Math.max(0, Math.floor(cy - radius));
    const maxY = Math.min(height - 1, Math.ceil(cy + radius));

    for (let y = minY; y <= maxY; y += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        if ((x - cx) ** 2 + (y - cy) ** 2 <= radiusSq) {
          mask[y * width + x] = 1;
        }
      }
    }
  }
}

export function drawModelSegment(
  mask: Uint8Array,
  width: number,
  height: number,
  segment: PixelSegment,
  thickness: number,
) {
  const x1 = segment.orientation === "h" ? segment.start : segment.center;
  const y1 = segment.orientation === "h" ? segment.center : segment.start;
  const x2 = segment.orientation === "h" ? segment.end : segment.center;
  const y2 = segment.orientation === "h" ? segment.center : segment.end;
  drawLineMask(mask, width, height, x1, y1, x2, y2, thickness);
}

export function pointNearMask(
  mask: Uint8Array,
  width: number,
  height: number,
  x: number,
  y: number,
  radius: number,
) {
  const minX = Math.max(0, x - radius);
  const maxX = Math.min(width - 1, x + radius);
  const minY = Math.max(0, y - radius);
  const maxY = Math.min(height - 1, y + radius);

  for (let py = minY; py <= maxY; py += 1) {
    for (let px = minX; px <= maxX; px += 1) {
      if (mask[py * width + px]) return true;
    }
  }

  return false;
}

/** Marks pixels whose square radius neighborhood contains a set pixel. */
export function dilateMaskSquare(
  mask: Uint8Array,
  width: number,
  height: number,
  radius: number,
) {
  const horizontal = new Uint8Array(mask.length);
  const dilated = new Uint8Array(mask.length);

  for (let y = 0; y < height; y += 1) {
    const offset = y * width;
    let count = 0;
    for (let x = 0; x <= Math.min(radius, width - 1); x += 1) {
      count += mask[offset + x];
    }

    for (let x = 0; x < width; x += 1) {
      horizontal[offset + x] = count > 0 ? 1 : 0;
      const leaving = x - radius;
      const entering = x + radius + 1;
      if (leaving >= 0) count -= mask[offset + leaving];
      if (entering < width) count += mask[offset + entering];
    }
  }

  for (let x = 0; x < width; x += 1) {
    let count = 0;
    for (let y = 0; y <= Math.min(radius, height - 1); y += 1) {
      count += horizontal[y * width + x];
    }

    for (let y = 0; y < height; y += 1) {
      const index = y * width + x;
      dilated[index] = count > 0 ? 1 : 0;
      const leaving = y - radius;
      const entering = y + radius + 1;
      if (leaving >= 0) count -= horizontal[leaving * width + x];
      if (entering < height) count += horizontal[entering * width + x];
    }
  }

  return dilated;
}

export function segmentSupport(
  segment: PixelSegment,
  reference: Uint8Array,
  width: number,
  height: number,
  radius: number,
) {
  const length = segment.end - segment.start;
  const samples = Math.max(2, Math.ceil(length));
  let hits = 0;

  for (let sample = 0; sample <= samples; sample += 1) {
    const t = sample / samples;
    const x =
      segment.orientation === "h"
        ? segment.start + length * t
        : segment.center;
    const y =
      segment.orientation === "h"
        ? segment.center
        : segment.start + length * t;
    if (
      pointNearMask(
        reference,
        width,
        height,
        Math.round(x),
        Math.round(y),
        radius,
      )
    ) {
      hits += 1;
    }
  }

  return hits / (samples + 1);
}

export function imageSegmentToModel(
  segment: PixelSegment,
  transform: ImageTransform,
): PixelSegment {
  if (segment.orientation === "h") {
    return {
      orientation: "h",
      start: segment.start * scaleX(transform) + transform.padX,
      end: segment.end * scaleX(transform) + transform.padX,
      center: segment.center * scaleY(transform) + transform.padY,
      thickness: segment.thickness * scaleY(transform),
    };
  }

  return {
    orientation: "v",
    start: segment.start * scaleY(transform) + transform.padY,
    end: segment.end * scaleY(transform) + transform.padY,
    center: segment.center * scaleX(transform) + transform.padX,
    thickness: segment.thickness * scaleX(transform),
  };
}

export function modelSegmentToImage(
  segment: PixelSegment,
  transform: ImageTransform,
): PixelSegment {
  if (segment.orientation === "h") {
    return {
      orientation: "h",
      start: (segment.start - transform.padX) / scaleX(transform),
      end: (segment.end - transform.padX) / scaleX(transform),
      center: (segment.center - transform.padY) / scaleY(transform),
      thickness: segment.thickness / scaleY(transform),
    };
  }

  return {
    orientation: "v",
    start: (segment.start - transform.padY) / scaleY(transform),
    end: (segment.end - transform.padY) / scaleY(transform),
    center: (segment.center - transform.padX) / scaleX(transform),
    thickness: segment.thickness / scaleX(transform),
  };
}

export function collectMaskComponents(
  mask: Uint8Array,
  width: number,
  height: number,
  minArea: number,
) {
  const visited = new Uint8Array(mask.length);
  const queue = new Int32Array(mask.length);
  const components: Uint8Array[] = [];

  for (let start = 0; start < mask.length; start += 1) {
    if (!mask[start] || visited[start]) continue;

    let head = 0;
    let tail = 0;
    queue[tail] = start;
    tail += 1;
    visited[start] = 1;
    let minX = width;
    let maxX = -1;
    let minY = height;
    let maxY = -1;

    while (head < tail) {
      const current = queue[head];
      head += 1;
      const x = current % width;
      const y = Math.floor(current / width);
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const neighbor = ny * width + nx;
          if (!mask[neighbor] || visited[neighbor]) continue;
          visited[neighbor] = 1;
          queue[tail] = neighbor;
          tail += 1;
        }
      }
    }

    if (tail < minArea) continue;
    if (maxX - minX < 2 || maxY - minY < 2) continue;

    const component = new Uint8Array(mask.length);
    for (let index = 0; index < tail; index += 1) {
      component[queue[index]] = 1;
    }
    components.push(component);
  }

  return components;
}

export type SegmentSanitizeResult = {
  segments: PixelSegment[];
  droppedSegments: number;
  recoveredSegments: number;
};

/**
 * Uses the wall/opening class masks (the same data the colored overlay shows)
 * to remove unsupported segments and recover wall runs the post-processing
 * dropped.
 */
export function sanitizeSegmentsWithMasks(
  segments: PixelSegment[],
  referenceWalls: Uint8Array,
  referenceOpenings: Uint8Array,
  width: number,
  height: number,
  transform: ImageTransform,
): SegmentSanitizeResult {
  const plane = width * height;
  const referenceCombined = new Uint8Array(plane);
  for (let index = 0; index < plane; index += 1) {
    referenceCombined[index] =
      referenceWalls[index] || referenceOpenings[index] ? 1 : 0;
  }

  const modelSegments = segments.map((segment) =>
    imageSegmentToModel(segment, transform),
  );

  const kept: PixelSegment[] = [];
  let droppedSegments = 0;
  for (const segment of modelSegments) {
    const support = segmentSupport(
      segment,
      referenceCombined,
      width,
      height,
      3,
    );
    if (support < 0.3) {
      droppedSegments += 1;
      continue;
    }
    kept.push(segment);
  }

  const planCenterline = new Uint8Array(plane);
  for (const segment of kept) {
    drawModelSegment(planCenterline, width, height, segment, 1.5);
  }

  const supportedByPlan = dilateMaskSquare(planCenterline, width, height, 14);
  const missing = new Uint8Array(plane);
  for (let index = 0; index < plane; index += 1) {
    if (referenceWalls[index] && !supportedByPlan[index]) missing[index] = 1;
  }

  const recovered: PixelSegment[] = [];
  for (const component of collectMaskComponents(missing, width, height, 40)) {
    for (const segment of maskToSegments(component, width, height)) {
      if (segment.end - segment.start < 8) continue;
      recovered.push(segment);
    }
  }

  return {
    segments: [...kept, ...recovered].map((segment) =>
      modelSegmentToImage(segment, transform),
    ),
    droppedSegments,
    recoveredSegments: recovered.length,
  };
}

export function mergePixelSegments(segments: PixelSegment[]) {
  const sorted = [...segments].sort(
    (a, b) =>
      a.orientation.localeCompare(b.orientation) ||
      a.center - b.center ||
      a.start - b.start,
  );
  const merged: PixelSegment[] = [];

  for (const segment of sorted) {
    let target: PixelSegment | null = null;

    for (const candidate of merged) {
      if (candidate.orientation !== segment.orientation) continue;
      const tolerance = Math.max(8, (candidate.thickness + segment.thickness) / 2);
      if (Math.abs(candidate.center - segment.center) > tolerance) continue;
      if (
        segment.start <= candidate.end + 18 &&
        segment.end >= candidate.start - 18
      ) {
        target = candidate;
        break;
      }
    }

    if (!target) {
      merged.push({ ...segment });
      continue;
    }

    const lengthA = target.end - target.start;
    const lengthB = segment.end - segment.start;
    target.center =
      (target.center * lengthA + segment.center * lengthB) /
      Math.max(1, lengthA + lengthB);
    target.start = Math.min(target.start, segment.start);
    target.end = Math.max(target.end, segment.end);
    target.thickness = Math.max(target.thickness, segment.thickness);
  }

  return merged;
}

/**
 * Removes duplicate parallel bands produced by hollow/double-line wall masks
 * and drops thin slivers that sit inside a thicker wall band.
 */
export function dedupeParallelSegments(
  segments: PixelSegment[],
  feetPerPixel: number,
): PixelSegment[] {
  const maxGapPx = MAX_PARALLEL_WALL_GAP_FEET / Math.max(feetPerPixel, 1e-6);
  let result = segments.map((segment) => ({ ...segment }));

  let changed = true;
  while (changed) {
    changed = false;

    // 1) A thin band inside a thicker parallel band is an edge artifact.
    for (let index = 0; index < result.length && !changed; index += 1) {
      const a = result[index];
      for (let other = 0; other < result.length; other += 1) {
        if (other === index) continue;
        const b = result[other];
        if (a.orientation !== b.orientation) continue;

        const overlap = Math.min(a.end, b.end) - Math.max(a.start, b.start);
        const shortest = Math.min(a.end - a.start, b.end - b.start);
        if (overlap < shortest * MIN_PARALLEL_OVERLAP) continue;

        const aLow = a.center - a.thickness / 2;
        const aHigh = a.center + a.thickness / 2;
        const bLow = b.center - b.thickness / 2;
        const bHigh = b.center + b.thickness / 2;

        if (
          a.thickness < b.thickness * 0.5 &&
          aLow >= bLow - 0.5 &&
          aHigh <= bHigh + 0.5
        ) {
          result.splice(index, 1);
          changed = true;
          break;
        }
      }
    }
    if (changed) continue;

    // 2) Merge two parallel bands separated by a small hollow gap.
    for (let index = 0; index < result.length && !changed; index += 1) {
      const a = result[index];
      for (let other = index + 1; other < result.length; other += 1) {
        const b = result[other];
        if (a.orientation !== b.orientation) continue;

        const overlap = Math.min(a.end, b.end) - Math.max(a.start, b.start);
        const shortest = Math.min(a.end - a.start, b.end - b.start);
        if (overlap < shortest * MIN_PARALLEL_OVERLAP) continue;

        const aLow = a.center - a.thickness / 2;
        const aHigh = a.center + a.thickness / 2;
        const bLow = b.center - b.thickness / 2;
        const bHigh = b.center + b.thickness / 2;
        const gap = Math.max(aLow, bLow) - Math.min(aHigh, bHigh);
        if (gap <= 0 || gap > maxGapPx) continue;

        const low = Math.min(aLow, bLow);
        const high = Math.max(aHigh, bHigh);
        result = result.filter((_, idx) => idx !== index && idx !== other);
        result.push({
          orientation: a.orientation,
          start: Math.min(a.start, b.start),
          end: Math.max(a.end, b.end),
          center: (low + high) / 2,
          thickness: high - low,
        });
        changed = true;
        break;
      }
    }
  }

  // 3) Drop short perpendicular pieces that sit inside a wall.
  return result.filter((segment) => {
    const length = segment.end - segment.start;
    for (const other of result) {
      if (other === segment || other.orientation === segment.orientation) {
        continue;
      }
      const alongOverlap =
        Math.min(segment.end, other.end) - Math.max(segment.start, other.start);
      if (alongOverlap <= 0) continue;

      const otherLow = other.center - other.thickness / 2;
      const otherHigh = other.center + other.thickness / 2;
      if (segment.center < otherLow || segment.center > otherHigh) continue;

      if (
        length < (other.end - other.start) * 0.5 &&
        length <= other.thickness * 2 + 4
      ) {
        return false;
      }
    }
    return true;
  });
}

export function componentBoxes(
  mask: Uint8Array,
  width: number,
  height: number,
  minArea: number,
  score: number,
) {
  const visited = new Uint8Array(mask.length);
  const queue = new Int32Array(mask.length);
  const boxes: PixelOpening[] = [];

  for (let index = 0; index < mask.length; index += 1) {
    if (!mask[index] || visited[index]) continue;

    let head = 0;
    let tail = 0;
    let minX = width;
    let minY = height;
    let maxX = 0;
    let maxY = 0;

    queue[tail] = index;
    tail += 1;
    visited[index] = 1;

    while (head < tail) {
      const current = queue[head];
      head += 1;
      const x = current % width;
      const y = Math.floor(current / width);
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);

      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const neighbor = ny * width + nx;
          if (mask[neighbor] && !visited[neighbor]) {
            visited[neighbor] = 1;
            queue[tail] = neighbor;
            tail += 1;
          }
        }
      }
    }

    if (tail >= minArea) {
      boxes.push({
        type: "door",
        minX,
        minY,
        maxX: maxX + 1,
        maxY: maxY + 1,
        score,
      });
    }
  }

  return boxes;
}
