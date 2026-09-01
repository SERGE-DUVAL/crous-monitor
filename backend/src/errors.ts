/** Application error hierarchy — carries an HTTP status + stable machine code. */
export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(message: string, statusCode = 500, code = 'INTERNAL', details?: unknown) {
    super(message);
    this.name = new.target.name;
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Resource not found') {
    super(message, 404, 'NOT_FOUND');
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Unauthorized') {
    super(message, 401, 'UNAUTHORIZED');
  }
}

export class ValidationError extends AppError {
  constructor(message = 'Invalid request', details?: unknown) {
    super(message, 400, 'VALIDATION', details);
  }
}

export class ConflictError extends AppError {
  constructor(message = 'Conflict') {
    super(message, 409, 'CONFLICT');
  }
}

/** The CROUS source could not be reached (network, timeout, 5xx after retries). */
export class CrousUnavailableError extends AppError {
  constructor(message = 'CROUS source unavailable', details?: unknown) {
    super(message, 503, 'CROUS_UNAVAILABLE', details);
  }
}

/** The CROUS response did not match the shape we know how to parse. */
export class CrousShapeError extends AppError {
  constructor(message = 'Unexpected CROUS response shape', details?: unknown) {
    super(message, 502, 'CROUS_SHAPE', details);
  }
}
