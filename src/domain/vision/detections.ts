import { modelToImageX, modelToImageY, readTensorValue, scaleX, scaleY } from "./preprocess";
import { type Detection, type ImageTransform, type ParsedDetections, type PixelOpening, type PixelSegment, VISION_INPUT_SIZE } from "./types";
import { clamp } from "./utils";
import { type OpeningType } from "../floorplan/types";

// Accept YOLO-style detections in either [1, attributes, boxes] or
// [1, boxes, attributes] layout, with normalized or pixel coordinates.
export function parseDetections(
  data: Float32Array | Uint8Array | number[],
  dims: readonly number[],
): ParsedDetections | null {
  if (dims.length < 2 || dims.length > 3) return null;
  if (dims.length === 3 && dims[0] !== 1) return null;

  const second = dims[dims.length - 2];
  const last = dims[dims.length - 1];

  let attributes = 0;
  let count = 0;
  let attributesFirst = false;

  if (second <= 200 && last > second) {
    attributes = second;
    count = last;
    attributesFirst = true;
  } else if (last <= 200 && second > last) {
    attributes = last;
    count = second;
  } else {
    return null;
  }

  if (attributes < 6 || attributes > 200 || count <= 0) return null;

  const valueAt = (box: number, attribute: number) =>
    attributesFirst
      ? readTensorValue(data, attribute * count + box)
      : readTensorValue(data, box * attributes + attribute);

  const maxCoordinate = (() => {
    let max = 0;
    const samples = Math.min(count, 40);
    for (let box = 0; box < samples; box += 1) {
      for (let attribute = 0; attribute < 4; attribute += 1) {
        max = Math.max(max, Math.abs(valueAt(box, attribute)));
      }
    }
    return max;
  })();

  const normalized = maxCoordinate <= 2.5;
  const coordinateScale = normalized ? VISION_INPUT_SIZE : 1;
  const boxes: Detection[] = [];
  let classCount = 1;

  for (let box = 0; box < count; box += 1) {
    const a = valueAt(box, 0) * coordinateScale;
    const b = valueAt(box, 1) * coordinateScale;
    const c = valueAt(box, 2) * coordinateScale;
    const d = valueAt(box, 3) * coordinateScale;

    let score = 0;
    let classId = 0;

    if (attributes === 6) {
      const rawScore = valueAt(box, 4);
      const rawClass = valueAt(box, 5);
      score = rawScore <= 1.5 ? rawScore : 1;
      classId = Math.max(0, Math.round(rawClass));
      classCount = Math.max(classCount, classId + 1);
    } else {
      const classStart = attributes >= 8 ? 5 : 4;
      classCount = Math.max(classCount, attributes - classStart);
      for (let index = classStart; index < attributes; index += 1) {
        const value = valueAt(box, index);
        if (value > score) {
          score = value;
          classId = index - classStart;
        }
      }
      if (attributes >= 8) score *= valueAt(box, 4);
    }

    if (score < 0.25) continue;

    const isXyxy = c > a && d > b && c <= VISION_INPUT_SIZE * 1.25;
    const x1 = isXyxy ? a : a - c / 2;
    const y1 = isXyxy ? b : b - d / 2;
    const x2 = isXyxy ? c : a + c / 2;
    const y2 = isXyxy ? d : b + d / 2;

    boxes.push({
      x1: clamp(Math.min(x1, x2), 0, VISION_INPUT_SIZE),
      y1: clamp(Math.min(y1, y2), 0, VISION_INPUT_SIZE),
      x2: clamp(Math.max(x1, x2), 0, VISION_INPUT_SIZE),
      y2: clamp(Math.max(y1, y2), 0, VISION_INPUT_SIZE),
      classId,
      score,
    });
  }

  return boxes.length > 0 ? { detections: boxes, classCount } : null;
}

export function classRole(
  classId: number,
  classCount: number,
): "wall" | OpeningType | null {
  if (classCount <= 3) {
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

export function detectionSegments(
  detections: Detection[],
  classCount: number,
  transform: ImageTransform,
  feetPerPixel: number,
) {
  const segments: PixelSegment[] = [];
  const openings: PixelOpening[] = [];

  for (const detection of detections) {
    const role = classRole(detection.classId, classCount);
    if (!role) continue;

    const widthPx = detection.x2 - detection.x1;
    const heightPx = detection.y2 - detection.y1;
    if (widthPx < 2 || heightPx < 2) continue;

    if (role === "wall") {
      if (widthPx >= heightPx) {
        const start = modelToImageX(detection.x1, transform);
        const end = modelToImageX(detection.x2, transform);
        const center = modelToImageY(
          (detection.y1 + detection.y2) / 2,
          transform,
        );
        if (end - start >= 4) {
          segments.push({
            orientation: "h",
            start: Math.min(start, end),
            end: Math.max(start, end),
            center,
            thickness: heightPx / scaleY(transform),
          });
        }
      } else {
        const start = modelToImageY(detection.y1, transform);
        const end = modelToImageY(detection.y2, transform);
        const center = modelToImageX(
          (detection.x1 + detection.x2) / 2,
          transform,
        );
        if (end - start >= 4) {
          segments.push({
            orientation: "v",
            start: Math.min(start, end),
            end: Math.max(start, end),
            center,
            thickness: widthPx / scaleX(transform),
          });
        }
      }
      continue;
    }

    openings.push({
      type: role,
      minX: modelToImageX(detection.x1, transform),
      minY: modelToImageY(detection.y1, transform),
      maxX: modelToImageX(detection.x2, transform),
      maxY: modelToImageY(detection.y2, transform),
      score: detection.score,
    });
  }

  const minWallThickness = Math.max(2, Math.round(0.35 / feetPerPixel));
  return {
    segments: segments.filter(
      (segment) => segment.thickness >= minWallThickness * 0.25,
    ),
    openings,
  };
}
