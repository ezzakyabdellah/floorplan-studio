import { AppError } from "../../domain/shared/errors";

type Handler = (args?: Record<string, unknown>) => unknown;

/** In-memory adapter used when not running inside Tauri (vite dev + vitest). */
const handlers = new Map<string, Handler>([
  ["app_info", () => ({ version: "0.1.0-dev", dbPath: "(in-memory)", schemaVersion: 1 })],
  ["startup_error", () => null],
]);

export function registerFake(cmd: string, handler: Handler): void {
  handlers.set(cmd, handler);
}

export async function fakeInvoke(cmd: string, args?: Record<string, unknown>): Promise<unknown> {
  const handler = handlers.get(cmd);
  if (!handler) throw new AppError("NOT_FOUND", `No fake handler for command "${cmd}"`);
  return handler(args);
}
