/** Page-level guard: unauthenticated -> /login; role-restricted consoles -> the user's home.
 *  This is convenience only. The real enforcement is route() on every API endpoint. */
import { NextResponse, type NextRequest } from "next/server";
import { ROLE_HOME, type Role } from "@/lib/config";
import { SESSION_COOKIE, verifySession } from "@/lib/session";

const PAGE_ROLES: [string, Role[]][] = [
  ["/front-office", ["FRONT_OFFICE"]],
  ["/counselor", ["COUNSELOR", "ADMIN"]],
  ["/billing", ["BILLING"]],
  ["/admin", ["ADMIN"]],
];

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const user = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  if (pathname === "/login") {
    return user ? NextResponse.redirect(new URL(ROLE_HOME[user.role], req.url)) : NextResponse.next();
  }
  if (!user) return NextResponse.redirect(new URL("/login", req.url));
  if (pathname === "/") return NextResponse.redirect(new URL(ROLE_HOME[user.role], req.url));
  const rule = PAGE_ROLES.find(([p]) => pathname.startsWith(p));
  if (rule && !rule[1].includes(user.role)) return NextResponse.redirect(new URL(ROLE_HOME[user.role], req.url));
  return NextResponse.next();
}

export const config = { matcher: ["/((?!api|_next|favicon.ico|.*\\.(?:png|svg|ico|css|js)$).*)"] };
