// MittrError — every non-2xx response from the API throws one of
// these. status is the HTTP status code; body is the parsed JSON
// response (or the raw text if it didn't parse), so callers can
// inspect machine-readable fields like {"error": "...", "code": "..."}.

export class MittrError extends Error {
  readonly status: number;
  readonly body: unknown;

  constructor(message: string, status: number, body: unknown) {
    super(message);
    this.name = "MittrError";
    this.status = status;
    this.body = body;
  }
}
