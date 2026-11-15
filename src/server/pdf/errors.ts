/** A problem the person can act on, with the HTTP status the API should use. */
export class PdfError extends Error {
  readonly status: 400 | 404 | 413 | 422 | 503;
  constructor(message: string, status: 400 | 404 | 413 | 422 | 503 = 422) { super(message); this.status = status; }
}
