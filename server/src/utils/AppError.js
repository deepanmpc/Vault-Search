// Expected, operatable errors. Every one carries the API error code from AGENTS.md section 6.
// Signature: new AppError(code, status, message, details?)
export class AppError extends Error {
  constructor(code, status, message, details = undefined) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.status = status;
    this.details = details;
    // Marks the error as safe to expose to the client.
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}
