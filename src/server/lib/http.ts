/**
 * The one policy layer: every API route is wrapped by `route()`, which
 *  - authenticates the session cookie,
 *  - enforces the allowed roles (403 otherwise),
 *  - validates the body with zod,
 *  - maps domain errors to status codes without leaking patient data,
 *  - sets Cache-Control: no-store (patient/visit/bill data is never cached by browsers or CDNs).
 */
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { z, ZodError } from "zod";
import type { Role } from "@/lib/config";
import { SESSION_COOKIE, verifySession, type SessionUser } from "@/lib/session";
import { AppError, forbidden, pgCode, unauthorized } from "./errors";

export interface Ctx<B> {
  user: SessionUser;
  body: B;
  params: Record<string, string>;
  query: URLSearchParams;
  req: Request;
  /** extra response headers, e.g. X-Cache */
  headers: Record<string, string>;
}

type RouteCtx = { params: Promise<Record<string, string>> };

export const ALL_ROLES: Role[] = ["FRONT_OFFICE", "OPTOMETRIST", "DOCTOR", "COUNSELOR", "BILLING", "ADMIN"];

export function route<S extends z.ZodTypeAny | undefined = undefined>(
  opts: { roles: Role[]; body?: S; public?: boolean },
  handler: (ctx: Ctx<S extends z.ZodTypeAny ? z.infer<S> : undefined>) => Promise<unknown>,
) {
  return async (req: Request, rc: RouteCtx) => {
    const headers: Record<string, string> = { "Cache-Control": "no-store" };
    try {
      const jar = await cookies();
      const user = await verifySession(jar.get(SESSION_COOKIE)?.value);
      if (!user && !opts.public) throw unauthorized();
      if (user && !opts.public && !opts.roles.includes(user.role)) throw forbidden();
      let body: unknown = undefined;
      if (opts.body) {
        const raw = await req.json().catch(() => ({}));
        body = opts.body.parse(raw);
      }
      const params = (await rc?.params) ?? {};
      const result = await handler({
        user: user as SessionUser,
        body: body as never,
        params,
        query: new URL(req.url).searchParams,
        req,
        headers,
      });
      if (result instanceof Response) return result;
      return NextResponse.json(result ?? { ok: true }, { headers });
    } catch (e) {
      return errorResponse(e, headers);
    }
  };
}

export function errorResponse(e: unknown, headers: Record<string, string> = { "Cache-Control": "no-store" }) {
  if (e instanceof AppError) {
    return NextResponse.json({ error: e.code, message: e.message, ...e.details }, { status: e.status, headers });
  }
  if (e instanceof ZodError) {
    const issues = e.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
    return NextResponse.json(
      { error: "VALIDATION", message: issues.map((i) => `${i.path || "body"}: ${i.message}`).join("; "), issues },
      { status: 400, headers },
    );
  }
  const code = pgCode(e);
  if (code === "23505") return NextResponse.json({ error: "CONFLICT", message: "Duplicate entry" }, { status: 409, headers });
  if (code === "23514") return NextResponse.json({ error: "RULE_VIOLATION", message: "Rule check failed" }, { status: 422, headers });
  // Log only the error class/message, never request bodies (no patient data in logs).
  console.error("[api] unhandled", (e as Error)?.name, (e as Error)?.message);
  return NextResponse.json({ error: "INTERNAL", message: "Something went wrong" }, { status: 500, headers });
}

export const id = (s: string | undefined) => {
  const n = Number(s);
  if (!Number.isInteger(n) || n <= 0) throw new AppError(400, "BAD_REQUEST", "Invalid id");
  return n;
};
