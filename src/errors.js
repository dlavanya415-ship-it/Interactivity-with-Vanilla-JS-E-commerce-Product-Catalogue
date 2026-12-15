export const ERROR_CODES = Object.freeze({
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  CONTROL_CHAR_DETECTED: 'CONTROL_CHAR_DETECTED',
  HTML_INJECTION_DETECTED: 'HTML_INJECTION_DETECTED',
  BOUND_EXCEEDED: 'BOUND_EXCEEDED',
  INVALID_ALLOWLIST_VALUE: 'INVALID_ALLOWLIST_VALUE',
  CONFIG_INVALID: 'CONFIG_INVALID',
  CONFIG_SECRET_DETECTED: 'CONFIG_SECRET_DETECTED',
  CONFIG_LOAD_FAILED: 'CONFIG_LOAD_FAILED',
  PATH_TRAVERSAL_BLOCKED: 'PATH_TRAVERSAL_BLOCKED',
});

export class CatalogueError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {{ field?: string, statusCode?: number, details?: Record<string, unknown> }} [options]
   */
  constructor(code, message, options = {}) {
    super(message);
    this.name = 'CatalogueError';
    this.code = code;
    this.field = options.field ?? null;
    this.statusCode = options.statusCode ?? 400;
    this.details = options.details ?? null;
    this.timestamp = new Date().toISOString();
  }

  toSafeJSON() {
    return {
      error: {
        code: this.code,
        message: this.message,
        field: this.field,
        statusCode: this.statusCode,
        timestamp: this.timestamp,
      },
    };
  }
}
