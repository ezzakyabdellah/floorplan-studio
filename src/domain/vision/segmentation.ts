import { MIN_OPENING_COMPONENT_RATIO, MIN_WALL_COMPONENT_RATIO, SEGMENTATION_CONFIDENCE_MARGIN } from "./modelConfig";
import { modelToImageX, modelToImageY, readTensorValue, scaleX, scaleY, tensorStats } from "./preprocess";
import { componentBoxes, maskToSegments } from "./segments";
import { type ImageTransform, type PixelOpening, type PixelSegment, type VisionClassRole } from "./types";
import { throwIfAborted } from "./utils";

// Segmentation models output [1, classes, height, width] logits or one mask.
export function segmentationOutputs(
  outputs: Record<string, { data: Float32Array | Uint8Array; dims: readonly number[] }>,
) {
  for (const tensor of Object.values(outputs)) {
    const dims = tensor.dims;
    if (dims.length === 4 && dims[0] === 1 && dims[2] >= 32 && dims[3] >= 32) {
      return {
        data: tensor.data,
        channels: dims[1],
        height: dims[2],
        width: dims[3],
        channelsFirst: true,
      };
    }

    if (
      dims.length === 3 &&
      dims[1] >= 32 &&
      dims[2] >= 32 &&
      dims[0] <= 32
    ) {
      return {
        data: tensor.data,
        channels: dims[0],
        height: dims[1],
        width: dims[2],
        channelsFirst: true,
      };
    }

    if (dims.length === 3 && dims[0] === 1 && dims[1] >= 32 && dims[2] >= 32) {
      return {
        data: tensor.data,
        channels: 1,
        height: dims[1],
        width: dims[2],
        channelsFirst: true,
      };
    }
  }

  return null;
}

export function segmentationToMasks(
  data: Float32Array | Uint8Array,
  channels: number,
  width: number,
  height: number,
  margin = SEGMENTATION_CONFIDENCE_MARGIN,
) {
  const plane = width * height;
  const stats = tensorStats(data);
  const threshold = stats.min < -0.05 || stats.max > 1.5 ? 0 : 0.5;
  const masks = Array.from(
    { length: channels },
    () => new Uint8Array(plane),
  );
  const pixels = new Uint8Array(plane);

  if (channels === 1) {
    for (let index = 0; index < plane; index += 1) {
      pixels[index] = readTensorValue(data, index) > threshold ? 1 : 0;
    }
    masks[0] = pixels;
    return masks;
  }

  for (let index = 0; index < plane; index += 1) {
    let bestChannel = 0;
    let bestValue = Number.NEGATIVE_INFINITY;
    let secondValue = Number.NEGATIVE_INFINITY;
    for (let channel = 0; channel < channels; channel += 1) {
      const value = readTensorValue(data, channel * plane + index);
      if (value > bestValue) {
        secondValue = bestValue;
        bestValue = value;
        bestChannel = channel;
      } else if (value > secondValue) {
        secondValue = value;
      }
    }
    // Ignore ambiguous pixels where the winning class is not clearly ahead.
    pixels[index] = bestValue - secondValue >= margin ? bestChannel : 0;
  }

  for (let channel = 0; channel < channels; channel += 1) {
    const mask = masks[channel];
    for (let index = 0; index < plane; index += 1) {
      mask[index] = pixels[index] === channel ? 1 : 0;
    }
  }

  return masks;
}

export function segClassRole(
  classId: number,
  channels: number,
  classRoles?: Record<number, VisionClassRole>,
): VisionClassRole {
  if (classRoles) return classRoles[classId] ?? null;

  if (channels <= 3) {
    if (classId === 0) return "wall";
    if (classId === 1) return "door";
    if (classId === 2) return "window";
    return null;
  }

  if (classId === 1) return "wall";
  if (classId === 2) return "door";
  if (classId === 3) return "window";
  return null;
}

export function removeSmallMaskComponents(
  mask: Uint8Array,
  width: number,
  height: number,
  minArea: number,
) {
  const visited = new Uint8Array(mask.length);
  const queue = new Int32Array(mask.length);

  for (let start = 0; start < mask.length; start += 1) {
    if (!mask[start] || visited[start]) continue;

    let head = 0;
    let tail = 0;
    queue[tail] = start;
    tail += 1;
    visited[start] = 1;

    while (head < tail) {
      const current = queue[head];
      head += 1;
      const x = current % width;
      const y = Math.floor(current / width);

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

    if (tail < minArea) {
      for (let index = 0; index < tail; index += 1) {
        mask[queue[index]] = 0;
      }
    }
  }
}

export function segmentationPlan(
  masks: Uint8Array[],
  channels: number,
  width: number,
  height: number,
  transform: ImageTransform,
  signal?: AbortSignal,
  classRoles?: Record<number, VisionClassRole>,
) {
  const segments: PixelSegment[] = [];
  const openings: PixelOpening[] = [];

  for (let channel = 0; channel < masks.length; channel += 1) {
    throwIfAborted(signal);
    const role = segClassRole(channel, channels, classRoles);
    if (!role) continue;

    if (role === "wall") {
      removeSmallMaskComponents(
        masks[channel],
        width,
        height,
        Math.max(8, Math.round(width * height * MIN_WALL_COMPONENT_RATIO)),
      );
      segments.push(...maskToSegments(masks[channel], width, height));
      continue;
    }

    const components = componentBoxes(
      masks[channel],
      width,
      height,
      Math.max(24, Math.round(width * height * MIN_OPENING_COMPONENT_RATIO)),
      0.75,
    );

    for (const component of components) {
      openings.push({
        ...component,
        type: role,
        minX: modelToImageX(component.minX, transform),
        maxX: modelToImageX(component.maxX, transform),
        minY: modelToImageY(component.minY, transform),
        maxY: modelToImageY(component.maxY, transform),
      });
    }
  }

  for (const segment of segments) {
    if (segment.orientation === "h") {
      segment.start = modelToImageX(segment.start, transform);
      segment.end = modelToImageX(segment.end, transform);
      segment.center = modelToImageY(segment.center, transform);
      segment.thickness /= scaleY(transform);
    } else {
      segment.start = modelToImageY(segment.start, transform);
      segment.end = modelToImageY(segment.end, transform);
      segment.center = modelToImageX(segment.center, transform);
      segment.thickness /= scaleX(transform);
    }
  }

  return { segments, openings };
}
