export class ApiError extends Error {
  readonly status: 400 | 401 | 403 | 404 | 409 | 422 | 500 | 503;

  constructor(status: ApiError["status"], detail: string) {
    super(detail);
    this.status = status;
  }
}
