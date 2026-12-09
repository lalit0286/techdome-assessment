/** Session token: a short-lived signed JWT in an httpOnly cookie. Edge-safe (used by middleware). */
import { jwtVerify, SignJWT } from "jose";
import type { Role } from "./config";

export const SESSION_COOKIE = "eye_session";
export interface SessionUser {
  id: number;
  name: string;
  username: string;
  role: Role;
}

function key() {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 16) throw new Error("AUTH_SECRET must be set (16+ chars)");
  return new TextEncoder().encode(s);
}

export async function signSession(u: SessionUser): Promise<string> {
  return new SignJWT({ name: u.name, username: u.username, role: u.role })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(String(u.id))
    .setIssuedAt()
    .setExpirationTime("12h")
    .sign(key());
}

export async function verifySession(token: string | undefined): Promise<SessionUser | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key());
    return {
      id: Number(payload.sub),
      name: String(payload.name),
      username: String(payload.username),
      role: payload.role as Role,
    };
  } catch {
    return null;
  }
}
