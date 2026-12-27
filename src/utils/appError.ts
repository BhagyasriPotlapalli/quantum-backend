export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(
    message: string,
    statusCodeOrOptions:
      | number
      | { statusCode?: number; code?: string; details?: unknown } = 400,
    code?: string,
    details?: unknown,
  ) {
    super(message);
    this.name = this.constructor.name;
    if (typeof statusCodeOrOptions === "number") {
      this.statusCode = statusCodeOrOptions;
      this.code = code ?? "BAD_REQUEST";
      this.details = details;
    } else {
      this.statusCode = statusCodeOrOptions.statusCode ?? 400;
      this.code = statusCodeOrOptions.code ?? "BAD_REQUEST";
      this.details = statusCodeOrOptions.details;
    }
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = "Authentication required", code = "UNAUTHORIZED") {
    super(message, 401, code);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "Access denied", code = "FORBIDDEN") {
    super(message, 403, code);
  }
}

export class NotFoundError extends AppError {
  constructor(message = "Resource not found", code = "NOT_FOUND") {
    super(message, 404, code);
  }
}

export class ConflictError extends AppError {
  constructor(message = "Resource conflict", code = "CONFLICT") {
    super(message, 409, code);
  }
}

export class TooManyRequestsError extends AppError {
  constructor(message = "Too many requests", code = "RATE_LIMITED") {
    super(message, 429, code);
  }
}

export class ServiceUnavailableError extends AppError {
  constructor(message = "Service temporarily unavailable", code = "SERVICE_UNAVAILABLE") {
    super(message, 503, code);
  }
}

export default AppError;
