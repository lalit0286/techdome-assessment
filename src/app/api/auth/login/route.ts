import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { ROLE_HOME, type Role } from "@/lib/config";
import { SESSION_COOKIE, signSession } from "@/lib/session";
import { getDb } from "@/server/db";
import { users } from "@/server/db/schema";
import { AppError } from "@/server/lib/errors";
import { route } from "@/server/lib/http";
import { verifyPassword } from "@/server/lib/password";

export const POST = route(
  { roles: [], public: true, body: z.object({ username: z.string().min(1), password: z.string().min(1) }) },
  async ({ body }) => {
    const [u] = await getDb().select().from(users).where(eq(users.username, body.username.trim().toLowerCase()));
    if (!u || !u.active || !verifyPassword(body.password, u.passwordHash)) throw new AppError(401, "UNAUTHORIZED", "Wrong username or password");
    const user = { id: u.id, name: u.name, username: u.username, role: u.role as Role };
    const token = await signSession(user);
    const res = NextResponse.json({ user, home: ROLE_HOME[user.role] }, { headers: { "Cache-Control": "no-store" } });
    res.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production" && process.env.INSECURE_COOKIES !== "1",
      path: "/",
      maxAge: 12 * 3600,
    });
    return res;
  },
);
