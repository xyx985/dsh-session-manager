/** An expected refusal from the deletion boundary. The HTTP layer maps codes to statuses. */
export class DeletionError extends Error {
  /**
   * @param {string} code stable machine-readable error code
   * @param {string} message diagnostic text for logs
   * @param {{ status?: number, details?: Record<string, unknown>, cause?: unknown }} [options]
   */
  constructor(code, message, options = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = 'DeletionError'
    this.code = code
    this.status = options.status ?? 500
    this.details = options.details
  }
}

/**
 * Map an error to the deliberately small JSON response sent to the browser.
 * Unexpected errors keep their details in the Host log only.
 */
export function errorResponse(error) {
  if (error instanceof DeletionError) {
    return {
      status: error.status,
      body: {
        ok: false,
        code: error.code,
        ...(error.details === undefined ? {} : { details: error.details }),
      },
    }
  }
  return {
    status: 500,
    body: { ok: false, code: 'internal-error' },
  }
}
