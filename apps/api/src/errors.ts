/** An error that maps to an HTTP problem response. `code` is stable and machine-readable. */
export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const notFound = (what = 'Ressource') =>
  new AppError(404, 'NOT_FOUND', `${what} introuvable`);
export const conflict = (code: string, message: string, details?: unknown) =>
  new AppError(409, code, message, details);
export const unauthorized = () => new AppError(401, 'UNAUTHORIZED', 'Authentification requise');
export const forbidden = () => new AppError(403, 'FORBIDDEN', 'Action non autorisée');
