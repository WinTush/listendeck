export class HttpError extends Error {
  /**
   * @param {number} status
   * @param {string} code
   * @param {string} [message]
   * @param {Record<string, any>} [extra]
   */
  constructor(status, code, message, extra = {}) {
    super(message || code);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

export class NotFoundError extends HttpError {
  constructor(message = "ListenBrainz user not found") {
    super(404, "not_found", message);
  }
}

/** The shared ListenBrainz budget is used up for now. */
export class BusyError extends HttpError {
  constructor(retryAfterMs = 5000) {
    super(503, "busy", "The server is busy; try again shortly or fetch from ListenBrainz directly", {
      retryAfterMs: Math.ceil(retryAfterMs),
    });
    this.retryAfterMs = retryAfterMs;
  }
}

export class UnavailableError extends HttpError {
  constructor(message = "The caching server is not configured") {
    super(503, "unavailable", message);
  }
}

export class UpstreamError extends HttpError {
  constructor(message = "ListenBrainz did not answer") {
    super(502, "upstream", message);
  }
}
