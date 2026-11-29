export const ERROR_CODES = [
  "VALIDATION",
  "NOT_FOUND",
  "CONFLICT",
  "STORAGE",
  "IO",
  "CANCELLED",
  "NOT_CONFIGURED",
  "INVALID_MODEL",
  "RATE_LIMITED",
  "CONTENT_BLOCKED",
  "MODEL_NOT_FOUND",
  "UPSTREAM_AUTH",
  "UPSTREAM_UNAVAILABLE",
  "TIMEOUT",
  "EMPTY_RESPONSE",
  "UPSTREAM_ERROR",
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

/** Error type shared by every layer. `message` is user-facing. */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly retryAfterSeconds?: number;
  readonly details?: Record<string, unknown>;

  constructor(
    code: ErrorCode,
    message: string,
    extra: { retryAfterSeconds?: number; details?: Record<string, unknown> } = {},
  ) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.retryAfterSeconds = extra.retryAfterSeconds;
    this.details = extra.details;
  }
}

/** Thrown by pure domain code; services convert it to an AppError. */
export class DomainError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = "DomainError";
    this.code = code;
  }

  toAppError(): AppError {
    return new AppError(this.code, this.message);
  }
}
