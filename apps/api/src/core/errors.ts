/**
 * Errores de aplicación. El código (snake_case) es estable: el frontend lo
 * traduce a un mensaje amigable. Nunca se envían detalles internos al cliente.
 */

// #region Clase base
export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(code);
  }
}
// #endregion

// #region Atajos
export const badRequest = (code: string, details?: Record<string, unknown>) => new AppError(400, code, details);
export const unauthorized = (code = "no_autenticado") => new AppError(401, code);
export const forbidden = (code = "sin_permiso") => new AppError(403, code);
export const notFound = (code = "no_existe") => new AppError(404, code);
export const conflict = (code: string, details?: Record<string, unknown>) => new AppError(409, code, details);
export const locked = (code = "bloqueado") => new AppError(423, code);
export const unprocessable = (code: string, details?: Record<string, unknown>) => new AppError(422, code, details);
// #endregion
