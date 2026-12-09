/** Domain errors. The HTTP layer maps them to status codes; messages never contain patient data. */
export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: Record<string, unknown>,
  ) {
    super(message);
  }
}
export const badRequest = (msg: string, details?: Record<string, unknown>) => new AppError(400, "BAD_REQUEST", msg, details);
export const unprocessable = (msg: string, details?: Record<string, unknown>) => new AppError(422, "RULE_VIOLATION", msg, details);
export const conflict = (msg: string, details?: Record<string, unknown>) => new AppError(409, "CONFLICT", msg, details);
export const notFound = (what = "Record") => new AppError(404, "NOT_FOUND", `${what} not found`);
export const forbidden = (msg = "Your role cannot do this") => new AppError(403, "FORBIDDEN", msg);
export const unauthorized = () => new AppError(401, "UNAUTHORIZED", "Please log in");

/** Postgres unique violation -> constraint name, else null. */
export function uniqueViolation(e: unknown): string | null {
  const err = (e as { cause?: unknown })?.cause ?? e;
  const pg = err as { code?: string; constraint?: string };
  return pg?.code === "23505" ? (pg.constraint ?? "unique") : null;
}
export function pgCode(e: unknown): string | undefined {
  const err = (e as { cause?: unknown })?.cause ?? e;
  return (err as { code?: string })?.code;
}
