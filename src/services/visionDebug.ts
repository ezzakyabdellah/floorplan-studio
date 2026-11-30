import type { Result } from "../domain/shared/result";
import type { VisionDebugEvent, VisionExtractionOptions, VisionExtractionResult } from "../domain/vision/types";
import { AppError } from "../domain/shared/errors";
import { err } from "../domain/shared/result";
import { checkVisionModel, extractVectorsFromImage, visionModelUrl } from "./visionService";

function printStage(event: VisionDebugEvent) {
  switch (event.stage) {
    case "availability":
      console.log("[vision:availability]", event.availability);
      break;
    case "input":
      console.log("[vision:input]", { inputName: event.inputName, dims: event.dims, transform: event.transform, stats: event.stats });
      break;
    case "output":
      console.log("[vision:output]", { name: event.name, dims: event.dims, stats: event.stats });
      break;
    case "detections":
      console.log("[vision:parseDetections]", { output: event.output, parsed: event.parsed, detectionCount: event.detectionCount, classCount: event.classCount });
      break;
    case "detectionSegments":
      console.groupCollapsed(`[vision:detectionSegments] ${event.segmentCount} segments, ${event.openingCount} openings`);
      console.table(event.segments);
      console.table(event.openings);
      console.groupEnd();
      break;
    case "segmentation":
      console.groupCollapsed(`[vision:segmentation] ${event.channels}ch ${event.width}x${event.height} -> ${event.segmentCount} segments, ${event.openingCount} openings`);
      console.table(event.segments);
      console.table(event.openings);
      console.groupEnd();
      break;
    case "sanitize":
      console.log("[vision:sanitize]", { droppedSegments: event.droppedSegments, recoveredSegments: event.recoveredSegments });
      break;
    case "planSanitize":
      console.log("[vision:planSanitize]", { recoveredWalls: event.recoveredWalls, recoveredOpenings: event.recoveredOpenings });
      break;
    case "plan":
      console.groupCollapsed(`[vision:plan] ${event.wallCount} walls, ${event.openingCount} openings`);
      console.log("world", { width: event.worldWidth, height: event.worldHeight });
      console.table(event.walls);
      console.table(event.openings);
      console.groupEnd();
      break;
  }
}

/** Runs the real ONNX pipeline and logs every stage. It never falls back to the heuristic, so failures show directly. */
export async function debugVisionPipeline(file: File, options: VisionExtractionOptions): Promise<Result<VisionExtractionResult>> {
  const availability = await checkVisionModel(true);
  console.group(`[vision debug] ${file.name}`);
  console.log("model", visionModelUrl());
  console.log("availability", availability);
  try {
    if (!availability.available) {
      return err(new AppError("NOT_CONFIGURED", availability.reason ?? "Local ONNX vision model is not available."));
    }
    const result = await extractVectorsFromImage(file, {
      ...options,
      preferHeuristic: false,
      allowFallback: false,
      debug: (event) => {
        printStage(event);
        options.debug?.(event);
      },
    });
    if (result.ok) {
      console.log("[vision:result]", { source: result.value.source, walls: result.value.walls.length, openings: result.value.openings.length, inferenceMs: result.value.inferenceMs });
    }
    return result;
  } finally {
    console.groupEnd();
  }
}
