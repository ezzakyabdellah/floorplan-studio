import { detectionSegments, parseDetections } from "./detections";
import { buildPlanFromSegments } from "./planBuilder";
import { tensorStats } from "./preprocess";
import { sanitizePlanWithMasks } from "./sanitize";
import { segClassRole, segmentationOutputs, segmentationPlan, segmentationToMasks } from "./segmentation";
import { sanitizeSegmentsWithMasks } from "./segments";
import { type ImageTransform, type PixelOpening, type PixelSegment, type VisionClassRole, type VisionOutputMap, type VisionExtractionOptions } from "./types";
import { emitDebug, throwIfAborted } from "./utils";

export type ProcessedVisionOutputs = {
  segments: PixelSegment[];
  openings: PixelOpening[];
  plan: ReturnType<typeof buildPlanFromSegments> & {
    recoveredWalls?: number;
  };
  usedSegmentation: boolean;
};

/**
 * Converts raw ONNX output tensors into plan geometry. Shared by the live
 * inference path and the real-model integration test so both run identical
 * parsing, segmentation, and wall-building logic.
 */
export function processVisionOutputs(
  outputs: VisionOutputMap,
  transform: ImageTransform,
  feetPerPixel: number,
  options?: {
    debug?: VisionExtractionOptions["debug"];
    signal?: AbortSignal;
    classRoles?: Record<number, VisionClassRole>;
  },
): ProcessedVisionOutputs {
  let segments: PixelSegment[] = [];
  let pixelOpenings: PixelOpening[] = [];
  let usedSegmentation = false;
  let referenceMasks: Uint8Array[] | null = null;
  let referenceChannels = 0;
  let referenceWidth = 0;
  let referenceHeight = 0;

  for (const [outputName, output] of Object.entries(outputs)) {
    emitDebug(options?.debug, {
      stage: "output",
      name: outputName,
      dims: output.dims,
      stats: tensorStats(output.data),
    });

    const detectionOutput = parseDetections(output.data, output.dims);
    emitDebug(options?.debug, {
      stage: "detections",
      output: outputName,
      parsed: Boolean(detectionOutput),
      detectionCount: detectionOutput?.detections.length ?? 0,
      classCount: detectionOutput?.classCount ?? 0,
    });
    if (!detectionOutput) continue;

    const converted = detectionSegments(
      detectionOutput.detections,
      detectionOutput.classCount,
      transform,
      feetPerPixel,
    );
    emitDebug(options?.debug, {
      stage: "detectionSegments",
      segmentCount: converted.segments.length,
      openingCount: converted.openings.length,
      segments: converted.segments,
      openings: converted.openings,
    });
    segments = [...segments, ...converted.segments];
    pixelOpenings = [...pixelOpenings, ...converted.openings];
  }

  if (segments.length === 0) {
    const segmentation = segmentationOutputs(outputs);

    if (segmentation) {
      throwIfAborted(options?.signal);
      const masks = segmentationToMasks(
        segmentation.data,
        segmentation.channels,
        segmentation.width,
        segmentation.height,
      );
      const converted = segmentationPlan(
        masks,
        segmentation.channels,
        segmentation.width,
        segmentation.height,
        transform,
        options?.signal,
        options?.classRoles,
      );
      // Reference classes come from the raw argmax (the same map the colored
      // overlay shows); the confidence-filtered masks are only used to build
      // the initial segments.
      const rawMasks = segmentationToMasks(
        segmentation.data,
        segmentation.channels,
        segmentation.width,
        segmentation.height,
        0,
      );
      referenceMasks = rawMasks;
      referenceChannels = segmentation.channels;
      referenceWidth = segmentation.width;
      referenceHeight = segmentation.height;
      const plane = segmentation.width * segmentation.height;
      const wallMask = new Uint8Array(plane);
      const openingMask = new Uint8Array(plane);
      for (let channel = 0; channel < segmentation.channels; channel += 1) {
        const role = segClassRole(
          channel,
          segmentation.channels,
          options?.classRoles,
        );
        if (!role) continue;
        const target = role === "wall" ? wallMask : openingMask;
        const mask = rawMasks[channel];
        for (let index = 0; index < plane; index += 1) {
          if (mask[index]) target[index] = 1;
        }
      }

      const sanitized = sanitizeSegmentsWithMasks(
        converted.segments,
        wallMask,
        openingMask,
        segmentation.width,
        segmentation.height,
        transform,
      );
      emitDebug(options?.debug, {
        stage: "sanitize",
        droppedSegments: sanitized.droppedSegments,
        recoveredSegments: sanitized.recoveredSegments,
      });

      segments = sanitized.segments;
      pixelOpenings = converted.openings;
      usedSegmentation = true;
      emitDebug(options?.debug, {
        stage: "segmentation",
        channels: segmentation.channels,
        width: segmentation.width,
        height: segmentation.height,
        segmentCount: segments.length,
        openingCount: pixelOpenings.length,
        segments,
        openings: pixelOpenings,
      });
    }
  }

  if (segments.length === 0) {
    throw new Error(
      "The ONNX model returned no detectable walls. Check that the model outputs boxes or a wall segmentation mask.",
    );
  }

  let plan: ReturnType<typeof buildPlanFromSegments> & {
    recoveredWalls?: number;
  } = buildPlanFromSegments(segments, pixelOpenings, feetPerPixel);

  if (usedSegmentation && referenceMasks) {
    const beforeOpenings = plan.openings.length;
    plan = sanitizePlanWithMasks(
      plan,
      referenceMasks,
      referenceChannels,
      referenceWidth,
      referenceHeight,
      transform,
      options?.classRoles,
    );
    emitDebug(options?.debug, {
      stage: "planSanitize",
      recoveredWalls: plan.recoveredWalls ?? 0,
      recoveredOpenings: plan.openings.length - beforeOpenings,
    });
  }

  emitDebug(options?.debug, {
    stage: "plan",
    wallCount: plan.walls.length,
    openingCount: plan.openings.length,
    worldWidth: plan.worldWidth,
    worldHeight: plan.worldHeight,
    walls: plan.walls,
    openings: plan.openings,
  });

  return { segments, openings: pixelOpenings, plan, usedSegmentation };
}
