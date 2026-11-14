import type { ApiErrorCode } from '@terralens/contracts';

export class ApiError extends Error {
  readonly statusCode: number;
  readonly code: ApiErrorCode;
  readonly details?: unknown;

  constructor(statusCode: number, code: ApiErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function badRequest(message: string, details?: unknown): ApiError {
  return new ApiError(400, 'validation_error', message, details);
}

export function unauthorized(code: ApiErrorCode, message: string): ApiError {
  return new ApiError(401, code, message);
}

export function forbidden(code: ApiErrorCode, message: string): ApiError {
  return new ApiError(403, code, message);
}

export function notFound(code: ApiErrorCode, message: string): ApiError {
  return new ApiError(404, code, message);
}

export function conflict(code: ApiErrorCode, message: string, details?: unknown): ApiError {
  return new ApiError(409, code, message, details);
}

export function unprocessable(code: ApiErrorCode, message: string, details?: unknown): ApiError {
  return new ApiError(422, code, message, details);
}
