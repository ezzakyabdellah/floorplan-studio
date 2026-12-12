import { createId, type IdGenerator } from "../domain/shared/ids";
import { err, ok, type Result } from "../domain/shared/result";
import type { FloorPlanDoc } from "../domain/floorplan/types";
import { scaleFurnitureToWalls } from "../domain/floorplan/furnitureScale";
import { buildFurniturePrompt, FURNITURE_JSON_SCHEMA, furnitureResponseSchema, mergeWithGeometry, recoverCompleteFurnitureRows, suggestionsFromRows } from "../domain/furniture/aiLayout";
import { suggestFurnitureLayout, type FurniturePlan } from "../domain/furniture/geometryPlanner";
import { inferFurnitureRooms } from "../domain/furniture/roomInference";
import { DomainError } from "../domain/shared/errors";
import { loadAiStatus } from "./ai/aiAdminService";
import { generateJson, type GenerateOptions } from "./ai/aiClient";

export type FurnitureAssistanceResult = {
  plan: FurniturePlan;
  mode: "gemini" | "local-llm" | "geometry";
  model?: string;
  note: string;
};

export type FurnishOptions = Pick<GenerateOptions, "signal" | "onChunk" | "model" | "timeoutMs"> & { ids?: IdGenerator };

type Scene = Pick<FloorPlanDoc, "walls" | "openings" | "areas">;

function geometryResult(scene: Scene, ids: IdGenerator, note: string, model?: string): FurnitureAssistanceResult {
  const plan = suggestFurnitureLayout(scene.walls, scene.openings, ids, scene.areas);
  return { plan: { ...plan, furniture: scaleFurnitureToWalls(plan.furniture, scene.walls) }, mode: "geometry", model, note };
}

/**
 * Furnishes a plan: AI suggestions are validated locally, with a geometry-only fallback. The fallback is a
 * successful result with an explanatory note, so the UI never sees an AI failure. Only a user cancel is an error.
 */
export async function furnish(scene: Scene, options: FurnishOptions = {}): Promise<Result<FurnitureAssistanceResult>> {
  const ids = options.ids ?? createId;

  const statusResult = await loadAiStatus();
  const status = statusResult.ok ? statusResult.value : null;
  if (!status || !status.online || status.models.length === 0) {
    const note = status?.provider === "gemini" ? "Gemini is not configured; used the local geometry-based room guess." : "Ollama is offline; used the local geometry-based room guess.";
    return ok(geometryResult(scene, ids, note));
  }
  const providerLabel = status.provider === "gemini" ? "Gemini" : "Ollama";

  const { rooms } = inferFurnitureRooms(scene.walls, scene.openings, scene.areas);
  if (rooms.length === 0) {
    const error = new DomainError("VALIDATION", "The floor plan does not contain any enclosed rooms to furnish.");
    return ok(geometryResult(scene, ids, `${providerLabel} could not return a safe layout; used the local geometry-based guess (${error.message}).`));
  }

  const response = await generateJson(buildFurniturePrompt(scene.walls, scene.openings, rooms), furnitureResponseSchema, FURNITURE_JSON_SCHEMA, {
    operation: "furniture-layout",
    signal: options.signal,
    onChunk: options.onChunk,
    model: options.model?.trim() || undefined,
    timeoutMs: options.timeoutMs,
    recover: recoverCompleteFurnitureRows,
  });
  if (!response.ok && response.error.code === "CANCELLED") return err(response.error);

  try {
    if (!response.ok) throw response.error;
    const { value: rows, result } = response.value;
    const source = result.provider === "gemini" ? "gemini" : "local-llm";
    const geometry = suggestFurnitureLayout(scene.walls, scene.openings, ids);
    const merged = mergeWithGeometry(scene.walls, scene.openings, suggestionsFromRows(rows, rooms, source, ids), geometry);
    const furniture = scaleFurnitureToWalls(merged, scene.walls);
    return ok({
      plan: { rooms, furniture, cellSize: geometry.cellSize },
      mode: result.provider === "gemini" ? "gemini" : "local-llm",
      model: result.model,
      note: `${providerLabel} ${result.model} suggested ${furniture.length} placements; room, wall, and door clearances were checked locally.`,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    return ok(geometryResult(scene, ids, `${providerLabel} could not return a safe layout; used the local geometry-based guess${message ? ` (${message})` : ""}.`));
  }
}
